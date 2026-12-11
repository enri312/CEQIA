import { isTauri } from "@tauri-apps/api/core";
import { conversationInputs, createAppConversation } from "../conversation/conversation-app";
import type { CloudResponse } from "../conversation/conversation-contracts";
import { subscribeToConversation } from "../conversation/conversation-session";

export function mountAvatarChat(host: HTMLElement, options: {
  onResponse?: (response: CloudResponse) => void;
  localAction?: (message: string) => string | null;
} = {}) {
  if (!isTauri()) return { dispose() {} };

  const panel = document.createElement("details");
  panel.className = "avatar-chat";
  const summary = document.createElement("summary");
  summary.textContent = "Conversar por texto";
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
  form.append(label, reviewButton, context, status, response);
  panel.append(summary, form);

  let draft = "";
  let disposed = false;
  const voice = { active: false, pending: null, statusLabel: "", statusTone: "idle" };
  const page = createAppConversation(() => ({
    ...conversationInputs(), draft, voice,
    onDraftChange: value => { draft = value; input.value = value; },
    foregroundContext: null, observationEnabled: false,
  }), update, { avatarText: true });

  function update() {
    if (disposed) return;
    const state = page.textReview();
    input.disabled = state.busy;
    reviewButton.disabled = state.busy;
    authorize.disabled = state.busy || !state.available;
    context.hidden = state.payload === undefined || !state.available;
    if (!context.hidden) {
      heading.textContent = state.engine + " · " + state.memoryCount + (state.memoryCount === 1 ? " ficha en la revisión" : " fichas en la revisión");
    }
    const reviewPayload = context.hidden ? "" : state.payload ?? "";
    if (preview.textContent !== reviewPayload) preview.textContent = reviewPayload;
    status.textContent = state.busy ? "CEQIA está respondiendo…" : state.error || state.protectionNotice
      || (state.available ? "" : "Seleccioná Gemma local en Configuración para conversar.");
  }

  input.addEventListener("input", () => page.dispatch({ type: "draft", value: input.value }));
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (page.textReview().busy || !input.value.trim()) return;
    const local = options.localAction?.(input.value.trim());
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
    response.textContent = "";
    const answer = await page.authorizeText();
    if (answer && !disposed) {
      response.textContent = answer.text;
      options.onResponse?.(answer);
    }
  });

  host.append(panel);
  const unsubscribe = subscribeToConversation(update);
  update();
  return {
    dispose() {
      disposed = true;
      unsubscribe();
      page.dispose();
      panel.remove();
    },
  };
}
