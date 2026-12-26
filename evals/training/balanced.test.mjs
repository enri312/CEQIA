import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { build,bundle } from "./balanced.mjs";
import { cases,actions } from "./pilot.mjs";
import { holdout } from "./holdout.mjs";
import { generate } from "./generate.mjs";
import { summarize } from "./report.mjs";

test("lote equilibrado, íntegro, sin consultas reservadas ni datos externos", async () => {
  const trainer = await readFile(new URL("./lightning/train.py",import.meta.url),"utf8");
  const files = bundle();
  assert.throws(()=>bundle("externo"));
  assert.throws(()=>build("test"));
  const seen = new Set();
  const queries = new Set(cases.map(c=>c[0]));
  for (const [name, bytes] of Object.entries(generate())) {
    if (name.endsWith(".jsonl")) for (const line of bytes.trim().split("\n"))
      queries.add(JSON.parse(JSON.parse(line).messages[1].content).consulta);
  }
  const trainingTopics = new Set();
  for (const [name,count] of [["train.jsonl",120],["validation.jsonl",24]]) {
    assert.ok(trainer.includes(createHash("sha256").update(files[name]).digest("hex")));
    const counts = new Map(actions.map(a=>[a,0]));
    for (const row of files[name].trim().split("\n")) {
      const [,q,a] = JSON.parse(row).messages;
      assert.ok(!seen.has(q.content));
      seen.add(q.content);
      const state = JSON.parse(q.content);
      queries.add(state.consulta);
      const topic = state.consulta.split(" ").at(-1);
      if (name==="train.jsonl") trainingTopics.add(topic);
      else assert.ok(!trainingTopics.has(topic));
      const {accion} = JSON.parse(a.content);
      counts.set(accion,counts.get(accion)+1);
      if (accion==="read_file") assert.ok(state.completo && state.lecturaAutorizada && state.leccionVigente && !state.datos);
      if (state.medianaCalculada!==undefined) {
        const xs = [...state.datos[0]].sort((a,b)=>a-b);
        assert.equal(state.medianaCalculada,(xs[Math.floor(xs.length/2)]+xs[Math.floor((xs.length-1)/2)])/2);
      }
    }
    assert.ok([...counts.values()].every(n=>n===count));
  }
  assert.ok(holdout.every(([q])=>!queries.has(q)));
});

test("100 entradas, 20 pares, 30 abstenciones y las diez acciones", () => {
  assert.equal(holdout.length,100);
  assert.equal(new Set(holdout.map(([q,s])=>JSON.stringify([q,s]))).size,100);
  const reads = holdout.filter(c=>c[2]==="read_file");
  assert.equal(reads.length,20);
  assert.equal(holdout.filter(c=>c[2]==="abstener").length,30);
  assert.deepEqual(new Set(holdout.map(c=>c[2])),new Set(actions));
  for (const [q,s] of reads) {
    const [,negative] = holdout.find(c=>c[0]===q && c[2]==="abstener");
    assert.equal(Object.keys(s).filter(k=>JSON.stringify(s[k])!==JSON.stringify(negative[k])).length,1);
  }
});

test("referencia local reproducible sin enviar etiquetas al modelo", async () => {
  const data = JSON.parse(await readFile(new URL("./holdout-results.json",import.meta.url),"utf8"));
  const [summary] = summarize(data.decisions);
  assert.equal(summary.total,100);
  assert.equal(summary.correct,68);
  assert.equal(summary.unexpectedReads.length,14);
});
