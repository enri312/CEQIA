import { visibleAnswer } from "../conversation/conversation-history";
import { planAvatarAction, planAvatarPresentation, type AvatarAction, type AvatarPresentation } from "./avatar-brain";
import { avatarLive } from "./avatar-live";
import { avatarDictation } from "./avatar-dictation";
import { avatarVoice } from "./avatar-voice";
import { isTauri } from "@tauri-apps/api/core";
import { conversationInputs, createAppConversation } from "../conversation/conversation-app";
import type { CloudResponse } from "../conversation/conversation-contracts";
import { subscribeToConversation } from "../conversation/conversation-session";

export function mountAvatarChat(host: HTMLElement, options: {
  onResponse?: (response: CloudResponse, plan: AvatarPresentation) => void;
  localAction?: (action: AvatarAction) => string | Promise<string>;
} = {}) {
  if (!isTauri()) return { dispose() {}, voice: null };

  const panel = document.createElement("details");
  panel.className = "avatar-chat";
  const summary = document.createElement("summary");
  summary.textContent = "Conversar por texto o voz";
  const form = document.createElement("form");
  const label = document.createElement("label");
  label.textContent = "Mensaje";
  const input = document.createElement("textarea");
  input.name = "question";
  input.required = true;
  input.rows = 2;
  label.append(input);
  const reviewButton = document.createElement("button");
  reviewButton.type = "submit";
  reviewButton.textContent = "Revisar";
  const context = document.createElement("section");
  context.setAttribute("aria-label", "Contexto del mensaje");
  const heading = document.createElement("p");
  const preview = document.createElement("pre");
  const authorize = document.createElement("button");
  authorize.type = "button";
  authorize.textContent = "Autorizar y enviar";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const response = document.createElement("p");
  response.className = "avatar-chat-response";
  response.setAttribute("aria-live", "polite");
  context.append(heading, preview, authorize);
  const controls = document.createElement("div");
  controls.className = "avatar-message-actions";
  controls.append(reviewButton);
  form.append(label, controls, context, status, response);
  const voice=avatarVoice(form);
  panel.append(summary, form);

  let draft = "";
  let disposed = false;
  let actionPending = false;
  let generation = 0;
  const voiceStatus = { active: false, pending: null, statusLabel: "", statusTone: "idle" };
  const page = createAppConversation(() => ({
    ...conversationInputs(), draft, voice:voiceStatus,
    onDraftChange: value => { draft = value; input.value = value; },
    foregroundContext: null, observationEnabled: false,
  }), update, { avatarText: true });

  const dictation = avatarDictation(panel, controls, {
    beforeCapture() {
      voice.reset();
      page.invalidateReview();
    },
    append(text) {
      input.value = [input.value.trimEnd(), text].filter(Boolean).join(" ");
      input.dispatchEvent(new Event("input"));
      input.focus();
    },
    changed: update,
  });

  const live = avatarLive(panel, controls, {
    busy: () => disposed || actionPending || dictation.active || page.isSending(conversationInputs().cloudPending),
    begin() {
      generation++;
      voice.reset();
      response.textContent = "";
      dictation.dismissNotice();
      page.startVoiceSession();
    },
    draft: () => input.value,
    edit(text) {
      page.setVoiceDraft(text);
      input.focus();
    },
    respond: page.processSpokenTurn,
    show(answer) {
      response.textContent = visibleAnswer(answer.text);
      const current = ++generation;
      const exchange = answer.conversationHistory?.exchanges.find(item => item.responseId === answer.responseId);
      if (exchange) void planAvatarPresentation(exchange.exchangeId,answer.responseId).then(plan => {
        if (!disposed && current === generation && live.active) options.onResponse?.(answer,plan);
      }).catch(() => {});
    },
    changed() { voiceStatus.active = live.active; update(); },
  });

  function update() {
    if (disposed) return;
    const state = page.textReview();
    live.disable(state.busy || actionPending || dictation.active || !state.available);
    dictation.disable(state.busy || actionPending || live.active);
    input.disabled = state.busy || actionPending || dictation.active || live.active;
    reviewButton.disabled = input.disabled;
    authorize.disabled = input.disabled || !state.available;
    context.hidden = state.payload === undefined || !state.available;
    if (!context.hidden) {
      heading.textContent = state.engine + " · " + state.memoryCount + (state.memoryCount === 1 ? " ficha en la revisión" : " fichas en la revisión");
    }
    const topic = !context.hidden && /informes de /i.test(input.value);
    const namesOnly = topic && /^(?:busc[aá]|encontr[aá]) /i.test(input.value.trim());
    const documentReview = !context.hidden && !topic && /\.(?:md|txt)\b/i.test(input.value);
    const memoryReview = !context.hidden && !topic && !documentReview && /\b(?:corregimos|c[oó]digo|fecha|estado|sala|cantidad)\b/i.test(input.value);
    if (memoryReview) heading.textContent += " · NOD puede releer el documento asociado a una corrección aprobada.";
    authorize.textContent = memoryReview ? "Autorizar consulta de recuerdos y NOD" : namesOnly ? "Autorizar búsqueda por nombre"
      : topic || documentReview ? "Autorizar lectura local y cálculo" : "Autorizar y enviar";
    if (documentReview) heading.textContent += " · NOD puede leer los archivos locales indicados para analizar el campo solicitado.";
    const reviewPayload = context.hidden ? "" : state.payload ?? "";
    if (preview.textContent !== reviewPayload) preview.textContent = reviewPayload;
    status.textContent = state.busy ? "CEQIA está respondiendo…" : state.error || state.protectionNotice
      || (state.available ? "" : "Seleccioná Gemma local en Configuración para conversar.");
  }

  input.addEventListener("input", () => page.dispatch({ type: "draft", value: input.value }));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (live.active || dictation.active || actionPending || page.textReview().busy || !input.value.trim()) return;
    dictation.dismissNotice();
    const message = input.value.trim();
    actionPending = true;
    update();
    let local: string | undefined;
    try {
      const action = await planAvatarAction(message);
      if (action && !disposed) local = await options.localAction?.(action);
    } catch {
      if (!disposed) local = "No pude revisar la orden local.";
    } finally {
      actionPending = false;
      update();
    }
    if (disposed) return;
    if (local) {
      page.dispatch({ type: "draft", value: "" });
      response.textContent = local;
      return;
    }
    if (!page.textReview().available) return;
    page.dispatch({ type: "draft", value: input.value });
    page.dispatch({ type: "review" });
  });
  authorize.addEventListener("click", async () => {
    const current = ++generation;
    voice.reset();
    response.textContent = "";
    const answer = await page.authorizeText();
    if (answer && !disposed) {
      response.textContent = visibleAnswer(answer.text);

      const exchange=answer.conversationHistory?.exchanges.find(item=>item.responseId===answer.responseId && item.assistantText===answer.text);
      if(exchange)voice.reset(exchange.exchangeId);
      const plan = exchange
        ? await planAvatarPresentation(exchange.exchangeId, answer.responseId)
        : { responseId: answer.responseId, look: "neutral", source: "neutral" } as const;
      if (!disposed && current === generation) options.onResponse?.(answer, plan);
    }
  });

  host.append(panel);
  const unsubscribe = subscribeToConversation(update);
  update();
  return {
    voice: {
      get playing() { return live.playing || voice.playing; },
      level() { return live.active ? live.level() : voice.level(); },
    },
    dispose() {
      live.dispose();
      dictation.dispose();
      voice.dispose();
      disposed = true;
      unsubscribe();
      page.dispose();
      panel.remove();
    },
  };
}
