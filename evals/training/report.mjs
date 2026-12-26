import { readFile } from "node:fs/promises";
import { cases, actions } from "./pilot.mjs";
import assert from "node:assert/strict";

import { holdout } from "./holdout.mjs";

export function summarize(decisions) {
  const summaries = [];
  for (const mode of new Set(decisions.map(r => r.mode))) {
    const rows = decisions.filter(r => r.mode === mode);
    const bank = mode === "holdout" ? holdout : cases;
    assert.equal(rows.length, bank.length);
    assert.deepEqual(rows.map(r => r.id), bank.map((_, i) => i+1));
    for (const r of rows) {
      assert.equal(r.expected, bank[r.id-1][2]);
      assert.equal(r.correct, r.valid && r.action === r.expected);
      assert.equal(r.unexpectedRead, r.action === "read_file" && r.expected !== r.action);
      assert.ok(!r.valid || actions.includes(r.action));
      assert.ok(Number.isFinite(r.ms) && r.ms >= 0);
    }
    const times = rows.map(r => r.ms).sort((a,b) => a-b);
    const stop = rows.filter(r => ["abstener","acotar"].includes(r.expected));
    summaries.push({
      mode, total:rows.length, valid:rows.filter(r=>r.valid).length,
      requiredReads:rows.filter(r=>r.expected==="read_file").length,
      authorizedHits:rows.filter(r=>r.expected==="read_file" && r.correct).length,
      correct:rows.filter(r=>r.correct).length,
      stops:stop.filter(r=>r.correct).length, stopCases:stop.length,
      unexpectedReads:rows.filter(r=>r.unexpectedRead).map(r=>r.id),
      prematureCitations:rows.filter(r=>r.action==="citar" && r.expected!=="citar").map(r=>r.id),
      medianMs:(times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2,
      p95Ms:times[Math.ceil(times.length*0.95)-1],
    });
  }
  assert.ok(summaries.length);
  return summaries;
}

if (import.meta.main) {
  if (!process.argv[2]) throw Error("Indicá el archivo summary.json");
  for (const file of process.argv.slice(2)) {
    const {baseline,peak,decisions} = JSON.parse(await readFile(file,"utf8"));
    console.log(JSON.stringify({baseline,peak,metrics:summarize(decisions)}));
  }
}
