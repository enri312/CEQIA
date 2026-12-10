import { describe, expect, it } from "vitest";
import fixture from "../../../../evals/fixtures/memory-timeline-causes.json";
import { retrieveMemories } from "../memory/memory-retrieval";
import { buildCloudPayload } from "./cloud-payload";
import { splitFactCause } from "./timeline-causes";

const records = fixture.records.map(record => ({
  id: record.id, intention: record.title, summary: record.text,
  memoryType: "semantic" as const, memoryStatus: "confirmed" as const,
}));
const options = {
  includeHistory: false, recentHistory: [], citeMemories: true,
  includeWindow: false, observationEnabled: false, foregroundContext: null,
};
const header = "CRONOLOGÍA DE VIGENCIA ";
type ExpectedVersion = { text: string; refs: string[] };
type ExpectedChange = {
  day: string;
  state: string;
  refs: string[];
  value?: string;
  cause: { state: string; refs: string[]; text?: string; versions?: ExpectedVersion[] };
};

describe("causas en la cronología de vigencia", () => {
  it.each(fixture.queries)("$id", ({ text, changes, hidden }) => {
    const memories = retrieveMemories(text, records, 3, text, true).map(match => match.memory);
    const payload = buildCloudPayload({ ...options, draft: text, includeMemory: true, memories });
    const line = payload.split("\n").find(line => line.startsWith(header));
    expect(line).toBeDefined();
    const rows = JSON.parse(line!.slice(header.length));
    expect(rows).toHaveLength(changes.length);
    const ids = (refs: number[]) => refs.map(rank => memories[rank - 1].id).sort();
    changes.forEach((expected: ExpectedChange, index) => {
      const row = rows[index];
      expect(row).toMatchObject({ day: expected.day, state: expected.state });
      expect(row.value).toBe(expected.value);
      const cited = ids(row.refs);
      if (expected.state === "confirmed") {
        expect(cited).toHaveLength(1);
        expect(expected.refs).toContain(cited[0]);
      } else {
        expect(cited).toEqual([...expected.refs].sort());
      }
      expect(row.cause.state).toBe(expected.cause.state);
      expect(row.cause.text).toBe(expected.cause.text);
      expect(ids(row.cause.refs)).toEqual([...expected.cause.refs].sort());
      const byText = (left: {text: string}, right: {text: string}) => left.text.localeCompare(right.text);
      expect(row.cause.versions?.map((version: { text: string; refs: number[] }) => ({ text: version.text, refs: ids(version.refs) })).sort(byText))
        .toEqual(expected.cause.versions?.map(version => ({ ...version, refs: [...version.refs].sort() })).sort(byText));
    });
    for (const value of hidden) expect(payload).not.toContain(value);
  });

  it("reconoce un motivo explícito sin consumir el artículo del texto", () => {
    expect(splitFactCause("La sala es LAGO-50 por una avería en el panel.", "").cause)
      .toEqual({ text: "una avería en el panel", doubtful: false });
    expect(splitFactCause("La sala es LAGO-50.", "Posible motivo: una avería.").cause?.doubtful).toBe(true);
  });
});
