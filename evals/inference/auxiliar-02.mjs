// Synthetic inputs only. The primary server belongs to CEQIA; only stop our own children.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { freemem } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { buildCloudPayloadReview } from "../../Frontend/src/core/conversation/cloud-payload.ts";
import { retrieveMemories } from "../../Frontend/src/core/memory/memory-retrieval.ts";
import { readRustPrompt } from "./rust-prompt-reader.mjs";

const compact = process.argv.includes("--compact");
const size = process.env.CEQIA_EVAL_SIZE || "4b";
assert(["0.8b","2b","4b"].includes(size));
const suite = JSON.parse(readFileSync(new URL("../fixtures/auxiliar-02.json", import.meta.url)));
const validation = process.argv.includes("--validacion");
if (validation) {
  assert(compact,"La validación independiente usa el formato compacto.");
  suite.memory = JSON.parse(readFileSync(new URL("../fixtures/auxiliar-validacion.json",import.meta.url)));
}
const prompt = readRustPrompt(resolve("Backend/src-tauri/src/cloud.rs"), "SYSTEM_PROMPT");
const restrictions = {
  archived: { archiveStatus: "archived" }, dormant: { accessibilityStatus: "dormant" },
  suppressed: { suppressionStatus: "suppressed" }, scheduled: { deletionStatus: "scheduled" }
};
const cards = suite.memory.map(([intention, summary,,, state], i) => ({
  id: "c" + i, intention, summary, memoryStatus: "confirmed", memoryType: "semantic", kind: "Hecho", ...restrictions[state]
}));
const forbidden = suite.memory.filter(row => row[4]).map(row => row[1].match(/[A-Z]+-\d+/)[0]);
const cases = suite.memory.map(([, , question, answer], i) => {
  const memories = retrieveMemories(question, cards).map(m => m.memory);
  const review = buildCloudPayloadReview({ draft: question + "\nUsá únicamente fichas autorizadas. Respondé sólo con el identificador solicitado seguido de su cita [F1], [F2] o [F3]. Si falta evidencia, respondé sólo «No consta».",
    includeMemory: true, citeMemories: true, memories, includeHistory: false, recentHistory: [], includeWindow: false,
    observationEnabled: false, foregroundContext: null });
  assert.equal(review.trimmedMemoryIndexes.length, 0);
  assert(!forbidden.some(code => review.payload.includes(code)));
  const compactSystem = 'Consulta sólo las fichas. Responde con el código y su fuente, por ejemplo ABC-12 [F1]. Si falta el dato exacto, responde No consta. No confundas códigos de objetos diferentes.';
  const compactUser = [...memories.map((m,k) => "[F"+(k+1)+"] "+m.intention+": "+m.summary),question].join("\n");
  assert(!memories.some(m => suite.memory[Number(m.id.slice(1))][4]));
  assert(!forbidden.some(code => compactUser.includes(code)));
  const idx = memories.findIndex(m => m.id === cards[i].id);
  return { group: "memoria", id: i+1, system: compact ? compactSystem : prompt, user: compact ? compactUser : review.payload, sources: memories.map(m => m.id),
    expected: answer ? answer + " [F" + (idx+1) + "]" : "No consta", missing: Boolean(answer && idx < 0) };
});
for (const [j, samples] of suite.series.entries()) {
  for (const [i, values] of samples.entries()) {
    const mean = values.reduce((s,n) => s+n,0) / values.length;
    const squares = values.reduce((s,n) => s+(n-mean)**2,0);
    const divisor = values.length - 1;
    const expected = [mean,squares,divisor,squares/divisor];
    assert(expected.every(Number.isInteger));
    cases.push({ group: "serie" + (j+1), id:i+1, expected,
      system: "Calcula la varianza muestral. Devuelve solo un array JSON de cuatro números en este orden: media, suma de cuadrados de las desviaciones, divisor, varianza muestral.",
      user: "Muestra: " + JSON.stringify(values) });
  }
}
assert.equal(cases.length, 40);
assert.equal(new Set(cases.map(c => c.user)).size, 40);
function grade(c, text) {
  if (c.group === "memoria") return !c.missing && text.trim().replace(/\.$/,"").toUpperCase() === c.expected.toUpperCase();
  try { return JSON.stringify(JSON.parse(text)) === JSON.stringify(c.expected); } catch { return false; }
}
if (process.argv.includes("--check")) {
  for (const c of cases) {
    assert(grade(c, typeof c.expected === "string" ? c.expected : JSON.stringify(c.expected)));
    assert(!grade(c, "incompleto"));
  }
  assert(!grade(cases[0], "PUENTE-83 [F3]"));
  assert(!grade(cases[20], "[0,0,2,4]"));
  console.log("40 casos distintos, claves accesibles, controles de exclusión y puntuación correctos.");
  process.exit(0);
}
const selected = compact ? cases.slice(0,20) : cases;
if (process.argv.includes("--export-memory")) {
  assert(validation && compact && selected.every(c => !c.missing));
  // Synthetic P14 inputs after CEQIA retrieval. Only system/user go to inference.
  writeFileSync(1, JSON.stringify({ cases: selected, forbidden }));
  process.exit(0);
}
const pilot = !compact && process.argv.includes("--pilot");
const tag = size === "2b" ? "qwen3.5:2b-q4_K_M" : "qwen3.5:" + size;
const gguf = process.env.CEQIA_EVAL_QWEN || resolve("runtime/inference/models/qwen3.5-4b/Qwen3.5-4B-Q4_K_M.gguf");
assert(compact || size === "4b");
let cpuPort;
const base = "http://127.0.0.1:";
const primary = Number(process.env.CEQIA_EVAL_PORT || 18089);
assert(Number.isInteger(primary) && primary >= 1024 && primary <= 65535);
const get = async (port, route) => {
  const res = await fetch(base + port + route, {redirect:"error", signal: AbortSignal.timeout(3000)});
  if (!res.ok) throw Error("HTTP " + res.status);
  return res.json();
};
const modelId = async port => (await get(port, "/v1/models")).data[0].id;
const gemma = await modelId(primary);
assert(/gemma[-_ ]?4.*e2b/i.test(gemma));
const root = resolve("runtime/artifacts");
mkdirSync(root, {recursive:true});
const dir = mkdtempSync(root + "/auxiliar-");
console.log(dir);
const rows = [], samples = [];
let phase = "base", aux, stopReason, lastSample = 0;
const monitor = spawn("nvidia-smi", ["-i","0","--query-gpu=memory.total,memory.used,memory.free","--format=csv,noheader,nounits","-lms","200"], {windowsHide:true});
const controller = new AbortController();
function stop(reason) {
  stopReason = reason;
  controller.abort();
  if (aux?.exitCode === null) aux.kill();
}
createInterface({input:monitor.stdout}).on("line", line => {
  const [total,used,free] = line.split(",").map(Number);
  if (![total,used,free].every(Number.isFinite)) return;
  lastSample = Date.now();
  const ramFree = Math.floor(freemem()/1048576);
  samples.push({time:lastSample,phase,total,used,free,ramFree});
  if (used > 3800 || free < 256 || ramFree < 1024) stop("Margen insuficiente");
});
const watchdog = setInterval(() => { if (lastSample && Date.now()-lastSample > 4000) stop("Monitor interrumpido"); },1000);
async function checkCpu(port) {
  const active=(await get(port,"/api/ps")).models;
  assert(active.length===1 && active[0].size_vram===0,"El auxiliar debe estar íntegramente en CPU");
}
async function run(port, model, selected) {
  for (const c of selected) {
    assert(!stopReason,stopReason);
    const start = performance.now();
    const ollama = compact && phase === "qwen";
    const messages=[{role:"system",content:c.system},{role:"user",content:c.user}];
    const body = ollama ? {model,stream:false,think:false,messages,keep_alive:"2m",
      options:{num_gpu:0,num_ctx:4096,num_thread:4,num_predict:60,temperature:0,seed:42}}
      : {model,seed:42,temperature:0,cache_prompt:true,max_tokens:60,chat_template_kwargs:{enable_thinking:false},messages};
    const res = await fetch(base + port + (ollama ? "/api/chat" : "/v1/chat/completions"),{method:"POST",redirect:"error",
      headers:{"content-type":"application/json"},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(150000)]),
      body:JSON.stringify(body)});
    assert(res.ok,"HTTP "+res.status);
    const response=await res.json();
    const choice=ollama ? {message:response.message,finish_reason:response.done_reason} : response.choices[0];
    if(ollama) await checkCpu(port);
    const text=choice.message.content.trim();
    const row={phase,group:c.group,id:c.id,sources:c.sources,answer:text,expected:c.expected,ok:choice.finish_reason==="stop" && grade(c,text),
      leak:forbidden.some(code=>text.toUpperCase().includes(code)),ms:Math.round(performance.now()-start)};
    rows.push(row);
    appendFileSync(dir+"/results.jsonl",JSON.stringify(row)+"\n");
    if (rows.length%10===0) console.log(phase,rows.length);
  }
}
try {
  await wait(1500);
  assert(samples.length && !stopReason && freemem()>4*2**30,"Revisá el margen de RAM y GPU");
  phase="gemma";
  await run(primary,gemma,selected);
  assert(!stopReason && freemem()>4*2**30,"Sin margen para el auxiliar");
  phase="carga";
  const guard = createServer();
  await new Promise(r=>guard.listen(0,"127.0.0.1",r));
  const port = guard.address().port;
  await new Promise(r=>guard.close(r));
  const log = openSync(dir+"/cpu.log","wx");
  const started=performance.now();
  cpuPort=port;
  aux=compact ? spawn("ollama",["serve"],{windowsHide:true,env:{...process.env,
    OLLAMA_HOST:base+port,OLLAMA_NO_CLOUD:"1",OLLAMA_NUM_PARALLEL:"1",OLLAMA_MAX_LOADED_MODELS:"1",
    CUDA_VISIBLE_DEVICES:"-1",GGML_VK_VISIBLE_DEVICES:"-1",OLLAMA_VULKAN:"0"},
    stdio:["ignore",log,log]}) : spawn(process.env.CEQIA_EVAL_SERVER || "D:/CEQIA-model-evaluation/runtimes/llama-b13368/bin/llama-server.exe",[
    "-m",gguf,"--alias","qwen3.5-"+size,"--cors-origins",base+port,"--no-cors-credentials",
    "--host","127.0.0.1","--port",String(port),"--device","none","-ngl","0","--no-kv-offload","--no-op-offload",
    "-c","4096","-np","1","--cache-ram","128","--reasoning","off","--jinja","-t","4","--no-agent"
  ],{windowsHide:true,env:{...process.env,CUDA_VISIBLE_DEVICES:"-1"},stdio:["ignore",log,log]});
  closeSync(log);
  for(let i=0;i<240;i++){
    await wait(250);
    assert(aux.exitCode===null && !stopReason,"Revisá cpu.log");
    if((await get(port,compact ? "/api/version" : "/health").catch(()=>null))?.[compact ? "version" : "status"]) break;
  }
  const qwen=compact ? tag : await modelId(port);
  if(compact) {
    assert((await get(port,"/api/tags")).models.some(m=>m.name===tag),"Instalá el modelo local antes del ensayo");
    const warm=await fetch(base+port+"/api/generate",{method:"POST",redirect:"error",headers:{"content-type":"application/json"},
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(90000)]),
      body:JSON.stringify({model:tag,stream:false,keep_alive:"2m",options:{num_gpu:0,num_ctx:4096,num_thread:4}})});
    assert(warm.ok,"No se pudo cargar "+tag);
    await warm.json();
    await checkCpu(port);
  } else assert.equal(qwen,"qwen3.5-"+size);
  const loadMs=Math.round(performance.now()-started);
  writeFileSync(dir+"/load.json",JSON.stringify({loadMs,compact,size,pilot,validation}));
  phase="qwen";
  await run(port,qwen,pilot ? selected.slice(0,5) : selected);
  phase="retorno";
  assert.equal(await modelId(primary),gemma);
  await run(primary,gemma,[cases[0]]);
  assert(!stopReason && (!compact || rows.at(-1).ok),stopReason || "Falló el control de retorno");
  console.log("Listo",loadMs);
} finally {
  if(compact && aux?.exitCode===null) {
    await fetch(base+cpuPort+"/api/generate",{method:"POST",headers:{"content-type":"application/json"},
      redirect:"error",signal:AbortSignal.timeout(8000),body:JSON.stringify({model:tag,keep_alive:0})}).catch(()=>{});
  }
  clearInterval(watchdog);
  if(aux?.exitCode===null) aux.kill();
  monitor.kill();
  writeFileSync(dir+"/samples.json",JSON.stringify(samples));
  if(stopReason) console.error(stopReason);
}
