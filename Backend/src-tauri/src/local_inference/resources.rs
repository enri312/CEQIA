//! Admission and continuous sampling for the Windows notebook inference budget.
use std::future::Future;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};
use tokio::time::timeout;

const GIB: u64 = 1 << 30;
const MIB: u64 = 1 << 20;
pub(super) const MIN_RAM: u64 = 3 * GIB;
const GPU_TARGET: u32 = 3500;
const GPU_RESERVE: u32 = 512;
const SAMPLE_INTERVAL: Duration = Duration::from_millis(200);

#[derive(Clone, Copy, Debug)]
struct GpuReading {
    used: u32,
    total: u32,
}

fn parse_gpu(line: &str) -> Option<GpuReading> {
    let (used, total) = line.split_once(',')?;
    let used = used.trim().parse().ok()?;
    let total = total.trim().parse().ok()?;
    (total > 0 && used <= total).then_some(GpuReading { used, total })
}

fn permits(ram: u64, gpu: Option<GpuReading>, extra_ram: u64, extra_gpu: u32) -> bool {
    ram >= MIN_RAM.saturating_add(extra_ram)
        && gpu.is_none_or(|gpu| {
            gpu.used.saturating_add(extra_gpu)
                <= GPU_TARGET.min(gpu.total.saturating_sub(GPU_RESERVE))
        })
}

pub(super) fn model_reservation(bytes: u64) -> u64 {
    // A conservative allowance for mapped weights, context and working buffers.
    bytes.saturating_add(768 * MIB)
}

pub(super) struct OwnedProcess(pub(super) Child);

impl Drop for OwnedProcess {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub(super) fn hidden(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.stdin(Stdio::null()).stderr(Stdio::null())
}

struct GpuMonitor {
    _process: OwnedProcess,
    readings: tokio::sync::watch::Receiver<Option<(GpuReading, Instant)>>,
}

impl GpuMonitor {
    fn start() -> Result<Self, String> {
        let mut process = OwnedProcess(
            hidden(Command::new("nvidia-smi").args([
                "-i",
                "0",
                "--query-gpu=memory.used,memory.total",
                "--format=csv,noheader,nounits",
                "-lms",
                "200",
            ]))
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| "No se pudo medir la VRAM")?,
        );
        let pipe = process.0.stdout.take().ok_or("Falta la medición de VRAM")?;
        let (sender, readings) = tokio::sync::watch::channel(None);
        std::thread::Builder::new()
            .spawn(move || {
                for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                    let Some(reading) = parse_gpu(&line) else {
                        break;
                    };
                    if !permits(u64::MAX, Some(reading), 0, 0) {
                        break;
                    }
                    if sender.send(Some((reading, Instant::now()))).is_err() {
                        break;
                    }
                }
            })
            .map_err(|_| "No se pudo iniciar el monitor de VRAM")?;
        Ok(Self {
            _process: process,
            readings,
        })
    }

    async fn first(&mut self) -> Result<(), String> {
        timeout(Duration::from_secs(4), self.readings.changed())
            .await
            .map_err(|_| "No llegó la medición inicial de VRAM")?
            .map_err(|_| "Se perdió la medición de VRAM".to_owned())
    }

    fn reading(&self) -> Result<GpuReading, String> {
        if self.readings.has_changed().is_err() {
            return Err("Se perdió la medición de VRAM".into());
        }
        self.readings
            .borrow()
            .as_ref()
            .filter(|(_, time)| time.elapsed() <= Duration::from_secs(2))
            .map(|(reading, _)| *reading)
            .ok_or_else(|| "La medición de VRAM está desactualizada".into())
    }
}

pub(super) struct Budget {
    ram: sysinfo::System,
    gpu: Option<GpuMonitor>,
}

impl Budget {
    pub(super) fn gpu_monitored(&self) -> bool {
        self.gpu.is_some()
    }

    pub(super) async fn start() -> Result<Self, String> {
        // The evaluated Windows GPU build targets NVIDIA. An explicit CPU-only
        // installation and other platforms retain the RAM guard.
        let gpu_enabled = cfg!(windows)
            && crate::runtime_paths::gpu_layers()?
                .parse::<u32>()
                .map_err(|e| e.to_string())?
                > 0;
        let mut gpu = if gpu_enabled {
            Some(GpuMonitor::start()?)
        } else {
            None
        };
        if let Some(gpu) = &mut gpu {
            gpu.first().await?;
        }
        Ok(Self {
            ram: sysinfo::System::new(),
            gpu,
        })
    }

    pub(super) fn check(&mut self, additional_ram: u64, additional_gpu: u32) -> Result<(), String> {
        self.ram.refresh_memory();
        let gpu = self.gpu.as_ref().map(GpuMonitor::reading).transpose()?;
        let available = self.ram.available_memory();
        if available < MIN_RAM.saturating_add(additional_ram) {
            return Err(format!(
                "RAM disponible insuficiente: {} MiB, se requieren {} MiB",
                available / MIB,
                MIN_RAM.saturating_add(additional_ram).div_ceil(MIB)
            ));
        }
        if !permits(available, gpu, additional_ram, additional_gpu) {
            let gpu = gpu.expect("a failed GPU budget has a GPU reading");
            return Err(format!(
                "VRAM insuficiente: {} MiB usados, {} MiB de reserva adicional, límite {} MiB",
                gpu.used,
                additional_gpu,
                GPU_TARGET.min(gpu.total.saturating_sub(GPU_RESERVE))
            ));
        }
        Ok(())
    }

    pub(super) async fn run<T>(
        &mut self,
        future: impl Future<Output = Result<T, String>>,
    ) -> Result<T, String> {
        let mut future = std::pin::pin!(future);
        loop {
            self.check(0, 0)?;
            if let Ok(result) = timeout(SAMPLE_INTERVAL, &mut future).await {
                self.check(0, 0)?;
                return result;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn admission_reserves_ram_and_vram_for_the_system() {
        let gpu = parse_gpu(" 3094, 4096 ").unwrap();
        assert!(permits(7 * GIB, Some(gpu), 3 * GIB, 0));
        assert!(!permits(5 * GIB, Some(gpu), 3 * GIB, 0));
        assert!(!permits(7 * GIB, Some(gpu), 0, 500));
        assert!(permits(7 * GIB, parse_gpu("3500,4096"), 0, 0));
        assert!(!permits(7 * GIB, parse_gpu("3501,4096"), 0, 0));
        assert!(!permits(7 * GIB, parse_gpu("1600,2048"), 0, 0));
        assert!(permits(3 * GIB, None, 0, 0));
        assert!(!permits(3 * GIB - 1, None, 0, 0));
        for line in ["N/A,4096", "400,0", "4500,4096", ""] {
            assert!(parse_gpu(line).is_none());
        }
    }
}
