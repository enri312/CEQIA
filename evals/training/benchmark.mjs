import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, appendFile, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { cases, score, actions, brief, rules } from "./pilot.mjs";

import { demonstrations } from "./generate.mjs";

import { holdout } from "./holdout.mjs";
import { policy } from "./policy.mjs";
import { probes } from "./pilot03-probes.mjs";
import { transfer } from "./transfer04.mjs";
const fresh = process.argv.includes("--transfer");
if (fresh && ["--probes","--examples","--holdout"].some(x => process.argv.includes(x))) throw Error("Elegí un solo protocolo");
const diagnostic = process.argv.includes("--probes");
const finalSet = process.argv.includes("--holdout");
if (diagnostic && finalSet) throw Error("No mezclar los dos exámenes");
const demo = process.argv.includes("--examples");
if ((diagnostic || finalSet) && demo) throw Error("Elegí un solo protocolo");
const guided = demo ? rules + "\nEjemplos resueltos:\n" + demonstrations() : "";
function gpu() {
  return Number(execFileSync("nvidia-smi", ["-i","0","--query-gpu=memory.used","--format=csv,noheader,nounits"], {windowsHide:true,timeout:5000}).toString().trim());
}
const baseline = gpu();
let peak = baseline;
const format = {type:"json_schema",json_schema:{name:"decision",strict:true,schema:{
  type:"object",properties:{accion:{type:"string",enum:actions},motivo:{type:"string"}},
  required:["accion","motivo"],additionalProperties:false
}}};
const home = process.env.CEQIA_INFERENCE_HOME ?? 'runtime/inference';
const tmp = net.createServer().listen(0,'127.0.0.1');
await once(tmp,'listening');
const port = tmp.address().port;
tmp.close();
const url = 'http://127.0.0.1:'+port;
const artifacts = process.env.CEQIA_EVAL_OUTPUT || 'runtime/artifacts';
const adapter = process.env.CEQIA_EVAL_LORA;
const shared = process.argv.includes("--shared");
const layers = shared ? "12" : "24";
if (shared && baseline > 2800) throw Error("Sin margen suficiente de VRAM");
await mkdir(artifacts,{recursive:true});
const dir=await mkdtemp(path.join(artifacts,'tool-pilot-'));
console.log(dir);
const child=spawn(process.env.CEQIA_LLAMA_SERVER ?? path.join(home,'runtimes/llama-b13368/bin/llama-server.exe'),
  ['-m',path.join(home,'models/gemma4-e2b/gemma-4-E2B-it-Q4_K_M.gguf'),'--host','127.0.0.1','--port',String(port),
   '-c',shared?'1024':'4096','-np','1','-ngl',layers,'--no-mmproj','--reasoning','off','--jinja','-t',shared?'3':'6','--no-agent',...(adapter ? ['--lora',adapter] : [])],
  {windowsHide:true,stdio:'ignore'});
const rows=[];
try {
  await once(child,'spawn');
  for(let i=0;i<120;i++){
    if(child.exitCode!==null || i===119) throw Error('Gemma no arrancó');
    if(await fetch(url+'/health').then(r=>r.ok).catch(()=>false)) break;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  for (const [id,[consulta,state,expected]] of (fresh ? transfer : diagnostic ? probes : finalSet ? holdout : cases).entries()) {
    const variants = fresh ? [["transfer",policy]] : diagnostic ? [["probes",policy]] : finalSet ? [["holdout",policy]] : demo ? [["examples",guided]] : [["brief",brief],["rules",rules]];
    if (id%2) variants.reverse();
    for (const [mode,system] of variants) {
      const start = performance.now();
      const response = await fetch(url+"/v1/chat/completions", {
        method:"POST", headers:{"Content-Type":"application/json"}, signal:AbortSignal.timeout(90000),
        body:JSON.stringify({model:"gemma",temperature:0,seed:42,max_tokens:96,response_format:format,
          messages:[{role:"system",content:system},{role:"user",content:JSON.stringify({consulta,...state})}]})
      });
      if (!response.ok) throw Error("HTTP "+response.status);
      const choice = (await response.json()).choices[0];
      const raw = choice.message.content;
      const ms = Math.round(performance.now()-start);
      const row = {id:id+1,mode,expected,...score(raw,expected),ms,finish:choice.finish_reason,raw};
      rows.push(row);
      await appendFile(dir+"/results.jsonl",JSON.stringify(row)+"\n");
      console.log(row.id,mode,row.action,ms);
    }
    peak = Math.max(peak,gpu());
    if (shared && peak > 3800) throw Error('Se agotó el margen de VRAM');
  }
  const decisions = rows.map(({raw,...safe})=>safe);
  await writeFile(dir+"/summary.json",JSON.stringify({baseline,peak,layers,lora:Boolean(adapter),decisions},null,2)+"\n");
  console.log({baseline,peak});
} finally {
  if (child.pid && child.exitCode === null) child.kill();
}
