//! Isolated WebView2 acceptance only. Never starts a study worker.
use super::{idle_snn, AppHandle, Duration, Emitter, BACKGROUND_REVIEW_INTERVAL};

pub(super) fn start(app: &AppHandle) -> bool {
    let sensor_run = std::env::var("CEQIA_SNN_PROBE").as_deref() == Ok("sensors");
    if (!sensor_run && std::env::var("CEQIA_SNN_PROBE").as_deref() != Ok("isolated"))
        || std::env::var_os("CEQIA_DATA_DIR").is_none()
        || !std::env::current_exe().is_ok_and(|exe| {
            Some(exe.into_os_string()) == std::env::var_os("CEQIA_NATIVE_TEST_EXE")
        })
    {
        return false;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if sensor_run {
            // Skip only the time before sampling starts. Never inject inputs or start a lesson.
            let start = std::time::Instant::now();
            let mut window = idle_snn::ReviewWindow::new(0, BACKGROUND_REVIEW_INTERVAL);
            for _ in 0..12 {
                tokio::time::sleep(idle_snn::SAMPLE_INTERVAL).await;
                let sample = idle_snn::sample();
                let ready = super::review_signal(
                    &app,
                    &mut window,
                    Duration::from_secs(510) + start.elapsed(),
                    0,
                    false,
                    || sample,
                );
                let _ = app.emit("snn-probe-status", [sample.is_some(), ready]);
                if ready {
                    break;
                }
            }
            return;
        }
        // Check Windows telemetry without publishing raw measurements. Replay
        // a separate, deterministic ten-minute window at an accelerated rate.
        let mut live = idle_snn::Gate::default();
        let mut window = idle_snn::ReviewWindow::new(0, BACKGROUND_REVIEW_INTERVAL);
        for index in 0..30 {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let sample = idle_snn::sample();
            let active = live.tick(sample, false);
            let _ = app.emit("snn-probe-status", [sample.is_some(), active]);
            super::review_signal(
                &app,
                &mut window,
                Duration::from_secs(30 * (index + 1)),
                0,
                false,
                || {
                    Some(idle_snn::Signals {
                        idle_seconds: 340 + index as u32 * 10,
                        available_mib: 8192,
                        plugged_in: true,
                    })
                },
            );
        }
    });
    true
}
