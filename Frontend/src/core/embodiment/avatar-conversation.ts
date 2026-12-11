import { conversationSnapshot, subscribeToConversation } from "../conversation/conversation-session";

type ConversationActivity = Pick<ReturnType<typeof conversationSnapshot>, "pending" | "retrieval" | "messages">;

export function avatarConversationActivity({ pending, retrieval, messages }: ConversationActivity) {
  if (pending) return { phase: "processing", label: "Conversación · procesando el turno" } as const;
  if (retrieval.phase === "prepared" && retrieval.queryPresent) {
    return { phase: "consultation", label: "Conversación · consulta preparada" } as const;
  }
  if (retrieval.phase === "responded" && retrieval.contextMode === "full" && retrieval.responseId && retrieval.count > 0) {
    const label = retrieval.count === 1 ? "1 ficha incluida como contexto" : retrieval.count + " fichas incluidas como contexto";
    return { phase: "response", label: "Última respuesta · " + label } as const;
  }
  if (messages.at(-1)?.role === "assistant") {
    return { phase: "response", label: "Conversación · última respuesta disponible" } as const;
  }
  return { phase: "idle", label: "Conversación · en reposo" } as const;
}

export function mountAvatarConversation(host: HTMLElement) {
  const badge = document.createElement("p");
  badge.className = "avatar-conversation-status";
  badge.setAttribute("role", "status");
  const dock = host.closest(".avatar-viewer-shell")?.querySelector(".avatar-control-dock");
  (dock ?? host).append(badge);
  const update = () => {
    const activity = avatarConversationActivity(conversationSnapshot());
    if (badge.dataset.phase !== activity.phase || badge.textContent !== activity.label) {
      badge.dataset.phase = activity.phase;
      badge.textContent = activity.label;
    }
  };
  const unsubscribe = subscribeToConversation(update);
  update();
  return {
    get processing() { return badge.dataset.phase === "processing"; },
    dispose() { unsubscribe(); badge.remove(); },
  };
}
