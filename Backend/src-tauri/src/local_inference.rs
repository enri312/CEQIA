//! Native lifecycle and shared arbitration for chat, vision and learning.
//! Explicit runtime controls and shared text, vision and ephemeral voice transport.
mod priority;
mod resources;
mod specialists;
pub(crate) mod usage;

// Session counters: HTTP generation attempts, excluding health and model probes.
static REQUESTS: [std::sync::atomic::AtomicUsize; 3] =
    [const { std::sync::atomic::AtomicUsize::new(0) }; 3];
pub(crate) fn model_requests() -> [usize; 3] {
    std::array::from_fn(|i| REQUESTS[i].load(Ordering::Relaxed))
}
fn count_request(index: usize) {
    REQUESTS[index].fetch_add(1, Ordering::Relaxed);
    usage::record(index);
}

use priority::{ForegroundIntent, RequestPriority};
use serde::Serialize;
use std::future::Future;
use std::net::{SocketAddr, TcpStream};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, TryLockError};
use std::time::{Duration, Instant};

const ADDRESS: &str = "127.0.0.1:18089";
const IDLE_SLEEP_SECONDS: &str = "5";
const STUDY_HTTP_TIMEOUT: Duration = Duration::from_secs(40);
const STUDY_REQUEST_TIMEOUT: Duration = Duration::from_secs(45);
const STUDY_TIMEOUT_ERROR: &str = "La comprobacion local de estudio excedio su plazo";
const STUDY_TRANSPORT_ERROR: &str = "El motor de estudio no respondió a la consulta";
const STUDY_TRUNCATED_ERROR: &str = "La comprobacion de estudio quedo incompleta";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StudyRequestFailure {
    Timeout,
    Transport,
    Incomplete,
    Other,
}

impl StudyRequestFailure {
    fn from_runtime_error(message: &str) -> Self {
        match message {
            STUDY_TIMEOUT_ERROR => Self::Timeout,
            STUDY_TRANSPORT_ERROR => Self::Transport,
            STUDY_TRUNCATED_ERROR => Self::Incomplete,
            _ => Self::Other,
        }
    }

    pub(crate) fn retryable(self) -> bool {
        matches!(self, Self::Timeout | Self::Transport)
    }

    pub(crate) fn user_message(self) -> &'static str {
        match self {
            Self::Timeout => "Gemma local superó el tiempo de espera. Se conservó el resultado anterior sin calificar el ejercicio",
            Self::Transport => "No se recibió respuesta de Gemma local. Se conservó el resultado anterior sin calificar el ejercicio",
            Self::Incomplete => "Gemma local devolvió una respuesta incompleta. Se conservó el resultado anterior sin calificar el ejercicio",
            Self::Other => "No se pudo completar la consulta de estudio al motor local; se conservó el resultado anterior sin calificar el ejercicio",
        }
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeSnapshot {
    pub(crate) running: bool,
    pub(crate) owned_pid: Option<u32>,
    pub(crate) text_only: bool,
}

#[derive(Default)]
pub(crate) struct LocalInferenceRuntime {
    child: Mutex<Option<Child>>,
    text_only: AtomicBool,
    permit: Mutex<Option<InferencePermit<'static>>>,
    cancel: AtomicBool,
    generation: AtomicU64,
    priority: RequestPriority,
    inference: Mutex<()>,
}

pub(crate) const GEMMA_MODEL: &str = "gemma-4-E2B-it-Q4_K_M";
pub(crate) fn installed() -> bool {
    [
        crate::runtime_paths::llama_server(),
        crate::runtime_paths::gemma_model(),
    ]
    .iter()
    .all(|p| p.as_ref().is_ok_and(|p| p.is_file()))
}
pub(crate) fn runtime() -> Arc<LocalInferenceRuntime> {
    static RUNTIME: OnceLock<Arc<LocalInferenceRuntime>> = OnceLock::new();
    RUNTIME
        .get_or_init(|| Arc::new(LocalInferenceRuntime::default()))
        .clone()
}

#[tauri::command]
pub(crate) async fn local_runtime_status() -> Result<RuntimeSnapshot, String> {
    tauri::async_runtime::spawn_blocking(|| runtime().snapshot())
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn start_local_runtime(text_only: Option<bool>) -> Result<RuntimeSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || match text_only {
        Some(mode) => runtime().start_profile(Some(mode)),
        None => runtime().start(),
    })
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn stop_local_runtime() -> Result<RuntimeSnapshot, String> {
    runtime().cancel_requests();
    tauri::async_runtime::spawn_blocking(|| {
        let r = runtime();
        r.stop()?;
        r.snapshot()
    })
    .await
    .map_err(|e| e.to_string())?
}

fn requires_projector(body: &serde_json::Value) -> bool {
    body["messages"].as_array().into_iter().flatten().any(|message| {
        message["content"].as_array().into_iter().flatten().any(|item| {
            matches!(item["type"].as_str(), Some("input_audio" | "image_url"))
        })
    })
}

pub(crate) async fn gemma_chat(body: serde_json::Value) -> Result<serde_json::Value, String> {
    let r = runtime();
    let foreground = r.priority.reserve_foreground();
    let generation = r.generation.load(Ordering::Acquire);
    tauri::async_runtime::spawn_blocking(move || {
        r.run_chat(generation, foreground, move || async move {
            let mut budget = resources::Budget::start().await?;
            let http = client()?;
            check_ollama(&http).await?;
            prepare_primary_request(&http, &mut budget).await?;
            budget.run(async move {
                if requires_projector(&body) {
                    runtime().require_multimodal()?;
                }
                count_request(0);
                let response = http
                    .post("http://127.0.0.1:18089/v1/chat/completions")
                    .timeout(Duration::from_secs(180))
                    .json(&body)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                let status = response.status();
                let value = response
                    .json::<serde_json::Value>()
                    .await
                    .map_err(|e| e.to_string())?;
                if !status.is_success() {
                    return Err(format!("Gemma rechazó la solicitud: HTTP {status}"));
                }
                if value
                    .pointer("/choices/0/finish_reason")
                    .and_then(|v| v.as_str())
                    == Some("length")
                {
                    return Err(
                        "Gemma alcanzó el límite de respuesta; no se guardó una respuesta incompleta"
                            .into(),
                    );
                }
                Ok(value)
            }).await
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Both specialists share Gemma's request lock and foreground reservation.
/// A stopped or replaced generation cannot publish a late review.
pub(crate) async fn review_identifier(input: String) -> Option<String> {
    review_identifier_chain(input).await?["decision"].as_str().map(str::to_owned)
}

async fn review_identifier_chain(input: String) -> Option<serde_json::Value> {
    let r = runtime();
    let foreground = r.priority.reserve_foreground();
    let generation = r.current_generation();
    let answer = tauri::async_runtime::spawn_blocking(move || {
        r.run_chat(generation, foreground, move || async move {
            Ok(serde_json::json!(specialists::review(&input).await))
        })
    }).await.ok()?.ok()?;
    (!answer.is_null()).then_some(answer)
}

/// Study never joins the foreground queue. It yields within the polling interval
/// when voice starts, a foreground request arrives, or the owner pauses study.
pub(crate) async fn gemma_background_chat(
    body: serde_json::Value,
    generation: u64,
    should_yield: impl Fn() -> bool + Send + Sync + 'static,
    on_consult: impl FnOnce() + Send + 'static,
) -> Result<Option<serde_json::Value>, StudyRequestFailure> {
    let r = runtime();
    tauri::async_runtime::spawn_blocking(move || {
        r.run_background_chat(generation, &should_yield, move || async move {
            let mut budget = resources::Budget::start().await?;
            let http = client()?;
            check_ollama(&http).await?;
            prepare_primary_request(&http, &mut budget).await?;
            budget.run(async move {
                on_consult();
                count_request(0);
                let response = http
                    .post("http://127.0.0.1:18089/v1/chat/completions")
                    .timeout(STUDY_HTTP_TIMEOUT)
                    .json(&body)
                    .send()
                    .await
                    .map_err(|error| {
                        if error.is_timeout() { STUDY_TIMEOUT_ERROR } else { STUDY_TRANSPORT_ERROR }
                    })?;
                if !response.status().is_success() {
                    return Err("El motor rechazo la comprobacion local de estudio".into());
                }
                let value: serde_json::Value = response
                    .json()
                    .await
                    .map_err(|error| {
                        if error.is_timeout() { STUDY_TIMEOUT_ERROR } else { STUDY_TRUNCATED_ERROR }
                    })?;
                if value
                    .pointer("/choices/0/finish_reason")
                    .and_then(|v| v.as_str())
                    == Some("length")
                {
                    return Err(STUDY_TRUNCATED_ERROR.into());
                }
                Ok(value)
            }).await
        })
    })
    .await
    .map_err(|_| StudyRequestFailure::Other)?
    .map_err(|error| StudyRequestFailure::from_runtime_error(&error))
}

async fn primary_sleeping(http: &reqwest::Client) -> Result<bool, String> {
    let props: serde_json::Value = http.get("http://127.0.0.1:18089/props").send().await
        .map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;
    props["is_sleeping"].as_bool().ok_or_else(|| "No se pudo verificar el estado de suspensión de Gemma".into())
}

async fn wait_for_primary_sleep() -> Result<(), String> {
    let http = client()?;
    let generation = runtime().current_generation();
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        if primary_sleeping(&http).await? {
            // The state can be advertised just before the model buffers are freed.
            tokio::time::sleep(Duration::from_millis(500)).await;
            trim_suspended_primary(generation);
            tokio::time::sleep(Duration::from_millis(200)).await;
            return runtime().check_generation(generation);
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Err("Gemma no liberó su sesión antes de la revisión".into())
}

fn trim_suspended_primary(generation: u64) {
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::{Foundation::HANDLE, System::Threading::SetProcessWorkingSetSize};
        let mut memory = sysinfo::System::new();
        memory.refresh_memory();
        if memory.available_memory() >= 7 * (1 << 30) {
            return;
        }
        let runtime = runtime();
        let Ok(mut guard) = runtime.child.lock() else { return };
        if !runtime.generation_is_current(generation) {
            return;
        }
        let Some(child) = guard.as_mut() else { return };
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        // This handle belongs to CEQIA's sleeping server. Request a
        // working-set trim without changing its limits or touching other
        // processes. Admission still uses real available memory afterward.
        unsafe {
            let _ = SetProcessWorkingSetSize(HANDLE(child.as_raw_handle()), usize::MAX, usize::MAX);
        }
    }
    #[cfg(not(windows))]
    let _ = generation;
}

fn primary_reservation(model: &std::path::Path, projector: Option<&std::path::Path>, layers: u32)
    -> Result<(u64, u32), String> {
    let model_bytes = std::fs::metadata(model).map_err(|e| e.to_string())?.len();
    let projector_bytes = projector.map(std::fs::metadata).transpose()
        .map_err(|e| e.to_string())?.map_or(0, |m| m.len());
    let extra_gpu = if layers == 0 { 0 } else {
        1450_u32.saturating_add(layers.saturating_sub(24).saturating_mul(65))
            .saturating_add(if projector.is_some() { 1300 } else { 0 })
    };
    // The measured 24-layer profile allocates about 1.3 GiB on the
    // device. Credit at most 1 GiB of weights moved out of host RAM.
    let gpu_weight_credit = (u64::from(layers.min(24)) * (1 << 30)) / 24;
    Ok((resources::model_reservation(model_bytes.saturating_add(projector_bytes))
        .saturating_sub(gpu_weight_credit), extra_gpu))
}

async fn prepare_primary_request(http: &reqwest::Client, budget: &mut resources::Budget) -> Result<(), String> {
    if primary_sleeping(http).await? {
        let model = crate::runtime_paths::gemma_model()?;
        let projector = if runtime().text_only.load(Ordering::Acquire) {
            None
        } else {
            Some(crate::runtime_paths::gemma_projector()?)
        };
        let layers = crate::runtime_paths::gpu_layers()?.parse::<u32>().map_err(|e| e.to_string())?;
        let (ram, gpu) = primary_reservation(&model, projector.as_deref(), layers)?;
        budget.check(ram, gpu)?;
    } else {
        budget.check(0, 0)?;
    }
    Ok(())
}

#[derive(Default)]
struct InferenceArbiter {
    busy: AtomicBool,
}
static ARBITER: InferenceArbiter = InferenceArbiter {
    busy: AtomicBool::new(false),
};

pub(crate) struct InferencePermit<'a> {
    arbiter: &'a InferenceArbiter,
}
impl InferenceArbiter {
    fn acquire(&self) -> Result<InferencePermit<'_>, String> {
        self.busy.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "El motor local está ocupado por otra operación o por Gemma. Esperá a que termine o cerrá su sesión".to_string())?;
        Ok(InferencePermit { arbiter: self })
    }
}
impl Drop for InferencePermit<'_> {
    fn drop(&mut self) {
        self.arbiter.busy.store(false, Ordering::Release);
    }
}

fn validate_resident_model(value: &serde_json::Value, requested: &str) -> Result<(), String> {
    if requested.trim().is_empty() {
        return Err("Modelo local vacío".into());
    }
    let models = value
        .get("models")
        .and_then(|v| v.as_array())
        .ok_or("Estado de Ollama inválido")?;
    if models
        .iter()
        .any(|m| m.get("name").and_then(|v| v.as_str()) != Some(requested))
    {
        return Err("Ollama ya tiene otro modelo cargado. No se cargará un segundo modelo ni se cerrará el ajeno automáticamente".into());
    }
    Ok(())
}

/// Hold through response-body consumption. Dropping on error/cancellation frees
/// the in-process slot; /api/ps additionally checks persistent Ollama residency.
pub(crate) async fn acquire_ollama(model: &str) -> Result<InferencePermit<'static>, String> {
    if port_occupied() {
        return Err("Gemma está iniciado, pero esta solicitud seleccionó Ollama. Elegí Gemma en Configuración y creá una nueva revisión del contexto".into());
    }
    let permit = ARBITER.acquire()?;
    if port_occupied() {
        return Err("Gemma comenzó a iniciarse mientras se preparaba Ollama. Reintentá después de elegir un solo motor".into());
    }
    let response = client()?
        .get("http://127.0.0.1:11434/api/ps")
        .send()
        .await
        .map_err(|_| "No se pudo verificar qué modelo tiene cargado Ollama")?;
    if !response.status().is_success() {
        return Err("Ollama no pudo informar los modelos residentes".into());
    }
    validate_resident_model(
        &response
            .json::<serde_json::Value>()
            .await
            .map_err(|e| e.to_string())?,
        model,
    )?;
    Ok(permit)
}

fn ollama_is_idle(value: &serde_json::Value) -> Result<(), String> {
    let models = value
        .get("models")
        .and_then(|v| v.as_array())
        .ok_or("Ollama no devolvió un estado válido; no se iniciará otro modelo")?;
    if models.is_empty() {
        Ok(())
    } else {
        Err("Ollama tiene un modelo cargado. Cerrá esa sesión antes de iniciar Gemma; no se descargará un modelo ajeno automáticamente".into())
    }
}

fn port_occupied() -> bool {
    let addr: SocketAddr = ADDRESS.parse().expect("fixed loopback address");
    TcpStream::connect_timeout(&addr, Duration::from_millis(500)).is_ok()
}

pub(crate) fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .build()
        .map_err(|e| e.to_string())
}

async fn check_ollama(client: &reqwest::Client) -> Result<(), String> {
    check_ollama_at(client, "http://127.0.0.1:11434/api/ps").await
}

fn connection_refused(error: &(dyn std::error::Error + 'static)) -> bool {
    let mut current = Some(error);
    while let Some(error) = current {
        if let Some(io) = error.downcast_ref::<std::io::Error>() {
            return io.kind() == std::io::ErrorKind::ConnectionRefused;
        }
        current = error.source();
    }
    false
}

async fn check_ollama_at(client: &reqwest::Client, endpoint: &str) -> Result<(), String> {
    let response = match client.get(endpoint).send().await {
        Ok(response) => response,
        // A refused loopback connection means no Ollama service is listening.
        // Timeouts, permissions, malformed replies and other unknown states
        // still block: installing Ollama is not a prerequisite for llama.cpp.
        Err(error) if connection_refused(&error) => return Ok(()),
        Err(_) => {
            return Err(
                "No se pudo verificar Ollama; inicio cancelado para evitar dos modelos".into(),
            )
        }
    };
    if !response.status().is_success() {
        return Err("No se pudo verificar el estado de Ollama".into());
    }
    let body = response
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    ollama_is_idle(&body)
}

fn stop_owned(child: &mut Option<Child>) -> Result<(), String> {
    if let Some(process) = child.as_mut() {
        match process.try_wait().map_err(|e| e.to_string())? {
            Some(_) => {}
            None => {
                process.kill().map_err(|e| e.to_string())?;
                process.wait().map_err(|e| e.to_string())?;
            }
        }
        *child = None;
    }
    Ok(())
}

impl LocalInferenceRuntime {
    pub(crate) fn current_generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    pub(crate) fn foreground_pending(&self) -> bool {
        self.priority.foreground_pending()
    }

    pub(crate) fn generation_is_current(&self, generation: u64) -> bool {
        self.check_generation(generation).is_ok()
    }

    pub(crate) fn preempt_background(&self) {
        self.priority.preempt_background();
    }

    fn cancel_requests(&self) {
        self.cancel.store(true, Ordering::Release);
        self.generation.fetch_add(1, Ordering::AcqRel);
    }

    fn check_generation(&self, generation: u64) -> Result<(), String> {
        if self.cancel.load(Ordering::Acquire)
            || self.generation.load(Ordering::Acquire) != generation
        {
            Err("La solicitud a Gemma fue cancelada al detener o reiniciar el motor".into())
        } else {
            Ok(())
        }
    }

    // Serialize requests separately from process ownership. Never hold `child`
    // during network I/O; stop/status must remain available while HTTP is pending.
    fn run_chat<F>(
        &self,
        generation: u64,
        _foreground: ForegroundIntent,
        request: impl FnOnce() -> F,
    ) -> Result<serde_json::Value, String>
    where
        F: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        let _inference = self.inference.lock().map_err(|_| "Inferencia bloqueada")?;
        self.check_generation(generation)?;
        {
            let mut guard = self
                .child
                .lock()
                .map_err(|_| "Control del motor bloqueado")?;
            self.check_generation(generation)?;
            let child = guard
                .as_mut()
                .ok_or("Iniciá Gemma desde Configuración antes de enviar")?;
            if child.try_wait().map_err(|e| e.to_string())?.is_some() {
                return Err("Gemma terminó; reinicialo desde Configuración".into());
            }
        }
        self.run_pending_request(generation, &|| false, None, request)?
            .ok_or_else(|| "La solicitud a Gemma fue interrumpida".into())
    }

    fn run_background_chat<F>(
        &self,
        generation: u64,
        should_yield: &dyn Fn() -> bool,
        request: impl FnOnce() -> F,
    ) -> Result<Option<serde_json::Value>, String>
    where
        F: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        self.check_generation(generation)?;
        if should_yield() || self.priority.foreground_pending() {
            return Ok(None);
        }
        let _inference = match self.inference.try_lock() {
            Ok(guard) => guard,
            Err(TryLockError::WouldBlock) => return Ok(None),
            Err(TryLockError::Poisoned(_)) => return Err("Inferencia bloqueada".into()),
        };
        let epoch = self.priority.background_epoch();
        if self.priority.should_yield(epoch) {
            return Ok(None);
        }
        {
            let mut guard = match self.child.try_lock() {
                Ok(guard) => guard,
                Err(TryLockError::WouldBlock) => return Ok(None),
                Err(TryLockError::Poisoned(_)) => return Err("Control del motor bloqueado".into()),
            };
            self.check_generation(generation)?;
            let child = guard.as_mut().ok_or("El motor local esta detenido")?;
            if child
                .try_wait()
                .map_err(|_| "No se pudo comprobar el motor local")?
                .is_some()
            {
                return Err("El motor local termino".into());
            }
        }
        let interrupted = || should_yield() || self.priority.should_yield(epoch);
        self.run_pending_request(
            generation,
            &interrupted,
            Some(STUDY_REQUEST_TIMEOUT),
            request,
        )
    }

    fn run_pending_request<F>(
        &self,
        generation: u64,
        should_yield: &dyn Fn() -> bool,
        timeout: Option<Duration>,
        request: impl FnOnce() -> F,
    ) -> Result<Option<serde_json::Value>, String>
    where
        F: Future<Output = Result<serde_json::Value, String>> + Send + 'static,
    {
        if should_yield() {
            return Ok(None);
        }
        let deadline = timeout.map(|duration| Instant::now() + duration);
        let (sender, receiver) = mpsc::sync_channel(1);
        let future = request();
        let task = tauri::async_runtime::spawn(async move {
            let _ = sender.send(future.await);
        });
        let result = loop {
            if let Err(error) = self.check_generation(generation) {
                break Err(error);
            }
            if should_yield() {
                break Ok(None);
            }
            if deadline.is_some_and(|deadline| Instant::now() >= deadline) {
                break Err(STUDY_TIMEOUT_ERROR.into());
            }
            match receiver.recv_timeout(Duration::from_millis(25)) {
                Ok(result) => {
                    break self.accept_response(generation, should_yield, result);
                }
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => {
                    break Err("La petición a Gemma terminó sin respuesta".into());
                }
            }
        };
        // Also wait for the aborted future to drop its connection before allowing
        // another request. A queued request carries its original generation.
        task.abort();
        let _ = tauri::async_runtime::block_on(task);
        result
    }

    fn accept_response(
        &self,
        generation: u64,
        should_yield: &dyn Fn() -> bool,
        result: Result<serde_json::Value, String>,
    ) -> Result<Option<serde_json::Value>, String> {
        // A pause or foreground request may arrive while recv_timeout waits.
        // A ready reply is not permission to bypass the current authority.
        self.check_generation(generation)?;
        if should_yield() {
            return Ok(None);
        }
        result.map(Some)
    }

    pub(crate) fn require_multimodal(&self) -> Result<(), String> {
        if self.text_only.load(Ordering::Acquire) {
            return Err("Gemma está en Solo texto. Para usar cámara, pantalla o micrófono, apagalo e iniciá Gemma con visión y audio en Configuración.".into());
        }
        Ok(())
    }

    pub(crate) fn snapshot(&self) -> Result<RuntimeSnapshot, String> {
        let mut child = self
            .child
            .lock()
            .map_err(|_| "Control de motor bloqueado")?;
        if let Some(process) = child.as_mut() {
            if process.try_wait().map_err(|e| e.to_string())?.is_some() {
                *child = None;
                self.text_only.store(false, Ordering::Release);
                self.permit
                    .lock()
                    .map_err(|_| "Control de uso bloqueado")?
                    .take();
            }
        }
        Ok(RuntimeSnapshot {
            running: child.is_some(),
            owned_pid: child.as_ref().map(Child::id),
            text_only: child.is_some() && self.text_only.load(Ordering::Acquire),
        })
    }

    /// Call only on a blocking worker. Serialized startup prevents two owned
    /// children; stop and status wait at most the bounded readiness handshake.
    pub(crate) fn start(&self) -> Result<RuntimeSnapshot, String> {
        self.start_profile(None)
    }

    fn start_profile(&self, text_only: Option<bool>) -> Result<RuntimeSnapshot, String> {
        let guard = self
            .child
            .lock()
            .map_err(|_| "Control de motor bloqueado")?;
        self.start_with_guard(guard, None, text_only)
    }

    /// Background startup cannot revive a generation explicitly stopped by the owner.
    pub(crate) fn start_for_study(
        &self,
        expected_generation: u64,
    ) -> Result<Option<RuntimeSnapshot>, String> {
        self.check_generation(expected_generation)?;
        if self.priority.foreground_pending() {
            return Ok(None);
        }
        let guard = match self.child.try_lock() {
            Ok(guard) => guard,
            Err(TryLockError::WouldBlock) => return Ok(None),
            Err(TryLockError::Poisoned(_)) => return Err("Control de motor bloqueado".into()),
        };
        self.start_with_guard(guard, Some(expected_generation), None)
            .map(Some)
    }

    fn start_with_guard(
        &self,
        mut guard: MutexGuard<'_, Option<Child>>,
        expected_generation: Option<u64>,
        requested_text_only: Option<bool>,
    ) -> Result<RuntimeSnapshot, String> {
        if let Some(generation) = expected_generation {
            self.check_generation(generation)?;
        } else {
            self.cancel.store(false, Ordering::Release);
        }
        if let Some(child) = guard.as_mut() {
            if child.try_wait().map_err(|e| e.to_string())?.is_none() {
                let text_only = self.text_only.load(Ordering::Acquire);
                if requested_text_only.is_some_and(|requested| requested != text_only) {
                    return Err("Apagá Gemma antes de cambiar el modo de inferencia en Configuración.".into());
                }
                return Ok(RuntimeSnapshot {
                    running: true,
                    owned_pid: Some(child.id()),
                    text_only,
                });
            }
            *guard = None;
            self.text_only.store(false, Ordering::Release);
            self.permit
                .lock()
                .map_err(|_| "Control de uso bloqueado")?
                .take();
        }
        let permit = ARBITER.acquire()?;
        let http = client()?;
        tauri::async_runtime::block_on(check_ollama(&http))?;
        if port_occupied() {
            return Err(
                "El puerto local pertenece a otro proceso; no se adoptará ni cerrará".into(),
            );
        }
        let engine = crate::runtime_paths::llama_server()?;
        let model = crate::runtime_paths::gemma_model()?;
        let text_only = requested_text_only.unwrap_or(false);
        let projector = if text_only { None } else { Some(crate::runtime_paths::gemma_projector()?) };
        let gpu_layers = crate::runtime_paths::gpu_layers()?;
        for file in [&engine, &model].into_iter().chain(projector.as_ref()) {
            if !file.is_file() {
                return Err(format!(
                    "Falta un archivo del motor evaluado: {}",
                    file.display()
                ));
            }
        }
        let layers = gpu_layers.parse::<u32>().map_err(|e| e.to_string())?;
        let (extra_ram, extra_gpu) = primary_reservation(&model, projector.as_deref(), layers)?;
        let mut budget = tauri::async_runtime::block_on(resources::Budget::start())?;
        budget.check(extra_ram, extra_gpu)?;
        let mut command = Command::new(engine);
        if let Some(projector) = projector {
            command.arg("--mmproj").arg(projector).args([
                if layers == 0 { "--no-mmproj-offload" } else { "--mmproj-offload" },
                "--image-min-tokens", "1120", "--image-max-tokens", "1120",
            ]);
        } else {
            command.arg("--no-mmproj")
                .env_remove("LLAMA_ARG_MMPROJ")
                .env_remove("LLAMA_ARG_MMPROJ_URL");
        }
        if layers == 0 {
            command.args(["--device", "none", "--no-kv-offload", "--no-op-offload"]);
        }
        command.arg("-m").arg(model).args([
                "--host",
                "127.0.0.1",
                "--port",
                "18089",
                "-c",
                "4096",
                "-np",
                "1",
                "-ngl",
                &gpu_layers,
                "--reasoning",
                "off",
                "--jinja",
                "-t",
                "8",
                "--cors-origins",
                "http://127.0.0.1:18089",
                "--no-cors-credentials",
                "--no-agent",
                "--no-webui",
                "--sleep-idle-seconds",
                IDLE_SLEEP_SECONDS,
                "--cache-ram",
                "128",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        *guard = Some(
            command
                .spawn()
                .map_err(|e| format!("No se pudo iniciar Gemma: {e}"))?,
        );
        self.generation.fetch_add(1, Ordering::AcqRel);
        let result = tauri::async_runtime::block_on(async {
            let deadline = Instant::now() + Duration::from_secs(60);
            while Instant::now() < deadline {
                budget.check(0, 0)?;
                if self.cancel.load(Ordering::Acquire) {
                    return Err("Inicio cancelado por el usuario".into());
                }
                if guard
                    .as_mut()
                    .expect("owned child")
                    .try_wait()
                    .map_err(|e| e.to_string())?
                    .is_some()
                {
                    return Err("El motor terminó antes de estar listo".into());
                }
                if let Ok(response) = http.get("http://127.0.0.1:18089/health").send().await {
                    if response.status().is_success() {
                        check_ollama(&http).await?;
                        budget.check(0, 0)?;
                        return Ok(RuntimeSnapshot {
                            running: true,
                            owned_pid: guard.as_ref().map(Child::id),
                            text_only,
                        });
                    }
                }
                std::thread::sleep(Duration::from_millis(150));
            }
            Err("Gemma no estuvo listo dentro del plazo de inicio".into())
        });
        if result.is_err() {
            stop_owned(&mut guard)?;
        } else {
            self.text_only.store(text_only, Ordering::Release);
            *self.permit.lock().map_err(|_| "Control de uso bloqueado")? = Some(permit);
        }
        result
    }

    pub(crate) fn stop(&self) -> Result<(), String> {
        self.cancel_requests();
        let mut guard = self
            .child
            .lock()
            .map_err(|_| "Control de motor bloqueado")?;
        stop_owned(&mut guard)?;
        self.text_only.store(false, Ordering::Release);
        self.permit
            .lock()
            .map_err(|_| "Control de uso bloqueado")?
            .take();
        Ok(())
    }
}

impl Drop for LocalInferenceRuntime {
    fn drop(&mut self) {
        let inner = self
            .child
            .get_mut()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let _ = stop_owned(inner);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // An owned copy of this test binary avoids models, shell subprocess trees,
    // fixed ports and canonical data in lifecycle/concurrency regressions.
    fn fixture_runtime() -> Arc<LocalInferenceRuntime> {
        let runtime = Arc::new(LocalInferenceRuntime::default());
        install_fixture_child(&runtime);
        runtime
    }

    fn install_fixture_child(runtime: &LocalInferenceRuntime) {
        let mut child = runtime.child.lock().unwrap();
        assert!(child.is_none());
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args([
                "--exact",
                "local_inference::tests::lifecycle_child_fixture",
                "--ignored",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        *child = Some(command.spawn().unwrap());
        runtime.generation.fetch_add(1, Ordering::AcqRel);
        runtime.cancel.store(false, Ordering::Release);
    }

    #[test]
    #[ignore = "owned child fixture; launched only by lifecycle regression tests"]
    fn lifecycle_child_fixture() {
        std::thread::sleep(Duration::from_secs(30));
    }

    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "owned parent fixture; launched by Unix shutdown regression"]
    fn termination_parent_fixture() {
        use std::io::Write;
        let runtime = fixture_runtime();
        let child_pid = runtime.snapshot().unwrap().owned_pid.unwrap();
        crate::linux_lifecycle::install_with(move || {
            runtime.stop().unwrap();
            std::process::exit(0);
        })
        .unwrap();
        println!("CEQIA_CHILD_PID={child_pid}");
        std::io::stdout().flush().unwrap();
        loop {
            std::thread::park();
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn unix_termination_stops_and_reaps_only_the_owned_engine() {
        use std::io::{BufRead, BufReader};
        for signal in ["-TERM", "-INT", "-HUP"] {
            let mut parent = Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "local_inference::tests::termination_parent_fixture",
                    "--ignored",
                    "--nocapture",
                ])
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .unwrap();
            let stdout = parent.stdout.take().unwrap();
            let (ready_tx, ready_rx) = mpsc::sync_channel(1);
            let reader = std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    let line = line.unwrap();
                    if let Some((_, pid)) = line.split_once("CEQIA_CHILD_PID=") {
                        ready_tx.send(pid.trim().parse::<u32>().unwrap()).unwrap();
                        break;
                    }
                }
            });
            let child_pid = match ready_rx.recv_timeout(Duration::from_secs(5)) {
                Ok(pid) => pid,
                Err(error) => {
                    let _ = parent.kill();
                    let _ = parent.wait();
                    panic!("shutdown fixture not ready: {error}");
                }
            };
            reader.join().unwrap();
            assert!(Command::new("kill")
                .args([signal, &parent.id().to_string()])
                .status()
                .unwrap()
                .success());
            let deadline = Instant::now() + Duration::from_secs(5);
            loop {
                if let Some(status) = parent.try_wait().unwrap() {
                    assert!(status.success(), "{signal}: {status}");
                    break;
                }
                if Instant::now() >= deadline {
                    let _ = parent.kill();
                    let _ = parent.wait();
                    panic!("shutdown did not finish for {signal}");
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            assert!(
                !std::path::Path::new(&format!("/proc/{child_pid}")).exists(),
                "owned child survived {signal}"
            );
        }
    }

    #[test]
    fn pending_http_does_not_block_status_or_owned_shutdown() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}/", listener.local_addr().unwrap());
        let (entered_tx, entered_rx) = mpsc::sync_channel(1);
        let (release_tx, release_rx) = mpsc::sync_channel(1);
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut buffer = [0; 2048];
            assert!(socket.read(&mut buffer).unwrap() > 0);
            entered_tx.send(()).unwrap();
            let _ = release_rx.recv_timeout(Duration::from_secs(3));
            let _ = socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        });
        let runtime = fixture_runtime();
        let generation = runtime.generation.load(Ordering::Acquire);
        let request_runtime = runtime.clone();
        let foreground = runtime.priority.reserve_foreground();
        let (answer_tx, answer_rx) = mpsc::sync_channel(1);
        let request = std::thread::spawn(move || {
            let answer = request_runtime.run_chat(generation, foreground, || async move {
                client()?
                    .get(endpoint)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .json()
                    .await
                    .map_err(|e| e.to_string())
            });
            answer_tx.send(answer).unwrap();
        });
        entered_rx.recv_timeout(Duration::from_secs(3)).unwrap();
        let controller = runtime.clone();
        let (stopped_tx, stopped_rx) = mpsc::sync_channel(1);
        let control = std::thread::spawn(move || {
            let before = controller.snapshot().unwrap();
            controller.stop().unwrap();
            stopped_tx
                .send((before, controller.snapshot().unwrap()))
                .unwrap();
        });
        let started = Instant::now();
        let (before, after) = stopped_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("status/stop must finish while HTTP is still pending");
        assert!(before.running);
        assert!(!after.running);
        let error = answer_rx
            .recv_timeout(Duration::from_secs(1))
            .unwrap()
            .unwrap_err();
        assert!(error.contains("cancelada"), "{error}");
        assert!(started.elapsed() < Duration::from_secs(2));
        release_tx.send(()).unwrap();
        control.join().unwrap();
        request.join().unwrap();
        server.join().unwrap();
    }

    #[test]
    fn queued_request_cannot_run_in_a_restarted_generation() {
        let runtime = fixture_runtime();
        let generation = runtime.generation.load(Ordering::Acquire);
        let occupied = runtime.inference.lock().unwrap();
        let caller = runtime.clone();
        let executed = Arc::new(AtomicBool::new(false));
        let flag = executed.clone();
        let foreground = runtime.priority.reserve_foreground();
        let queued = std::thread::spawn(move || {
            caller.run_chat(generation, foreground, || {
                flag.store(true, Ordering::Release);
                async { Ok(serde_json::json!({})) }
            })
        });
        runtime.stop().unwrap();
        install_fixture_child(&runtime);
        drop(occupied);
        assert!(queued.join().unwrap().unwrap_err().contains("cancelada"));
        assert!(!runtime.priority.foreground_pending());
        assert!(!executed.load(Ordering::Acquire));
        assert!(runtime.snapshot().unwrap().running);
        // The new generation can still serve a request after the stale one is rejected.
        assert_eq!(
            runtime
                .run_chat(
                    runtime.generation.load(Ordering::Acquire),
                    runtime.priority.reserve_foreground(),
                    || async { Ok(serde_json::json!({"ok":true})) },
                )
                .unwrap(),
            serde_json::json!({"ok":true})
        );
        runtime.stop().unwrap();
    }

    #[test]
    fn background_request_does_not_queue_behind_busy_inference_or_startup() {
        for startup_busy in [false, true] {
            let runtime = Arc::new(LocalInferenceRuntime::default());
            let inference_guard = (!startup_busy).then(|| runtime.inference.lock().unwrap());
            let child_guard = startup_busy.then(|| runtime.child.lock().unwrap());
            let caller = runtime.clone();
            let dispatched = Arc::new(AtomicBool::new(false));
            let flag = dispatched.clone();
            let (answer_tx, answer_rx) = mpsc::sync_channel(1);
            let worker = std::thread::spawn(move || {
                let answer = caller.run_background_chat(0, &|| false, || {
                    flag.store(true, Ordering::Release);
                    async { Ok(serde_json::json!({"unexpected": true})) }
                });
                answer_tx.send(answer).unwrap();
            });
            let answer = answer_rx.recv_timeout(Duration::from_secs(1));
            // Release before asserting, so a regression cannot strand the worker.
            drop(inference_guard);
            drop(child_guard);
            worker.join().unwrap();
            assert_eq!(answer.unwrap().unwrap(), None);
            assert!(!dispatched.load(Ordering::Acquire));
        }
    }

    #[test]
    fn background_voice_or_pause_gate_never_dispatches_a_request() {
        let runtime = LocalInferenceRuntime::default();
        let dispatched = AtomicBool::new(false);
        let result = runtime
            .run_background_chat(0, &|| true, || {
                dispatched.store(true, Ordering::Release);
                async { Ok(serde_json::json!({"unexpected": true})) }
            })
            .unwrap();
        assert_eq!(result, None);
        assert!(!dispatched.load(Ordering::Acquire));
    }

    #[test]
    fn foreground_request_preempts_study_and_drops_its_future_before_reusing_slot() {
        struct Dropped(Arc<AtomicBool>);
        impl Drop for Dropped {
            fn drop(&mut self) {
                self.0.store(true, Ordering::Release);
            }
        }
        let runtime = fixture_runtime();
        let generation = runtime.current_generation();
        let caller = runtime.clone();
        let dropped = Arc::new(AtomicBool::new(false));
        let study_drop = dropped.clone();
        let (entered_tx, entered_rx) = mpsc::sync_channel(1);
        let (background_tx, background_rx) = mpsc::sync_channel(1);
        let background = std::thread::spawn(move || {
            let answer = caller.run_background_chat(generation, &|| false, || async move {
                let _drop = Dropped(study_drop);
                entered_tx.send(()).unwrap();
                std::future::pending::<Result<serde_json::Value, String>>().await
            });
            background_tx.send(answer).unwrap();
        });
        entered_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        let caller = runtime.clone();
        let foreground_drop = dropped.clone();
        let foreground_intent = runtime.priority.reserve_foreground();
        let (foreground_tx, foreground_rx) = mpsc::sync_channel(1);
        let foreground = std::thread::spawn(move || {
            let answer = caller.run_chat(generation, foreground_intent, || async move {
                assert!(foreground_drop.load(Ordering::Acquire));
                Ok(serde_json::json!({"foreground": true}))
            });
            foreground_tx.send(answer).unwrap();
        });
        assert_eq!(
            foreground_rx
                .recv_timeout(Duration::from_secs(2))
                .unwrap()
                .unwrap(),
            serde_json::json!({"foreground": true})
        );
        assert_eq!(
            background_rx
                .recv_timeout(Duration::from_secs(1))
                .unwrap()
                .unwrap(),
            None
        );
        foreground.join().unwrap();
        background.join().unwrap();
        runtime.stop().unwrap();
    }

    #[test]
    fn pausing_an_inflight_background_request_releases_the_slot_without_stopping_model() {
        let runtime = fixture_runtime();
        let generation = runtime.current_generation();
        let paused = Arc::new(AtomicBool::new(false));
        let should_yield = paused.clone();
        let caller = runtime.clone();
        let (entered_tx, entered_rx) = mpsc::sync_channel(1);
        let (answer_tx, answer_rx) = mpsc::sync_channel(1);
        let worker = std::thread::spawn(move || {
            let answer = caller.run_background_chat(
                generation,
                &|| should_yield.load(Ordering::Acquire),
                || async move {
                    entered_tx.send(()).unwrap();
                    std::future::pending::<Result<serde_json::Value, String>>().await
                },
            );
            answer_tx.send(answer).unwrap();
        });
        entered_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        paused.store(true, Ordering::Release);
        assert_eq!(
            answer_rx
                .recv_timeout(Duration::from_secs(1))
                .unwrap()
                .unwrap(),
            None
        );
        worker.join().unwrap();
        assert!(runtime.inference.try_lock().is_ok());
        assert!(runtime.snapshot().unwrap().running);
        assert!(runtime.generation_is_current(generation));
        runtime.stop().unwrap();
    }

    #[test]
    fn stopping_runtime_cancels_study_and_background_cannot_revive_it() {
        let runtime = fixture_runtime();
        let generation = runtime.current_generation();
        let caller = runtime.clone();
        let (entered_tx, entered_rx) = mpsc::sync_channel(1);
        let (answer_tx, answer_rx) = mpsc::sync_channel(1);
        let worker = std::thread::spawn(move || {
            let answer = caller.run_background_chat(generation, &|| false, || async move {
                entered_tx.send(()).unwrap();
                std::future::pending::<Result<serde_json::Value, String>>().await
            });
            answer_tx.send(answer).unwrap();
        });
        entered_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        runtime.stop().unwrap();
        let error = answer_rx
            .recv_timeout(Duration::from_secs(1))
            .unwrap()
            .unwrap_err();
        assert!(error.contains("cancelada"), "{error}");
        worker.join().unwrap();
        assert!(runtime.start_for_study(generation).is_err());
        assert!(runtime
            .start_for_study(runtime.current_generation())
            .is_err());
        assert!(!runtime.snapshot().unwrap().running);
    }

    #[test]
    fn background_deadline_aborts_a_pending_request_instead_of_waiting_forever() {
        let runtime = LocalInferenceRuntime::default();
        let started = Instant::now();
        let answer =
            runtime.run_pending_request(0, &|| false, Some(Duration::from_millis(40)), || {
                std::future::pending::<Result<serde_json::Value, String>>()
            });
        assert!(answer.unwrap_err().contains("plazo"));
        assert!(started.elapsed() < Duration::from_secs(1));
    }

    #[test]
    fn foreground_reservation_prevents_study_from_jumping_ahead_of_queued_worker() {
        let runtime = fixture_runtime();
        let generation = runtime.current_generation();
        // Reserve exactly as gemma_chat does, before scheduling its worker. The
        // inference mutex is free and the background would capture the new epoch.
        let foreground = runtime.priority.reserve_foreground();
        let dispatched = AtomicBool::new(false);
        assert_eq!(
            runtime
                .run_background_chat(generation, &|| false, || {
                    dispatched.store(true, Ordering::Release);
                    async { Ok(serde_json::json!({"unexpected":true})) }
                })
                .unwrap(),
            None
        );
        assert!(!dispatched.load(Ordering::Acquire));
        assert_eq!(runtime.start_for_study(generation).unwrap(), None);

        let answer = runtime.run_chat(generation, foreground, || async {
            Err("fixture foreground failure".to_string())
        });
        assert!(answer.unwrap_err().contains("fixture foreground failure"));
        assert!(!runtime.priority.foreground_pending());
        assert_eq!(
            runtime
                .run_background_chat(generation, &|| false, || async {
                    Ok(serde_json::json!({"study":true}))
                })
                .unwrap(),
            Some(serde_json::json!({"study":true}))
        );
        runtime.stop().unwrap();
    }

    #[test]
    fn ready_response_rechecks_the_yield_gate_and_generation_before_acceptance() {
        let runtime = LocalInferenceRuntime::default();
        let revoked = AtomicBool::new(false);
        let ready = Ok(serde_json::json!({"answer":"A"}));
        // Model the authority change after a reply became ready, independently
        // of OS scheduling or the receiver's polling interval.
        revoked.store(true, Ordering::Release);
        assert_eq!(
            runtime
                .accept_response(0, &|| revoked.load(Ordering::Acquire), ready)
                .unwrap(),
            None
        );
        revoked.store(false, Ordering::Release);
        assert_eq!(
            runtime
                .accept_response(0, &|| false, Ok(serde_json::json!({"answer":"B"})))
                .unwrap(),
            Some(serde_json::json!({"answer":"B"}))
        );
        runtime.cancel_requests();
        assert!(runtime
            .accept_response(0, &|| true, Ok(serde_json::json!({"answer":"C"})))
            .unwrap_err()
            .contains("cancelada"));
    }

    #[test]
    fn completed_request_cannot_publish_after_its_yield_gate_is_revoked() {
        let runtime = LocalInferenceRuntime::default();
        let revoked = Arc::new(AtomicBool::new(false));
        let response_gate = revoked.clone();
        let answer = runtime
            .run_pending_request(
                0,
                &|| revoked.load(Ordering::Acquire),
                None,
                || async move {
                    response_gate.store(true, Ordering::Release);
                    Ok(serde_json::json!({"discarded":true}))
                },
            )
            .unwrap();
        assert_eq!(answer, None);
    }

    #[test]
    fn arbitration_releases_on_drop_and_rejects_overlap() {
        let arbiter = InferenceArbiter::default();
        let held = arbiter.acquire().unwrap();
        assert!(arbiter.acquire().is_err());
        drop(held);
        assert!(arbiter.acquire().is_ok());
    }
    #[test]
    fn simultaneous_callers_have_only_one_winner() {
        let arbiter = InferenceArbiter::default();
        let barrier = std::sync::Barrier::new(8);
        let winners = std::sync::atomic::AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    let permit = arbiter.acquire();
                    if permit.is_ok() {
                        winners.fetch_add(1, Ordering::SeqCst);
                    }
                    // The winning permit remains alive until all attempts finish.
                    barrier.wait();
                    drop(permit);
                });
            }
        });
        assert_eq!(winners.load(Ordering::SeqCst), 1);
        assert!(arbiter.acquire().is_ok());
    }
    #[test]
    fn failing_operation_releases_its_permit() {
        let arbiter = InferenceArbiter::default();
        let result: Result<(), String> = (|| {
            let _permit = arbiter.acquire()?;
            Err("operation failed".into())
        })();
        assert!(result.is_err());
        assert!(arbiter.acquire().is_ok());
    }
    #[test]
    fn only_requested_resident_model_is_allowed() {
        assert!(validate_resident_model(&serde_json::json!({"models":[]}), "qwen3.5:4b").is_ok());
        assert!(validate_resident_model(
            &serde_json::json!({"models":[{"name":"qwen3.5:4b"}]}),
            "qwen3.5:4b"
        )
        .is_ok());
        for value in [
            serde_json::json!({}),
            serde_json::json!({"models":[{}]}),
            serde_json::json!({"models":[{"name":"other"}]}),
        ] {
            assert!(validate_resident_model(&value, "qwen3.5:4b").is_err());
        }
    }
    #[test]
    fn refuses_unknown_or_busy_ollama() {
        assert!(ollama_is_idle(&serde_json::json!({"models":[]})).is_ok());
        for value in [
            serde_json::json!({}),
            serde_json::json!({"models":null}),
            serde_json::json!({"models":[{"name":"other"}]} ),
        ] {
            assert!(ollama_is_idle(&value).is_err());
        }
    }
    #[test]
    fn only_connection_refused_counts_as_an_absent_ollama_service() {
        use std::io::{Error, ErrorKind};
        assert!(connection_refused(&Error::from(
            ErrorKind::ConnectionRefused
        )));
        for kind in [
            ErrorKind::PermissionDenied,
            ErrorKind::TimedOut,
            ErrorKind::ConnectionReset,
            ErrorKind::NotFound,
        ] {
            assert!(!connection_refused(&Error::from(kind)));
        }
    }
    #[test]
    fn absent_ollama_does_not_require_installing_a_second_inference_engine() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}/api/ps", listener.local_addr().unwrap());
        drop(listener);
        assert!(
            tauri::async_runtime::block_on(check_ollama_at(&client().unwrap(), &endpoint)).is_ok()
        );
    }
    #[test]
    fn reachable_ollama_must_report_a_valid_empty_model_list() {
        use std::io::{Read, Write};
        for (status, body, accepted) in [
            ("200 OK", r#"{"models":[]}"#, true),
            ("200 OK", r#"{"models":[{"name":"other"}]}"#, false),
            ("200 OK", "{}", false),
            ("200 OK", "not JSON", false),
            ("503 Unavailable", r#"{"models":[]}"#, false),
        ] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let endpoint = format!("http://{}/api/ps", listener.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut buffer = [0; 2048];
                assert!(socket.read(&mut buffer).unwrap() > 0);
                write!(
                    socket,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            });
            let result =
                tauri::async_runtime::block_on(check_ollama_at(&client().unwrap(), &endpoint));
            server.join().unwrap();
            assert_eq!(result.is_ok(), accepted, "{status}: {body}");
        }
    }
    #[test]
    fn multimodal_parts_require_the_projector_but_text_does_not() {
        for kind in ["image_url", "input_audio"] {
            assert!(requires_projector(&serde_json::json!({
                "messages":[{"content":[{"type":"text"},{"type":kind}]}]
            })));
        }
        assert!(!requires_projector(&serde_json::json!({
            "messages":[{"content":"image_url es texto"}]
        })));
        let motor = LocalInferenceRuntime::default();
        assert!(motor.require_multimodal().is_ok());
        motor.text_only.store(true, Ordering::Release);
        assert!(motor.require_multimodal().unwrap_err().contains("Configuración"));
    }
    #[test]
    fn idle_stop_is_idempotent_and_has_no_process() {
        let runtime = LocalInferenceRuntime::default();
        runtime.stop().unwrap();
        runtime.stop().unwrap();
        assert_eq!(
            runtime.snapshot().unwrap(),
            RuntimeSnapshot {
                running: false,
                owned_pid: None,
                text_only: false,
            }
        );
    }
    #[test]
    #[ignore = "real installed Gemma/llama.cpp, Ollama idle; no canonical memory writes"]
    fn live_three_model_budget() {
        let initial = super::model_requests();
        let profile = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        super::usage::initialize(profile.clone());
        let runtime = super::runtime();
        struct Cleanup(Arc<LocalInferenceRuntime>);
        impl Drop for Cleanup {
            fn drop(&mut self) { let _ = self.0.stop(); }
        }
        let _cleanup = Cleanup(runtime.clone());
        let before = runtime.start_profile(Some(true)).expect("Gemma solo texto");
        assert!(before.running && before.text_only);
        tauri::async_runtime::block_on(async {
            let mut budget = resources::Budget::start().await.unwrap();
            assert!(budget.check(u64::MAX, 0).is_err(), "a load without sufficient RAM must be rejected");
            drop(budget);
            let query = "[F1] Proyecto Yvoty: El acta de recepción quedó bajo GIRASOL-39.\n[F2] Proyecto Yvoty: La orden de traslado quedó bajo PASTO-45.\n¿Cuál es el registro del acta de recepción del proyecto Yvoty?";
            let answer = gemma_chat(serde_json::json!({
                "model": GEMMA_MODEL, "stream":false,"temperature":0,"max_tokens":60,
                "messages":[{"role":"system","content":"Responde solo el código solicitado con su cita."},
                {"role":"user","content":query}]
            })).await.expect("Gemma responds before review");
            println!("Gemma {:?}", answer.pointer("/choices/0/message/content"));
            let reviewed = review_identifier_chain(query.into()).await.expect("review chain");
            println!("Review {reviewed}");
            for key in ["lfm", "qwen", "decision"] {
                assert_eq!(reviewed[key].as_str().map(|s| s.trim_end_matches('.')), Some("GIRASOL-39 [F1]"), "{key}");
            }
            let final_turn = gemma_chat(serde_json::json!({
                "model": GEMMA_MODEL, "stream":false,"temperature":0,"max_tokens":32,
                "messages":[{"role":"user","content":"Responde solamente LISTO."}]
            })).await.expect("Gemma remains available");
            assert!(final_turn.pointer("/choices/0/message/content").and_then(|v| v.as_str()).unwrap().contains("LISTO"));
        });
        let calls: [usize; 3] = std::array::from_fn(|i| super::model_requests()[i] - initial[i]);
        println!("Gemma, LFM3, Qwen: {calls:?}");
        assert_eq!(calls, [2, 1, 1]);
        assert_eq!(super::usage::totals(),Some([2,1,1]));
        println!("Usage profile {}",profile.display());
        assert_eq!(runtime.snapshot().unwrap(), before);
        runtime.stop().unwrap();
        assert!(!port_occupied());
    }

    #[test]
    #[ignore = "real installed Gemma/llama.cpp, Ollama idle; no canonical memory writes"]
    fn live_owned_start_inference_stop() {
        check_live_profile(Some(true));
        check_live_profile(None);
    }

    fn check_live_profile(text_only: Option<bool>) {
        let runtime = super::runtime();
        struct Cleanup(Arc<LocalInferenceRuntime>);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = self.0.stop();
            }
        }
        let _cleanup = Cleanup(runtime.clone());
        let first = runtime.start_profile(text_only).expect("real startup");
        assert!(first.running);
        assert_eq!(first.text_only, text_only.unwrap_or(false));
        assert!(tauri::async_runtime::block_on(acquire_ollama("qwen3.5:4b")).is_err());
        assert_eq!(
            runtime.start().unwrap(),
            first,
            "second start reuses only owned process"
        );
        let unrelated = LocalInferenceRuntime::default();
        assert!(
            unrelated.start().is_err(),
            "never adopt another manager's port"
        );
        unrelated.stop().unwrap();
        assert!(
            runtime.snapshot().unwrap().running,
            "unrelated stop must not kill owner"
        );
        let answer = tauri::async_runtime::block_on(gemma_chat(serde_json::json!({
            "model":GEMMA_MODEL,"stream":false,"temperature":0,"max_tokens":32,
            "messages":[{"role":"user","content":"Responde solamente LISTO."}]
        })))
        .unwrap();
        assert!(answer
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .unwrap()
            .contains("LISTO"));
        runtime.stop().expect("owned shutdown");
        assert!(tauri::async_runtime::block_on(gemma_chat(serde_json::json!({}))).is_err());
        assert!(!runtime.snapshot().unwrap().running);
        assert!(!port_occupied());
        // Exercise the shared slot without requiring Ollama to be installed.
        let ollama_permit = ARBITER.acquire().unwrap();
        assert!(
            runtime.start().is_err(),
            "Ollama request slot blocks Gemma startup"
        );
        drop(ollama_permit);
    }
}
