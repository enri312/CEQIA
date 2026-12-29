import { transcribeVoiceTurn } from "../conversation/conversation-transport";
import { microphonePreferences } from "../voice/microphone-preferences";
import { VoiceCapture } from "../voice/voice-capture";
import { bytesToBase64 } from "../voice/voice-input";

// The transcript goes only to the editable draft. No automatic action, send or TTS.
export function avatarDictation(panel: HTMLDetailsElement, controls: HTMLElement, ports: {
  beforeCapture: () => void;
  append: (text: string) => void;
  changed: () => void;
}) {
  const button = document.createElement("button");
  const cancel = document.createElement("button");
  const info = document.createElement("span");
  button.type = cancel.type = "button";
  button.className = "avatar-dictate";
  cancel.className = "avatar-cancel-dictation";
  cancel.textContent = "Cancelar";
  info.setAttribute("role", "status");
  controls.append(button, cancel, info);
  let phase: "idle" | "opening" | "recording" | "processing" = "idle";
  let capture: VoiceCapture | undefined;
  let generation = 0;
  let locked = false;

  function render() {
    button.textContent = phase === "recording" ? "Terminar dictado" : "Dictar";
    button.disabled = locked || phase === "opening" || phase === "processing";
    cancel.hidden = phase === "idle";
  }

  function clear(message: string) {
    generation++;
    capture?.cancel();
    capture = undefined;
    phase = "idle";
    info.textContent = message;
    render();
    ports.changed();
  }

  function stop() {
    clear("Dictado cancelado.");
  }
  function onToggle() {
    if (!panel.open && phase !== "idle") stop();
  }
  panel.addEventListener("toggle", onToggle);
  cancel.onclick = stop;
  button.onclick = async () => {
    if (phase === "recording") {
      phase = "processing";
      render();
      capture?.finish();
      return;
    }
    if (locked || phase !== "idle" || !panel.open) return;
    const token = ++generation;
    const current = () => generation === token && panel.open;
    const fail = (error: unknown) => {
      if (current()) clear(String(error));
    };
    phase = "opening";
    info.textContent = "Abriendo el micrófono…";
    render();
    ports.beforeCapture();
    ports.changed();
    try {
      const { device, sensitivity, directSignal } = microphonePreferences();
      capture = new VoiceCapture({
        onStarted() {
          if (!current()) return;
          phase = "recording";
          info.textContent = "Escuchando · 0 s";
          render();
        },
        onElapsed(seconds) {
          if (current()) info.textContent = "Escuchando · " + Math.floor(seconds) + " s";
        },
        onError: fail,
        async onRecorded(take, _seconds, transcribe) {
          if (!current()) return;
          if (!transcribe) return clear("Límite de 60 s. Probá un dictado más corto.");
          phase = "processing";
          info.textContent = "Transcribiendo en el equipo…";
          render();
          try {
            const bytes = new Uint8Array(await take.arrayBuffer());
            if (!current()) return;
            const result = await transcribeVoiceTurn(bytesToBase64(bytes), take.type);
            if (!current()) return;
            if (result.noSpeech) return clear("No detecté voz. Probá de nuevo.");
            clear("Revisá el texto antes de enviarlo.");
            ports.append(result.text.trim());
          } catch (error) { fail(error); }
        },
      }, undefined, false, { deviceId: device, sensitivity, directSignal });
      await capture.start();
    } catch (error) { fail(error); }
  };
  render();
  return {
    get active() { return phase !== "idle"; },
    dismissNotice() { if (phase === "idle") info.textContent = ""; },
    disable(value: boolean) { locked = value; render(); },
    dispose() {
      generation++;
      capture?.cancel();
      panel.removeEventListener("toggle", onToggle);
      button.onclick = cancel.onclick = null;
    },
  };
}
