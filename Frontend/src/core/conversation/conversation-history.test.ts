import { describe, expect, it } from "vitest";
import { visibleAnswer, messagesFromConversationHistory, parseConversationHistorySnapshot } from "./conversation-history";

const exchange = {
  exchangeId: "123e4567-e89b-42d3-a456-426614174000",
  responseId: "local:2026-09-04T14:00:00Z",
  userText: "Pregunta real",
  assistantText: "Respuesta real",
  createdAt: "2026-09-04T14:00:00Z",
  provider: "ollama",
  model: "qwen3.5:4b",
  source: "assistantConversation",
};

describe("historial durable de conversación", () => {
  it("acepta intercambios persistentes sin promoverlos a recuerdo", () => {
    const snapshot = parseConversationHistorySnapshot({
      schemaVersion: 1,
      state: "ready",
      storageExists: true,
      revisionId: "123e4567-e89b-42d3-a456-426614174001",
      updatedAt: "2026-09-04T14:00:00Z",
      exchanges: [exchange],
      exchangeCount: 1,
      messageCount: 2,
      maximumExchanges: 1000,
      persisted: true,
      automaticMemoryPromotion: false,
      error: null,
    });

    expect(messagesFromConversationHistory(snapshot)).toHaveLength(2);
    expect(snapshot.automaticMemoryPromotion).toBe(false);

    const oldGemma = { ...snapshot.exchanges[0]!, provider: "Gemma local · llama.cpp",
      assistantText: "Conocimiento interno no verificado:\n\nSegún la ficha, fue ayer." };
    const restored = messagesFromConversationHistory({ ...snapshot, exchanges: [oldGemma] });
    expect(restored[1]?.text).toBe("Según la ficha, fue ayer.");
    expect(oldGemma.assistantText).toContain("Conocimiento interno no verificado:");
  });

  it("bloquea conteos, fuentes o promociones inventadas", () => {
    const base = {
      schemaVersion: 1,
      state: "ready",
      storageExists: true,
      revisionId: "123e4567-e89b-42d3-a456-426614174001",
      updatedAt: "2026-09-04T14:00:00Z",
      exchanges: [exchange],
      exchangeCount: 1,
      messageCount: 2,
      maximumExchanges: 1000,
      persisted: true,
      automaticMemoryPromotion: false,
      error: null,
    };
    expect(() => parseConversationHistorySnapshot({ ...base, messageCount: 3 })).toThrow(/conteos/);
    expect(() => parseConversationHistorySnapshot({ ...base, automaticMemoryPromotion: true })).toThrow(/garantías/);
    expect(() => parseConversationHistorySnapshot({ ...base, exchanges: [{ ...exchange, source: "modelMemory" }] })).toThrow(/source/);
    expect(() => parseConversationHistorySnapshot({ ...base, exchanges: [exchange, { ...exchange, exchangeId: "123e4567-e89b-42d3-a456-426614174002" }], exchangeCount: 2, messageCount: 4 })).toThrow(/responseId/);
  });
});

it("oculta solo la huella técnica completa y conserva la referencia", () => {
  const line = "SHA-256: " + "a".repeat(64);
  expect(visibleAnswer("Ficha [F1]\n" + line + "\nFuente: datos.md\n" + line)).toBe("Ficha [F1]\nFuente: datos.md");
  expect(visibleAnswer("Explicá SHA-256: abc")).toBe("Explicá SHA-256: abc");
});
