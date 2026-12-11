import { expect, it } from "vitest";
import fixture from "../../../../evals/fixtures/memory-cause-clarifications.json";
import { buildCloudPayload } from "./cloud-payload";
import { retrieveMemories } from "../memory/memory-retrieval";

it("vuelve a citar una aclaración aprobada sin reemplazar las versiones previas", () => {
  const query = fixture.queries[0].text;
  const prior = fixture.records.map(record => ({
    id: record.id, intention: record.title, summary: record.text, memoryType: "semantic" as const,
  }));
  const note = {
    id: "saved", intention: "Aclaración de causa aprobada", memoryType: "semantic" as const,
    summary: "Desde el 5 de mayo de 2025, el modelo del sensor Pino es ARENA-60.\nAclaración aprobada de la revisión 2025-05-28 «falló el módulo» para «falló el módulo de señal».",
  };
  const prepare = (source: string, opposite = false) => {
    const approvals = [{ ...note, source }];
    if (opposite) approvals.push({
      ...note, source, id: "second-approval", summary: note.summary.replace("módulo de señal", "módulo de lectura"),
    });
    const memories = retrieveMemories(query, [...prior, ...approvals], 3, query, true).map(match => match.memory);
    const payload = buildCloudPayload({
      draft: query, includeMemory: true, memories, citeMemories: true, includeHistory: false,
      recentHistory: [], includeWindow: false, observationEnabled: false, foregroundContext: null,
    });
    return { memories, payload };
  };
  expect(prepare("Nota sin aprobación").payload).not.toContain("savedClarifications");
  const { memories, payload } = prepare("Aclaración aprobada · cronologia-local · intercambio de prueba");
  const header = "CRONOLOGÍA DE VIGENCIA ";
  const row = JSON.parse(payload.split("\n").find(line => line.startsWith(header))!.slice(header.length))[0];
  const causes = row.cause.versions;
  const review = causes.flatMap((version: { reviews?: unknown[] }) => version.reviews ?? [])[0];
  const ids = (refs: number[]) => refs.map(ref => memories[ref - 1].id);
  expect(ids(review.savedClarifications[0].refs)).toEqual(["saved"]);
  expect(ids(review.savedClarifications[0].candidateRefs)).toEqual(["senal"]);
  expect(memories[review.ref - 1].id).toBe("pino-revision");
  expect(causes.some((version: { refs: number[] }) => ids(version.refs).includes("lectura"))).toBe(true);
  expect(ids(row.refs)).not.toContain("saved");
  const disputed = prepare("Aclaración aprobada · cronologia-local · intercambio de prueba", true).payload;
  const conflictRow = JSON.parse(disputed.split("\n").find(line => line.startsWith(header))!.slice(header.length))[0];
  const conflictReview = conflictRow.cause.versions.flatMap((version: { reviews?: unknown[] }) => version.reviews ?? [])[0];
  expect(conflictReview.savedClarifications).toHaveLength(2);
  expect(conflictReview.pending).toBe(true);
});
