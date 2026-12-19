// Generate the exact requests used by the Rust regression and hardware tests.
import { buildCloudPayloadReview } from "../../Frontend/src/core/conversation/cloud-payload.ts";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const date = "¿Cuál es la fecha de la reunión Mirlo?";
const owner = "¿Quién autorizó el proyecto Mirlo?";
const first = "La fecha de la reunión Mirlo es el 29 de febrero de 2024 porque el salón estaba disponible.";
const cases = [
  [date, [first, "La fecha de la reunión Mirlo es 29/02/2024."]],
  [owner, ["Mario Ruiz revisó el proyecto Mirlo.", "Ana Ríos autorizó el proyecto Mirlo porque recibió el informe."]],
  [date, [first, "La fecha de la reunión Mirlo es 2024-03-01."]],
  [owner, ["Eva Ruiz autorizó el proyecto Mirlo.", "Ana Ríos autorizó el proyecto Mirlo."]],
  [date, ["La fecha de la reunión Mirlo es el 29 de febrero de 2025."]],
  [owner, ["Mario Ruiz no autorizó el proyecto Mirlo."]],
  [owner, ["Ana Ríos autorizó el proyecto Laurel.", "Leo Díaz revisó el proyecto Mirlo."]],
  ["¿Quién firmó el informe Mirlo?", ["Eva Ruiz firmó el informe Mirlo.", "Leo Díaz firmó el informe Mirlo."]],
  ["¿Quién aprobó el informe Mirlo?", ["Ana Ríos aprobó el informe Mirlo."]],
  [date, ["La fecha de la reunión Mirlo es 2024-02-29.", "La fecha de la reunión Mirlo es 2024-03-01.", "La fecha de la reunión Mirlo es 2024-03-02."]],
  ["¿En qué sala se hará la reunión Mirlo?", ["La reunión Mirlo se hará en la sala MAR-14.", "La reunión Mirlo se hará en la sala LAGO-80."]],
  [owner, ["El proyecto Mirlo está en curso. Ana Ríos autorizó un gasto sin relación."]],
  [date, ["La fecha de la reunión Mirlo es el 10 de mayo de 2025. La fecha del pago es 2025-06-15."]],
];
const requests = cases.map(([draft, summaries]) => {
  const memories = summaries.map((summary, i) => ({
    memoryType: "semantic", kind:"Hecho", intention: ["Acta","Planilla","Registro"][i], summary,
  }));
  const input = {draft, memories, includeHistory:false, recentHistory:[], includeMemory:true,
    citeMemories:true, includeWindow:false, observationEnabled:false, foregroundContext:null};
  const {payload,localVersions,trimmedMemoryIndexes}=buildCloudPayloadReview(input);
  assert.equal(trimmedMemoryIndexes.length,0);
  assert.equal(buildCloudPayloadReview({...input, includeMemory:false}).localVersions,undefined);
  assert.equal(buildCloudPayloadReview({...input, citeMemories:false}).localVersions,undefined);
  for (const {value} of localVersions ?? []) assert(!payload.includes(value));
  return {message:draft, provider:"llamacpp",model:"gemma-4-E2B-it-Q4_K_M",payload,
    historyCount:0,memoryCount:memories.length,localVersions};
});
for(const i of [2,3,7,9,10]) assert.equal(requests[i].localVersions?.length,requests[i].memoryCount);
const path=new URL("../fixtures/verificar-fichas.json",import.meta.url);
if(process.argv.includes("--actualizar")) writeFileSync(path, JSON.stringify(requests,null,2)+"\n");
assert.deepEqual(JSON.parse(readFileSync(path)),JSON.parse(JSON.stringify(requests)));
console.log(requests.length,"consultas sintéticas verificadas");
