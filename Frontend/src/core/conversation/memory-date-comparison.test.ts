import { describe, expect, it, vi } from "vitest";
import fixture from "../../../../evals/fixtures/memory-date-comparison.json";
import { retrieveMemories } from "../memory/memory-retrieval";
import { buildCloudPayload } from "./cloud-payload";

const records = fixture.records.map(record => ({
  id: record.id, intention: record.title, summary: record.text,
  memoryType: "semantic" as const, memoryStatus: "confirmed" as const,
}));
const options = {
  includeHistory: false, recentHistory: [], citeMemories: true,
  includeWindow: false, observationEnabled: false, foregroundContext: null,
};

describe("comparación de vigencia entre dos fechas", () => {
  it.each(fixture.queries)("$id", ({ text, points, hidden }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 12));
    try {
      const memories = retrieveMemories(text, records, 4, text).map(match => match.memory);
      const payload = buildCloudPayload({ ...options, draft: text, includeMemory: true, memories });
      const line = payload.split("\n").find(line => line.startsWith("COMPARACIÓN DE VIGENCIA "));
      expect(line).toBeDefined();
      const actual: { day: string; state: string; value?: string; refs: number[] }[] =
        JSON.parse(line!.slice("COMPARACIÓN DE VIGENCIA ".length));
      expect(actual.map(point => ({ ...point, refs: point.refs.map(index => memories[index - 1].id).sort() })))
        .toEqual(points.map(point => ({ ...point, refs: [...point.refs].sort() })));
      for (const value of hidden) expect(payload).not.toContain(value);
      expect(buildCloudPayload({ ...options, draft: text, includeMemory: false, memories }))
        .not.toContain("COMPARACIÓN DE VIGENCIA");
    } finally {
      vi.useRealTimers();
    }
  });
});
