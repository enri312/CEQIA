import { confirmVoiceApp } from "./voice-app-dialog";
import { buildIdentificationSnapshot, type IdentificationInputs } from "../cognitive/identification";
import { microphonePreferences, spotifyDuckingAvailable } from "./microphone-preferences";
import { InputTakePreview } from "./input-take-preview";
import { VoiceCapture } from "./voice-capture";
import { bytesToBase64, type VoiceTurnTranscript } from "./voice-input";
import { VoiceLoop, type VoiceIgnoredTakeObservation, type VoiceLoopState, type VoiceTurnObservation } from "./voice-loop";
import { playPcm, type SessionAudio } from "./live-audio";
import type { VoiceOutputPreview, VoiceOutputResult } from "./voice-output";

type VoicePorts = {
  onMeter?: (meter: AnalyserNode | null) => void;
  desktopApp: () => boolean;
  isDisabled: () => boolean;
  getDraft: () => string;
  setDraft: (value: string) => void;
  invalidateReview: () => void;
  prepareReply?: (id: string) => Promise<void>;
  start: (duckSpotify: boolean, personal?: (enabled: boolean) => void) => Promise<string>;
  stop: (id: string) => Promise<void>;
  transcribe: (audio: string, mime: string, session?: string, confirmation?: boolean) => Promise<VoiceTurnTranscript>;
  respond: (text: string, session: string) => Promise<{ exchangeId: string }>;
  speak: (exchange: string, session: string) => Promise<SessionAudio>;
  preview: (exchange: string) => Promise<VoiceOutputPreview>;
  confirm: (request: string) => Promise<VoiceOutputResult>;
  cancel: (request: string) => Promise<void>;
};

export const TRANSCRIPTION_TEST_TTL_MS = 30 * 60 * 1000;

const labels: Record<VoiceLoopState, string> = {
  idle: "Escucha de CEQIA", preparing: "Preparando la escucha…", arming: "Preparando micrófono y filtro…",
  standby: "Escuchando · di CEQIA y tu frase", transcribing: "Entendiendo tu frase…", thinking: "CEQIA está respondiendo…",
  synthesizing: "Preparando la voz…", speaking: "CEQIA está hablando", interrupting: "Te escucho…", error: "La sesión se detuvo",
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
    testPhase: "idle" as "idle" | "recording" | "transcribing" | "ready" | "error",
    testTake: null as { url: string; text: string; model: string; expiresAt: number } | null,
    testError: "",
    pending: null as "preview" | "confirm" | null,
    output: null as (Omit<VoiceOutputResult, "audioBase64" | "mimeType"> & { url: string }) | null,
    playback: "ready" as "ready" | "playing" | "paused", outputError: "",
  };
  let disposed = false;
  const testPreview = new InputTakePreview();
  let testCapture: VoiceCapture | null = null;
  let testTimer: ReturnType<typeof setTimeout> | null = null;
  let testGeneration = 0;
  let previewGeneration = 0;
  let loop: VoiceLoop | null = null;
  let context: AudioContext | null = null;
  let meter: AnalyserNode | null = null;
  let player: AudioBufferSourceNode | null = null;
  let finishPlayback: (() => void) | null = null;
  const active = () => state.loopState !== "idle" && state.loopState !== "error";
  const testing = () => state.testPhase === "recording" || state.testPhase === "transcribing";
  const locked = () => disposed || !ports.desktopApp() || ports.isDisabled() || active() || testing() || Boolean(state.pending);
  const canReviewTranscript = () => !disposed && ports.desktopApp() && !ports.isDisabled()
    && !state.pending && !testing() && (!active() || state.loopState === "standby");
  const update = (values: Partial<typeof state>) => {
    Object.assign(state, values);
    if (!disposed) onChange();
  };

  function snapshot() {
    if (state.testTake && Date.now() >= state.testTake.expiresAt) discardTest(false);
    const playbackStatus = state.playback === "playing" ? { label: "CEQIA está hablando", tone: "speaking" } :
      state.playback === "paused" ? { label: "Voz de CEQIA en pausa", tone: "idle" } : null;
    const status = active() ? { label: labels[state.loopState], tone: (state.loopState === "standby" || state.loopState === "interrupting") ? "recording" : state.loopState === "speaking" ? "speaking" : "busy" }
      : state.pending === "confirm" ? { label: "Generando la voz de CEQIA", tone: "busy" }
      : playbackStatus ?? (state.outputError ? { label: "La voz no pudo reproducirse", tone: "error" } : null);
    return { ...state, desktopApp: ports.desktopApp(), disabled: ports.isDisabled(), active: active(),
      loopLabel: labels[state.loopState], statusLabel: status?.label ?? "", statusTone: status?.tone ?? "",
      canReviewTranscript: canReviewTranscript() };
  }

  function discardTest(notify = true) {
    ++testGeneration;
    testCapture?.cancel();
    testCapture = null;
    if (testTimer !== null) clearTimeout(testTimer);
    testTimer = null;
    const player = state.testTake && typeof document !== "undefined"
      ? document.getElementById("ceqia-transcription-test-player") as HTMLAudioElement | null : null;
    testPreview.clear(player);
    const cleared = { testTake: null, testPhase: "idle" as const, testError: "" };
    if (notify) update(cleared); else Object.assign(state, cleared);
  }

  async function startTranscriptionTest() {
    if (locked()) return;
    discardTest(false);
    const token = testGeneration;
    update({ testPhase: "recording" });
    const { device, sensitivity, directSignal } = microphonePreferences();
    const current = () => !disposed && token === testGeneration;
    const fail = (error: string) => {
      if (current()) {
        discardTest(false);
        update({ testPhase: "error", testError: error });
      }
    };
    testCapture = new VoiceCapture({
      onStarted: () => undefined, onElapsed: () => undefined,
      onRecorded: (take) => {
        if (!current()) return;
        testCapture = null;
        const expiresAt = Date.now() + TRANSCRIPTION_TEST_TTL_MS;
        testTimer = setTimeout(() => { if (current()) discardTest(); }, TRANSCRIPTION_TEST_TTL_MS);
        update({ testPhase: "transcribing" });
        void (async () => {
          try {
            const bytes = new Uint8Array(await take.arrayBuffer());
            if (!current()) return;
            const result = await ports.transcribe(bytesToBase64(bytes), take.type);
            if (!current()) return;
            if (Date.now() >= expiresAt) { discardTest(); return; }
            const url = testPreview.replace(take, current);
            if (url) update({ testPhase: "ready", testTake: { url,
              text: result.noSpeech ? "" : result.text, model: result.model, expiresAt } });
          } catch (error) { fail(String(error)); }
        })();
      },
      onError: fail,
    }, undefined, false, { deviceId: device, sensitivity, directSignal });
    try { await testCapture.start(); } catch (error) { fail(String(error)); }
  }

  function discardOutput() {
    if (state.output) {
      const url = state.output.url;
      state.output = null;
      const audio = document.getElementById("ceqia-voice-output-player");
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
    if (meter) {
      meter.disconnect();
      meter = null;
      ports.onMeter?.(null);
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
    let quickTurn = false;
    loop = new VoiceLoop({
      authorize: async () => {
        await ready;
        if (disposed || context !== output) throw Error("La preparación de voz se canceló.");
        clearOutput();
        ports.invalidateReview();
        return ports.start(spotifyDuckingAvailable(ports.desktopApp()) && duckSpotify, enabled => { quickTurn = enabled; });
      },
      revoke: ports.stop,
      capture: (recorded, quiet, error) => new VoiceCapture({
        onStarted: () => undefined, onElapsed: () => undefined,
        onRecorded: (recording, seconds) => recorded(recording, { recordedSeconds: seconds }), onQuiet: quiet, onError: error,
      }, undefined, true, { deviceId: device, sensitivity, directSignal, quickTurn }),
      captureInterruption: (recorded, speech, error) => new VoiceCapture({
        onStarted: () => undefined, onElapsed: () => undefined,
        onRecorded: (recording, seconds) => recorded(recording, { recordedSeconds: seconds }),
        onInterruption: speech,
        onQuiet: () => error("No se conservó la interrupción."),
        onError: error,
      }, undefined, true, { deviceId: device, sensitivity, directSignal }),
      transcribe: async (recording, id, confirmation) => {
        const audio = bytesToBase64(new Uint8Array(await recording.arrayBuffer()));
        return confirmation ? ports.transcribe(audio, recording.type, id, true) : ports.transcribe(audio, recording.type, id);
      },
      confirmApp: confirmVoiceApp,
      prepareReply: ports.prepareReply,
      respond: ports.respond,
      synthesize: (turn, id) => ports.speak(turn.exchangeId, id),
      play: async (result, started, signal) => {
        if (context !== output) throw Error("La salida de audio está cerrada.");
        if (result instanceof ReadableStream) {
          const analyser = ports.onMeter ? output.createAnalyser() : null;
          if (analyser) {
            analyser.fftSize = 512;
            analyser.connect(output.destination);
            meter = analyser;
            ports.onMeter?.(meter);
          }
          try {
            await playPcm(result, output, analyser ?? output.destination, started, signal);
          } finally {
            if (analyser && meter === analyser) {
              meter.disconnect();
              meter = null;
              ports.onMeter?.(null);
            }
          }
          return;
        }
        const bytes = Uint8Array.from(atob(result.audioBase64), character => character.charCodeAt(0));
        const buffer = await output.decodeAudioData(bytes.buffer);
        if (signal?.aborted || context !== output || disposed || output.state === "closed") return;
        return new Promise<void>((resolve, reject) => {
          const node = output.createBufferSource();
          node.buffer = buffer;
          if (ports.onMeter) {
            meter = output.createAnalyser();
            meter.fftSize = 512;
            node.connect(meter).connect(output.destination);
            ports.onMeter(meter);
          } else node.connect(output.destination);
          player = node;
          finishPlayback = resolve;
          node.onended = () => { if (player === node) stopPlayback(); };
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

  async function playApprovedOutput(requestId: string, token: number) {
    const { audioBase64, mimeType, ...metadata } = await ports.confirm(requestId);
    if (disposed || token !== previewGeneration) return;
    const bytes = Uint8Array.from(atob(audioBase64), character => character.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    update({ output: { ...metadata, url }, playback: "ready" });
  }

  async function prepareOutput(exchangeId: string) {
    if (disposed || !ports.desktopApp() || active() || testing() || state.pending || !exchangeId
      || ports.isDisabled()) return;
    clearOutput();
    const token = ++previewGeneration;
    update({ pending: "preview", outputError: "" });
    try {
      const preview = await ports.preview(exchangeId);
      if (disposed || token !== previewGeneration || ports.isDisabled() || active() || testing()) {
        void ports.cancel(preview.requestId).catch(() => undefined);
        return;
      }
      if (preview.exchangeId !== exchangeId) {
        void ports.cancel(preview.requestId).catch(() => undefined);
        throw Error("La vista previa no corresponde a la respuesta elegida.");
      }
      if (!preview.canConfirm) {
        void ports.cancel(preview.requestId).catch(() => undefined);
        throw Error(preview.configuration === "missingApiKey"
          ? "Falta configurar la clave de Fish Audio."
          : "Falta seleccionar el perfil de voz de CEQIA.");
      }
      update({ pending: "confirm" });
      await playApprovedOutput(preview.requestId, token);
    } catch (error) {
      if (token === previewGeneration) update({ outputError: `${state.pending === "confirm" ? "No se pudo generar la voz" : "No se pudo preparar la voz"}: ${String(error)}` });
    } finally {
      if (token === previewGeneration) update({ pending: null });
    }
  }

  function dispatch(action: unknown) {
    if (disposed || !action || typeof action !== "object") return false;
    const { type, value, exchangeId } = action as Record<string, unknown>;
    switch (type) {
      case "listen": if (active()) loop?.stop(); else void startLoop(); break;
      case "startTranscriptionTest": if (!locked()) void startTranscriptionTest(); break;
      case "finishTranscriptionTest": testCapture?.finish(); break;
      case "discardTranscriptionTest": discardTest(); break;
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
      case "play": if (typeof exchangeId === "string") void prepareOutput(exchangeId); break;
      case "focusOutput":
        requestAnimationFrame(() => {
          if (disposed) return;
          const panel = document.getElementById("ceqia-voice-output-panel");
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
    discardTest(false);
    loop?.stop();
    stopPlayback();
    closeContext();
    clearOutput();
  }

  return { snapshot, dispatch, dispose, stop: () => loop?.stop() };
}
