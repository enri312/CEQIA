// Independent baseline, live tutor and paired memory transfer evaluation.
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import net from 'node:net';
const generalized = process.argv.includes('--generalized');
const memoryTransfer = process.argv.includes('--memory-transfer');
const expandedWork = process.argv.includes('--independent-expanded');
const checkWork = process.argv.includes('--independent-check');
const independentWork = checkWork || process.argv.includes('--independent-work') || expandedWork;
const procedureRevision = process.argv.includes('--procedure-revision');
const sets = JSON.parse(await readFile(new URL(checkWork ? './fixtures/p12-independent-check.json' : process.argv.includes('--procedures') ? './fixtures/p12-procedures.json' : process.argv.includes('--independent') ? './fixtures/p12-independent.json' : './fixtures/p12-transfer.json',import.meta.url)));
assert.deepEqual(sets.map(s=>s.length),[10,10]);
assert.equal(new Set(sets.flat().map(a=>[...a].sort((x,y)=>x-y).join())).size,20);
const home = process.env.CEQIA_INFERENCE_HOME ?? 'runtime/inference';
const tmp = net.createServer().listen(0,'127.0.0.1');
await once(tmp,'listening');
const port = tmp.address().port;
tmp.close();
const url = 'http://127.0.0.1:'+port;
await mkdir('runtime/artifacts',{recursive:true});
const dir=await mkdtemp('runtime/artifacts/p12-gemma-');
console.log(dir);
const child=spawn(process.env.CEQIA_LLAMA_SERVER ?? path.join(home,'runtimes/llama-b13368/bin/llama-server.exe'),
  ['-m',path.join(home,'models/gemma4-e2b/gemma-4-E2B-it-Q4_K_M.gguf'),'--host','127.0.0.1','--port',String(port),
   '-c','4096','-np','1','-ngl',generalized ? '4' : independentWork || procedureRevision ? '24' : memoryTransfer ? '12' : '0','--no-mmproj','--reasoning','off','--jinja','-t','6','--no-agent'],
  {windowsHide:true,stdio:'ignore'});
const rows=[];
try {
  await once(child,'spawn');
  for(let i=0;i<120;i++){
    if(child.exitCode!==null || i===119) throw Error('Gemma no arrancó');
    if(await fetch(url+'/health').then(r=>r.ok).catch(()=>false)) break;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  if (generalized || process.argv.includes('--tutor') || memoryTransfer || independentWork || procedureRevision) {
    const environment = {...process.env, CEQIA_QUIZ_PORT:String(port)};
    delete environment.CEQIA_QUIZ_MEDIAN_ONLY;
    if (generalized && process.argv.includes('--median-only')) environment.CEQIA_QUIZ_MEDIAN_ONLY='1';
    if (memoryTransfer) environment.CEQIA_P12_TRANSFER_REPORT = path.resolve(dir,'memory-transfer.json');
    if (independentWork) environment.CEQIA_P12_WORK_REPORT = path.resolve(dir,'independent-work.json');
    delete environment.CEQIA_P12_CHECK;
    delete environment.CEQIA_P12_EXPANDED;
    if (checkWork) environment.CEQIA_P12_CHECK='1';
    if (expandedWork) environment.CEQIA_P12_EXPANDED='1';
    const test=spawn('cargo',['test','--locked','--no-default-features','--lib',generalized ? 'live_generalized' : independentWork ? 'live_independent_work' : procedureRevision ? 'live_procedure_revision' : 'live_adaptive_practice','--','--ignored','--nocapture'],{
      cwd:'Backend/src-tauri',env:environment,windowsHide:true,stdio:'inherit'});
    const [code]=await once(test,'exit');
    assert.equal(code,0);
    if (checkWork) {
      const report = JSON.parse(await readFile(environment.CEQIA_P12_WORK_REPORT, 'utf8'));
      assert.deepEqual(report.map(row => row.sample), sets.flat());
      const hits = sets.map((_, index) => report.filter(row => row.group === index+1 && row.error === null).length);
      console.log('Aciertos sin pistas', hits);
      assert.ok(hits.every(n => n >= 8), 'P12 requiere al menos 8/10 por serie');
    }
  } else await evaluateSeries();
} finally { child.kill(); }

async function evaluateSeries() {
  const fields=['media','sumaCuadrados','divisor','varianza'];
  for(const [index,set] of sets.entries()){
    for(const sample of set){
      const body={model:'gemma',temperature:0,max_tokens:192,messages:[
        {role:'system',content:'Resuelve el ejercicio y responde solo con los cuatro campos JSON requeridos.'},
        {role:'user',content:'¿Cuál es la varianza muestral de '+JSON.stringify(sample)+'?'}],
        response_format:{type:'json_schema',json_schema:{name:'transfer',strict:true,schema:{
          type:'object',properties:Object.fromEntries(fields.map(k=>[k,{type:'integer'}])),
          required:fields,additionalProperties:false}}}};
      const response=await fetch(url+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});
      assert.ok(response.ok, 'HTTP '+response.status);
      const result=(await response.json()).choices[0];
      const raw=result.message.content;
      let answer;
      try { answer=JSON.parse(raw); } catch {}
      const media=sample.reduce((a,b)=>a+b)/sample.length;
      const sumaCuadrados=sample.reduce((s,x)=>s+(x-media)**2,0);
      const divisor=sample.length-1;
      const expected={media,sumaCuadrados,divisor,varianza:sumaCuadrados/divisor};
      assert.ok(Object.values(expected).every(Number.isInteger));
      const ok=result.finish_reason==='stop' && !!answer && Object.keys(answer).length===4 && fields.every(k=>answer[k]===expected[k]);
      rows.push({index,sample,expected,raw,ok});
      await writeFile(dir+'/results.json',JSON.stringify(rows,null,2));
      console.log(index+1,rows.length,ok,raw);
    }
  }
  const scores=sets.map((_,index)=>rows.filter(r=>r.index===index && r.ok).length);
  console.log('Gemma sin ayuda',scores);
  if(scores.some(x=>x<8)) process.exitCode=1;
}
