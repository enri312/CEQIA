import { expect, it } from "vitest";
import fixture from "../../../../evals/fixtures/memory-cause-paraphrases.json";
import { retrieveMemories } from "../memory/memory-retrieval";
import { buildCloudPayload } from "./cloud-payload";
import { matchCauseVersion } from "./timeline-causes";

it("distingue reformulaciones, negaciones y causas que nombran un componente distinto", () => {
  const reasons = ["falló el módulo de lectura", "venció el contrato de mantenimiento"];
  expect(matchCauseVersion("el módulo lector dejó de funcionar", reasons)).toBe(reasons[0]);
  expect(matchCauseVersion("la caducidad del contrato de mantenimiento", reasons)).toBe(reasons[1]);
  expect(matchCauseVersion("el módulo lector no dejó de funcionar", reasons)).toBeUndefined();
  expect(matchCauseVersion("falló el módulo lector secundario", reasons)).toBeUndefined();
  expect(matchCauseVersion("el módulo lector dejó de funcionar", [reasons[0], "una avería del módulo de lectura"])).toBeUndefined();
});

it("sólo cambia la versión vinculada y conserva las fichas y las revisiones ambiguas", () => {
  const records = [...fixture.records];
  for (const query of fixture.queries) {
    const additions = new Set<string>(query.add);
    records.push(...fixture.additions.filter(record => additions.has(record.id)));
    const evidence = records.map(record => ({
      id: record.id, intention: record.title, summary: record.text, memoryType: "semantic" as const,
    }));
    const memories = retrieveMemories(query.text, evidence, 3, query.text, true).map(match => match.memory);
    const payload = buildCloudPayload({
      draft: query.text, includeMemory: true, citeMemories: true, includeHistory: false, recentHistory: [],
      memories, includeWindow: false, observationEnabled: false, foregroundContext: null,
    });
    const header = "CRONOLOGÍA DE VIGENCIA ";
    const line = payload.split("\n").find(line => line.startsWith(header))!;
    const { versions } = JSON.parse(line.slice(header.length))[0].cause;
    const originals = ["lectura", "contrato"].map(id => versions.find((version: { refs: number[] }) =>
      version.refs.some(ref => memories[ref - 1].id === id)));
    expect(originals.map(version => version.status ?? null)).toEqual(query.statuses);
    expect(versions.flatMap((version: { reviews?: { ambiguous?: boolean; pending: boolean; ref: number }[] }) =>
      (version.reviews ?? []).filter(review => review.ambiguous && review.pending).map(review => memories[review.ref - 1].id)).sort())
      .toEqual([...query.ambiguous].sort());
    for (const version of originals) {
      expect(version.refs).toHaveLength(1);
      expect((version.reviews ?? []).every((review: { pending: boolean }) => !review.pending)).toBe(true);
    }
  }
});
