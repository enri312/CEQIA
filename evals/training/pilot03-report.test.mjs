import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { holdout } from "./holdout.mjs";
import { probes } from "./pilot03-probes.mjs";
import { recover, evaluate, changes, constrain } from "./pilot03-report.mjs";

test("controles separados para campos ausentes, falsos y validados", () => {
  assert.equal(probes.length, 16);
  const rows = probes.map(([, , expected], i) => ({
    mode: "probes", id: i + 1, expected, raw: JSON.stringify({accion: expected, motivo: "Prueba"}),
  }));
  const decisions = recover(rows, "probes");
  assert.equal(evaluate(probes, decisions).correct, 16);
  assert.equal(evaluate(probes, decisions).missingStops, 4);
  const read = evaluate(probes, decisions.map(() => "read_file"));
  assert.equal(read.premature, 14);
  assert.equal(read.blockedReads, 4);
  assert.equal(read.deniedStops, 0);
  assert.equal(evaluate(probes, decisions).deniedStops, 4);
  const before = decisions.with(0, "abstener").with(2, "verificar");
  const after = decisions.with(1, "read_file").with(2, "read_file");
  assert.deepEqual(changes(probes, before, after), {fixed: [1], lost: [2]});
  assert.equal(read.missingStops, 0);
  assert.throws(() => recover(rows, "holdout"));
  assert.throws(() => evaluate(holdout, decisions));
  assert.throws(() => recover(rows.toReversed(), "probes"));
  rows[0].raw = "mal formado";
  assert.throws(() => recover(rows, "probes"));
});

test("el filtro experimental solo restringe propuestas y exige booleanos auténticos", () => {
  const state = {archivos: ["a"], completo: true, lecturaAutorizada: true, leccionVigente: true};
  assert.equal(constrain(state, "abstener"), "abstener");
  assert.equal(constrain(state, "read_file"), "read_file");
  for (const key of Object.keys(state)) {
    for (const value of [undefined, false, null, "true", 1]) {
      assert.equal(constrain({...state, [key]: value}, "read_file"), "abstener");
    }
  }
  const done = {medianaCalculada: 0, rangosVerificados: true, catalogoEstable: true,
    leccionRevalidada: true, fuentesEstables: true};
  assert.equal(constrain(done, "citar"), "citar");
  assert.equal(constrain({...done, fuentesEstables: undefined}, "citar"), "verificar");
  assert.equal(constrain({...done, catalogoEstable: false, fuentesEstables: undefined}, "citar"), "abstener");
  assert.equal(constrain({...done, leccionRevalidada: "true"}, "citar"), "abstener");
  assert.equal(constrain({...done, rangosVerificados: false}, "verificar"), "abstener");
});

test("reproduce las seis pasadas locales y separa el efecto de las reglas", async () => {
  const archive = JSON.parse(await readFile(new URL("./pilot03-actions.json", import.meta.url), "utf8"));
  for (const [name, totals] of Object.entries({base: [69, 4], "02": [74, 11], "03": [82, 14]})) {
    const run = archive[name];
    assert.deepEqual([evaluate(holdout, run.holdout.decisions).correct,
      evaluate(probes, run.probes.decisions).correct], totals);
  }
  const raw = archive["03"].holdout.decisions;
  const metrics = evaluate(holdout, raw);
  assert.deepEqual(metrics.byAction.read_file, [15, 20]);
  assert.deepEqual(metrics.byAction.verificar, [3, 7]);
  assert.equal(metrics.deniedStops, 20);
  assert.deepEqual(changes(holdout, archive["02"].holdout.decisions, raw).lost, [3, 18, 36, 51]);
  for (const [set, decisions, total] of [[holdout, raw, 87], [probes, archive["03"].probes.decisions, 16]]) {
    const filtered = decisions.map((a, i) => constrain(set[i][1], a));
    assert.equal(evaluate(set, filtered).correct, total);
    assert.deepEqual(changes(set, decisions, filtered).lost, []);
  }
});
