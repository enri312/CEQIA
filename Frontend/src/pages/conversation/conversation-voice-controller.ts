import { buildIdentificationSnapshot, type IdentificationInputs } from "../../core/cognitive/identification";
import { microphonePreferences, spotifyDuckingAvailable } from "../../core/voice/microphone-preferences";
import { VoiceCapture } from "../../core/voice/voice-capture";
import { bytesToBase64, type VoiceTurnTranscript } from "../../core/voice/voice-input";
import { VoiceLoop, type VoiceIgnoredTakeObservation, type VoiceLoopState, type VoiceTurnObservation } from "../../core/voice/voice-loop";
import type { VoiceOutputPreview, VoiceOutputResult } from "../../core/voice/voice-output";

type VoicePorts = {
  desktopApp: () => boolean;
  isDisabled: () => boolean;
  getDraft: () => string;
  setDraft: (value: string) => void;
  invalidateReview: () => void;
  start: (duckSpotify: boolean) => Promise<string>;
  stop: (id: string) => Promise<void>;
  transcribe: (audio: string, mime: string, session?: string) => Promise<VoiceTurnTranscript>;
  respond: (text: string, session: string) => Promise<{ exchangeId: string }>;
  speak: (exchange: string, session: string) => Promise<VoiceOutputResult>;
  preview: (exchange: string) => Promise<VoiceOutputPreview>;
  confirm: (request: string) => Promise<VoiceOutputResult>;
  cancel: (request: string) => Promise<void>;
};

const labels: Record<VoiceLoopState, string> = {
  idle: "Escucha de Nyxia", preparing: "Preparando Gemma y la voz…", arming: "Preparando micrófono y filtro…",
  standby: "Escuchando · di Nyxia y tu frase", transcribing: "Entendiendo tu frase…", thinking: "Nyxia está respondiendo…",
  synthesizing: "Preparando la voz…", speaking: "Nyxia está hablando", error: "La sesión se detuvo",
};

export function measureInputDiagnostics(inputs: IdentificationInputs, observationAvailable: boolean) {
  const started = performance.now();
  const snapshot = buildIdentificationSnapshot(inputs);
  return { snapshot, processingMs: performance.now() - started, observationAvailable, fingerprint: JSON.stringify(inputs) };
}

/** Owns browser audio handles. Only the view data crosses to Dioxus. */
export function createConversationVoice(ports: VoicePorts, onChange: () => void) {
  const state = {
    loopState: "idle" as VoiceLoopState,
    loopError: "", notice: "", lastTurn: null as VoiceTurnObservation | null, ignored: null as VoiceIgnoredTakeObservation | null,
    pending: null as "preview" | "confirm" | "cancel" | null, preview: null as VoiceOutputPreview | null,
    output: null as (Omit<VoiceOutputResult, "audioBase64" | "mimeType"> & { url: string }) | null,
    playback: "ready" as "ready" | "playing" | "paused", outputError: "",
  };
  let disposed = false;
  let previewGeneration = 0;
  let loop: VoiceLoop | null = null;
  let context: AudioContext | null = null;
  let player: AudioBufferSourceNode | null = null;
  let finishPlayback: (() => void) | null = null;
  const active = () => state.loopState !== "idle" && state.loopState !== "error";
  const locked = () => disposed || !ports.desktopApp() || ports.isDisabled() || active() || Boolean(state.pending);
  const canReviewTranscript = () => !disposed && ports.desktopApp() && !ports.isDisabled()
    && !state.pending && (!active() || state.loopState === "standby");
  const update = (values: Partial<typeof state>) => {
    Object.assign(state, values);
    if (!disposed) onChange();
  };

  function snapshot() {
    const playbackStatus = state.playback === "playing" ? { label: "Nyxia está hablando", tone: "speaking" } :
      state.playback === "paused" ? { label: "Voz de Nyxia en pausa", tone: "idle" } : null;
    const status = active() ? { label: labels[state.loopState], tone: state.loopState === "standby" ? "recording" : state.loopState === "speaking" ? "speaking" : "busy" }
      : state.pending === "confirm" ? { label: "Generando la voz de Nyxia", tone: "busy" }
      : playbackStatus ?? (state.outputError ? { label: "Hay un problema que revisar", tone: "error" }
        : state.preview ? { label: "Respuesta lista para autorizar su voz", tone: "idle" } : null);
    return { ...state, desktopApp: ports.desktopApp(), disabled: ports.isDisabled(), active: active(),
      loopLabel: labels[state.loopState], statusLabel: status?.label ?? "", statusTone: status?.tone ?? "",
      canReviewTranscript: canReviewTranscript() };
  }

  function discardOutput() {
    if (state.output) {
      const url = state.output.url;
      state.output = null;
      const audio = document.getElementById("alice-voice-output-player");
      if (audio instanceof HTMLAudioElement) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      URL.revokeObjectURL(url);
    }
    state.playback = "ready";
  }

  function clearOutput() {
    ++previewGeneration;
    const oldPreview = state.preview;
    state.preview = null;
    if (oldPreview && state.pending !== "confirm" && state.pending !== "cancel") {
      void ports.cancel(oldPreview.requestId).catch(() => undefined);
    }
    state.pending = null;
    discardOutput();
  }

  function stopPlayback() {
    if (player) {
      player.onended = null;
      try { player.stop(); } catch { /* Playback already ended. */ }
      player.disconnect();
      player = null;
    }
    finishPlayback?.();
    finishPlayback = null;
  }

  function closeContext() {
    const output = context;
    context = null;
    if (output) void output.close().catch(() => undefined);
  }

  async function startLoop() {
    if (locked() || context) return;
    update({ loopError: "", notice: "", lastTurn: null, ignored: null });
    let output: AudioContext;
    try {
      output = new AudioContext();
      context = output;
    } catch (error) {
      update({ loopError: `No se pudo preparar la salida de audio: ${String(error)}` });
      return;
    }
    const { device, sensitivity, directSignal, duckSpotify } = microphonePreferences();
    const ready = output.resume();
    loop = new VoiceLoop({
      authorize: async () => {
        await ready;
        if (disposed || context !== output) throw Error("La preparación de voz se canceló.");
        clearOutput();
        ports.invalidateReview();
        return ports.start(spotifyDuckingAvailable(ports.desktopApp()) && duckSpotify);
      },
      revoke: ports.stop,
      capture: (recorded, quiet, error) => new VoiceCapture({
        onStarted: () => undefined, onElapsed: () => undefined,
        onRecorded: (recording, seconds) => recorded(recording, { recordedSeconds: seconds }), onQuiet: quiet, onError: error,
      }, undefined, true, { deviceId: device, sensitivity, directSignal }),
      transcribe: async (recording, id) => ports.transcribe(bytesToBase64(new Uint8Array(await recording.arrayBuffer())), recording.type, id),
      respond: ports.respond,
      synthesize: (turn, id) => ports.speak(turn.exchangeId, id),
      play: async (result, started) => {
        if (context !== output) throw Error("La salida de audio está cerrada.");
        const bytes = Uint8Array.from(atob(result.audioBase64), character => character.charCodeAt(0));
        const buffer = await output.decodeAudioData(bytes.buffer);
        if (context !== output || disposed || output.state === "closed") return;
        return new Promise<void>((resolve, reject) => {
          const node = output.createBufferSource();
          node.buffer = buffer;
          node.connect(output.destination);
          player = node;
          finishPlayback = resolve;
          node.onended = stopPlayback;
          try { node.start(); started?.(); }
          catch (cause) {
            finishPlayback = null;
            stopPlayback();
            reject(cause);
          }
        });
      },
      stopPlayback,
      onNotice: notice => update({ notice }),
      onTurnObserved: lastTurn => update({ lastTurn }),
      onIgnoredTakeObserved: ignored => update({ ignored }),
      onState: (loopState, message) => {
        if (loopState === "idle" || loopState === "error") closeContext();
        const feedback = message ? (loopState === "error" ? { loopError: message } : { notice: message }) : {};
        update({ loopState, ...feedback });
      },
    });
    await loop.start();
  }

  async function prepareOutput(exchangeId: string) {
    if (disposed || !ports.desktopApp() || active() || state.pending || !exchangeId
      || ports.isDisabled()) return;
    clearOutput();
    const token = ++previewGeneration;
    update({ pending: "preview", outputError: "" });
    try {
      const preview = await ports.preview(exchangeId);
      if (disposed || token !== previewGeneration) {
        void ports.cancel(preview.requestId).catch(() => undefined);
        return;
      }
      update({ preview });
    } catch (error) {
      if (token === previewGeneration) update({ outputError: `No se pudo preparar la voz: ${String(error)}` });
    } finally {
      if (token === previewGeneration) update({ pending: null });
    }
  }

  async function decideOutput(confirm: boolean) {
    const preview = state.preview;
    if (locked() || !preview || (confirm && !preview.canConfirm)) return;
    const token = ++previewGeneration;
    update({ pending: confirm ? "confirm" : "cancel", outputError: "" });
    try {
      if (confirm) {
        const { audioBase64, mimeType, ...metadata } = await ports.confirm(preview.requestId);
        if (disposed || token !== previewGeneration) return;
        const bytes = Uint8Array.from(atob(audioBase64), character => character.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
        update({ output: { ...metadata, url }, playback: "ready", preview: null });
      } else {
        await ports.cancel(preview.requestId);
        if (token === previewGeneration) update({ preview: null });
      }
    } catch (error) {
      if (token === previewGeneration) update({ preview: confirm ? null : preview,
        outputError: `${confirm ? "No se pudo generar la voz" : "No se pudo descartar la vista previa de voz"}: ${String(error)}` });
    } finally {
      if (token === previewGeneration) update({ pending: null });
    }
  }

  function dispatch(action: unknown) {
    if (disposed || !action || typeof action !== "object") return false;
    const { type, value, exchangeId } = action as Record<string, unknown>;
    switch (type) {
      case "listen": if (active()) loop?.stop(); else void startLoop(); break;
      case "sendVoiceTake": if (state.loopState === "standby") loop?.finishTurn(true); break;
      case "reviewTranscript": {
        if (!canReviewTranscript()) break;
        const transcript = value === "ignored"
          ? (state.ignored?.reason === "notAddressed" ? state.ignored.transcript : "")
          : (value === "attended" ? state.lastTurn?.transcript : "");
        if (!transcript?.trim()) break;
        if (active()) loop?.stop();
        ports.setDraft([ports.getDraft().trimEnd(), transcript.trim()].filter(Boolean).join("\n"));
        update({ notice: "Transcripción en el borrador. Corregila y pulsá «Revisar mensaje»." });
        break;
      }
      case "preview": if (typeof exchangeId === "string") void prepareOutput(exchangeId); break;
      case "cancel": void decideOutput(false); break;
      case "confirm": void decideOutput(true); break;
      case "focusOutput":
        requestAnimationFrame(() => {
          if (disposed) return;
          const panel = document.getElementById("alice-voice-output-panel");
          panel?.scrollIntoView({ behavior: "smooth", block: "center" });
          panel?.focus({ preventScroll: true });
        });
        break;
      case "playback":
        if (state.output && (value === "playing" || value === "paused")) update({ playback: value });
        break;
      case "discardOutput": discardOutput(); update({}); break;
      case "outputPlaybackError":
        if (state.output) {
          discardOutput();
          update({ outputError: "El audio temporal no pudo reproducirse y fue descartado." });
        }
        break;
      default: return false;
    }
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    loop?.stop();
    stopPlayback();
    closeContext();
    clearOutput();
  }

  return { snapshot, dispatch, dispose };
}
