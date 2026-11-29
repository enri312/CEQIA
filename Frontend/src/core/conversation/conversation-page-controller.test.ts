import { describe, expect, it, vi } from "vitest";
import { createConversationPage, type ConversationPageInputs } from "./conversation-page-controller";
import type { HybridRetrievalPreview, HybridRetrievalRequest } from "./conversation-contracts";

const unavailable = async (): Promise<never> => { throw new Error("Operación fuera de esta prueba"); };
const external = { voice: null, vision: null, document: null, identification: null };

function preview({ candidates }: HybridRetrievalRequest): HybridRetrievalPreview {
  return {
    matches: candidates.slice(0, 3).map(({ id }, index) => ({ id, rank: index + 1, reason: "Coincidencia de prueba" })),
    model: "gemma", elapsedMs: 1, persisted: false, truthVerified: false, requiresOwnerReview: true,
  };
}

function conversation() {
  const rank = vi.fn(async (request: HybridRetrievalRequest) => preview(request));
  const inputs: ConversationPageInputs = {
    desktopApp: true, provider: "llamacpp", model: "gemma", draft: "¿Qué regla justa aplicarías y cómo la justificarías si dos equipos necesitan el mismo espacio?",
    status: { providers: [{ id: "llamacpp", label: "Gemma", configured: true, defaultModel: "gemma", protocol: "local", retentionMode: "local" }] },
    messages: [{ id: "history", role: "user", text: "El antecedente es privado", createdAt: "2026-11-29T12:00:00Z" }],
    memories: [
      { id: "study:ethics-1", intention: "Ética normativa", studyLearning: true, studyState: "available", studyPasses: 1, studyDomain: "ethics" },
      { id: "study:algebra-1", intention: "El espacio vectorial", studyLearning: true, studyState: "available", studyPasses: 1, studyDomain: "mathematics" },
      { id: "pending", intention: "Regla justa para compartir el espacio", studyLearning: true, studyState: "review", studyPasses: 2 },
      { id: "withdrawn", intention: "Regla justa retirada", studyLearning: true, studyState: "withdrawn", studyPasses: 1 },
      { id: "dormant", intention: "Reserva dormida del espacio", accessibilityStatus: "dormant" },
      { id: "reservation", intention: "Reserva del espacio para dos equipos", memoryStatus: "confirmed" },
      { id: "procedure", intention: "Turnos para reservar el mismo espacio" },
    ],
    observationEnabled: false, foregroundContext: null, voice: { active: false, pending: null, statusLabel: "", statusTone: "idle" },
    onToggleObservation() {}, onDraftChange() {}, onMemoryRetrieval() {}, onOpenSettings() {},
    onHybridRetrieve: rank, onPreviewConversationLearning: unavailable, onConfirmConversationLearning: unavailable,
    onSend: unavailable, onRetrievalOutcome: unavailable,
  };
  return { inputs, rank, page: createConversationPage(() => inputs, () => {}) };
}

describe("autorización de la recuperación en Conversación", () => {
  it("respeta Memoria apagada y deja el historial fuera de la consulta cuando se desmarca", async () => {
    const { inputs, page, rank } = conversation();
    page.dispatch({ type: "memory", included: false });
    page.dispatch({ type: "hybrid" });
    expect(rank).not.toHaveBeenCalled();
    expect(page.snapshot(external).hybridCount).toBe(0);

    page.dispatch({ type: "memory", included: true });
    page.dispatch({ type: "history", included: false });
    page.dispatch({ type: "hybrid" });
    expect(rank).toHaveBeenCalledOnce();
    expect(rank.mock.calls[0][0].query).toBe(inputs.draft);
    expect(rank.mock.calls[0][0].candidates.map(({ id }) => id)).toEqual(["study:ethics-1", "reservation", "procedure"]);
    await vi.waitFor(() => expect(page.snapshot(external).hybridActive).toBe(true));
  });

  it("descarta una búsqueda pendiente cuando se retira el permiso y se vuelve a otorgar", async () => {
    const { page, rank } = conversation();
    let finish: () => void = () => {};
    rank.mockImplementationOnce(request => new Promise(resolve => { finish = () => resolve(preview(request)); }));
    page.dispatch({ type: "hybrid" });
    page.dispatch({ type: "memory", included: false });
    page.dispatch({ type: "memory", included: true });
    finish();
    await vi.waitFor(() => expect(page.snapshot(external)).toMatchObject({ hybridPending: false, hybridActive: false }));
  });

  it("invalida la clasificación y el envío revisado si un recuerdo queda suprimido", async () => {
    const { inputs, page } = conversation();
    const send = vi.fn(unavailable);
    inputs.onSend = send;
    page.dispatch({ type: "hybrid" });
    await vi.waitFor(() => expect(page.snapshot(external).hybridActive).toBe(true));
    page.dispatch({ type: "review" });
    expect(page.snapshot(external).review?.payload).toContain("Reserva del espacio para dos equipos");
    inputs.memories.find(memory => memory.id === "reservation")!.suppressionStatus = "suppressed";
    page.dispatch({ type: "authorize" });
    const current = page.snapshot(external);
    expect(send).not.toHaveBeenCalled();
    expect(current).toMatchObject({ hybridActive: false, review: null });
    expect(current.memoryMatches.map(match => match.title)).not.toContain("Reserva del espacio para dos equipos");
  });
});
