// Generate synthetic stores only. Never sync a configured vault.
import { syncObsidianVault } from "./sync.mjs";
import { mkdtemp, mkdir, writeFile, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const projectRoot = process.cwd();
const dataRoot = await mkdtemp(path.join(tmpdir(), "ceqia-obs-"));
console.log(dataRoot);
await mkdir(path.join(dataRoot,"memory"));
const records = Array.from({length:5000}, (_,i)=>({
  id:String(i),kind:"Conversación",memoryType:"episodic",memoryStatus:"confirmed",
  startedAt:"2026-12-01T00:00:00Z",intention:"Distractor "+i
}));
records[0].intention="Portátil sin batería";
records[1].intention="Notebook sin carga eléctrica";
const file=path.join(dataRoot,"memory","records.json");
const dir=path.join(dataRoot,"obsidian","Memoria sincronizada");
const note=path.join(dir,"Recuerdos registrados",createHash("sha256").update("1").digest("hex")+".md");
let last;
for(const phase of ["initial","repeat","edit"]) {
  if(phase==="edit") records[0].intention="Revisión de portátil sin batería";
  if(phase!=="repeat") await writeFile(file,JSON.stringify(records));
  const start=performance.now();
  const result=await syncObsidianVault({projectRoot,dataRoot});
  console.log(phase,Math.round(performance.now()-start),"ms",result.confirmedCount,result.changed);
  assert.equal(result.changed,phase!=="repeat");
  const time=(await stat(note)).mtimeMs;
  if(last!==undefined) assert.equal(time,last);
  last=time;
  assert.equal(await readFile(file,"utf8"),JSON.stringify(records));
}
