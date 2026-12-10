import { describe, expect, it, vi } from "vitest";
import fixture from "../../../../evals/fixtures/memory-historical.json";
import { retrieveMemories } from "../memory/memory-retrieval";
import { buildCloudPayload } from "./cloud-payload";
import { normalizeCalendarDate } from "./memory-dates";

const records = fixture.records.map(record => ({
  id: record.id, intention: record.title, summary: record.text,
  memoryType: "semantic" as const, memoryStatus: "confirmed" as const,
}));

describe("vigencia histórica en Conversación", () => {
  it("valida los días del calendario en las fechas escritas", () => {
    expect(normalizeCalendarDate("0 de marzo de 2025")).toBe("");
    expect(normalizeCalendarDate("29 de febrero de 2025")).toBe("");
    expect(normalizeCalendarDate("29 de febrero de 2024")).toBe("2024-02-29");
    expect(normalizeCalendarDate("primero de setiembre del 2025")).toBe("2025-09-01");
  });
  it.each(fixture.queries)("$id", ({ text, expected, conflictIds, gapIds, clarify, obsoleteValues, conflictValues }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 12));
    try {
      const memories = retrieveMemories(text, records, 3, text).map(match => match.memory);
      const payload = buildCloudPayload({
        draft: text, includeHistory: false, recentHistory: [], includeMemory: true, citeMemories: true, memories,
        includeWindow: false, observationEnabled: false, foregroundContext: null,
      });
      if (expected) {
        expect(memories.map(record => record.id)).toEqual([expected]);
        expect(payload).toContain("[F1]");
        expect(payload).toContain("Respondé para el día solicitado");
      }
      if (conflictIds) {
        expect(memories.map(record => record.id).sort()).toEqual([...conflictIds].sort());
        expect(payload.match(/\[CONFLICTO DEL DATO PEDIDO\]/gu)).toHaveLength(2);
      }
      if (gapIds) {
        expect(memories.map(record => record.id).sort()).toEqual([...gapIds].sort());
        expect(payload).toContain("VIGENCIA HISTÓRICA SIN RESPALDO");
      }
      if (clarify) expect(payload).toContain("FECHA HISTÓRICA INDETERMINADA");
      for (const value of [...(obsoleteValues ?? []), ...(conflictValues ?? [])]) expect(payload).not.toContain(value);
    } finally {
      vi.useRealTimers();
    }
  });
});
