import { describe, expect, it, vi } from "vitest";
import fixture from "../../../../evals/fixtures/memory-timeline.json";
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

describe("cronología de vigencia", () => {
  it.each(fixture.queries)("$id", ({ text, points, changes, hidden }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 12));
    try {
      const memories = retrieveMemories(text, records, 3, text, true).map(match => match.memory);
      const payload = buildCloudPayload({ ...options, draft: text, includeMemory: true, memories });
      for (const [header, expected] of [
        ["COMPARACIÓN DE VIGENCIA ", points],
        ["CRONOLOGÍA DE VIGENCIA ", changes],
      ] as const) {
        const line = payload.split("\n").find(line => line.startsWith(header));
        expect(line).toBeDefined();
        const rows: { day: string; state: string; value?: string; refs: number[] }[] =
          JSON.parse(line!.slice(header.length));
        expect(rows.map(({ day, state, value, refs }) => ({ day, state, ...(value === undefined ? {} : { value }), refs: refs.map(rank => memories[rank - 1].id).sort() })))
          .toEqual(expected.map(row => ({ ...row, refs: [...row.refs].sort() })));
      }
      for (const value of hidden) expect(payload).not.toContain(value);
      expect(buildCloudPayload({ ...options, draft: text, includeMemory: false, memories }))
        .not.toContain("CRONOLOGÍA DE VIGENCIA");
    } finally {
      vi.useRealTimers();
    }
  });
});
