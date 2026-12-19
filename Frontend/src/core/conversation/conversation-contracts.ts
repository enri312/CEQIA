import type { WorkingMemorySnapshot } from "../memory/working-memory";
import type { ConversationHistorySnapshot } from "./conversation-history";
import type { ConversationBehaviorSettings } from "./behavior-settings";
import type { LocalVersion, PayloadWindow } from "./cloud-payload";

export const PUBLIC_WEB_RESPONSE_PREFIX = "public-web:";

export function isPublicWebCommand(message: string) {
  return /^\/leer-web(?:\s|$)/u.test(message.trim());
}

export type ConversationMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  model?: string;
  exchangeId?: string;
};

export type CloudStatus = {
  providers: CloudProvider[];
};

export type CloudProvider = { id: string; label: string; configured: boolean; defaultModel: string; protocol: string; retentionMode: string };

export type CloudRequest = {
  localVersions?: LocalVersion[];
  avatarText?: true;
  behavior?: ConversationBehaviorSettings;
  voiceSessionId?: string;
  message: string;
  payload: string;
  provider: string;
  model: string;
  historyCount: number;
  memoryCount: number;
};

// Keep this proof in the WebView. Only the reviewed request goes to Tauri.
export type SendAuthorization = {
  window?: PayloadWindow;
  verifyReview: () => void;
};

export type CloudResponse = {
  workspaceProposal?: unknown;
  memoryContextMode?: "none" | "full" | "limited";
  text: string;
  provider: string;
  model: string;
  responseId: string;
  inputTokens: number;
  outputTokens: number;
  workingMemory: WorkingMemorySnapshot | null;
  workingMemoryError: string | null;
  conversationHistory: ConversationHistorySnapshot | null;
  conversationHistoryError: string | null;
};

export type HybridRetrievalCandidate = { id: string; text: string };

export type HybridRetrievalRequest = {
  query: string;
  candidates: HybridRetrievalCandidate[];
};

export type HybridRetrievalPreview = {
  matches: { id: string; rank: number; reason: string }[];
  model: string;
  elapsedMs: number;
  persisted: boolean;
  truthVerified: boolean;
  requiresOwnerReview: boolean;
  trimmedCandidates: boolean;
};
