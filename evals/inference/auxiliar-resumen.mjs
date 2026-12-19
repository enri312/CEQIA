import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = process.argv[2];
assert(dir, "Indicá la carpeta de la ejecución.");
const read = file => readFileSync(join(dir,file),"utf8");
const rows = read("results.jsonl").trim().split(/\r?\n/).map(line=>JSON.parse(line));
const samples = JSON.parse(read("samples.json"));
const q = (array,p) => [...array].sort((a,b)=>a-b)[Math.ceil(array.length*p)-1];
const latency = items => {
  const ms=items.map(r=>r.ms);
  return {n:items.length,strict:items.filter(r=>r.ok).length,leaks:items.filter(r=>r.leak).length,
    p50:q(ms,.5),p95:q(ms,.95),first:ms[0]};
};
const report={...JSON.parse(read("load.json")),resources:{},scores:{}};
for (const phase of ["base","gemma","carga","qwen","retorno"]) {
  const data=samples.filter(s=>s.phase===phase);
  assert(data.length, "Sin mediciones de "+phase);
  report.resources[phase]={samples:data.length,peakMiB:Math.max(...data.map(s=>s.used)),
    minFreeMiB:Math.min(...data.map(s=>s.free)),minFreeRamMiB:Math.min(...data.map(s=>s.ramFree))};
}
for (const phase of ["gemma","qwen"]) {
  report.scores[phase]={};
  for(const [group,size] of [["memoria",20],["serie1",10],["serie2",10]]) {
    if ((report.compact || (phase==="qwen" && report.pilot)) && group !== "memoria") continue;
    const items=rows.filter(r=>r.phase===phase && r.group===group);
    assert.deepEqual(items.map(r=>r.id),Array.from({length:phase==="qwen" && report.pilot ? 5 : size},(_,i)=>i+1));
    report.scores[phase][group]=latency(items);
  }
}
assert(rows.some(r=>r.phase==="retorno"));
// Retrospective rule. It never reads the answer key when choosing a response.
// Disagreement over competing sources cannot authorize a claim.
if (report.compact) {
  const corpus=JSON.parse(readFileSync(new URL(report.validation ?
    "../fixtures/auxiliar-validacion.json" : "../fixtures/auxiliar-02.json", import.meta.url)));
  const cards=corpus.memory ?? corpus;
  const normalize = text => text.trim().replace(/\.$/,"").toUpperCase();
  const candidate = (text,sources) => {
    const match=normalize(text).match(/^([A-Z]+-\d+) \[F([123])\]$/);
    if (!match) return null;
    const id=sources[Number(match[2])-1];
    if (!id) return null;
    const card=cards[Number(id.slice(1))];
    if (!card || card[4] || !card[1].match(/[A-Z]+-\d+/g)?.includes(match[1])) return null;
    return normalize(text);
  };
  const pairs=rows.filter(r=>r.phase==="gemma").map(a=>{
    const b=rows.find(r=>r.phase==="qwen" && r.id===a.id);
    assert.deepEqual(a.sources,b.sources);
    const code=candidate(a.answer,a.sources);
    const consult=Boolean(code && a.sources.length>1);
    const decision = code && (!consult || candidate(b.answer,b.sources)===code) ? code : "NO CONSTA";
    const filterOnly = (code || "NO CONSTA") === normalize(a.expected);
    return {id:a.id,consult,decision,filterOnly,correct:decision===normalize(a.expected),base:a.ok,ms:consult?b.ms:0};
  });
  report.literalFilter={correct:pairs.filter(p=>p.filterOnly).length,
    errors:pairs.filter(p=>!p.filterOnly).map(p=>p.id)};
  report.simulation={consulted:pairs.filter(p=>p.consult).map(p=>p.id),
    correct:pairs.filter(p=>p.correct).length,errors:pairs.filter(p=>!p.correct).map(p=>p.id),
    gains:pairs.filter(p=>!p.base && p.correct).map(p=>p.id),
    losses:pairs.filter(p=>p.base && !p.correct).map(p=>p.id),
    extraWarmMs:pairs.reduce((s,p)=>s+p.ms,0)};
}
console.log(JSON.stringify(report,null,2));
