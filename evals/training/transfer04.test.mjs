import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { transfer } from "./transfer04.mjs";
import { holdout } from "./holdout.mjs";
import { evaluate } from "./pilot03-report.mjs";
import { request, replay } from "./report04.mjs";

const runs = JSON.parse(readFileSync(new URL("./transfer04-actions.json", import.meta.url)));

test("100 estados inéditos, sin etiquetas en la entrada de Rust", () => {
  const code = readFileSync(new URL("./transfer04.mjs", import.meta.url), "utf8").replaceAll("\r\n","\n");
  assert.equal(createHash("sha256").update(code).digest("hex"),
    "4c2856008c651930ae9b924a432322a401a9a8ddb4616d2e8d080ef5dd48e53c");
  const old = new Set(holdout.map(([q])=>q));
  assert.equal(new Set(transfer.map(([q])=>q)).size,40);
  assert.equal(transfer.filter(row=>request(row,"abstener").startsWith("pass ")).length,5);
  for (const [q,state,action] of transfer) {
    assert.ok(!old.has(q));
    assert.equal(request([q,state,action],"listar"),request([q,state,"wrong"],"listar"));
  }
  assert.equal(evaluate(transfer,runs.base.decisions).correct,38);
  assert.equal(evaluate(transfer,runs["03"].decisions).correct,73);
});

test("reproduce las lecturas y los bloqueos en Rust", {skip:!process.env.CEQIA_VERIFY04}, () => {
  for (const {decisions} of Object.values(runs)) {
    const m = evaluate(transfer,replay(process.env.CEQIA_VERIFY04,transfer,decisions));
    assert.equal(m.correct,100);
    assert.deepEqual(m.byAction.mediana,[5,5]);
    assert.equal(m.premature,0);
    assert.deepEqual(m.byAction.read_file,[20,20]);
    assert.deepEqual(m.byAction.abstener,[40,40]);
    assert.deepEqual(m.byAction.verificar,[10,10]);
  }
});

test("prioriza evidencia pendiente y descarta series no compatibles", () => {
  for (const data of [[1,null],["2",3],[1,1.0031],[1,1000001]]) {
    assert.equal(request(["", {datos:[data]}],"listar"),"series 1 2 0");
  }
  assert.equal(request(["", {datos:[[1,2]],unidades:["m","kg"]}],"listar"),"series 1 2 0");
  assert.ok(request(["", {datos:[[1,2]],medianaCalculada:1.5}],"listar").startsWith("result "));
  assert.equal(request(["", {datos:[[1,2],[3,4]]}],"comparar_medianas"),"pass comparar_medianas");
});
