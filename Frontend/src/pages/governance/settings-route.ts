import { invoke, isTauri } from "@tauri-apps/api/core";
import type { RouteOptions, RouteTransport } from "../../core/navigation/view-mount";
import { desktopApp } from "../../core/navigation/app-sources";
import { microphonePreferences, spotifyDuckingAvailable, updateMicrophonePreferences } from "../../core/voice/microphone-preferences";
import { learningSnapshot, toggleAutomaticMemory, toggleSelfStudy } from "../../core/memory/learning-session";
import {
  conversationSnapshot, selectCloudProvider, selectConversationModel, setFullConversationHistory,
} from "../../core/conversation/conversation-session";
import "../../styles/settings-runtime.css";

type Operation = "start" | "stop";
type Runtime = { running: boolean; textOnly: boolean; pending: Operation | null; message: string };
let runtime: Runtime = { running: false, textOnly: false, pending: null, message: "" };
let runtimeRevision = 0;
let settingsReply: ((value: unknown) => void) | undefined;
let learningOperation = { pending: false, error: "" };
let microphoneDevices: { id: string; label: string }[] = [];

function audioInput(message = "") {
  return { type: "audioInput", audioInput: { ...microphonePreferences(), devices: microphoneDevices,
    spotifyDuckingAvailable: spotifyDuckingAvailable(desktopApp), message } };
}

function publish(next: Runtime) {
  runtime = next;
  settingsReply?.({ type: "runtime", runtime });
}

async function readRuntime(command: "local_runtime_status" | "start_local_runtime" | "stop_local_runtime", textOnly?: boolean) {
  const result = await invoke<{ running?: unknown; textOnly?: unknown }>(command, textOnly === undefined ? undefined : { textOnly });
  if (typeof result?.running !== "boolean") throw new Error("Estado de Gemma inválido.");
  return { running: result.running, textOnly: result.running && result.textOnly === true };
}

function createSettingsTransport(): RouteTransport {
  let mountedReply: typeof settingsReply;
  let refreshing = false;
  const dispatch: NonNullable<RouteTransport["dispatch"]> = (raw, reply) => {
    let action;
    try { action = JSON.parse(raw); } catch { return; }
    if (action?.type === "connect") {
      mountedReply = reply;
      settingsReply = reply;
      reply({ type: "runtime", runtime });
      reply({ type: "learning", operation: learningOperation });
      reply(audioInput());
      if (!isTauri() || runtime.pending) return;
      const revision = ++runtimeRevision;
      void readRuntime("local_runtime_status").then(({ running, textOnly }) => {
        if (revision !== runtimeRevision) return;
        if (running && conversationSnapshot().cloudSelection.provider !== "llamacpp") selectCloudProvider("llamacpp");
        publish({ running, textOnly, pending: null, message: "" });
      }).catch(error => {
        if (revision === runtimeRevision) publish({ ...runtime, message: String(error) });
      });
      return;
    }
    if (action?.type === "learning") {
      if (!desktopApp || learningOperation.pending || typeof action.enabled !== "boolean") return;
      const { selfStudy, automaticMemory } = learningSnapshot();
      const update = action.field === "selfStudy" && selfStudy ? toggleSelfStudy
        : action.field === "automatic" && automaticMemory ? toggleAutomaticMemory : null;
      if (!update) return;
      learningOperation = { pending: true, error: "" };
      reply({ type: "learning", operation: learningOperation });
      void update(action.enabled).then(() => {
        learningOperation = { pending: false, error: "" };
      }, cause => {
        learningOperation = { pending: false, error: `No se pudo guardar la preferencia. ${String(cause)}` };
      }).finally(() => settingsReply?.({ type: "learning", operation: learningOperation }));
      return;
    }
    if (action?.type === "audioInput" && desktopApp && isTauri()) {
      const { field, value } = action;
      switch (field) {
        case "device":
          if (typeof value !== "string" || (value && !microphoneDevices.some(item => item.id === value))) return;
          updateMicrophonePreferences({ device: value });
          break;
        case "sensitivity":
          if (value !== "normal" && value !== "soft") return;
          updateMicrophonePreferences({ sensitivity: value });
          break;
        case "directSignal":
          if (typeof value !== "boolean") return;
          updateMicrophonePreferences({ directSignal: value });
          break;
        case "duckSpotify":
          if (typeof value !== "boolean" || !spotifyDuckingAvailable(desktopApp)) return;
          updateMicrophonePreferences({ duckSpotify: value });
          break;
        case "refresh":
          if (refreshing) return;
          refreshing = true;
          reply(audioInput("Consultando micrófonos…"));
          void (async () => {
            try {
              const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(item => item.kind === "audioinput" && item.deviceId);
              if (mountedReply !== reply) return;
              microphoneDevices = inputs.map((item, index) => ({ id: item.deviceId, label: item.label || `Micrófono ${index + 1}` }));
              if (!microphoneDevices.some(item => item.id === microphonePreferences().device)) updateMicrophonePreferences({ device: "" });
              reply(audioInput(inputs.length ? "Lista de micrófonos actualizada." : "No se encontraron micrófonos disponibles."));
            } catch {
              if (mountedReply === reply) reply(audioInput("No se pudo consultar la lista de micrófonos."));
            } finally { refreshing = false; }
          })();
          return;
        default: return;
      }
      reply(audioInput());
      return;
    }
    const selection = conversationSnapshot().cloudSelection;
    if (action?.type === "provider" && typeof action.id === "string" && (!runtime.running || action.id === "llamacpp")) selectCloudProvider(action.id);
    if (action?.type === "model" && typeof action.model === "string" && selection.provider !== "llamacpp") selectConversationModel(action.model);
    if (action?.type === "history" && typeof action.enabled === "boolean") setFullConversationHistory(action.enabled);
    if (action?.type === "runtime" && (action.operation === "start" || action.operation === "stop") && isTauri()) {
      const startInTextMode = action.textOnly === true;
      const operation: Operation = action.operation;
      const start = operation === "start";
      if (start ? runtime.running || runtime.pending : runtime.pending === "stop" || (!runtime.running && runtime.pending !== "start")) return;
      const revision = ++runtimeRevision;
      publish({ ...runtime, pending: operation, message: start ? "Iniciando Gemma… No se activa el micrófono." : "Cerrando el motor propio…" });
      void readRuntime(start ? "start_local_runtime" : "stop_local_runtime", start ? startInTextMode : undefined).then(({ running, textOnly }) => {
        if (revision !== runtimeRevision) return;
        if (running) selectCloudProvider("llamacpp");
        else if (conversationSnapshot().cloudSelection.provider === "llamacpp") selectCloudProvider("ollama");
        publish({ running, textOnly, pending: null, message: running
          ? "Gemma iniciado y seleccionado como proveedor de conversación."
          : "Gemma apagado. Ollama quedó seleccionado, pero no se cargó ningún modelo automáticamente." });
      }).catch(error => {
        if (revision === runtimeRevision) publish({ ...runtime, pending: null, message: String(error) });
      });
    }
  };
  return { dispatch, dispose() {
    if (settingsReply === mountedReply) settingsReply = undefined;
    mountedReply = undefined;
  } };
}

const loadSettings = () => import("../../components/cognitive/state-controls/runtime").then(module => module.loadSettingsPageRuntime());

export const settingsRoute: RouteOptions = {
  renderer: "settings", name: "Configuración", load: loadSettings,
  createTransport: createSettingsTransport,
  configuration() {
    const { cloudStatus, cloudSelection: { provider, model }, showFullHistory } = conversationSnapshot();
    const { selfStudy, automaticMemory } = learningSnapshot();
    return { type: "configure", settings: { desktopApp, provider, model, showFullHistory, providers: cloudStatus.providers,
      selfStudyEnabled: selfStudy?.enabled ?? null, automaticLearningEnabled: automaticMemory?.enabled ?? null } };
  },
};
