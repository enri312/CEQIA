import { observationSnapshot } from "../governance/observation-session";
import { assessRetrievalOutcome } from "../memory/memory-session";
import { appData, desktopApp, toggleObservation } from "../navigation/app-sources";
import { navigate } from "../navigation/app-session";
import { conversationSnapshot, observeConversationRetrieval, setConversationDraft } from "./conversation-session";
import { createConversationPage, type CauseFollowupState, type LocalMemoryChoice, type ConversationPageInputs } from "./conversation-page-controller";
import {
  confirmConversationLearning, previewConversationLearning, previewHybridMemoryRetrieval, sendConversationTurn,
} from "./conversation-transport";
import type { VisionInput } from "./vision-session";

export function conversationInputs() {
  const { catalog, learning } = appData();
  const { cloudStatus, cloudSelection, draft, showFullHistory, messages, pending, retrieval } = conversationSnapshot();
  const { grant, foregroundContext } = observationSnapshot();
  return {
    desktopApp, draft, showFullHistory, status: cloudStatus, provider: cloudSelection.provider, model: cloudSelection.model,
    messages, memories: catalog.conversationalMemories, cloudPending: pending, foregroundContext, observationEnabled: Boolean(grant),
    retrievedMemoryCount: retrieval.count, onDraftChange: setConversationDraft, onToggleObservation: toggleObservation,
    onOpenSettings: () => navigate("configuracion"),
    automaticLearning: learning.automaticMemory ? {
      enabled: learning.automaticMemory.enabled, count: learning.automaticMemory.activeCount,
      phase: learning.automaticPhase, onOpen: () => navigate("memoria"),
    } : undefined,
  };
}

const causeFollowup: CauseFollowupState = {};
const localMemory: LocalMemoryChoice = {};

export function createAppConversation(
  getInputs: () => ReturnType<typeof conversationInputs> & Pick<ConversationPageInputs, "voice">,
  onChange: () => void,
  { capture = async () => undefined, avatarText = false }: { capture?: () => Promise<VisionInput | undefined>; avatarText?: boolean } = {},
) {
  return createConversationPage(() => ({
    ...getInputs(),
    onSend: (request, ids, retrieval, authorization) => sendConversationTurn(request, ids, retrieval, capture, authorization),
    onMemoryRetrieval: observeConversationRetrieval,
    onHybridRetrieve: previewHybridMemoryRetrieval,
    onPreviewConversationLearning: previewConversationLearning,
    onConfirmConversationLearning: confirmConversationLearning,
    onRetrievalOutcome: assessRetrievalOutcome,
  }), onChange, { causeFollowup, avatarText, localMemory });
}
