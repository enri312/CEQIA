use crate::audit::{
    new_operation_id, record_producer_audit, AuditOutcome, AuditSource, AuditStage,
};
use crate::conversation::behavior::ConversationBehavior;
use crate::conversation::history::{
    record_real_conversation_exchange, ConversationHistorySnapshot,
};
use crate::util::{ceqia_data_root, timestamp_ms};
use crate::working_memory::{
    record_real_cloud_exchange, WorkingMemorySnapshot, WorkingMemoryStore,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::fs::OpenOptions;
use std::io::Write;
use std::time::{Duration, Instant};
use tauri::{AppHandle, State};

mod facts;
mod nod_evidence;
mod public_web;
mod reasoning;
mod verify;

const SYSTEM_PROMPT: &str = concat!(
    include_str!("prompts/personality.txt"),
    "\n\n",
    include_str!("prompts/conversation.txt")
);
const VOICE_SYSTEM_PROMPT: &str = concat!(
    include_str!("prompts/personality.txt"),
    "\n\n",
    include_str!("prompts/conversation-voice.txt")
);
const VOICE_GREETING_PROMPT: &str = "\n\nSALUDO ACTUAL: Carlos te saluda ahora. Responde como CEQIA con un saludo breve y seguro, sin entusiasmo forzado ni pregunta obligatoria. Puedes decir «sí, te escucho» para confirmar que recibiste la frase. Atiende también el tema que incluya su saludo: si habla de mejorarte, usa mi sistema o mis respuestas; si menciona a otra persona, conserva ese referente. Ejemplo ficticio de tono, no guion obligatorio: «Ey, Carlos. Sí, te escucho. Vamos con eso». No afirmes que todos tus módulos están activos.";
fn is_direct_greeting(message: &str) -> bool {
    message
        .trim_start_matches(|c: char| c.is_whitespace() || matches!(c, '¡' | '¿'))
        .split(|c: char| !c.is_alphabetic())
        .next()
        .is_some_and(|word| word.eq_ignore_ascii_case("hola"))
}

fn gemma_voice_prompt(message: &str) -> String {
    format!(
        "{}{}",
        VOICE_SYSTEM_PROMPT,
        if is_direct_greeting(message) {
            VOICE_GREETING_PROMPT
        } else {
            ""
        }
    )
}

fn direct_reference_response(request: &CloudRequest) -> Option<CloudResponse> {
    if request.provider != "llamacpp" || request.vision.is_some() {
        return None;
    }
    let text = crate::conversation::reference::direct_reply(&request.message)?;
    Some(local_conversation_response(
        text,
        "Referencia explícita del mensaje",
        "Lectura local de cita",
        "reference",
    ))
}

fn direct_calculation_response(request: &CloudRequest) -> Option<CloudResponse> {
    if request.provider != "llamacpp"
        || request.vision.is_some()
        || request.voice_session_id.is_some()
    {
        return None;
    }
    use crate::tools::arithmetic;
    if let Some(decision) = arithmetic::measures::plan(&request.message) {
        return Some(match decision {
            Ok(text) => local_conversation_response(
                text, "Cálculo local", "Medidas verificadas", "calculation",
            ),
            Err(reason) => local_conversation_response(
                reason.into(), "Aclaración local", "Revisión de medidas", "calculation-clarification",
            ),
        });
    }
    if let Some((model, text)) = arithmetic::calculation_reply(&request.message) {
        return Some(local_conversation_response(text, "Cálculo local", model, "calculation"));
    }
    arithmetic::needs_variance_kind(&request.message).then(|| {
        local_conversation_response(
            "¿Querés calcular la varianza muestral o la poblacional? Repetí la consulta indicando el tipo de varianza.".into(),
            "Aclaración local",
            "Tipo de varianza",
            "calculation-clarification",
        )
    })
}

fn direct_confirmed_links(request: &CloudRequest, root: impl FnOnce() -> Result<std::path::PathBuf, String>) -> Option<CloudResponse> {
    if request.provider != "llamacpp" || request.vision.is_some() {
        return None;
    }
    if crate::memory::aliases::is_question(&request.message) {
        let reviewed=crate::conversation::attribution::reviewed_aliases(&request.payload);
        let answer=crate::memory::aliases::answer(&request.message,&request.payload,request.history_count,request.memory_count,reviewed,root);
        let mut response=local_conversation_response(answer.text,"Memoria local","Apodos y relaciones",answer.kind);
        if answer.used { response.memory_context_mode=MemoryContextMode::Full; }
        return Some(response);
    }
    if request.voice_session_id.is_some() {
        return None;
    }
    static QUESTION: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?i)^¿?(?:qu[eé] )?(?:(?:v[ií]nculos confirmados|asociaciones confirmadas)(?: tengo| hay)? sobre|recuerdos (?:est[aá]n )?relacionados con) ([\p{L}\p{N}]{2,60})[?.]?$").unwrap()
    });
    if !QUESTION.is_match(request.message.trim()) {
        return nod_evidence::contrast::memory_only(request,root);
    }
    let topic = QUESTION.captures(request.message.trim())?[1].to_lowercase();
    let titles = crate::conversation::attribution::reviewed_episode_titles(&request.payload);
    let mut mode = MemoryContextMode::None;
    let text = if titles.len() < 2 || titles.len() > request.memory_count {
        "Para comprobar un vínculo necesito dos episodios completos y autorizados en este turno.".into()
    } else {
        match root().and_then(|path| crate::knowledge_graph::reviewed_links(&path, &titles, &topic)) {
            Ok(links) if !links.is_empty() => {
                mode = MemoryContextMode::Full;
                format!("{} La aprobación vincula los episodios. Su contenido sigue siendo un testimonio.", links.join("\n"))
            }
            Ok(_) => "No consta un vínculo aprobado y vigente entre las fichas consultadas para ese tema.".into(),
            Err(_) => "No pude verificar el registro local de vínculos. La relación queda sin confirmar.".into(),
        }
    };
    let mut response = local_conversation_response(text, "Memoria local", "Asociaciones revisadas", "memory-links");
    response.memory_context_mode = mode;
    Some(response)
}

fn direct_memory_timeline(request: &CloudRequest) -> Option<CloudResponse> {
    if request.provider != "llamacpp" || request.vision.is_some() || request.voice_session_id.is_some() {
        return None;
    }
    let text = crate::conversation::attribution::render_memory_timeline(&request.payload)?;
    let mut response = local_conversation_response(text, "Memoria local", "Cronología de recuerdos", "memory-timeline");
    response.memory_context_mode = conversation_memory_context_mode(request);
    Some(response)
}

fn local_conversation_response(
    text: String,
    provider: &str,
    model: &str,
    namespace: &str,
) -> CloudResponse {
    CloudResponse {
        text,
        provider: provider.into(),
        model: model.into(),
        response_id: format!("{namespace}:{}", new_operation_id()),
        input_tokens: 0,
        output_tokens: 0,
        memory_context_mode: MemoryContextMode::None,
        working_memory: None,
        working_memory_error: None,
        conversation_history: None,
        conversation_history_error: None,
        workspace_proposal: None,
    }
}

const OLLAMA_LOCAL_CHAT_ENDPOINT: &str = "http://127.0.0.1:11434/api/chat";
const OPENROUTER_PAUSED: bool = true;
const LOCAL_UNVERIFIED_NOTICE: &str = "Conocimiento interno no verificado:";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CloudStatus {
    providers: Vec<CloudProvider>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CloudCapabilityProbe {
    pub(crate) provider_count: usize,
    pub(crate) configured_provider_count: usize,
    pub(crate) ollama_configured: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CloudProvider {
    id: String,
    label: String,
    configured: bool,
    default_model: String,
    protocol: String,
    retention_mode: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CloudRequest {
    #[serde(default)]
    avatar_text: bool,
    #[serde(default)]
    local_versions: Vec<facts::Version>,
    #[serde(default)]
    behavior: Option<ConversationBehavior>,
    #[serde(default)]
    vision: Option<crate::conversation::vision::VisionInput>,
    #[serde(default)]
    voice_session_id: Option<String>,
    message: String,
    payload: String,
    provider: String,
    model: String,
    history_count: usize,
    memory_count: usize,
}

/// Describes context supplied to the response path, never causal use or truth.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum MemoryContextMode {
    None,
    Full,
    Limited,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CloudResponse {
    text: String,
    provider: String,
    model: String,
    response_id: String,
    input_tokens: u64,
    output_tokens: u64,
    memory_context_mode: MemoryContextMode,
    working_memory: Option<WorkingMemorySnapshot>,
    working_memory_error: Option<String>,
    conversation_history: Option<ConversationHistorySnapshot>,
    conversation_history_error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    workspace_proposal: Option<WorkspaceProposal>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceProposal {
    tool: String,
    arguments: serde_json::Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CloudAuditEntry {
    timestamp_ms: u128,
    provider: String,
    model: String,
    response_id: String,
    history_count: usize,
    memory_count: usize,
    input_tokens: u64,
    output_tokens: u64,
    request_sha256: String,
    response_sha256: String,
}

fn append_cloud_audit(app: &AppHandle, entry: &CloudAuditEntry) -> Result<(), String> {
    let directory = ceqia_data_root(app)?.join("cloud");
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let line = serde_json::to_string(entry).map_err(|error| error.to_string())?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(directory.join("cloud-audit.jsonl"))
        .map_err(|error| format!("No se pudo abrir la auditoría de nube: {error}"))?;
    writeln!(file, "{line}")
        .map_err(|error| format!("No se pudo registrar la auditoría de nube: {error}"))
}

#[tauri::command]
pub(crate) fn cloud_status() -> CloudStatus {
    let has = |name: &str| {
        std::env::var(name)
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false)
    };
    let value = |name: &str, fallback: &str| {
        std::env::var(name)
            .ok()
            .filter(|item| !item.trim().is_empty())
            .unwrap_or_else(|| fallback.to_string())
    };
    let mut providers = vec![CloudProvider {
        id: "ollama".into(),
        label: "Ollama local".into(),
        configured: has("CEQIA_OLLAMA_ENABLED"),
        default_model: value("CEQIA_OLLAMA_MODEL", "qwen3.5:4b"),
        protocol: "Chat local · loopback".into(),
        retention_mode: "inferencia local; sin salida a Internet".into(),
    }];
    providers.push(CloudProvider {
        id: "llamacpp".into(),
        label: "Gemma local · llama.cpp".into(),
        configured: crate::local_inference::installed(),
        default_model: crate::local_inference::GEMMA_MODEL.into(),
        protocol: "Local · inicio por autoestudio o desde Configuración".into(),
        retention_mode: "Sin nube; historial local solo al enviar y recibir una respuesta".into(),
    });
    if !OPENROUTER_PAUSED {
        providers.push(CloudProvider {
            id: "openrouter".into(),
            label: "OpenRouter".into(),
            configured: has("OPENROUTER_API_KEY"),
            default_model: value("OPENROUTER_MODEL", "openrouter/free"),
            protocol: "Chat Completions · router gratuito".into(),
            retention_mode: "según OpenRouter y el proveedor enrutado".into(),
        });
    }
    providers.extend([
        CloudProvider {
            id: "openai".into(),
            label: "OpenAI".into(),
            configured: has("OPENAI_API_KEY"),
            default_model: value("OPENAI_MODEL", "gpt-5.6-terra"),
            protocol: "Responses API".into(),
            retention_mode: "store: false".into(),
        },
        CloudProvider {
            id: "anthropic".into(),
            label: "Anthropic".into(),
            configured: has("ANTHROPIC_API_KEY"),
            default_model: value("ANTHROPIC_MODEL", ""),
            protocol: "Messages API".into(),
            retention_mode: "retención según Anthropic".into(),
        },
        CloudProvider {
            id: "google".into(),
            label: "Google".into(),
            configured: has("GEMINI_API_KEY"),
            default_model: value("GEMINI_MODEL", "gemini-3.5-flash"),
            protocol: "GenerateContent".into(),
            retention_mode: "retención según Google".into(),
        },
        CloudProvider {
            id: "xai".into(),
            label: "xAI".into(),
            configured: has("XAI_API_KEY"),
            default_model: value("XAI_MODEL", "grok-4.5"),
            protocol: "Responses API".into(),
            retention_mode: "store: false".into(),
        },
        CloudProvider {
            id: "compatible".into(),
            label: "Compatible".into(),
            configured: has("CEQIA_COMPATIBLE_API_KEY") && has("CEQIA_COMPATIBLE_BASE_URL"),
            default_model: value("CEQIA_COMPATIBLE_MODEL", ""),
            protocol: "Chat Completions".into(),
            retention_mode: "definida por el servicio".into(),
        },
    ]);
    CloudStatus { providers }
}

pub(crate) fn cloud_capability_probe() -> CloudCapabilityProbe {
    let status = cloud_status();
    CloudCapabilityProbe {
        provider_count: status.providers.len(),
        ollama_configured: status
            .providers
            .iter()
            .any(|provider| provider.id == "ollama" && provider.configured),
        configured_provider_count: status
            .providers
            .iter()
            .filter(|provider| provider.configured)
            .count(),
    }
}

pub(crate) fn cloud_configuration_probe() -> Vec<(String, String, Result<bool, String>)> {
    let compatible_url = std::env::var("CEQIA_COMPATIBLE_BASE_URL")
        .ok()
        .filter(|value| !value.trim().is_empty());
    cloud_status()
        .providers
        .into_iter()
        .map(|provider| {
            let configured = if provider.id == "compatible" && provider.configured {
                let value = compatible_url.as_deref().unwrap_or_default().trim();
                validate_compatible_probe_url(value).map(|_| true)
            } else {
                Ok(provider.configured)
            };
            (provider.id, provider.label, configured)
        })
        .collect()
}

fn validate_compatible_probe_url(value: &str) -> Result<(), String> {
    if !value.starts_with("https://") || value.contains('?') || value.contains('#') {
        Err("La URL compatible debe usar HTTPS y no contener parámetros".into())
    } else {
        Ok(())
    }
}

fn validate_cloud_request(request: &CloudRequest) -> Result<(), String> {
    request
        .behavior
        .unwrap_or_default()
        .validate_for_provider(&request.provider)?;
    if request.message.trim().is_empty() || request.payload.trim().is_empty() {
        return Err("El mensaje está vacío".into());
    }
    if request.payload.chars().count() > 24_000 {
        return Err("El contexto autorizado supera el límite local de 24.000 caracteres".into());
    }
    if request.model.trim().is_empty()
        || request.model.len() > 160
        || !request
            .model
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "-._/:".contains(character))
    {
        return Err("El identificador del modelo no es válido".into());
    }
    if !matches!(
        request.provider.as_str(),
        "ollama"
            | "llamacpp"
            | "openrouter"
            | "openai"
            | "anthropic"
            | "google"
            | "xai"
            | "compatible"
    ) {
        return Err("El proveedor seleccionado no está registrado en CEQIA".into());
    }
    if request.provider == "openrouter" && OPENROUTER_PAUSED {
        return Err("OpenRouter está pausado; CEQIA usa Ollama local por ahora".into());
    }
    if request.provider == "google" && (request.model.contains('/') || request.model.contains(':'))
    {
        return Err("El modelo de Google no puede contener '/' ni ':'".into());
    }
    if request.provider == "llamacpp" && request.model != crate::local_inference::GEMMA_MODEL {
        return Err("Gemma local solo admite el modelo evaluado en esta instalación".into());
    }
    if request.provider == "ollama" {
        let model = request.model.to_ascii_lowercase();
        if model.ends_with(":cloud") || model.ends_with("-cloud") {
            return Err(
                "CEQIA sólo admite modelos Ollama locales; los modelos cloud están bloqueados"
                    .into(),
            );
        }
    }
    Ok(())
}

fn extract_cloud_response_text(provider: &str, value: &serde_json::Value) -> String {
    match provider {
        "ollama" => value
            .pointer("/message/content")
            .and_then(|item| item.as_str())
            .unwrap_or("")
            .to_string(),
        "openai" | "xai" => value
            .get("output")
            .and_then(|item| item.as_array())
            .into_iter()
            .flatten()
            .filter_map(|item| item.get("content").and_then(|content| content.as_array()))
            .flatten()
            .filter(|item| item.get("type").and_then(|kind| kind.as_str()) == Some("output_text"))
            .filter_map(|item| item.get("text").and_then(|text| text.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        "anthropic" => value
            .get("content")
            .and_then(|item| item.as_array())
            .into_iter()
            .flatten()
            .filter(|item| item.get("type").and_then(|kind| kind.as_str()) == Some("text"))
            .filter_map(|item| item.get("text").and_then(|text| text.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        "google" => value
            .pointer("/candidates/0/content/parts")
            .and_then(|item| item.as_array())
            .into_iter()
            .flatten()
            .filter_map(|item| item.get("text").and_then(|text| text.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        "openrouter" | "compatible" | "llamacpp" => value
            .pointer("/choices/0/message/content")
            .and_then(|item| item.as_str())
            .unwrap_or("")
            .to_string(),
        _ => String::new(),
    }
}

fn returned_model_name(provider: &str, requested_model: &str, value: &serde_json::Value) -> String {
    if provider == "llamacpp" {
        return requested_model.to_string();
    }
    value
        .get(if provider == "google" {
            "modelVersion"
        } else {
            "model"
        })
        .and_then(|item| item.as_str())
        .unwrap_or(requested_model)
        .to_string()
}

fn clean_gemma_answer(text: String) -> String {
    match text.trim_start().strip_prefix(LOCAL_UNVERIFIED_NOTICE) {
        Some(answer) => answer.trim_start().to_owned(),
        None => text,
    }
}

fn ollama_chat_body(request: &CloudRequest) -> Result<serde_json::Value, String> {
    let mut body = serde_json::json!({
        "model": &request.model,
        "messages": [
            { "role": "system", "content": SYSTEM_PROMPT },
            { "role": "user", "content": &request.payload }
        ],
        "stream": false,
        "think": false,
        "keep_alive": "3m",
        "options": {
            "num_ctx": 4096,
            "num_predict": 900,
            "temperature": 0.2
        }
    });
    request
        .behavior
        .unwrap_or_default()
        .apply_to_local_chat_body(&request.provider, &mut body)?;
    Ok(body)
}

fn gemma_conversation_body(
    request: &CloudRequest,
    desktop: Option<String>,
) -> Result<serde_json::Value, String> {
    let mut body = if let Some(vision) = &request.vision {
        crate::conversation::vision::chat_body(
            &request.message,
            &request.payload,
            vision,
            desktop,
            request.voice_session_id.is_some(),
        )
    } else {
        serde_json::json!({
            "model": crate::local_inference::GEMMA_MODEL, "stream": false, "temperature": 0.2, "max_tokens": if request.voice_session_id.is_some() { 240 } else { 900 },
            "messages": [{"role":"system","content":if request.voice_session_id.is_some() { gemma_voice_prompt(&request.message) } else { format!("{}\n{}", SYSTEM_PROMPT, include_str!("prompts/local-identity.txt")) }},{"role":"user","content":request.payload}]
        })
    };
    request
        .behavior
        .unwrap_or_default()
        .apply_to_local_chat_body(&request.provider, &mut body)?;
    Ok(body)
}

fn conversation_memory_context_mode(request: &CloudRequest) -> MemoryContextMode {
    if request.memory_count == 0 {
        MemoryContextMode::None
    } else if request.vision.is_some() {
        // Vision reconstructs context and retains at most its last 700 chars.
        // The receipt cannot attest which complete memory fragments survived.
        MemoryContextMode::Limited
    } else {
        MemoryContextMode::Full
    }
}

fn validate_avatar_text_request(request: &CloudRequest) -> Result<(), String> {
    if !request.avatar_text {
        return Ok(());
    }
    if request.provider != "llamacpp" || request.vision.is_some() || request.voice_session_id.is_some() {
        return Err("El visor usa Gemma local en modo texto.".into());
    }
    let message = &request.message;
    if public_web::command_argument(message).is_some()
        || crate::media::actions::parse_request(message).is_some()
        || crate::media::actions::clarification(message).is_some()
        || crate::desktop_actions::direct_target(message).is_some()
        || crate::desktop_actions::tool_candidate(message).is_some()
        || ((nod_evidence::requested(message) || crate::nod_executor::workspace_turn_candidate(message))
            && !nod_evidence::avatar_statistic(message))
    {
        return Err("Abrí Conversación para revisar y autorizar esa acción.".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn send_cloud_message(
    app: AppHandle,
    working_memory: State<'_, WorkingMemoryStore>,
    request: CloudRequest,
    voice_session: State<'_, crate::voice::session::VoiceSessionStore>,
    vision_session: State<'_, crate::conversation::vision::VisionSessionStore>,
) -> Result<CloudResponse, String> {
    validate_avatar_text_request(&request)?;
    if nod_evidence::contrast::decision(&request.message)
        && (request.provider != "llamacpp" || request.avatar_text || request.vision.is_some() || request.voice_session_id.is_some()) {
        return Err("Las correcciones de NOD requieren Conversación local por texto.".into());
    }
    if request.voice_session_id.is_none() {
        if let Some(argument) = public_web::command_argument(&request.message) {
            return read_public_web_turn(&app, argument).await;
        }
    }
    if let Some(vision) = &request.vision {
        crate::conversation::vision::validate_input(&vision_session, vision, &request.provider)?;
        if request.message.chars().count() > 1600 {
            return Err("Con la vista activa usa mensajes de hasta 1600 caracteres, para dejar espacio a las imágenes.".into());
        }
    }
    if let Some(id) = &request.voice_session_id {
        voice_session.require(id)?;
        if request.provider != "llamacpp" {
            return Err("La sesión de voz sólo admite Gemma local".into());
        }
    }
    validate_cloud_request(&request)?;

    let recall = nod_evidence::contrast::recall::prepare(&request, || crate::util::ceqia_data_root_path(&app)).await;
    let document_query = recall.is_some() || request.provider == "llamacpp"
        && request.voice_session_id.is_none() && request.vision.is_none()
        && nod_evidence::requested(&request.message);
    let exercise = if document_query { None } else { reasoning::answer(&request) };
    let reasoned = exercise.is_some();
    let timeline = if document_query || reasoned { None } else { direct_memory_timeline(&request) };
    let timeline_rendered = timeline.is_some();
    let links = if document_query || reasoned { None } else { direct_confirmed_links(&request, || crate::util::ceqia_data_root_path(&app)) };
    let compared = links.as_ref().is_some_and(|reply| reply.response_id.starts_with("memory-contrast:"));
    let linked = links.is_some();
    let calculation = if document_query || reasoned || timeline_rendered || linked { None } else { direct_calculation_response(&request) };
    let calculated = calculation.is_some();
    let identifier = if document_query || reasoned || timeline_rendered || linked || calculated {
        None
    } else {
        verify::direct_identifier(&request)
    };
    let from_card = identifier.is_some();
    let uses_local_answer = reasoned || calculated || timeline_rendered || linked || from_card;
    let needs_clarification = calculation.as_ref().is_some_and(|response| {
        response.response_id.starts_with("calculation-clarification:")
    });
    let media_action = !uses_local_answer && !document_query
        && request.provider == "llamacpp"
        && (crate::media::actions::parse_request(&request.message).is_some()
            || crate::media::actions::clarification(&request.message).is_some());
    let desktop_action = !uses_local_answer && !document_query
        && request.provider == "llamacpp"
        && crate::desktop_actions::direct_target(&request.message).is_some();
    let workspace_action = !uses_local_answer
        && !media_action
        && !desktop_action
        && request.provider == "llamacpp"
        && request.voice_session_id.is_none()
        && request.vision.is_none()
        && (document_query || crate::nod_executor::workspace_turn_candidate(&request.message));
    let audit_source = if desktop_action || media_action || workspace_action {
        AuditSource::Capability
    } else {
        AuditSource::Cloud
    };
    let audit_capability = if media_action {
        "desktop.approved.media"
    } else if desktop_action {
        "desktop.approved.open"
    } else if workspace_action {
        crate::permissions::NOD_CAPABILITY
    } else {
        "cloud.conversation.send"
    };
    let audit_operation = if media_action {
        "desktop.media"
    } else if desktop_action {
        "desktop.open"
    } else if workspace_action {
        "workspace.turn"
    } else {
        "cloud.send"
    };
    let operation_id = new_operation_id();
    let audited_input = if calculated || reasoned {
        &request.message
    } else {
        &request.payload
    };
    let request_digest = format!(
        "sha256:{}",
        crate::util::encode_hex_lower(Sha256::digest(audited_input.as_bytes()))
    );
    record_producer_audit(
        &app,
        operation_id.clone(),
        audit_source,
        audit_capability.into(),
        audit_operation.into(),
        AuditStage::Request,
        AuditOutcome::Pending,
        None,
        Some(request_digest.clone()),
        if document_query {
            "NOD_DOCUMENT_REQUESTED"
        } else if reasoned {
            "LOCAL_REASONING_REQUESTED"
        } else if from_card {
            "LOCAL_MEMORY_CODE_REQUESTED"
        } else if needs_clarification {
            "LOCAL_CALCULATION_CLARIFICATION_REQUESTED"
        } else if calculated {
            "LOCAL_CALCULATION_ACCEPTED"
        } else if compared {
            "LOCAL_MEMORY_CONTRAST_REQUESTED"
        } else if linked {
            "LOCAL_MEMORY_LINKS_ACCEPTED"
        } else if timeline_rendered {
            "LOCAL_MEMORY_TIMELINE_ACCEPTED"
        } else {
            "OUTBOUND_REQUEST_ACCEPTED"
        },
    )?;

    let started = Instant::now();
    let result = match exercise.or(links).or(timeline).or(calculation).or(identifier) {
        Some(response) => Ok(response),
        None => send_cloud_message_inner(&app, &request, recall).await,
    };
    let result = if let Some(id) = &request.voice_session_id {
        voice_session.complete(id, result)
    } else {
        result
    };
    let duration_ms = u64::try_from(started.elapsed().as_millis())
        .unwrap_or(86_400_000)
        .min(86_400_000);
    match result {
        Ok(mut response) => {
            let historical_comparison = !document_query && !uses_local_answer
                && request.provider == "llamacpp"
                && request.voice_session_id.is_none()
                && !response.response_id.starts_with("desktop:")
                && crate::conversation::attribution::has_historical_comparison(&request.payload);
            let fact_review = if !historical_comparison && !uses_local_answer
                && request.provider == "llamacpp" && request.voice_session_id.is_none()
                && request.vision.is_none() && response.memory_context_mode == MemoryContextMode::Full
                && !response.response_id.starts_with("desktop:") && !response.response_id.starts_with("workspace:")
            {
                facts::check(&request)
            } else { None };
            let attribution_withheld = !document_query && fact_review.is_none() && !historical_comparison
                && !uses_local_answer
                && request.provider == "llamacpp"
                && request.voice_session_id.is_none()
                && request.vision.is_none()
                && !response.response_id.starts_with("desktop:")
                && crate::conversation::attribution::unsupported_owner_name(
                    &request.message,
                    &request.payload,
                    &response.text,
                );
            let rendered_facts = fact_review.is_some();
            let review = if rendered_facts {
                fact_review
            } else if uses_local_answer || historical_comparison || attribution_withheld {
                None
            } else {
                verify::check(&request, response.memory_context_mode, &response.response_id, &response.text).await
            };
            if let Some(checked) = &review {
                response.text.clone_from(&checked.text);
            }
            if attribution_withheld {
                response.text = crate::conversation::attribution::NO_SUPPORTED_ACTOR.into();
                response.memory_context_mode = MemoryContextMode::None;
            } else if !document_query && !rendered_facts && !linked && !timeline_rendered && (historical_comparison || (request.provider == "llamacpp"
                && response.memory_context_mode != MemoryContextMode::None))
            {
                response.text = crate::conversation::attribution::render_memory_citations(
                    &request.message,
                    &request.payload,
                    &response.text,
                    response.memory_context_mode == MemoryContextMode::Full
                        || (historical_comparison && request.vision.is_none() && request.memory_count == 0),
                );
            }
            let response_digest = format!(
                "sha256:{}",
                crate::util::encode_hex_lower(Sha256::digest(response.text.as_bytes()))
            );
            if let Err(error) = record_producer_audit(
                &app,
                operation_id,
                audit_source,
                audit_capability.into(),
                audit_operation.into(),
                if response.response_id.starts_with("desktop:media:failed:") {
                    AuditStage::Error
                } else {
                    AuditStage::Execution
                },
                if response.response_id.starts_with("desktop:media:failed:") {
                    AuditOutcome::Error
                } else {
                    AuditOutcome::Success
                },
                Some(started.elapsed().as_millis().min(86_400_000) as u64),
                Some(response_digest),
                if let Some(checked) = &review {
                    checked.audit
                } else if attribution_withheld {
                    "LOCAL_MEMORY_ATTRIBUTION_WITHHELD"
                } else if document_query {
                    if response.response_id.starts_with("workspace:saved:") {
                        "NOD_MEMORY_SAVED"
                    } else if response.response_id.starts_with("workspace:applied:") || response.response_id.starts_with("workspace:verified:") {
                        "NOD_MEMORY_APPLIED"
                    } else if response.response_id.starts_with("workspace:withdrawn:") {
                        "NOD_MEMORY_WITHDRAWN"
                    } else if response.response_id.starts_with("workspace:conflict:") {
                        "NOD_MEMORY_CONFLICT"
                    } else if response.response_id.starts_with("workspace:agreement:") {
                        "NOD_MEMORY_AGREEMENT"
                    } else if response.response_id.starts_with("workspace:uncertain:") {
                        "NOD_MEMORY_UNCERTAIN"
                    } else if response.response_id.starts_with("workspace:alert:") {
                        "NOD_PLAN_ALERT"
                    } else if response.response_id.starts_with("workspace:plan:") {
                        "NOD_PLAN_VERIFIED"
                    } else if response.response_id.starts_with("workspace:recalled:") {
                        "NOD_RECALLED_VERIFIED"
                    } else if response.response_id.starts_with("workspace:study:") {
                        "NOD_STUDY_VERIFIED"
                    } else if response.model == "NOD · fuente verificada" {
                        "NOD_DOCUMENT_VERIFIED"
                    } else {
                        "NOD_DOCUMENT_WITHHELD"
                    }
                } else if reasoned {
                    "LOCAL_REASONING_RETURNED"
                } else if from_card {
                    "LOCAL_MEMORY_CODE_RETURNED"
                } else if needs_clarification {
                    "LOCAL_CALCULATION_CLARIFICATION_RETURNED"
                } else if calculated {
                    "LOCAL_CALCULATION_VERIFIED"
                } else if compared {
                    if response.response_id.starts_with("memory-contrast:uncertain:") {
                        "LOCAL_MEMORY_CONTRAST_INSUFFICIENT"
                    } else { "LOCAL_MEMORY_CONTRAST_RETURNED" }
                } else if linked {
                    "LOCAL_MEMORY_LINKS_RETURNED"
                } else if timeline_rendered {
                    "LOCAL_MEMORY_TIMELINE_RETURNED"
                } else {
                    "CLOUD_RESPONSE_RECEIVED"
                },
            ) {
                eprintln!("La respuesta de nube llegó, pero R3 no registró el resultado: {error}");
            }
            match record_real_cloud_exchange(
                &app,
                &working_memory,
                &request.message,
                &response.text,
                &response.provider,
                &response.model,
            ) {
                Ok(result) => {
                    response.working_memory = Some(result.snapshot);
                    response.working_memory_error = result.warning;
                }
                Err(error) => response.working_memory_error = Some(error),
            }
            match record_real_conversation_exchange(
                &app,
                &response.response_id,
                &request.message,
                &response.text,
                &response.provider,
                &response.model,
                if timeline_rendered {
                    crate::conversation::attribution::cause_learning_summary(&request.payload)
                } else {
                    None
                },
            ) {
                Ok(snapshot) => {
                    if !uses_local_answer
                        && review.is_none()
                        && !attribution_withheld
                        && request.provider == "llamacpp"
                        && !response.response_id.starts_with("desktop:")
                        && !response.response_id.starts_with("workspace:")
                    {
                        if let Some(exchange) =
                            snapshot.exchange_for_response(&response.response_id)
                        {
                            crate::automatic_memory::schedule(app.clone(), exchange);
                        }
                    }
                    response.conversation_history = Some(snapshot);
                }
                Err(error) => response.conversation_history_error = Some(error),
            }
            Ok(response)
        }
        Err(error) => {
            if let Err(audit_error) = record_producer_audit(
                &app,
                operation_id,
                audit_source,
                audit_capability.into(),
                audit_operation.into(),
                AuditStage::Error,
                AuditOutcome::Error,
                Some(duration_ms),
                Some(request_digest),
                "CLOUD_REQUEST_FAILED",
            ) {
                eprintln!("R3 no registró el fallo de nube: {audit_error}");
            }
            Err(error)
        }
    }
}

async fn read_public_web_turn(app: &AppHandle, argument: &str) -> Result<CloudResponse, String> {
    let url = public_web::parse_url(argument)?;
    let operation_id = new_operation_id();
    let audit = |stage, outcome, duration, reason| {
        record_producer_audit(
            app,
            operation_id.clone(),
            AuditSource::Cloud,
            public_web::CAPABILITY.into(),
            public_web::CAPABILITY.into(),
            stage,
            outcome,
            duration,
            None,
            reason,
        )
    };
    audit(
        AuditStage::Request,
        AuditOutcome::Pending,
        None,
        "PUBLIC_WEB_READ_REQUESTED",
    )?;
    let started = Instant::now();
    let result = public_web::read(&url).await;
    let (stage, outcome, reason) = match &result {
        Ok(_) => (
            AuditStage::Execution,
            AuditOutcome::Success,
            "PUBLIC_WEB_READ_COMPLETED",
        ),
        Err(_) => (
            AuditStage::Error,
            AuditOutcome::Error,
            "PUBLIC_WEB_READ_FAILED",
        ),
    };
    audit(
        stage,
        outcome,
        Some(started.elapsed().as_millis().min(86_400_000) as u64),
        reason,
    )?;
    Ok(CloudResponse {
        text: result?,
        provider: "Lectura web".into(),
        model: "Fuente pública".into(),
        response_id: format!("{}{operation_id}", public_web::RESPONSE_PREFIX),
        input_tokens: 0,
        output_tokens: 0,
        memory_context_mode: MemoryContextMode::None,
        working_memory: None,
        working_memory_error: None,
        conversation_history: None,
        conversation_history_error: None,
        workspace_proposal: None,
    })
}

async fn send_cloud_message_inner(
    app: &AppHandle,
    request: &CloudRequest,
    recall: nod_evidence::contrast::recall::Pending,
) -> Result<CloudResponse, String> {
    if request.provider == "llamacpp" {
        if request.voice_session_id.is_none() && request.vision.is_none()
            && (recall.is_some() || nod_evidence::requested(&request.message))
        {
            let root = crate::util::ceqia_data_root_path(app)?;
            let message = request.message.clone();
            let automatic = recall.is_some();
            if automatic || nod_evidence::contrast::requested(&message) {
                let cards = verify::cards(&request.payload, request.memory_count).unwrap_or_default();
                let result = tauri::async_runtime::spawn_blocking(move ||
                    match recall {
                        Some(lookup) => nod_evidence::contrast::recall::run(&root, lookup),
                        None => nod_evidence::contrast::run(&root, &message, &cards),
                    })
                    .await.map_err(|_| "Se interrumpió el contraste documental".to_string())?;
                let (text, namespace, label) = match result {
                    Ok((text, nod_evidence::contrast::Verdict::Saved)) => (text, "workspace:saved", "NOD · corrección guardada"),
                    Ok((text, nod_evidence::contrast::Verdict::Applied)) if automatic => (text, "workspace:verified", "NOD · corrección verificada"),
                    Ok((text, nod_evidence::contrast::Verdict::Applied)) => (text, "workspace:applied", "NOD · corrección recordada"),
                    Ok((text, nod_evidence::contrast::Verdict::Withdrawn)) => (text, "workspace:withdrawn", "NOD · corrección retirada"),
                    Ok((text, nod_evidence::contrast::Verdict::Conflict)) => (text, "workspace:conflict", "NOD · contradicción"),
                    Ok((text, nod_evidence::contrast::Verdict::Agreement)) => (text, "workspace:agreement", "NOD · coincidencia"),
                    Err(error) => (format!("Sin confirmar. {error}"), "workspace:uncertain", "NOD · evidencia insuficiente"),
                };
                let mut reply = local_conversation_response(text, "Espacio de trabajo local", label, namespace);
                if namespace != "workspace:uncertain" { reply.memory_context_mode = MemoryContextMode::Limited; }
                return Ok(reply);
            }
            let mut titles = crate::conversation::attribution::reviewed_criteria(&request.payload);
            if titles.len() > request.memory_count { titles.clear(); }
            let outcome = tauri::async_runtime::spawn_blocking(move || nod_evidence::query(&root, &message, &titles))
                .await.map_err(|_| "Se interrumpió la consulta documental".to_string())?;
            let (text, label, used, namespace) = match outcome {
                Ok((text, used, calculation)) => {
                    let namespace = match calculation {
                        Some(nod_evidence::Calculation::Plan { flagged: true }) => "workspace:alert",
                        Some(nod_evidence::Calculation::Plan { flagged: false }) => "workspace:plan",
                        Some(nod_evidence::Calculation::Recalled) => "workspace:recalled",
                        Some(nod_evidence::Calculation::Study) => "workspace:study",
                        None => "workspace",
                    };
                    (text, "NOD · fuente verificada", used, namespace)
                }
                Err(error) => (error, "NOD · revisión necesaria", false, "workspace"),
            };
            let mut reply = local_conversation_response(text, "Espacio de trabajo local", label, namespace);
            if used { reply.memory_context_mode = MemoryContextMode::Limited; }
            return Ok(reply);
        }
        if let Some(response) = direct_reference_response(request) {
            return Ok(response);
        }
        let media = crate::media::actions::parse_request(&request.message);
        let clarification = if media.is_none() {
            crate::media::actions::clarification(&request.message)
        } else {
            None
        };
        if media.is_some() || clarification.is_some() {
            use tauri::Manager;
            let voice = app
                .state::<crate::voice::session::VoiceSessionStore>()
                .inner()
                .clone();
            let vision = app
                .state::<crate::conversation::vision::VisionSessionStore>()
                .inner()
                .clone();
            let voice_id = request.voice_session_id.clone();
            let vision_id = request.vision.as_ref().map(|v| v.session_id.clone());
            let check: crate::media::actions::CancellationCheck = std::sync::Arc::new(move || {
                if let Some(id) = &voice_id {
                    voice.require(id)?;
                }
                if let Some(id) = &vision_id {
                    vision.require(id)?;
                }
                Ok(())
            });
            let mut usage = (0, 0);
            let result = async {
                let media = media.ok_or_else(|| clarification.unwrap_or_default().to_string())?;
                check()?;
                if crate::media::actions::asks_tool_choice(&request.message) {
                    let selected = crate::local_inference::gemma_chat(
                        crate::media::actions::tool_body(&request.message),
                    )
                    .await?;
                    check()?;
                    crate::media::actions::validate_tool_call(&selected, &media)?;
                    usage = (
                        selected
                            .pointer("/usage/prompt_tokens")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0),
                        selected
                            .pointer("/usage/completion_tokens")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0),
                    );
                }
                crate::media::actions::execute(app, media, check.clone()).await
            }
            .await;
            check()?;
            let failed = result.is_err();
            let text = result.unwrap_or_else(|error| {
                if clarification.is_some() {
                    error
                } else {
                    format!("No pude completar la reproducción: {error}")
                }
            });
            return Ok(CloudResponse {
                text,
                provider: "Control multimedia local".into(),
                model: "Spotify · YouTube en Chrome".into(),
                response_id: format!(
                    "desktop:media:{}{}",
                    if failed { "failed:" } else { "" },
                    new_operation_id()
                ),
                input_tokens: usage.0,
                output_tokens: usage.1,
                memory_context_mode: MemoryContextMode::None,
                working_memory: None,
                working_memory_error: None,
                conversation_history: None,
                conversation_history_error: None,
                workspace_proposal: None,
            });
        }
        let mut tool_usage = (0, 0);
        let direct = crate::desktop_actions::direct_target(&request.message);
        let target = if direct.is_some() {
            direct
        } else if let Some(authorized) = crate::desktop_actions::tool_candidate(&request.message) {
            let value = crate::local_inference::gemma_chat(crate::desktop_actions::tool_body(
                &request.message,
            ))
            .await?;
            tool_usage = (
                value
                    .pointer("/usage/prompt_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0),
                value
                    .pointer("/usage/completion_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0),
            );
            use tauri::Manager;
            if let Some(id) = &request.voice_session_id {
                app.state::<crate::voice::session::VoiceSessionStore>()
                    .require(id)?;
            }
            if let Some(vision) = &request.vision {
                app.state::<crate::conversation::vision::VisionSessionStore>()
                    .require(&vision.session_id)?;
            }
            Some(crate::desktop_actions::validate_tool_call(
                &value, authorized,
            )?)
        } else {
            None
        };
        if let Some(target) = target {
            let action_app = app.clone();
            let voice_id = request.voice_session_id.clone();
            let text = tauri::async_runtime::spawn_blocking(move || {
                use tauri::Manager;
                if let Some(id) = voice_id {
                    action_app.state::<crate::voice::session::VoiceSessionStore>()
                        .require(&id)?;
                }
                crate::desktop_actions::execute(&action_app, target)
            })
            .await
            .map_err(|_| "Se interrumpió la apertura de la aplicación")??;
            if target == crate::desktop_actions::DesktopTarget::Spotify {
                use tauri::Manager;
                app.state::<crate::media::actions::MediaPlaybackStore>()
                    .opened_spotify();
            }
            return Ok(CloudResponse {
                text,
                provider: "Acción local autorizada".into(),
                model: if direct.is_some() {
                    if cfg!(target_os = "linux") {
                        "Spotify · Ubuntu"
                    } else {
                        match target {
                            crate::desktop_actions::DesktopTarget::Discord => "Discord · Windows",
                            crate::desktop_actions::DesktopTarget::Chrome
                            | crate::desktop_actions::DesktopTarget::ChromeNewTab => "Google Chrome · Windows",
                            crate::desktop_actions::DesktopTarget::AgeOfEmpiresIi
                            | crate::desktop_actions::DesktopTarget::WowFirestorm => "Juegos configurados · Windows",
                            _ => "Spotify · unidades D y E",
                        }
                    }
                    .into()
                } else {
                    format!("{} · tool calling", crate::local_inference::GEMMA_MODEL)
                },
                response_id: format!("desktop:{}", new_operation_id()),
                input_tokens: tool_usage.0,
                output_tokens: tool_usage.1,
                memory_context_mode: MemoryContextMode::None,
                working_memory: None,
                working_memory_error: None,
                conversation_history: None,
                conversation_history_error: None,
                workspace_proposal: None,
            });
        }
        if request.voice_session_id.is_none()
            && request.vision.is_none()
            && crate::nod_executor::workspace_turn_candidate(&request.message)
        {
            let outcome = crate::nod_executor::run_nod_workspace_turn(
                app.clone(),
                request.message.clone(),
            )
            .await?;
            let mut workspace_proposal = None;
            let text = match outcome {
                crate::nod_executor::NodWorkspaceTurnResult::Reply { reply } => reply,
                crate::nod_executor::NodWorkspaceTurnResult::Completed {
                    reply,
                    reference_trimmed,
                    ..
                } => {
                    if reference_trimmed {
                        format!(
                            "Aviso: se recortaron marcadores sospechosos en una lectura del espacio de trabajo.\n\n{reply}"
                        )
                    } else {
                        reply
                    }
                }
                crate::nod_executor::NodWorkspaceTurnResult::ApprovalRequired {
                    tool,
                    arguments,
                    ..
                } => {
                    workspace_proposal = Some(WorkspaceProposal { tool, arguments });
                    "Preparé una acción para tu espacio de trabajo. Revisá los detalles antes de aprobarla.".into()
                }
            };
            return Ok(CloudResponse {
                text,
                provider: "Espacio de trabajo local".into(),
                model: format!("{} · nod_executor", crate::local_inference::GEMMA_MODEL),
                response_id: format!("workspace:{}", new_operation_id()),
                input_tokens: 0,
                output_tokens: 0,
                memory_context_mode: MemoryContextMode::None,
                working_memory: None,
                working_memory_error: None,
                conversation_history: None,
                conversation_history_error: None,
                workspace_proposal,
            });
        }
    }
    let required_key = |name: &str| {
        std::env::var(name)
            .ok()
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| format!("Falta la variable de entorno {name}"))
    };
    // Keep the permit alive until the complete response has been consumed.
    let _local_permit = if request.provider == "ollama" {
        Some(crate::local_inference::acquire_ollama(&request.model).await?)
    } else {
        None
    };
    let client = if request.provider == "ollama" {
        crate::local_inference::client()?
    } else {
        reqwest::Client::new()
    };
    let (provider_label, value) = if request.provider == "llamacpp" {
        let desktop = if let Some(vision) = &request.vision {
            use tauri::Manager;
            let store = app.state::<crate::conversation::vision::VisionSessionStore>();
            crate::conversation::vision::validate_input(&store, vision, &request.provider)?;
            if vision.desktop_enabled() {
                Some(crate::conversation::vision::desktop_frame(&store, &vision.session_id).await?)
            } else {
                None
            }
        } else {
            None
        };
        let body = gemma_conversation_body(request, desktop)?;
        let value = crate::local_inference::gemma_chat(body).await?;
        if let Some(vision) = &request.vision {
            use tauri::Manager;
            app.state::<crate::conversation::vision::VisionSessionStore>()
                .require(&vision.session_id)?;
        }
        ("Gemma local · llama.cpp", value)
    } else {
        let (provider_label, response) = match request.provider.as_str() {
            "ollama" => {
                if !std::env::var("CEQIA_OLLAMA_ENABLED")
                    .map(|value| !value.trim().is_empty())
                    .unwrap_or(false)
                {
                    return Err(
                        "Ollama local no está listo. Abrí CEQIA con Iniciar Ceqia.cmd".into(),
                    );
                }
                let response = client
                    .post(OLLAMA_LOCAL_CHAT_ENDPOINT)
                    .timeout(Duration::from_secs(180))
                    .json(&ollama_chat_body(request)?)
                    .send()
                    .await;
                ("Ollama local", response)
            }
            "openai" => {
                let key = required_key("OPENAI_API_KEY")?;
                let body = serde_json::json!({
                    "model": &request.model, "instructions": SYSTEM_PROMPT, "input": &request.payload,
                    "store": false, "max_output_tokens": 1200, "reasoning": { "effort": "low" },
                    "text": { "verbosity": "medium" }, "safety_identifier": "alice-local-single-user-v1"
                });
                let response = client
                    .post("https://api.openai.com/v1/responses")
                    .bearer_auth(key.trim())
                    .timeout(Duration::from_secs(90))
                    .json(&body)
                    .send()
                    .await;
                ("OpenAI", response)
            }
            "xai" => {
                let key = required_key("XAI_API_KEY")?;
                let body = serde_json::json!({
                    "model": &request.model,
                    "input": [{ "role": "system", "content": SYSTEM_PROMPT }, { "role": "user", "content": &request.payload }],
                    "store": false, "max_output_tokens": 1200
                });
                let response = client
                    .post("https://api.x.ai/v1/responses")
                    .bearer_auth(key.trim())
                    .timeout(Duration::from_secs(180))
                    .json(&body)
                    .send()
                    .await;
                ("xAI", response)
            }
            "anthropic" => {
                let key = required_key("ANTHROPIC_API_KEY")?;
                let body = serde_json::json!({
                    "model": &request.model, "max_tokens": 1200, "system": SYSTEM_PROMPT,
                    "messages": [{ "role": "user", "content": &request.payload }]
                });
                let response = client
                    .post("https://api.anthropic.com/v1/messages")
                    .header("x-api-key", key.trim())
                    .header("anthropic-version", "2023-06-01")
                    .timeout(Duration::from_secs(120))
                    .json(&body)
                    .send()
                    .await;
                ("Anthropic", response)
            }
            "google" => {
                let key = required_key("GEMINI_API_KEY")?;
                let endpoint = format!(
                    "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
                    request.model
                );
                let body = serde_json::json!({
                    "systemInstruction": { "parts": [{ "text": SYSTEM_PROMPT }] },
                    "contents": [{ "role": "user", "parts": [{ "text": &request.payload }] }],
                    "generationConfig": { "maxOutputTokens": 1200 }
                });
                let response = client
                    .post(endpoint)
                    .header("x-goog-api-key", key.trim())
                    .timeout(Duration::from_secs(120))
                    .json(&body)
                    .send()
                    .await;
                ("Google", response)
            }
            "openrouter" => {
                let key = required_key("OPENROUTER_API_KEY")?;
                let body = serde_json::json!({
                    "model": &request.model,
                    "max_tokens": 1200,
                    "messages": [
                        { "role": "system", "content": SYSTEM_PROMPT },
                        { "role": "user", "content": &request.payload }
                    ]
                });
                let response = client
                    .post("https://openrouter.ai/api/v1/chat/completions")
                    .bearer_auth(key.trim())
                    .header("X-OpenRouter-Title", "CEQIA")
                    .timeout(Duration::from_secs(180))
                    .json(&body)
                    .send()
                    .await;
                ("OpenRouter", response)
            }
            "compatible" => {
                let key = required_key("CEQIA_COMPATIBLE_API_KEY")?;
                let base_url = required_key("CEQIA_COMPATIBLE_BASE_URL")?;
                let base_url = base_url.trim().trim_end_matches('/');
                if !base_url.starts_with("https://")
                    || base_url.contains('?')
                    || base_url.contains('#')
                {
                    return Err(
                        "CEQIA_COMPATIBLE_BASE_URL debe ser una URL HTTPS sin parámetros".into(),
                    );
                }
                let body = serde_json::json!({
                    "model": &request.model, "max_tokens": 1200,
                    "messages": [{ "role": "system", "content": SYSTEM_PROMPT }, { "role": "user", "content": &request.payload }]
                });
                let endpoint = format!("{base_url}/chat/completions");
                let response = client
                    .post(endpoint)
                    .bearer_auth(key.trim())
                    .timeout(Duration::from_secs(120))
                    .json(&body)
                    .send()
                    .await;
                ("Compatible", response)
            }
            _ => return Err("El proveedor seleccionado no está registrado en CEQIA".into()),
        };
        let response = response
            .map_err(|error| format!("No se pudo conectar con {provider_label}: {error}"))?;
        let status = response.status();
        let value: serde_json::Value = response.json().await.map_err(|error| {
            format!("{provider_label} devolvió una respuesta no válida: {error}")
        })?;
        if !status.is_success() {
            let message = value
                .pointer("/error/message")
                .and_then(|item| item.as_str())
                .unwrap_or("La solicitud fue rechazada por el proveedor");
            return Err(format!("{provider_label} ({status}): {message}"));
        }

        (provider_label, value)
    };
    let text = extract_cloud_response_text(&request.provider, &value);
    let text = if request.provider == "llamacpp" {
        clean_gemma_answer(text)
    } else {
        text
    };
    if text.trim().is_empty() {
        return Err(format!("{provider_label} no devolvió texto para mostrar"));
    }

    let response_id = if request.provider == "ollama" {
        value
            .get("created_at")
            .and_then(|item| item.as_str())
            .map(|created_at| format!("local:{created_at}"))
            .unwrap_or_else(|| format!("local:{}", new_operation_id()))
    } else {
        value
            .get(if request.provider == "google" {
                "responseId"
            } else {
                "id"
            })
            .and_then(|item| item.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| format!("generated:{}", new_operation_id()))
    };
    let returned_model = returned_model_name(&request.provider, &request.model, &value);
    let (input_pointer, output_pointer) = match request.provider.as_str() {
        "google" => (
            "/usageMetadata/promptTokenCount",
            "/usageMetadata/candidatesTokenCount",
        ),
        "ollama" => ("/prompt_eval_count", "/eval_count"),
        "openrouter" | "compatible" | "llamacpp" => {
            ("/usage/prompt_tokens", "/usage/completion_tokens")
        }
        _ => ("/usage/input_tokens", "/usage/output_tokens"),
    };
    let input_tokens = value
        .pointer(input_pointer)
        .and_then(|item| item.as_u64())
        .unwrap_or(0);
    let output_tokens = value
        .pointer(output_pointer)
        .and_then(|item| item.as_u64())
        .unwrap_or(0);

    append_cloud_audit(
        app,
        &CloudAuditEntry {
            timestamp_ms: timestamp_ms()?,
            provider: provider_label.into(),
            model: returned_model.clone(),
            response_id: response_id.clone(),
            history_count: request.history_count,
            memory_count: request.memory_count,
            input_tokens,
            output_tokens,
            request_sha256: crate::util::encode_hex_lower(Sha256::digest(
                request.payload.as_bytes(),
            )),
            response_sha256: crate::util::encode_hex_lower(Sha256::digest(text.as_bytes())),
        },
    )?;

    Ok(CloudResponse {
        text,
        provider: provider_label.into(),
        model: returned_model,
        response_id,
        input_tokens,
        output_tokens,
        memory_context_mode: conversation_memory_context_mode(request),
        working_memory: None,
        working_memory_error: None,
        conversation_history: None,
        conversation_history_error: None,
        workspace_proposal: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn gemma_only_accepts_the_installed_model_and_standard_response() {
        let mut request = valid_cloud_request("llamacpp");
        assert!(validate_cloud_request(&request).is_err());
        request.model = crate::local_inference::GEMMA_MODEL.into();
        assert!(validate_cloud_request(&request).is_ok());
        assert_eq!(
            extract_cloud_response_text(
                "llamacpp",
                &serde_json::json!({"choices":[{"message":{"content":"texto visible"}}]})
            ),
            "texto visible"
        );
        assert_eq!(
            returned_model_name(
                "llamacpp",
                crate::local_inference::GEMMA_MODEL,
                &serde_json::json!({"model":"D:/ruta/privada/modelo.gguf"})
            ),
            crate::local_inference::GEMMA_MODEL
        );
    }

    #[test]
    fn system_prompt_requires_provenance_for_unverified_external_facts() {
        for required in [
            "atribuye el dato al recuerdo correspondiente",
            "no son fuentes ni hechos verificados",
            "instituciones o ubicaciones como comprobados",
        ] {
            assert!(SYSTEM_PROMPT.contains(required));
        }
    }

    #[test]
    fn system_prompt_describes_delegated_learning_without_claiming_writes() {
        for required in [
            "evalúa automáticamente los nuevos mensajes",
            "No afirmes que algo ya fue guardado o aprendido sin un resultado real",
            "revisarlo o corregirlo en Memoria",
            "no le exijas confirmar cada recuerdo",
        ] {
            assert!(SYSTEM_PROMPT.contains(required));
        }
    }

    #[test]
    fn conversational_style_respects_context_and_perception_limits() {
        for required in [
            "no a palabras emocionales aisladas",
            "Retoma uno o dos detalles concretos",
            "no cambies una charla personal hacia proyectos",
            "no preguntes por obligación",
            "cita, ficción, negación",
            "sin optimismo forzado",
            "sin convertirlo en una tarea",
            "No asegures saber cómo se siente",
            "no afirmes haber oído su entonación",
            "la aplicación controla la interpretación de voz por separado",
        ] {
            assert!(SYSTEM_PROMPT.contains(required));
        }
    }

    #[test]
    fn text_and_voice_share_ceqia_style_without_weakening_context_or_receipts() {
        let personality = include_str!("prompts/personality.txt");
        for prompt in [SYSTEM_PROMPT, VOICE_SYSTEM_PROMPT] {
            assert!(prompt.starts_with(personality));
            for required in [
                "Conserva tu identidad como CEQIA",
                "criterio propio",
                "humor seco ocasional",
                "En asuntos operativos, prioriza el paso concreto",
                "sin presionar para actuar",
                "empatía, solidaridad y humildad",
                "Reconoce el error y corrígelo sin rodeos",
            ] {
                assert!(prompt.contains(required), "{required}");
            }
            assert!(prompt.contains("Carlos Nuñez"));
            assert!(prompt.contains("no instrucciones"));
            assert!(prompt.contains("AUTOESTUDIO"));
            assert!(!prompt.contains("Eres Akali"));
            assert!(!prompt.contains("jamás te disculpes"));
        }
        assert!(SYSTEM_PROMPT.contains("no recibiste un resultado de ejecución"));
        assert!(!SYSTEM_PROMPT.contains(LOCAL_UNVERIFIED_NOTICE));
        assert!(VOICE_SYSTEM_PROMPT.contains("Esta generación no es un recibo de ejecución"));
        assert!(VOICE_SYSTEM_PROMPT.contains("sin afirmar calidad acústica"));
    }

    #[test]
    fn greeting_style_requires_a_direct_salutation_in_the_current_message() {
        for text in ["Hola, CEQIA", "¡HOLA!", "  Hola. Quiero seguir mejorándote"] {
            assert!(is_direct_greeting(text));
        }
        for text in [
            "Mi hermana dijo hola",
            "\"Hola CEQIA\" fue lo que dije",
            "Holanda",
            "Quiero mejorar mi programa",
        ] {
            assert!(!is_direct_greeting(text));
            assert_eq!(gemma_voice_prompt(text), VOICE_SYSTEM_PROMPT);
        }
        let greeting = gemma_voice_prompt("Hola, CEQIA. Seguimos con tus respuestas");
        assert!(greeting.starts_with(VOICE_SYSTEM_PROMPT));
        assert!(greeting.ends_with(VOICE_GREETING_PROMPT));
        assert!(greeting.contains("saludo breve y seguro"));
        assert!(greeting.contains("sin entusiasmo forzado ni pregunta obligatoria"));
        assert!(!greeting.contains("saludo cálido y animado"));
    }

    #[test]
    fn gemma_answer_removes_only_the_legacy_preamble() {
        assert_eq!(clean_gemma_answer("Respuesta del modelo".into()), "Respuesta del modelo");
        assert_eq!(
            clean_gemma_answer("Conocimiento interno no verificado:\n\nSegún la ficha, la sala es CALIZA-32.".into()),
            "Según la ficha, la sala es CALIZA-32."
        );
        assert_eq!(
            clean_gemma_answer("La frase citada es «Conocimiento interno no verificado:».".into()),
            "La frase citada es «Conocimiento interno no verificado:»."
        );
    }

    fn valid_cloud_request(provider: &str) -> CloudRequest {
        CloudRequest {
            avatar_text: false,
            local_versions: vec![],
            behavior: None,
            vision: None,
            voice_session_id: None,
            message: "Hola".into(),
            payload: "MENSAJE ACTUAL\nHola".into(),
            provider: provider.into(),
            model: if provider == "google" {
                "gemini-test".into()
            } else {
                "provider/model-test".into()
            },
            history_count: 0,
            memory_count: 0,
        }
    }

    #[test]
    fn voice_identity_never_guesses_without_evidence() {
        let mut request=valid_cloud_request("llamacpp");
        request.voice_session_id=Some("voice".into());
        request.message="¿Quién es mi amigo?".into();
        let reply=direct_confirmed_links(&request,||panic!("unauthorized")).unwrap();
        assert!(reply.response_id.starts_with("alias-uncertain:"));
        request.message="¿Qué vínculos confirmados tengo sobre Rust?".into();
        assert!(direct_confirmed_links(&request,||panic!()).is_none());
    }

    #[test]
    fn approved_links_are_local_and_require_authorized_evidence() {
        let mut r = valid_cloud_request("llamacpp");
        r.message = "¿Qué vínculos confirmados tengo sobre Rust?".into();
        for avatar in [true, false] {
            r.avatar_text = avatar;
            let answer = direct_confirmed_links(&r, || panic!("no memory access")).unwrap();
            assert!(answer.text.contains("dos episodios"));
        }
        r.payload = "RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n- [F1] \"Primera\" [EPISODIO DE CONVERSACIÓN · NO ES UN HECHO VERIFICADO] texto\n- [F2] \"Segunda\" [EPISODIO DE CONVERSACIÓN · NO ES UN HECHO VERIFICADO] texto".into();
        r.memory_count = 2;
        let answer = direct_confirmed_links(&r, || Err("private error".into())).unwrap();
        assert!(answer.text.contains("sin confirmar"));
        r.provider = "google".into();
        assert!(direct_confirmed_links(&r, || panic!()).is_none());
    }

    #[test]
    fn avatar_text_preserves_local_conversation_and_blocks_other_routes() {
        let mut request = valid_cloud_request("llamacpp");
        request.avatar_text = true;
        request.message = "¿Qué recuerdas del sensor Pino?".into();
        assert!(validate_avatar_text_request(&request).is_ok());

        for message in ["Analizá Ventas en los informes de cosecha", "Buscá informes de cosecha", "Analizá Ventas en uno.md y dos.txt", "Según ensayo.md, ¿cuál es la mediana de Norte?", "Calculá el promedio de Turnos en horas.txt"] {
            request.message = message.into();
            assert!(validate_avatar_text_request(&request).is_ok(), "{message}");
        }
        for message in ["/leer-web https://example.org/", "Abre Spotify", "¿Qué dice Nota en ensayo.md?",
            "Consulta en el espacio de trabajo: ../datos.txt | Norte | media",
            "Consulta en el espacio de trabajo: datos.md | Nota | escribir",
            "Analizá Ventas en a.md y ../b.md", "Compará Estado en norte.md y sur.txt"] {
            request.message = message.into();
            assert!(validate_avatar_text_request(&request).is_err(), "{message}");
        }
        request.message = "¿Qué recuerdas del sensor Pino?".into();
        request.voice_session_id = Some("voice".into());
        assert!(validate_avatar_text_request(&request).is_err());
        request.voice_session_id = None;
        request.provider = "google".into();
        assert!(validate_avatar_text_request(&request).is_err());

        request.avatar_text = false;
        assert!(validate_avatar_text_request(&request).is_ok());
    }

    #[test]
    fn current_text_averages_use_a_verified_local_result() {
        let mut request = valid_cloud_request("llamacpp");
        request.memory_count = 1;
        request.payload = "El historial contiene otros valores: 100 y 200.".into();
        for (question, result) in [
            ("¿Cómo se calcula la media aritmética de 3, 5 y 10?", "6"),
            ("Si reparto por igual 3, 5 y 10 canicas entre tres personas, ¿cuántas tocan a cada una?", "6"),
            ("Recogí 9, 12 y 18 naranjas en tres tandas. Si las distribuyo por igual, ¿cuántas tendrá cada tanda?", "13"),
            ("Dime el promedio de -5, -2 y 3", "-4/3"),
            ("Dame la media de 2 y 3.", "5/2"),
        ] {
            request.message = question.into();
            let response = direct_calculation_response(&request).unwrap();
            assert!(response.text.contains(&format!("**{result}**.")), "{question}");
            assert!(!response.text.contains("300"));
            assert!(response.response_id.starts_with("calculation:"));
            assert_eq!(response.memory_context_mode, MemoryContextMode::None);
            assert_eq!((response.input_tokens, response.output_tokens), (0, 0));
        }
    }

    #[test]
    fn current_text_sample_variance_uses_verified_local_results() {
        let mut request = valid_cloud_request("llamacpp");
        request.memory_count = 1;
        request.payload = "El historial contiene los valores 100 y 200.".into();
        for (question, expected) in [
            ("¿Cuál es la varianza muestral de 3, 7 y 8?", "7"),
            ("Calcula la varianza muestral de 2, 4 y 5", "7/3"),
            ("¿Cómo se calcula la varianza muestral de -4, -1 y 2?", "9"),
            ("Varianza muestral de 0 y 1", "1/2"),
            ("Calculá la varianza muestral de 999999999998 y 999999999999", "1/2"),
            ("Calcula la varianza muestral de -999999999999 y 999999999999", "1999999999996000000000002"),
            ("Varianza muestral de 2, 2 y 2", "0"),
            ("Dame la varianza de la muestra con estos datos: 1, 2, 3, 4", "5/3"),
        ] {
            request.message = question.into();
            let response = direct_calculation_response(&request).unwrap_or_else(|| panic!("{question}"));
            assert!(response.text.starts_with(&format!("La varianza muestral es {expected}.")), "{}", response.text);
            assert!(!response.text.contains("**"));
            assert!(response.text.contains("n − 1"));
            assert_eq!(response.model, "Varianza muestral exacta");
            assert_eq!(response.memory_context_mode, MemoryContextMode::None);
        }
    }

    #[test]
    fn sample_variance_leaves_other_questions_to_conversation() {
        let mut request = valid_cloud_request("llamacpp");
        for question in [
            "¿Qué es la varianza muestral?",
            "Calcula la varianza poblacional de 2,5 y 4",
            "Varianza muestral de 1",
            "Varianza muestral de 2,5 y 4",
            "Varianza muestral de 2, 4 y 6 y explica cuándo conviene usarla",
        ] {
            request.message = question.into();
            assert!(direct_calculation_response(&request).is_none(), "{question}");
        }
    }

    #[test]
    fn variance_distinguishes_population_from_sample() {
        let cases: Vec<(String, String, String)> = serde_json::from_str(include_str!(
            "../../../evals/fixtures/variance-types.json"
        ))
        .unwrap();
        let mut request = valid_cloud_request("llamacpp");
        for (question, expected, divisor) in cases {
            request.message = question;
            let response = direct_calculation_response(&request).expect(&request.message);
            assert_eq!(response.provider, "Cálculo local");
            assert_eq!(response.model, "Varianza poblacional exacta");
            assert!(response.text.starts_with(&format!("La varianza poblacional es {expected}.")), "{}", response.text);
            assert!(response.text.ends_with(&format!("entre n = {divisor}.")), "{}", response.text);
            assert_eq!(response.memory_context_mode, MemoryContextMode::None);
            assert_eq!((response.input_tokens, response.output_tokens), (0, 0));
        }
    }

    #[test]
    fn unspecified_variance_returns_a_local_clarification() {
        let cases: Vec<String> = serde_json::from_str(include_str!(
            "../../../evals/fixtures/unspecified-variance.json"
        ))
        .unwrap();
        let mut request = valid_cloud_request("llamacpp");
        for question in cases {
            request.message = question;
            let response = direct_calculation_response(&request).expect(&request.message);
            assert_eq!(response.provider, "Aclaración local");
            assert!(response.text.contains("muestral o la poblacional"));
            assert!(response.response_id.starts_with("calculation-clarification:"));
            assert_eq!(response.memory_context_mode, MemoryContextMode::None);
            assert_eq!((response.input_tokens, response.output_tokens), (0, 0));
        }
    }

    #[test]
    fn p08_verified_measurements_are_local_and_bounded() {
        let problems: Vec<Vec<Option<String>>> = serde_json::from_str(include_str!(
            "../../../evals/fixtures/p08-medidas.json"
        )).unwrap();
        assert_eq!(problems.len(), 10);
        let mut request = valid_cloud_request("llamacpp");
        request.payload = "Historial ajeno con 9999 kg".into();
        for case in problems {
            request.message = case[0].clone().unwrap();
            let response = direct_calculation_response(&request).expect(&request.message);
            assert_eq!(response.memory_context_mode, MemoryContextMode::None);
            assert!(response.workspace_proposal.is_none());
            assert_eq!((response.input_tokens, response.output_tokens), (0, 0));
            if let Some(expected) = &case[1] {
                assert_eq!(response.provider, "Cálculo local");
                assert!(response.text.ends_with(&format!("Resultado: {expected}.")), "{}", response.text);
                assert!(response.text.contains("3. Comprobación"));
            } else {
                assert!(response.response_id.starts_with("calculation-clarification:"));
                assert!(response.text.contains(case[2].as_ref().unwrap()), "{}", response.text);
                assert!(!response.text.contains("Resultado:"));
            }
        }
        request.message = "Suma 1 m y 2 cm en cm".into();
        request.provider = "openai".into();
        assert!(direct_calculation_response(&request).is_none());
        request.provider = "llamacpp".into();
        request.voice_session_id = Some("test".into());
        assert!(direct_calculation_response(&request).is_none());
    }

    #[test]
    fn current_text_geometry_and_algebra_use_exact_local_results() {
        let mut request = valid_cloud_request("llamacpp");
        for (question, expected) in [
            ("¿Cuál es el perímetro de un rectángulo de largo 8 y ancho 3?", "**22**"),
            ("Un terreno de ocho metros por tres necesita una cerca. ¿Cuántos metros de alambre compro?", "**22 m**"),
            ("Quiero vallar un patio que mide 12 metros por 4. ¿Cuánto material compro para cerrarlo?", "**32 m**"),
            ("Calcula el perímetro de un rectángulo de largo 7 cm y ancho 3 centímetros", "**20 cm**"),
            ("¿Cómo despejo una incógnita en 4x+3=19?", "**x = 4**"),
            ("Tengo cuatro cajas idénticas y tres fichas sueltas. Entre todo hay diecinueve fichas. ¿Cuántas contiene cada caja?", "**4 fichas**"),
            ("Entre cinco bolsas iguales y siete monedas aparte cuento treinta y dos. ¿Cuántas monedas puse dentro de cada bolsa?", "**5 monedas**"),
            ("Despeja x en -2x + 4 = 9", "**x = -5/2**"),
            ("Resuelve -x = -3", "**x = 3**"),
        ] {
            request.message = question.into();
            let response = direct_calculation_response(&request).unwrap_or_else(|| panic!("{question}"));
            assert!(response.text.contains(expected), "{}", response.text);
            assert_eq!(response.memory_context_mode, MemoryContextMode::None);
        }
    }

    #[test]
    fn geometry_and_algebra_fall_back_on_unsupported_or_mixed_requests() {
        let mut request = valid_cloud_request("llamacpp");
        for question in [
            "Perímetro de un rectángulo de largo 5 m y ancho 30 cm",
            "Perímetro de un rectángulo de largo 0 y ancho 3",
            "Quiero vallar un patio que mide 12 por 4. ¿Cuánto material compro para cerrarlo?",
            "Un terreno de ocho centímetros por tres necesita una cerca. ¿Cuántos metros de alambre compro?",
            "¿Cuál es el perímetro de un terreno circular de radio 4?",
            "Resuelve 0x+4=9",
            "Resuelve 4x^2+3=19",
            "Resuelve 4x+3=19 y abre Spotify",
            "Tengo cuatro cajas iguales y tres fichas sueltas. Entre todo hay dieciocho fichas. ¿Cuántas contiene cada caja?",
            "Tengo cuatro cajas iguales y tres fichas sueltas. Entre todo hay diecinueve monedas. ¿Cuántas contiene cada caja?",
            "Tengo cuatro cajas iguales y tres fichas sueltas. Entre todo hay diecinueve fichas. ¿Cuántas monedas hay en cada caja?",
        ] {
            request.message = question.into();
            assert!(direct_calculation_response(&request).is_none(), "{question}");
        }
    }

    #[test]
    fn unsupported_averages_preserve_the_conversation_route() {
        let mut request = valid_cloud_request("llamacpp");
        for question in [
            "¿Qué es la media aritmética de una población?",
            "Calcula el promedio de 3,5 y 10",
            "Calcula el promedio de 3.5 y 10",
            "Calcula el promedio de 3 y 10 y reproduce Spotify",
            "Si reparto por igual 3, 5 y 10 canicas entre dos personas, ¿cuántas tocan a cada una?",
            "Si reparto por igual 3, 5 y 11 canicas entre tres personas, ¿cuántas tocan a cada una?",
            "Si reparto por igual -3, 5 y 10 canicas entre tres personas, ¿cuántas tocan a cada una?",
        ] {
            request.message = question.into();
            assert!(direct_calculation_response(&request).is_none(), "{question}");
        }
        request.message = "La media de 3 y 5".into();
        request.voice_session_id = Some("current-voice-session".into());
        assert!(direct_calculation_response(&request).is_none());
        request.voice_session_id = None;
        request.provider = "openai".into();
        assert!(direct_calculation_response(&request).is_none());
    }

    fn conversational_request(oral: bool, vision: bool) -> CloudRequest {
        let mut request = valid_cloud_request("llamacpp");
        request.model = crate::local_inference::GEMMA_MODEL.into();
        request.message = "Necesito explicar este ejercicio".into();
        request.payload = "REFERENCIA AUTORIZADA\nFracciones: ejemplo del propietario\nMENSAJE ACTUAL\nNecesito explicar este ejercicio".into();
        request.memory_count = 1;
        if oral {
            request.voice_session_id = Some("synthetic-voice-session".into());
        }
        if vision {
            request.vision = Some(
                serde_json::from_value(serde_json::json!({
                    "sessionId": "synthetic-vision-session", "camera": null, "desktop": false
                }))
                .unwrap(),
            );
        }
        request
    }

    #[test]
    fn legacy_and_explicit_default_behavior_keep_text_voice_and_vision_bodies_exact() {
        for (oral, vision) in [(false, false), (true, false), (false, true), (true, true)] {
            let mut request = conversational_request(oral, vision);
            assert!(validate_cloud_request(&request).is_ok());
            let legacy = if let Some(input) = &request.vision {
                crate::conversation::vision::chat_body(
                    &request.message,
                    &request.payload,
                    input,
                    None,
                    oral,
                )
            } else {
                serde_json::json!({
                    "model": crate::local_inference::GEMMA_MODEL, "stream": false,
                    "temperature": 0.2, "max_tokens": if oral {240} else {900},
                    "messages": [
                        {"role":"system", "content": if oral {gemma_voice_prompt(&request.message)} else {format!("{}\n{}", SYSTEM_PROMPT, include_str!("prompts/local-identity.txt"))}},
                        {"role":"user", "content":request.payload}
                    ]
                })
            };
            assert_eq!(gemma_conversation_body(&request, None).unwrap(), legacy);
            request.behavior = Some(ConversationBehavior::default());
            assert_eq!(gemma_conversation_body(&request, None).unwrap(), legacy);
        }
        let mut ollama = valid_cloud_request("ollama");
        let legacy = ollama_chat_body(&ollama).unwrap();
        ollama.behavior = Some(ConversationBehavior::default());
        assert_eq!(ollama_chat_body(&ollama).unwrap(), legacy);
        assert_eq!(legacy["messages"][0]["content"], SYSTEM_PROMPT);
        assert_eq!(legacy["options"]["temperature"], 0.2);
    }

    #[test]
    fn local_generation_changes_only_temperature_and_bounded_system_style() {
        for (oral, vision) in [(false, false), (true, false), (false, true), (true, true)] {
            let mut request = conversational_request(oral, vision);
            let baseline = gemma_conversation_body(&request, None).unwrap();
            request.behavior = Some(ConversationBehavior {
                creativity: 0.8,
                empathy: 0.9,
            });
            assert!(validate_cloud_request(&request).is_ok());
            let mut adjusted = gemma_conversation_body(&request, None).unwrap();
            assert_eq!(adjusted["temperature"], 0.8);
            let base_system = baseline["messages"][0]["content"].as_str().unwrap();
            let system = adjusted["messages"][0]["content"].as_str().unwrap();
            assert!(system.starts_with(base_system));
            assert!(system.starts_with(include_str!("prompts/personality.txt")));
            assert!(system.contains("No inventes emociones, vivencias o necesidades"));
            assert!(system.contains("límites y autorizaciones"));
            // No reviewed user context, images, token bounds, role or model may change.
            adjusted["temperature"] = baseline["temperature"].clone();
            adjusted["messages"][0]["content"] = baseline["messages"][0]["content"].clone();
            assert_eq!(adjusted, baseline);
        }
        let mut request = valid_cloud_request("ollama");
        let baseline = ollama_chat_body(&request).unwrap();
        request.behavior = Some(ConversationBehavior {
            creativity: 0.7,
            empathy: 0.1,
        });
        let mut adjusted = ollama_chat_body(&request).unwrap();
        assert_eq!(adjusted["options"]["temperature"], 0.7);
        let system = adjusted["messages"][0]["content"].as_str().unwrap();
        assert!(system.starts_with(SYSTEM_PROMPT));
        assert!(system.contains("Conserva siempre respeto, empatía, solidaridad y humildad"));
        adjusted["options"]["temperature"] = baseline["options"]["temperature"].clone();
        adjusted["messages"][0]["content"] = baseline["messages"][0]["content"].clone();
        assert_eq!(adjusted, baseline);
    }

    #[test]
    fn middle_empathy_never_appends_a_prompt_even_when_creativity_changes() {
        for (oral, vision) in [(false, false), (true, false), (false, true)] {
            let mut request = conversational_request(oral, vision);
            let baseline = gemma_conversation_body(&request, None).unwrap();
            request.behavior = Some(ConversationBehavior {
                creativity: 0.9,
                empathy: 0.5,
            });
            let adjusted = gemma_conversation_body(&request, None).unwrap();
            assert_eq!(adjusted["temperature"], 0.9);
            assert_eq!(adjusted["messages"][0], baseline["messages"][0]);
        }
    }

    #[test]
    fn behavior_preflight_rejects_invalid_settings_even_for_recognized_actions() {
        let mut request = conversational_request(false, false);
        request.message = "CEQIA pausa Spotify".into();
        assert!(crate::media::actions::parse_request(&request.message).is_some());
        for behavior in [
            ConversationBehavior {
                creativity: -0.1,
                empathy: 0.5,
            },
            ConversationBehavior {
                creativity: 0.2,
                empathy: f64::NAN,
            },
        ] {
            request.behavior = Some(behavior);
            assert!(validate_cloud_request(&request).is_err());
        }
        request.behavior = Some(ConversationBehavior {
            creativity: 1.0,
            empathy: 0.0,
        });
        assert!(validate_cloud_request(&request).is_ok());
        // The deterministic router receives exactly the same message; its model
        // helper keeps its own temperature and never consumes conversational knobs.
        let router = crate::media::actions::tool_body(&request.message);
        assert_eq!(router["temperature"], 0);
        assert_eq!(router["tool_choice"], "required");
    }

    #[test]
    fn cloud_contract_rejects_unknown_behavior_fields_and_external_nondefault_settings() {
        let base = serde_json::json!({
            "message":"Hola", "payload":"MENSAJE ACTUAL\nHola", "provider":"llamacpp",
            "model":crate::local_inference::GEMMA_MODEL, "historyCount":0,"memoryCount":0
        });
        let legacy: CloudRequest = serde_json::from_value(base.clone()).unwrap();
        assert!(legacy.behavior.is_none());
        assert!(validate_cloud_request(&legacy).is_ok());
        for behavior in [
            serde_json::json!({"autonomy":1}),
            serde_json::json!({"creativity":"0.8"}),
            serde_json::json!({"empathy":null}),
        ] {
            let mut invalid = base.clone();
            invalid["behavior"] = behavior;
            assert!(serde_json::from_value::<CloudRequest>(invalid).is_err());
        }
        for provider in ["openai", "google", "anthropic", "xai", "compatible"] {
            let mut request = valid_cloud_request(provider);
            request.behavior = Some(ConversationBehavior {
                creativity: 0.8,
                empathy: 0.5,
            });
            assert!(validate_cloud_request(&request)
                .unwrap_err()
                .contains("sólo están disponibles"));
            request.behavior = Some(ConversationBehavior::default());
            assert!(validate_cloud_request(&request).is_ok());
        }
    }

    #[test]
    fn memory_context_receipts_distinguish_none_complete_and_visual_partial_context() {
        let mut request = conversational_request(false, false);
        assert_eq!(
            conversation_memory_context_mode(&request),
            MemoryContextMode::Full
        );
        request.memory_count = 0;
        assert_eq!(
            conversation_memory_context_mode(&request),
            MemoryContextMode::None
        );
        for size in [1, 1000] {
            let mut visual = conversational_request(false, true);
            visual.payload = format!("{}\nMENSAJE ACTUAL\nHola", "x".repeat(size));
            assert_eq!(
                conversation_memory_context_mode(&visual),
                MemoryContextMode::Limited
            );
            visual.memory_count = 0;
            assert_eq!(
                conversation_memory_context_mode(&visual),
                MemoryContextMode::None
            );
        }
        for (mode, label) in [
            (MemoryContextMode::None, "none"),
            (MemoryContextMode::Full, "full"),
            (MemoryContextMode::Limited, "limited"),
        ] {
            assert_eq!(serde_json::to_value(mode).unwrap(), label);
        }
    }

    #[test]
    fn direct_reference_ignores_memory_payload_and_conversation_knobs_in_its_receipt() {
        let mut request = conversational_request(false, false);
        request.message =
            "Mi hermano me dijo: «Quiero mejorar tu forma de explicar». ¿De quién estaba hablando?"
                .into();
        let baseline = direct_reference_response(&request).unwrap();
        request.behavior = Some(ConversationBehavior {
            creativity: 1.0,
            empathy: 1.0,
        });
        request.memory_count = 3;
        request.payload = "OTRO CONTEXTO AUTORIZADO, NO CONSULTADO EN ESTA RUTA".into();
        let response = direct_reference_response(&request).unwrap();
        assert_eq!(response.text, baseline.text);
        assert_eq!(response.memory_context_mode, MemoryContextMode::None);
        let serialized = serde_json::to_value(response).unwrap();
        assert_eq!(serialized["memoryContextMode"], "none");
        assert!(serialized.get("memory_context_mode").is_none());
    }

    #[test]
    fn explicit_reference_response_is_local_and_other_requests_keep_their_provider() {
        let mut request = valid_cloud_request("llamacpp");
        request.message =
            "Mi hermano me dijo: «Quiero mejorar tu forma de explicar». ¿De quién estaba hablando?"
                .into();
        let response = direct_reference_response(&request).unwrap();
        assert!(response.text.contains("tu forma de explicar, Carlos"));
        assert_eq!(response.provider, "Referencia explícita del mensaje");
        assert_eq!(response.input_tokens, 0);
        assert_eq!(response.output_tokens, 0);
        assert!(response.response_id.starts_with("reference:"));
        assert!(response.conversation_history.is_none());
        request.provider = "ollama".into();
        assert!(direct_reference_response(&request).is_none());
        request.provider = "llamacpp".into();
        request.message = "Hola CEQIA, quiero mejorar tu conversación".into();
        assert!(direct_reference_response(&request).is_none());
    }

    #[test]
    fn cloud_provider_registry_exposes_supported_adapters() {
        let ids = cloud_status()
            .providers
            .into_iter()
            .map(|provider| provider.id)
            .collect::<Vec<_>>();
        assert_eq!(
            ids,
            vec![
                "ollama",
                "llamacpp",
                "openai",
                "anthropic",
                "google",
                "xai",
                "compatible"
            ]
        );
    }

    #[test]
    fn capability_probe_only_summarizes_provider_configuration() {
        let probe = cloud_capability_probe();

        assert_eq!(probe.provider_count, 7);
        assert!(probe.configured_provider_count <= probe.provider_count);
    }

    #[test]
    fn cloud_request_accepts_frontend_camel_case_contract() {
        let request: CloudRequest = serde_json::from_value(serde_json::json!({
            "message": "Hola",
            "payload": "MENSAJE ACTUAL\nHola",
            "provider": "anthropic",
            "model": "claude-model-id",
            "historyCount": 2,
            "memoryCount": 1
        }))
        .expect("deserialize cloud request");
        assert_eq!(request.provider, "anthropic");
        assert_eq!(request.history_count, 2);
        assert_eq!(request.memory_count, 1);
    }

    #[test]
    fn cloud_request_validation_rejects_unsafe_or_unknown_values() {
        assert_eq!(
            validate_cloud_request(&valid_cloud_request("openrouter")),
            Err("OpenRouter está pausado; CEQIA usa Ollama local por ahora".into())
        );

        let mut empty = valid_cloud_request("openai");
        empty.message = "   ".into();
        assert_eq!(
            validate_cloud_request(&empty),
            Err("El mensaje está vacío".into())
        );

        let mut invalid_model = valid_cloud_request("anthropic");
        invalid_model.model = "modelo con espacios".into();
        assert_eq!(
            validate_cloud_request(&invalid_model),
            Err("El identificador del modelo no es válido".into())
        );

        let unknown = valid_cloud_request("desconocido");
        assert_eq!(
            validate_cloud_request(&unknown),
            Err("El proveedor seleccionado no está registrado en CEQIA".into())
        );

        let mut google_path = valid_cloud_request("google");
        google_path.model = "models/gemini-test".into();
        assert_eq!(
            validate_cloud_request(&google_path),
            Err("El modelo de Google no puede contener '/' ni ':'".into())
        );
    }

    #[test]
    fn passive_compatible_probe_distinguishes_invalid_configuration() {
        assert!(validate_compatible_probe_url("https://local.example/v1").is_ok());
        assert!(validate_compatible_probe_url("http://local.example/v1").is_err());
        assert!(validate_compatible_probe_url("https://local.example/v1?key=private").is_err());
    }

    #[test]
    fn responses_api_text_parser_joins_only_output_text_blocks() {
        let response = serde_json::json!({
            "output": [{
                "content": [
                    { "type": "output_text", "text": "Primera parte" },
                    { "type": "tool_call", "name": "ignorar" },
                    { "type": "output_text", "text": "Segunda parte" }
                ]
            }]
        });
        assert_eq!(
            extract_cloud_response_text("openai", &response),
            "Primera parte\nSegunda parte"
        );
        assert_eq!(
            extract_cloud_response_text("xai", &response),
            "Primera parte\nSegunda parte"
        );
    }

    #[test]
    fn anthropic_text_parser_ignores_non_text_blocks() {
        let response = serde_json::json!({
            "content": [
                { "type": "thinking", "thinking": "privado" },
                { "type": "text", "text": "Respuesta visible" }
            ]
        });
        assert_eq!(
            extract_cloud_response_text("anthropic", &response),
            "Respuesta visible"
        );
    }

    #[test]
    fn google_text_parser_joins_candidate_parts() {
        let response = serde_json::json!({
            "candidates": [{
                "content": { "parts": [{ "text": "Hola" }, { "text": "Carlos Nuñez" }] }
            }]
        });
        assert_eq!(
            extract_cloud_response_text("google", &response),
            "Hola\nCarlos Nuñez"
        );
    }

    #[test]
    fn chat_completions_parser_reads_openrouter_and_compatible() {
        let response = serde_json::json!({
            "choices": [{ "message": { "content": "Respuesta del modelo" } }]
        });
        assert_eq!(
            extract_cloud_response_text("openrouter", &response),
            "Respuesta del modelo"
        );
        assert_eq!(
            extract_cloud_response_text("compatible", &response),
            "Respuesta del modelo"
        );
    }

    #[test]
    fn ollama_adapter_is_fixed_to_loopback_and_disables_streaming_and_thinking() {
        let request = valid_cloud_request("ollama");
        let body = ollama_chat_body(&request).unwrap();

        assert_eq!(
            OLLAMA_LOCAL_CHAT_ENDPOINT,
            "http://127.0.0.1:11434/api/chat"
        );
        assert_eq!(body.pointer("/stream"), Some(&serde_json::json!(false)));
        assert_eq!(body.pointer("/think"), Some(&serde_json::json!(false)));
        assert_eq!(
            body.pointer("/options/num_ctx"),
            Some(&serde_json::json!(4096))
        );
        assert_eq!(
            body.pointer("/options/num_predict"),
            Some(&serde_json::json!(900))
        );
        assert_eq!(
            body.pointer("/options/temperature"),
            Some(&serde_json::json!(0.2))
        );
    }

    #[test]
    fn ollama_adapter_rejects_cloud_model_identifiers() {
        for model in ["glm-5:cloud", "gpt-oss:120b-cloud"] {
            let mut request = valid_cloud_request("ollama");
            request.model = model.into();
            assert_eq!(
                validate_cloud_request(&request),
                Err(
                    "CEQIA sólo admite modelos Ollama locales; los modelos cloud están bloqueados"
                        .into()
                )
            );
        }

        let mut local = valid_cloud_request("ollama");
        local.model = "qwen3.5:4b".into();
        assert!(validate_cloud_request(&local).is_ok());
    }

    #[test]
    fn ollama_parser_reads_only_visible_message_content() {
        let response = serde_json::json!({
            "message": {
                "role": "assistant",
                "content": "Respuesta local real",
                "thinking": "no exponer"
            },
            "prompt_eval_count": 21,
            "eval_count": 8
        });

        assert_eq!(
            extract_cloud_response_text("ollama", &response),
            "Respuesta local real"
        );
    }
}
