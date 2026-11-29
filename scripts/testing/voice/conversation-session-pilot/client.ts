import { invoke } from "@tauri-apps/api/core";
import { buildCloudPayload } from "../../../../Frontend/src/core/conversation/cloud-payload";
import { processMicrophone } from "../../../../Frontend/src/core/voice/noise-pipeline";
import { isVoiceStopCommand } from "../../../../Frontend/src/core/voice/voice-commands";
import { VoiceCapture, type CaptureEnvironment } from "../../../../Frontend/src/core/voice/voice-capture";
import { bytesToBase64, type VoiceTurnTranscript } from "../../../../Frontend/src/core/voice/voice-input";
import type { VoiceOutputResult } from "../../../../Frontend/src/core/voice/voice-output";
import { VoiceLoop, type VoiceLoopState } from "../../../../Frontend/src/core/voice/voice-loop";
import { speakVoiceSession, startVoiceSession, stopVoiceSession, transcribeVoiceTurn } from "../../../../Frontend/src/core/conversation/conversation-transport";
import "./pilot.css";

const start = document.querySelector<HTMLButtonElement>("#listen")!;
const cancel = document.querySelector<HTMLButtonElement>("#check-cancellation")!;
const history: { role: "user" | "assistant"; text: string }[] = [];
const log: object[] = [];
let state: VoiceLoopState = "idle";
let checkingCancellation = false;
let counts = emptyCounts();
let fixture = 0;
let inputContext: AudioContext | null = null;
let lastTranscript = "";
let output: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let resolvePlayback: (() => void) | null = null;

function emptyCounts() {
  return { transcripts: [] as string[], responses: 0, voices: 0, revoked: false };
}
function render() {
  const stopped = state === "idle" && counts.revoked;
  const passed = state === "standby" && !counts.revoked && counts.responses === 2
    && counts.voices === 2 && counts.transcripts.length === 3 && isVoiceStopCommand(lastTranscript);
  const active = state !== "idle" && state !== "error";
  start.textContent = active ? "Apagar micrófono" : "Iniciar escucha";
  start.disabled = checkingCancellation;
  cancel.disabled = checkingCancellation || active;
  document.querySelector("#verdict")!.textContent = passed ? "APROBADA" : stopped ? "REVISAR" : state === "error" ? "ERROR" : "EN CURSO / PREPARADA";
  document.querySelector("#report")!.textContent = JSON.stringify({ passed, state, ...counts, events: log }, null, 2);
}
function append(event: object) { log.push(event); render(); }
function setCheckingCancellation(value: boolean) { checkingCancellation = value; render(); }
function setCancellation(value: object) { document.querySelector("#cancellation-report")!.textContent = JSON.stringify(value, null, 2); }
async function checkCancellation() {
  setCheckingCancellation(true);
  let sessionId: string | undefined;
  try {
    const before = await invoke<{ revisionId: string; messageCount: number }>("conversation_history_status");
    sessionId = (await invoke<{ sessionId: string }>("start_voice_session")).sessionId;
    const message = "Nyxia, explica con varios ejemplos cómo mantener una conversación natural.";
    const payload = buildCloudPayload({
      draft: message, includeHistory: false, includeAssistantDialogue: false, recentHistory: [],
      includeMemory: false, memories: [], includeWindow: false, observationEnabled: false, foregroundContext: null,
    });
    const pending = invoke("send_cloud_message", {
      request: { message, payload, provider: "llamacpp", model: "gemma-4-E2B-it-Q4_K_M",
        voiceSessionId: sessionId, historyCount: 0, memoryCount: 0 },
    }).then(() => ({ rejected: false }), () => ({ rejected: true }));
    await new Promise(resolve => setTimeout(resolve, 50));
    await stopVoiceSession(sessionId);
    const result = await pending;
    const after = await invoke<typeof before>("conversation_history_status");
    const historyUnchanged = before.revisionId === after.revisionId && before.messageCount === after.messageCount;
    setCancellation({ passed: result.rejected && historyUnchanged, rejected: result.rejected,
      historyUnchanged, messagesBefore: before.messageCount, messagesAfter: after.messageCount });
  } catch (error) {
    setCancellation({ passed: false, error: String(error) });
  } finally {
    if (sessionId) await stopVoiceSession(sessionId).catch(() => undefined);
    setCheckingCancellation(false);
  }
}

const environment: CaptureEnvironment = {
  getMicrophone: async () => {
    const index = fixture++;
    const context = new AudioContext({ sampleRate: 48_000 });
    inputContext = context;
    try {
      await context.resume();
      const destination = context.createMediaStreamDestination();
      if (index >= 3) return destination.stream;
      const metadata = await (await fetch("/scripts/testing/voice/.fixtures/fixture-meta.json")).json();
      if (!metadata.ready) throw Error("Prepará las muestras con node scripts/testing/voice/prepare-voice-fixtures.mjs.");
      const response = await fetch(`/scripts/testing/voice/.fixtures/fixture-${index}.wav`);
      const spoken = await context.decodeAudioData(await response.arrayBuffer());
      const padded = context.createBuffer(1, spoken.length + 3 * 48_000, 48_000);
      padded.copyToChannel(spoken.getChannelData(0), 0, 72_000);
      const sample = context.createBufferSource();
      sample.buffer = padded;
      sample.connect(destination);
      sample.start();
      append({ stage: "syntheticCapture", fixture: index, source: metadata.source, microphone: false });
      return destination.stream;
    } catch (error) {
      void context.close().catch(() => undefined);
      throw error;
    }
  },
  createRecorder: stream => new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" }),
  processMicrophone: async (stream, onError, signal) => {
    const input = inputContext;
    try {
      const result = await processMicrophone(stream, onError, signal);
      return { ...result, close: () => { result.close(); void input?.close().catch(() => undefined); } };
    } catch (error) {
      void input?.close().catch(() => undefined);
      throw error;
    }
  },
};
function stopPlayback() {
  const node = source;
  source = null;
  if (node) {
    node.onended = null;
    node.stop();
    node.disconnect();
  }
  const finish = resolvePlayback;
  resolvePlayback = null;
  finish?.();
}

const loop = new VoiceLoop({
  authorize: async () => {
    await output?.resume();
    return startVoiceSession();
  },
  revoke: async id => {
    await stopVoiceSession(id);
    counts.revoked = true;
    append({ stage: "sessionRevoked" });
  },
  capture: (recorded, quiet, error) => new VoiceCapture({
    onStarted: () => {}, onElapsed: () => {}, onRecorded: audio => recorded(audio), onQuiet: quiet, onError: error,
  }, environment, true),
  transcribe: async (audio, id): Promise<VoiceTurnTranscript> => {
    const result = await transcribeVoiceTurn(bytesToBase64(new Uint8Array(await audio.arrayBuffer())), audio.type, id);
    counts.transcripts.push(result.text);
    lastTranscript = result.text;
    append({ stage: "transcribed", text: result.text, model: result.model, durationMs: result.durationMs });
    return result;
  },
  respond: async (text, id) => {
    const payload = buildCloudPayload({ draft: text, includeHistory: history.length > 0,
      includeAssistantDialogue: true, recentHistory: history, includeMemory: false, memories: [],
      includeWindow: false, observationEnabled: false, foregroundContext: null });
    const started = performance.now();
    const result = await invoke<{ text: string; responseId: string; conversationHistory: { exchanges: { responseId: string; exchangeId: string }[] } }>(
      "send_cloud_message", { request: { message: text, payload, provider: "llamacpp", model: "gemma-4-E2B-it-Q4_K_M",
        voiceSessionId: id, historyCount: counts.responses, memoryCount: 0 } },
    );
    const exchange = result.conversationHistory.exchanges.find(item => item.responseId === result.responseId);
    if (!exchange) throw Error("No se registró el intercambio de prueba.");
    counts.responses++;
    history.push({ role: "user", text }, { role: "assistant", text: result.text });
    append({ stage: "responded", text: result.text, durationMs: performance.now() - started });
    return { exchangeId: exchange.exchangeId };
  },
  synthesize: async ({ exchangeId }, id): Promise<VoiceOutputResult> => {
    const started = performance.now();
    const result = await speakVoiceSession(exchangeId, id);
    counts.voices++;
    append({ stage: "synthesized", durationMs: performance.now() - started, characters: result.characterCount });
    return result;
  },
  play: async result => {
    const context = output;
    if (!context) return;
    const audio = Uint8Array.from(atob(result.audioBase64), character => character.charCodeAt(0));
    const buffer = await context.decodeAudioData(audio.buffer);
    if (output !== context) return;
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(context.destination);
    await new Promise<void>(resolve => {
      node.start();
      resolvePlayback = resolve;
      source = node;
      node.onended = stopPlayback;
    });
  },
  stopPlayback,
  onState: (next, error) => {
    state = next;
    if (next === "idle" || next === "error") {
      void output?.close().catch(() => undefined);
      output = null;
    }
    append({ stage: "state", value: next, error });
  },
});

start.onclick = () => {
  if (state !== "idle" && state !== "error") { loop.stop(); return; }
  fixture = 0;
  counts = emptyCounts();
  lastTranscript = "";
  history.length = log.length = 0;
  output = new AudioContext();
  void loop.start();
};
cancel.onclick = () => void checkCancellation();
window.addEventListener("pagehide", () => loop.stop());
render();
