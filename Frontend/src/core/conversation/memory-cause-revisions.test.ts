import { expect, it } from "vitest";
import fixture from "../../../../evals/fixtures/memory-cause-revisions.json";
import { buildCloudPayload } from "./cloud-payload";
import { retrieveMemories } from "../memory/memory-retrieval";

it("actualiza el estado con fichas nuevas y conserva las citas de todas las versiones", () => {
  const records = [...fixture.records];
  for (const query of fixture.queries) {
    const additions = new Set<string>(query.add);
    records.push(...fixture.additions.filter(record => additions.has(record.id)));
    const available = records.map(record => ({
      id: record.id, intention: record.title, summary: record.text, memoryType: "semantic" as const,
    }));
    const memories = retrieveMemories(query.text, available, 3, query.text, true).map(match => match.memory);
    const payload = buildCloudPayload({
      draft: query.text, includeMemory: true, memories, citeMemories: true, includeHistory: false,
      recentHistory: [], includeWindow: false, observationEnabled: false, foregroundContext: null,
    });
    const prefix = "CRONOLOGÍA DE VIGENCIA ";
    const marker = payload.split("\n").find(line => line.startsWith(prefix))!;
    const cause = JSON.parse(marker.slice(prefix.length))[0].cause;
    const versions = [...cause.versions].sort((a, b) => Number(b.text.includes("módulo")) - Number(a.text.includes("módulo")));
    expect(cause.state).toBe(query.statuses ? "reviewed" : "uncertain");
    expect(versions.map(version => version.status ?? null)).toEqual(query.statuses ?? [null, null]);
    expect(memories.map(memory => memory.id)).not.toContain("ajena");
    expect(memories.map(memory => memory.id)).not.toContain("futura");
    expect(versions.map(version => version.refs.map((rank: number) => memories[rank - 1].id)))
      .toEqual([["lectura"], ["contrato"]]);
    const observed: string[] = versions.flatMap(version => (version.reviews ?? []).map((review: { ref: number }) => memories[review.ref - 1].id));
    expect(observed.sort()).toEqual(records.map(record => record.id)
      .filter(id => ["confirma", "descarta", "rectifica", "discrepa"].includes(id)).sort());
  }
});
