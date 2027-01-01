import { createConversationVoice } from "../voice/conversation-voice-controller";
import {
  prepareVoiceReply, startVoiceSession, stopVoiceSession, transcribeVoiceTurn, speakVoiceSession,
  previewVoiceOutput, confirmVoiceOutput, cancelVoiceOutput,
} from "../conversation/conversation-transport";
import type { CloudResponse } from "../conversation/conversation-contracts";
import { lipFrame } from "./avatar-reaction";

export function avatarLive(panel: HTMLDetailsElement, controls: HTMLElement, ports: {
  busy: () => boolean;
  begin: () => void;
  draft: () => string;
  edit: (text: string) => void;
  respond: (text: string, id: string) => Promise<{ exchangeId: string; response: CloudResponse; timeline: boolean }>;
  show: (response: CloudResponse) => void;
  changed: () => void;
}) {
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "avatar-live-toggle";
  toggle.textContent = "Conversación continua";
  const permission = document.createElement("div");
  permission.className = "avatar-live-permission";
  permission.hidden = true;
  const notice = document.createElement("p");
  notice.textContent = "El micrófono seguirá activo. Si registraste tu voz, decí «CEQIA» y esperá «Te escucho» antes de preguntar. CEQIA transcribe en el equipo y guarda la conversación. Cada respuesta, incluidos nombres y fechas, se enviará a Fish Audio y puede consumir saldo. Cerrá el panel para detener la sesión.";
  const start = document.createElement("button");
  start.type = "button";
  start.textContent = "Activar y autorizar Fish Audio";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancelar";
  permission.append(notice,start,cancel);
  const status = document.createElement("div");
  status.className = "avatar-live-status";
  status.setAttribute("role","status");
  const heard = document.createElement("p");
  heard.className = "avatar-live-heard";
  const review = document.createElement("button");
  review.type = "button";
  review.hidden = true;
  review.textContent = "Detener y corregir lo oído";
  controls.append(toggle,permission,status,heard,review);
  let generation = 0;
  let meter: AnalyserNode | null = null;
  const samples = new Uint8Array(512);
  const session = createConversationVoice({
    desktopApp: () => true,
    isDisabled: ports.busy,
    getDraft: ports.draft,
    setDraft: ports.edit,
    invalidateReview: () => {},
    start: startVoiceSession,
    stop: stopVoiceSession,
    transcribe: transcribeVoiceTurn,
    respond: async (text,id) => {
      const token = generation;
      const result = await ports.respond(text,id);
      if (token === generation && panel.open) ports.show(result.response);
      return result;
    },
    prepareReply: prepareVoiceReply,
    speak: speakVoiceSession,
    preview: previewVoiceOutput, confirm: confirmVoiceOutput, cancel: cancelVoiceOutput,
    onMeter: value => { meter = value; },
  }, () => {
    const state=session.snapshot();
    status.dataset.phase = state.loopState;
    toggle.textContent = state.active ? "Apagar micrófono" : "Conversación continua";
    toggle.setAttribute("aria-pressed",String(state.active));
    status.textContent = state.loopError || [state.statusLabel, state.notice].filter(Boolean).join(" · ");
    review.hidden = !state.canReviewTranscript || state.ignored?.reason !== "notAddressed";
    if (state.ignored?.reason === "notAddressed") {
      heard.textContent = "Sin atender. Oí «" + state.ignored.transcript + "»." +
        (state.notice ? "" : " Probá «CEQIA» y tu pregunta.");
    } else {
      const turn = state.lastTurn;
      heard.textContent = !turn ? "" : turn.transcriptionModel === "Orden personal · CPU local"
        ? turn.transcript : "Oí «" + turn.transcript + "»";
    }
    ports.changed();
  });
  function close() {
    generation++;
    permission.hidden = true;
    if (session.snapshot().active) session.stop();
  }
  function onToggle() { if (!panel.open) close(); }
  panel.addEventListener("toggle", onToggle);
  toggle.onclick = () => {
    if (session.snapshot().active) close();
    else if (!ports.busy()) permission.hidden = !permission.hidden;
  };
  cancel.onclick = () => { permission.hidden = true; };
  review.onclick = () => session.dispatch({type:"reviewTranscript", value:"ignored"});
  start.onclick = () => {
    if (ports.busy() || !panel.open || permission.hidden || session.snapshot().active) return;
    permission.hidden = true;
    generation++;
    ports.begin();
    session.dispatch({type:"listen"});
  };
  return {
    get active() {return session.snapshot().active;},
    get playing() {return meter !== null;},
    lips() {
      if (!meter) return { level: 0, bright: 0 };
      meter.getByteTimeDomainData(samples);
      return lipFrame(samples, meter.context.sampleRate);
    },
    disable(blocked:boolean) {
      toggle.disabled = blocked && !session.snapshot().active;
      start.disabled = blocked;
      if (blocked) permission.hidden = true;
    },
    dispose() {
      generation++;
      panel.removeEventListener("toggle", onToggle);
      session.dispose();
    },
  };
}
