import { expect, it } from "vitest";
import fixture from "../../../../evals/fixtures/memory-cause-candidates.json";
import { retrieveMemories } from "../memory/memory-retrieval";
import { buildCloudPayload } from "./cloud-payload";
import { possibleCauseVersions } from "./timeline-causes";

type ExpectedReview = { id: string; missing?: string; refs: string[]; confirms?: string };

it("devuelve las causas plausibles de la misma clase y conserva la polaridad", () => {
  const versions = ["falló el módulo de lectura", "falló el módulo de señal", "venció el contrato de mantenimiento"];
  expect(possibleCauseVersions("falló el módulo", versions)).toEqual({ keys: versions.slice(0, 2), missing: "component" });
  expect(possibleCauseVersions("el módulo lector no dejó de funcionar", versions)).toBeUndefined();
  expect(possibleCauseVersions("falló el módulo", ["falló el módulo de señal", "se investigó el módulo de lectura"])?.keys)
    .toEqual(["falló el módulo de señal"]);
  expect(possibleCauseVersions("el módulo lector dejó de funcionar", ["falló el módulo de lectura", "avería del módulo lector"])?.missing)
    .toBe("evidence");
});

it("lleva las alternativas con sus citas a la cronología sin resolver la revisión ambigua", () => {
  const records = [...fixture.records];
  for (const query of fixture.queries) {
    const additions = new Set<string>(query.add);
    records.push(...fixture.additions.filter(record => additions.has(record.id)));
    const evidence = records.map(record => ({
      id: record.id, intention: record.title, summary: record.text, memoryType: "semantic" as const,
    }));
    const memories = retrieveMemories(query.text, evidence, 3, query.text, true).map(match => match.memory);
    const payload = buildCloudPayload({
      draft: query.text, includeMemory: true, citeMemories: true, includeHistory: false,
      recentHistory: [], memories, includeWindow: false, observationEnabled: false, foregroundContext: null,
    });
    const prefix = "CRONOLOGÍA DE VIGENCIA ";
    const marker = payload.split("\n").find(line => line.startsWith(prefix))!;
    const { versions } = JSON.parse(marker.slice(prefix.length))[0].cause;
    const actual: ExpectedReview[] = versions.flatMap((version: {
      status?: string; refs: number[]; reviews?: { ref: number; pending: boolean; alternatives?: { missing: string; candidates: { refs: number[] }[] } }[];
    }) => (version.reviews ?? []).map(review => ({
      id: memories[review.ref - 1].id,
      missing: review.alternatives?.missing,
      refs: (review.alternatives?.candidates.flatMap(candidate => candidate.refs.map(ref => memories[ref - 1].id)) ?? []).sort(),
      confirms: !review.pending && version.status === "confirmed" ? memories[version.refs[0] - 1].id : undefined,
    })));
    expect(actual.sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...query.reviews].map(review => ({ ...review, refs: [...review.refs].sort() })).sort((a, b) => a.id.localeCompare(b.id)));
  }
});
