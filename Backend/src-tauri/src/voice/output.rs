use super::clip_cache::{self, Clip};
use crate::audit::{
    new_operation_id, record_producer_audit, AuditOutcome, AuditSource, AuditStage,
};
use crate::conversation::history::verified_conversation_exchange_at;
use crate::util::{ceqia_data_root_path, encode_hex_lower};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, State};
use uuid::Uuid;

const FISH_TTS_ENDPOINT: &str = "https://api.fish.audio/v1/tts";
const FISH_MODEL: &str = "s3-pro-free";
// Serialize the few eligible phrases so two concurrent turns don't synthesize
// a clip twice. Ordinary conversation bypasses this lock.
static FIXED_CLIP_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const MAX_TEXT_CHARACTERS: usize = 1_500;
const MAX_AUDIO_BYTES: u64 = 12 * 1024 * 1024;
const PREVIEW_TTL: Duration = Duration::from_secs(10 * 60);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const SYNTHESIS_TIMEOUT: Duration = Duration::from_secs(240);

fn fish_synthesis_request(
    client: &reqwest::Client,
    api_key: &str,
    voice_reference: &str,
    text: &str,
    progressive: bool,
) -> reqwest::RequestBuilder {
    // Preserve the configured tier and the MP3 payload used by the local cache.
    let mut body = serde_json::json!({
        "text": text,
        "reference_id": voice_reference.trim(),
        "format": "mp3",
        "temperature": 0.6,
        "prosody": {"speed": 1.0, "normalize_loudness": true},
        "normalize": true,
    });
    if progressive {
        body["format"] = "pcm".into();
        body["sample_rate"] = 24_000.into();
        body["chunk_length"] = 100.into();
    }
    client
        .post(FISH_TTS_ENDPOINT)
        .header(reqwest::header::AUTHORIZATION, format!("Bearer {api_key}"))
        .header("model", FISH_MODEL)
        .json(&body)
}

#[derive(Clone, Default)]
pub(crate) struct VoiceOutputStore {
    pending: Arc<Mutex<Option<VoiceOutputRequest>>>,
}

#[derive(Clone, Debug)]
struct VoiceOutputRequest {
    request_id: String,
    text: String,
    text_sha256: String,
    character_count: usize,
    created_at: Instant,
    cache_only: bool,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
enum VoiceConfiguration {
    Ready,
    MissingApiKey,
    MissingVoiceProfile,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct VoicePreviewInput {
    exchange_id: String,
    #[serde(default)]
    delivery: VoiceDelivery,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
enum VoiceDelivery {
    Original,
    #[default]
    Contextual,
    Warm,
    Calm,
    Cheerful,
}

fn directed_speech(text: &str, delivery: VoiceDelivery) -> String {
    let spoken = spoken_response(text);
    if spoken.is_empty() {
        return spoken;
    }
    let cue = match delivery {
        VoiceDelivery::Original => return spoken,
        VoiceDelivery::Contextual => "[confident, conversational]",
        VoiceDelivery::Warm => "[warm, conversational]",
        VoiceDelivery::Calm => "[calm, gentle]",
        VoiceDelivery::Cheerful => "[gently cheerful]",
    };
    format!("{cue} {spoken}")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct VoiceConfirmationInput {
    request_id: String,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct VoiceCancellationInput {
    request_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VoiceOutputPreview {
    spoken_text: String,
    request_id: String,
    exchange_id: String,
    text_sha256: String,
    character_count: usize,
    character_limit: usize,
    provider: &'static str,
    model: &'static str,
    configuration: VoiceConfiguration,
    can_confirm: bool,
    ephemeral: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    local_clip: Option<&'static str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VoiceOutputResult {
    request_id: String,
    mime_type: &'static str,
    audio_base64: String,
    character_count: usize,
    duration_ms: u64,
    ephemeral: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    local_clip: Option<&'static str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VoiceCancellationResult {
    request_id: String,
    cancelled: bool,
}

pub(crate) fn voice_is_configured(app: &AppHandle) -> bool {
    ceqia_data_root_path(app)
        .ok()
        .is_some_and(|root| voice_is_configured_at(&root))
}

pub(crate) fn voice_is_configured_at(root: &Path) -> bool {
    matches!(voice_configuration(root), VoiceConfiguration::Ready)
}

fn voice_configuration(root: &Path) -> VoiceConfiguration {
    let key_present = std::env::var("FISH_API_KEY").is_ok_and(|value| !value.trim().is_empty());
    let inherited_reference = std::env::var("CEQIA_FISH_REFERENCE_ID").ok();
    voice_configuration_at(root, key_present, inherited_reference.as_deref())
}

fn voice_configuration_at(
    root: &Path,
    key_present: bool,
    inherited_reference: Option<&str>,
) -> VoiceConfiguration {
    if !key_present {
        return VoiceConfiguration::MissingApiKey;
    }
    if crate::voice::profile::resolve_at(root, inherited_reference).is_err() {
        return VoiceConfiguration::MissingVoiceProfile;
    }
    VoiceConfiguration::Ready
}

fn cached_clip(root: &Path, reference: &str, text: &str) -> Option<Clip> {
    let slot = clip_cache::slot(text)?;
    // Include the complete provider payload (including rendering defaults).
    let client = reqwest::Client::new();
    let request = fish_synthesis_request(&client, "cache-key-placeholder", reference, text, false)
        .build()
        .ok()?;
    let mut hash = Sha256::new();
    hash.update(b"nyxia-fixed-clip-v1\0");
    hash.update(FISH_MODEL.as_bytes());
    hash.update(b"\0");
    hash.update(request.body()?.as_bytes()?);
    Some(Clip::new(root, slot, hash.finalize().into()))
}

fn text_digest(text: &str) -> String {
    format!(
        "sha256:{}",
        encode_hex_lower(Sha256::digest(text.as_bytes()))
    )
}

fn identity_speech<'a>(response_id: &str, text: &'a str) -> std::borrow::Cow<'a, str> {
    if response_id.starts_with("alias-")
        || response_id.starts_with("relation-")
        || response_id.starts_with("event-")
    {
        static CITATIONS: std::sync::LazyLock<regex::Regex> =
            std::sync::LazyLock::new(|| regex::Regex::new(r" \[F[1-4]\]").unwrap());
        CITATIONS.replace_all(text, "")
    } else {
        text.into()
    }
}

fn spoken_response(text: &str) -> String {
    text.trim()
        .strip_prefix("Conocimiento interno no verificado:")
        .unwrap_or(text.trim())
        .trim()
        .to_string()
}

fn valid_request_id(value: &str) -> Result<(), String> {
    let parsed = Uuid::parse_str(value).map_err(|_| "requestId no es UUID".to_string())?;
    if parsed.get_version() != Some(uuid::Version::Random) || parsed.to_string() != value {
        return Err("requestId debe ser UUID v4 canónico".into());
    }
    Ok(())
}

// Keep the same explicit metadata fields as audit::record_producer_audit.
#[allow(clippy::too_many_arguments)]
fn record_voice_audit(
    app: &AppHandle,
    operation_id: String,
    operation: &str,
    stage: AuditStage,
    outcome: AuditOutcome,
    duration_ms: Option<u64>,
    subject_digest: Option<String>,
    reason: &str,
) -> Result<(), String> {
    record_producer_audit(
        app,
        operation_id,
        AuditSource::Cloud,
        "output.voice.synthesize".into(),
        operation.into(),
        stage,
        outcome,
        duration_ms,
        subject_digest,
        reason,
    )
}

fn safe_duration(started: Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis())
        .unwrap_or(86_400_000)
        .min(86_400_000)
}

fn take_pending(store: &VoiceOutputStore, request_id: &str) -> Result<VoiceOutputRequest, String> {
    valid_request_id(request_id)?;
    let mut pending = store
        .pending
        .lock()
        .map_err(|_| "El puente de voz quedó bloqueado".to_string())?;
    let request = pending
        .take()
        .ok_or("No existe una vista previa de voz pendiente")?;
    if request.request_id != request_id {
        *pending = Some(request);
        return Err("La vista previa de voz ya no coincide con esta confirmación".into());
    }
    if request.created_at.elapsed() > PREVIEW_TTL {
        return Err(
            "La vista previa de voz venció; revisá de nuevo el texto antes de enviarlo".into(),
        );
    }
    Ok(request)
}

#[tauri::command]
pub(crate) fn preview_voice_output(
    app: AppHandle,
    state: State<'_, VoiceOutputStore>,
    input: VoicePreviewInput,
) -> Result<VoiceOutputPreview, String> {
    let data_root = ceqia_data_root_path(&app)?;
    let exchange = verified_conversation_exchange_at(&data_root, &input.exchange_id)?;
    let spoken = identity_speech(&exchange.response_id, &exchange.assistant_text);
    let text = directed_speech(&spoken, input.delivery);
    let character_count = text.chars().count();
    if character_count == 0 {
        return Err("La respuesta seleccionada no contiene texto para convertir a voz".into());
    }
    if character_count > MAX_TEXT_CHARACTERS {
        return Err(format!(
            "La respuesta tiene {character_count} caracteres y el puente de voz admite hasta {MAX_TEXT_CHARACTERS}; pedí una respuesta más breve"
        ));
    }
    let request_id = Uuid::new_v4().to_string();
    let digest = text_digest(&text);
    let inherited_reference = std::env::var("CEQIA_FISH_REFERENCE_ID").ok();
    let cache_hit = crate::voice::profile::resolve_at(&data_root, inherited_reference.as_deref())
        .ok()
        .and_then(|reference| cached_clip(&data_root, &reference, &text))
        .and_then(|clip| clip.read())
        .is_some();
    let configuration = if cache_hit {
        VoiceConfiguration::Ready
    } else {
        voice_configuration(&data_root)
    };
    let local_clip = if cache_hit {
        Some("available")
    } else if clip_cache::slot(&text).is_some() {
        Some("eligible")
    } else {
        None
    };
    let can_confirm = matches!(configuration, VoiceConfiguration::Ready);
    let operation_id = new_operation_id();
    record_voice_audit(
        &app,
        operation_id.clone(),
        "voice.output.preview",
        AuditStage::Request,
        AuditOutcome::Pending,
        None,
        Some(digest.clone()),
        "VOICE_PREVIEW_REQUESTED",
    )?;
    let mut pending = state
        .pending
        .lock()
        .map_err(|_| "El puente de voz quedó bloqueado".to_string())?;
    *pending = Some(VoiceOutputRequest {
        request_id: request_id.clone(),
        text: text.clone(),
        text_sha256: digest.clone(),
        character_count,
        created_at: Instant::now(),
        cache_only: cache_hit,
    });
    record_voice_audit(
        &app,
        operation_id,
        "voice.output.preview",
        AuditStage::Execution,
        AuditOutcome::Success,
        None,
        Some(digest.clone()),
        if can_confirm {
            "VOICE_PREVIEW_READY"
        } else {
            "VOICE_PREVIEW_CONFIGURATION_MISSING"
        },
    )?;
    Ok(VoiceOutputPreview {
        spoken_text: text,
        request_id,
        exchange_id: input.exchange_id,
        text_sha256: digest,
        character_count,
        character_limit: MAX_TEXT_CHARACTERS,
        provider: "fish-audio",
        model: FISH_MODEL,
        configuration,
        can_confirm,
        ephemeral: true,
        local_clip,
    })
}

#[tauri::command]
pub(crate) fn cancel_voice_output(
    app: AppHandle,
    state: State<'_, VoiceOutputStore>,
    input: VoiceCancellationInput,
) -> Result<VoiceCancellationResult, String> {
    let request = take_pending(&state, &input.request_id)?;
    record_voice_audit(
        &app,
        new_operation_id(),
        "voice.output.preview",
        AuditStage::Stop,
        AuditOutcome::Success,
        None,
        Some(request.text_sha256),
        "VOICE_PREVIEW_CANCELLED",
    )?;
    Ok(VoiceCancellationResult {
        request_id: request.request_id,
        cancelled: true,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct SessionSpeechInput {
    session_id: String,
    exchange_id: String,
    stream: Option<tauri::ipc::JavaScriptChannelId>,
}

#[tauri::command]
pub(crate) async fn speak_voice_session_response(
    webview: tauri::Webview,
    app: AppHandle,
    state: State<'_, VoiceOutputStore>,
    session: State<'_, crate::voice::session::VoiceSessionStore>,
    input: SessionSpeechInput,
) -> Result<VoiceOutputResult, String> {
    session.require(&input.session_id)?;
    let preview = preview_voice_output(
        app.clone(),
        state.clone(),
        VoicePreviewInput {
            exchange_id: input.exchange_id,
            delivery: VoiceDelivery::Contextual,
        },
    )?;
    session.require(&input.session_id)?;
    let stream = input.stream.map(|id| id.channel_on(webview));
    let result = synthesize(
        app,
        state,
        VoiceConfirmationInput {
            request_id: preview.request_id,
            confirmed: true,
        },
        stream.map(|channel| (channel, &*session, input.session_id.as_str())),
    )
    .await?;
    session.require(&input.session_id)?;
    Ok(result)
}

#[tauri::command]
pub(crate) async fn confirm_voice_output(
    app: AppHandle,
    state: State<'_, VoiceOutputStore>,
    input: VoiceConfirmationInput,
) -> Result<VoiceOutputResult, String> {
    synthesize(app, state, input, None).await
}

type LiveOutput<'a> = (
    tauri::ipc::Channel<String>,
    &'a crate::voice::session::VoiceSessionStore,
    &'a str,
);

async fn synthesize(
    app: AppHandle,
    state: State<'_, VoiceOutputStore>,
    input: VoiceConfirmationInput,
    live: Option<LiveOutput<'_>>,
) -> Result<VoiceOutputResult, String> {
    if !input.confirmed {
        return Err("La síntesis de voz requiere una confirmación explícita".into());
    }
    let data_root = ceqia_data_root_path(&app)
        .map_err(|_| "No se pudo localizar la carpeta de datos para el perfil privado de voz")?;
    let inherited_reference = std::env::var("CEQIA_FISH_REFERENCE_ID").ok();
    let reference_id =
        crate::voice::profile::resolve_at(&data_root, inherited_reference.as_deref())?;
    let request = take_pending(&state, &input.request_id)?;
    let started = Instant::now();
    let clip = cached_clip(&data_root, &reference_id, &request.text);
    let _clip_guard = if clip.is_some() {
        Some(FIXED_CLIP_LOCK.lock().await)
    } else {
        None
    };
    if let Some(audio) = clip.as_ref().and_then(Clip::read) {
        record_voice_audit(
            &app,
            new_operation_id(),
            "voice.output.synthesize",
            AuditStage::Execution,
            AuditOutcome::Success,
            Some(safe_duration(started)),
            Some(request.text_sha256),
            "VOICE_LOCAL_CLIP_REUSED",
        )?;
        return Ok(VoiceOutputResult {
            request_id: request.request_id,
            mime_type: "audio/mpeg",
            audio_base64: base64::engine::general_purpose::STANDARD.encode(audio),
            character_count: request.character_count,
            duration_ms: safe_duration(started),
            ephemeral: true,
            local_clip: Some("reused"),
        });
    }
    // If the preview promised local-only playback, never silently send to Fish.
    if request.cache_only {
        return Err("El audio local cambió. Volvé a abrir la vista previa de voz.".into());
    }
    let api_key = std::env::var("FISH_API_KEY")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .ok_or("No se encontró la clave de Fish Audio en este proceso")?;
    let operation_id = new_operation_id();
    record_voice_audit(
        &app,
        operation_id.clone(),
        "voice.output.synthesize",
        AuditStage::Request,
        AuditOutcome::Pending,
        None,
        Some(request.text_sha256.clone()),
        "VOICE_SYNTHESIS_AUTHORIZED",
    )?;
    let client = reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(SYNTHESIS_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "No se pudo preparar la conexión de voz".to_string())?;
    let live = live.filter(|_| clip.is_none());
    let response = fish_synthesis_request(
        &client,
        &api_key,
        &reference_id,
        &request.text,
        live.is_some(),
    )
    .send()
    .await;
    let response = match response {
        Ok(response) => response,
        Err(error) => {
            let timed_out = error.is_timeout();
            let _ = record_voice_audit(
                &app,
                operation_id,
                "voice.output.synthesize",
                AuditStage::Error,
                AuditOutcome::Error,
                Some(safe_duration(started)),
                Some(request.text_sha256),
                if timed_out {
                    "VOICE_SYNTHESIS_REQUEST_TIMEOUT"
                } else {
                    "VOICE_SYNTHESIS_NETWORK_ERROR"
                },
            );
            return Err(if timed_out {
                "Fish Audio tardó más de 240 segundos en responder; no se repetirá la solicitud automáticamente"
            } else {
                "Fish Audio no respondió. Revisá tu conexión e intentá de nuevo cuando quieras"
            }
            .into());
        }
    };
    if !response.status().is_success() {
        let reason = match response.status().as_u16() {
            401 | 403 => "VOICE_SYNTHESIS_CREDENTIAL_REJECTED",
            402 => "VOICE_SYNTHESIS_CREDITS_REQUIRED",
            429 => "VOICE_SYNTHESIS_RATE_LIMITED",
            _ => "VOICE_SYNTHESIS_PROVIDER_ERROR",
        };
        let message = match response.status().as_u16() {
            401 | 403 => {
                "Fish Audio rechazó la credencial; verificá la variable local sin pegarla en CEQIA."
            }
            402 => "Fish Audio informó que faltan créditos para generar este audio.",
            429 => "Fish Audio pidió esperar antes de generar otra voz.",
            _ => "Fish Audio no pudo generar el audio en este momento.",
        };
        let _ = record_voice_audit(
            &app,
            operation_id,
            "voice.output.synthesize",
            AuditStage::Error,
            AuditOutcome::Error,
            Some(safe_duration(started)),
            Some(request.text_sha256),
            reason,
        );
        return Err(message.into());
    }
    if response
        .content_length()
        .is_some_and(|size| size > MAX_AUDIO_BYTES)
    {
        let _ = record_voice_audit(
            &app,
            operation_id,
            "voice.output.synthesize",
            AuditStage::Error,
            AuditOutcome::Error,
            Some(safe_duration(started)),
            Some(request.text_sha256),
            "VOICE_SYNTHESIS_AUDIO_LIMIT_EXCEEDED",
        );
        return Err("Fish Audio devolvió un audio mayor al límite local y fue descartado".into());
    }
    if let Some((channel, session, id)) = live {
        let sent = deliver_pcm(response, |block| {
            session.require(id)?;
            channel
                .send(base64::engine::general_purpose::STANDARD.encode(block))
                .map_err(|_| "Se cerró el canal de voz.".to_string())
        })
        .await;
        let duration_ms = safe_duration(started);
        let (stage, outcome, reason) = if sent.is_ok() {
            (
                AuditStage::Execution,
                AuditOutcome::Success,
                "VOICE_SYNTHESIS_COMPLETED",
            )
        } else {
            (
                AuditStage::Error,
                AuditOutcome::Error,
                "VOICE_SYNTHESIS_STREAM_FAILED",
            )
        };
        record_voice_audit(
            &app,
            operation_id,
            "voice.output.synthesize",
            stage,
            outcome,
            Some(duration_ms),
            Some(request.text_sha256),
            reason,
        )?;
        sent?;
        // An ordered terminator keeps the last packet ahead of completion even
        // when the command reply overtakes the channel in the WebView.
        channel
            .send(String::new())
            .map_err(|_| "Se cerró el canal de voz.")?;
        return Ok(VoiceOutputResult {
            request_id: request.request_id,
            mime_type: "audio/pcm",
            audio_base64: String::new(),
            character_count: request.character_count,
            duration_ms,
            ephemeral: true,
            local_clip: None,
        });
    }
    let audio = match response.bytes().await {
        Ok(audio) if !audio.is_empty() && audio.len() <= MAX_AUDIO_BYTES as usize => audio,
        Ok(_) => {
            let _ = record_voice_audit(
                &app,
                operation_id,
                "voice.output.synthesize",
                AuditStage::Error,
                AuditOutcome::Error,
                Some(safe_duration(started)),
                Some(request.text_sha256),
                "VOICE_SYNTHESIS_AUDIO_LIMIT_EXCEEDED",
            );
            return Err(
                "El audio recibido no es válido o superó el límite local y fue descartado".into(),
            );
        }
        Err(error) => {
            let timed_out = error.is_timeout();
            let _ = record_voice_audit(
                &app,
                operation_id,
                "voice.output.synthesize",
                AuditStage::Error,
                AuditOutcome::Error,
                Some(safe_duration(started)),
                Some(request.text_sha256),
                if timed_out {
                    "VOICE_SYNTHESIS_DELIVERY_TIMEOUT"
                } else {
                    "VOICE_SYNTHESIS_RESPONSE_ERROR"
                },
            );
            return Err(if timed_out {
                "Fish Audio tardó más de 240 segundos; el audio incompleto fue descartado"
            } else {
                "Fish Audio interrumpió la entrega del audio; el resultado incompleto fue descartado"
            }
            .into());
        }
    };
    let duration_ms = safe_duration(started);
    record_voice_audit(
        &app,
        operation_id,
        "voice.output.synthesize",
        AuditStage::Execution,
        AuditOutcome::Success,
        Some(duration_ms),
        Some(request.text_sha256),
        "VOICE_SYNTHESIS_COMPLETED",
    )?;
    let local_clip = clip.filter(|clip| clip.save(&audio)).map(|_| "saved");
    Ok(VoiceOutputResult {
        request_id: request.request_id,
        mime_type: "audio/mpeg",
        audio_base64: base64::engine::general_purpose::STANDARD.encode(audio),
        character_count: request.character_count,
        duration_ms,
        ephemeral: true,
        local_clip,
    })
}

// One packet holds 160 ms of 24 kHz mono S16LE. Network reads can split samples.
const PCM_PACKET: usize = 7_680;

async fn deliver_pcm(
    mut response: reqwest::Response,
    mut send: impl FnMut(&[u8]) -> Result<(), String>,
) -> Result<(), String> {
    if let Some(kind) = response.headers().get(reqwest::header::CONTENT_TYPE) {
        let mime = kind
            .to_str()
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("")
            .trim();
        if !matches!(
            mime,
            "audio/pcm" | "audio/x-pcm" | "application/octet-stream" | "audio/raw"
        ) {
            return Err("Fish Audio no entregó audio PCM.".into());
        }
    }
    let mut pending = Vec::with_capacity(PCM_PACKET);
    let mut total = 0;
    while let Some(part) = response
        .chunk()
        .await
        .map_err(|_| "Se interrumpió la entrega de voz.")?
    {
        total += part.len() as u64;
        if total > MAX_AUDIO_BYTES {
            return Err("El audio superó el límite local.".into());
        }
        let mut bytes = &part[..];
        while !bytes.is_empty() {
            let n = (PCM_PACKET - pending.len()).min(bytes.len());
            pending.extend_from_slice(&bytes[..n]);
            bytes = &bytes[n..];
            if pending.len() == PCM_PACKET {
                send(&pending)?;
                pending.clear();
            }
        }
    }
    if total == 0 || total % 2 != 0 {
        return Err("Audio PCM vacío o incompleto.".into());
    }
    if !pending.is_empty() {
        send(&pending)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::voice::profile::valid_reference_id as valid_voice_profile;

    #[test]
    fn identity_citations_stay_visible_only() {
        let text = "Ana [F1]. Luz [F2]. ¿Cuál?";
        assert_eq!(
            identity_speech("relation-choice:1", text),
            "Ana. Luz. ¿Cuál?"
        );
        assert_eq!(identity_speech("other:1", text), text);
    }

    #[test]
    fn fish_s3_pro_free_keeps_voice_profile_and_omits_latency_override() {
        let request = fish_synthesis_request(
            &reqwest::Client::new(),
            "fixture_key",
            " fixture_voice ",
            "Hola de prueba.",
            false,
        )
        .build()
        .unwrap();
        assert_eq!(request.method(), reqwest::Method::POST);
        assert_eq!(request.url().as_str(), "https://api.fish.audio/v1/tts");
        assert_eq!(request.headers()["model"], "s3-pro-free");
        let body: serde_json::Value =
            serde_json::from_slice(request.body().unwrap().as_bytes().unwrap()).unwrap();
        assert_eq!(body["reference_id"], "fixture_voice");
        assert_eq!(body["text"], "Hola de prueba.");
        assert_eq!(body["format"], "mp3");
        assert!(body.get("latency").is_none());
    }

    #[test]
    fn pcm_packets_are_bounded_and_incomplete_or_non_audio_bodies_fail() {
        let reply = |kind, bytes: Vec<u8>| {
            reqwest::Response::from(
                tauri::http::Response::builder()
                    .header("content-type", kind)
                    .body(bytes)
                    .unwrap(),
            )
        };
        tauri::async_runtime::block_on(async {
            let body = vec![17u8; PCM_PACKET * 2 + 6];
            let mut packets = Vec::new();
            deliver_pcm(reply("audio/pcm", body.clone()), |packet| {
                packets.push(packet.to_vec());
                Ok(())
            })
            .await
            .unwrap();
            assert_eq!(packets.len(), 3);
            assert_eq!(packets.last().unwrap().len(), 6);
            assert_eq!(packets.concat(), body);
            for response in [
                reply("application/json", vec![0; 12]),
                reply("audio/pcm", vec![]),
                reply("audio/pcm", vec![0; 3]),
                reply("audio/pcm", vec![0; MAX_AUDIO_BYTES as usize + 2]),
            ] {
                assert!(deliver_pcm(response, |_| panic!("invalid data"))
                    .await
                    .is_err());
            }
            let mut sent = 0;
            assert!(deliver_pcm(reply("audio/pcm", body), |_| {
                sent += 1;
                Err("session revoked".into())
            })
            .await
            .is_err());
            assert_eq!(sent, 1);
        });
    }

    #[test]
    fn live_pcm_keeps_the_same_profile_and_tier() {
        let request =
            fish_synthesis_request(&reqwest::Client::new(), "key", "fixture", "Hola", true)
                .build()
                .unwrap();
        let body: serde_json::Value =
            serde_json::from_slice(request.body().unwrap().as_bytes().unwrap()).unwrap();
        assert_eq!(request.headers()["model"], "s3-pro-free");
        assert_eq!(body["reference_id"], "fixture");
        assert_eq!(body["format"], "pcm");
        assert_eq!(body["sample_rate"], 24000);
        assert_eq!(body["chunk_length"], 100);
        assert!(body.get("latency").is_none());
    }

    #[test]
    fn local_voice_profile_readiness_matches_the_reference_resolution_policy() {
        let root = std::env::temp_dir().join(format!("alice-voice-ready-test-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        assert!(matches!(
            voice_configuration_at(&root, false, Some("inherited_fixture_voice")),
            VoiceConfiguration::MissingApiKey
        ));
        assert!(matches!(
            voice_configuration_at(&root, true, None),
            VoiceConfiguration::MissingVoiceProfile
        ));
        assert!(matches!(
            voice_configuration_at(&root, true, Some("inherited_fixture_voice")),
            VoiceConfiguration::Ready
        ));
        let path = root.join("voice-profile.json");
        std::fs::write(
            &path,
            br#"{"schemaVersion":1,"referenceId":"local_fixture_voice"}"#,
        )
        .unwrap();
        assert!(matches!(
            voice_configuration_at(&root, true, None),
            VoiceConfiguration::Ready
        ));
        std::fs::write(
            &path,
            br#"{"schemaVersion":1,"referenceId":"invalid fixture/voice"}"#,
        )
        .unwrap();
        let configuration = voice_configuration_at(&root, true, Some("inherited_fixture_voice"));
        assert!(matches!(
            configuration,
            VoiceConfiguration::MissingVoiceProfile
        ));
        assert_eq!(
            serde_json::to_value(configuration).unwrap(),
            serde_json::json!("missingVoiceProfile")
        );
        assert!(crate::voice::profile::resolve_at(&root, Some("inherited_fixture_voice")).is_err());
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn delivery_is_bounded_and_part_of_the_reviewed_text() {
        assert_eq!(directed_speech("Hola.", VoiceDelivery::Original), "Hola.");
        assert_eq!(
            directed_speech("Hola.", VoiceDelivery::Warm),
            "[warm, conversational] Hola."
        );
        assert_eq!(
            directed_speech("Hola.", VoiceDelivery::Calm),
            "[calm, gentle] Hola."
        );
        assert_eq!(
            directed_speech("Hola.", VoiceDelivery::Cheerful),
            "[gently cheerful] Hola."
        );
        assert!(
            directed_speech("Conocimiento interno no verificado:", VoiceDelivery::Warm).is_empty()
        );
        assert!(serde_json::from_str::<VoicePreviewInput>(
            r#"{"exchangeId":"test","delivery":"arbitrary"}"#
        )
        .is_err());
        let default_input =
            serde_json::from_str::<VoicePreviewInput>(r#"{"exchangeId":"test"}"#).unwrap();
        assert!(matches!(default_input.delivery, VoiceDelivery::Contextual));
        let contextual = directed_speech("Vamos paso a paso.", default_input.delivery);
        assert!(contextual.ends_with(" Vamos paso a paso."));
        assert!(contextual.starts_with("[confident, conversational]"));
        assert_ne!(text_digest(&contextual), text_digest("Vamos paso a paso."));
        assert!(directed_speech(
            "Conocimiento interno no verificado:",
            VoiceDelivery::Contextual
        )
        .is_empty());
    }

    #[test]
    fn speech_omits_only_the_leading_interface_notice() {
        assert_eq!(
            spoken_response("Conocimiento interno no verificado:\n\nNo estoy segura de esa fecha."),
            "No estoy segura de esa fecha."
        );
        assert_eq!(
            spoken_response("Una cita: Conocimiento interno no verificado:"),
            "Una cita: Conocimiento interno no verificado:"
        );
        assert_eq!(spoken_response("Conocimiento interno no verificado:"), "");
    }

    #[test]
    fn voice_profile_is_an_opaque_safe_identifier() {
        assert!(valid_voice_profile("0123456789abcdef0123456789abcdef"));
        assert!(valid_voice_profile("alice_voice-profile_2026"));
        assert!(!valid_voice_profile("voice with spaces"));
        assert!(!valid_voice_profile("short"));
    }

    #[test]
    fn digest_does_not_contain_the_source_text() {
        let digest = text_digest("texto privado de prueba");
        assert!(digest.starts_with("sha256:"));
        assert!(!digest.contains("privado"));
        assert_eq!(digest.len(), 71);
    }

    #[test]
    fn canonical_request_ids_are_required() {
        assert!(valid_request_id("123e4567-e89b-42d3-a456-426614174000").is_ok());
        assert!(valid_request_id("123e4567-e89b-12d3-a456-426614174000").is_err());
    }
}
