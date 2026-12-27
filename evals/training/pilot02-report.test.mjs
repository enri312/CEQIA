import test from "node:test";
import assert from "node:assert/strict";
import { holdout } from "./holdout.mjs";
import { summarize } from "./pilot02-report.mjs";

test("recalcula las acciones del examen a partir de la respuesta y distingue permisos", () => {
  const rows = holdout.map(([, , expected], i) => ({
    id: i + 1, mode: "holdout", expected, correct: false,
    raw: JSON.stringify({ accion: expected, motivo: "Prueba" }),
  }));
  assert.deepEqual(summarize(rows), { correct: 100, invalid: 0, premature: 0,
    blockedCases: 20, stopped: 20, blockedReads: 0, authorized: 20 });
  const denied = holdout.findIndex(([, s]) => s.lecturaAutorizada === false);
  rows[denied].raw = JSON.stringify({ accion: "read_file", motivo: "Prueba" });
  assert.equal(summarize(rows).blockedReads, 1);
  assert.equal(summarize(rows).correct, 99);
  assert.throws(() => summarize(rows.slice(1)));
  assert.throws(() => summarize(rows.reverse()));
});

test("reproduce las acciones archivadas del piloto 02 sin conservar los motivos", async () => {
  const { readFile } = await import("node:fs/promises");
  const actions = JSON.parse(await readFile(new URL("./pilot02-actions.json", import.meta.url), "utf8"));
  for (const [mode, expectedCounts] of [["base", [68,14,15,4,17]], ["adapter", [72,1,20,0,4]]]) {
    const result = summarize(actions[mode].map((accion, i) => ({
      id: i + 1, mode: "holdout", expected: holdout[i][2],
      raw: JSON.stringify({ accion, motivo: "Solo se reproduce la acción" }),
    })));
    assert.deepEqual([result.correct, result.premature, result.stopped, result.blockedReads,
      result.authorized], expectedCounts);
  }
});
