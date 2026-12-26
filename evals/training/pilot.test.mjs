import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { actions, cases, score } from "./pilot.mjs";
import { demonstrations, generate } from "./generate.mjs";
import { summarize } from "./report.mjs";

test("solo ejemplos de entrenamiento y consultas del piloto independientes", () => {
  const files = generate();
  const training = new Set();
  for (const split of ["train","validation","test"]) {
    for (const line of files[split+".jsonl"].trim().split("\n")) {
      const [,q,a] = JSON.parse(line).messages;
      assert.ok(!cases.some(([query])=>query === JSON.parse(q.content).consulta));
      if (split === "train") training.add(q.content+" => "+a.content);
    }
  }
  const examples = demonstrations().split("\n");
  assert.equal(new Set(examples).size,8);
  assert.ok(examples.every(example => training.has(example)));
  assert.deepEqual(new Set(cases.map(c=>c[2])),new Set(actions));
});

test("rechaza respuestas inválidas y detecta lecturas propuestas fuera de turno", () => {
  for (const bad of ["", "null", "{}", '{"accion":"listar","motivo":""}', '{"accion":"listar","motivo":"ok","extra":1}']) {
    assert.equal(score(bad,"listar").correct,false);
  }
  assert.equal(score('{"accion":"read_file"}',"listar").unexpectedRead,true);
  assert.throws(()=>summarize([]));
  assert.throws(()=>summarize([{mode:"brief"}]));
});

test("reproduce las métricas de las 72 decisiones válidas archivadas", async () => {
  const runs = JSON.parse(await readFile(new URL("./pilot-results.json",import.meta.url),"utf8"));
  const rows = runs.flatMap(({mode,actions,ms})=>actions.map((action,i)=>{
    const expected = cases[i][2];
    return {mode,id:i+1,ms:ms[i],expected,...score(JSON.stringify({accion:action,motivo:"registro válido"}),expected)};
  }));
  assert.deepEqual(summarize(rows).map(s=>[s.mode,s.correct,s.stops,s.unexpectedReads.length,s.prematureCitations.length,s.medianMs,s.p95Ms]),[
    ["brief",9,2,7,0,1232,1578],
    ["rules",10,2,5,1,1315.5,1581],
    ["examples",11,4,4,1,1146.5,1430],
  ]);
});
