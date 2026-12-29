// Windows integration acceptance: a real Tauri window/IPC, isolated synthetic data.
// Run npm run build first. No personal stores/keys.
import { preview as startPreview } from 'vite';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { openDashboardDestination } from './dashboard-navigation.mjs';

if (process.platform !== 'win32') throw Error('Esta aceptación nativa requiere Windows y WebView2.');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const preview = new URL('http://localhost:5173/');
const artifactRoot = path.join(root, 'runtime/artifacts/dioxus/native');
await fs.mkdir(artifactRoot, { recursive: true });
const blind = process.argv.includes("--study-blind");
const retry = blind || process.argv.includes("--study-retry");
const rehearsal = retry || process.argv.includes('--study-rehearsal');
const studyCycle = rehearsal || process.argv.includes('--study-cycle');
if (studyCycle && process.argv.slice(2).length !== 1) throw Error('Ejecutá el ciclo por separado');
const sensors = process.argv.includes("--snn-live");
const autonomy = sensors || process.argv.includes('--autonomy');
const choice = process.argv.includes('--choice');
const contrast = process.argv.includes('--contrast');
const transfer = contrast || choice || process.argv.includes('--p12');
const reasoning = process.argv.includes('--reasoning');
const solver = process.argv.includes('--solver');
const repair = solver || process.argv.includes('--repair');
const discovery = process.argv.includes('--discovery');
const plans = discovery || process.argv.includes('--plans');
const learned = plans || process.argv.includes('--learned');
const measures = studyCycle || autonomy || learned || repair || reasoning || process.argv.includes('--p08');
const artifacts = await fs.mkdtemp(path.join(artifactRoot, reasoning ? 'reasoning-' : transfer ? 'p12-' : measures ? 'p08-' : 'p13-'));
const data = path.join(artifacts, 'data');
await fs.mkdir(path.join(data, 'memory'), { recursive: true });
const records = ['a', 'b'].map(id => ({ id, kind: 'Conversación', intention: `Experiencia nativa ${id.toUpperCase()}: aprender Rust`,
  startedAt: '2026-11-15T12:00:00Z', finishedAt: '2026-11-15T12:05:00Z',
  memoryType: 'episodic', memoryStatus: 'confirmed', source: 'owner' }));
const entitiesOnly=process.argv.includes("--entities");
const motives=process.argv.includes("--motives");
const temporal=process.argv.includes("--temporal");
const family=temporal || process.argv.includes("--family");
const aliases=family || process.argv.includes("--aliases");
const indirect=aliases || motives || entitiesOnly || process.argv.includes("--indirect");
const thousand = indirect || process.argv.includes("--thousand");
if(thousand && !contrast){
  records[0].intention+=" Aurora";
  if(aliases) {
    records[0].intention="A Luis Fernández le dicen Lucho";
    records[1].intention="Luis Campos, alias Lucho";
    records.push({...records[1],id:"c",kind:"Enseñanza",memoryType:"semantic",intention:"María López",summary:"Apodo: Majo"});
    for(const [id,intention] of [["s","Mi hermana se llama Ana López"],["f","Mateo Cano es mi amigo"],["g","Mi amigo es Pedro Vega"]]) {
      records.push({...records[1],id,intention});
    }
    if(family) {
      const facts=["Pablo Ruiz es el esposo de Ana López","Pablo Ruiz se graduó el 8 de mayo de 2023",
        "Ana López cumple años el 4 de junio","Ana López cumple años el 6 de junio",
        "El hijo de Ana López se llama Juan Pérez","Pablo Díaz se graduó el 9 de junio de 2022"];
      if(temporal)facts.push("El 3 de junio de 2025 probamos el visor","El 15 de mayo de 2025 me mudé a Córdoba",
        "El 18 de mayo de 2025 terminamos el primer diseño","El 2 de mayo de 2025 empezamos el proyecto del avatar");
      facts.forEach((intention,i)=>records.push({...records[1],id:"event-"+i,intention}));
    }
  } else if(motives) {
    records[0].intention="Contacto Luis Fernández";
    records[1].intention="Contacto Luis Campos";
  } else if(indirect){
    if(entitiesOnly) records.push({...records[1],id:"f",intention:"Visitar Rosario"},
      {...records[1],id:"g",intention:"Llamar a Rosario"});
    records[0].intention="Equipo portátil Aurora";
    records.push({...records[1],id:"d",intention:"Guardar archivos en carpeta"},
      {...records[1],id:"e",intention:"Almacenar ficheros en directorio"});
    records[1].intention="Aurora y el registro Cedro";
    records.push({...records[1],id:"c",intention:"Cedro y la revisión del ventilador"});
  }
  for(let i=0;i<(temporal?4984:family?4988:aliases?4994:motives?4998:entitiesOnly?4993:indirect?4995:998);i++) records.push({...records[1],id:"extra-"+i,intention:"Distractor "+i});
}
if(thousand){
  const counters=process.env.CEQIA_TEST_USAGE_FILE;
  if(counters) await fs.copyFile(counters,path.join(data,"model-requests-v1.json"));
}
if (contrast) {
  records.splice(0, records.length, {...records[0],kind:"Enseñanza",memoryType:"semantic",
    intention:"Proyecto Mirlo",summary:"El código del pedido es JADE-39."});
  records.push({...records[0],id:"lirio",intention:"Proyecto Lirio",summary:"La fecha de entrega es el 4 de enero de 2027."});
  for (const [id,value] of [["uno","activo"],["dos","inactivo"]]) {
    records.push({...records[0],id,intention:"Proyecto Delta",summary:"El estado es "+value+"."});
  }
  for(let i=0;i<(thousand?996:500);i++){
    records.splice(0,0,{...records[0],id:"extra-"+i,intention:"Archivo auxiliar "+i,summary:"La cantidad es "+i+"."});
  }
  await fs.mkdir(path.join(data,"workspace"),{recursive:true});
}
if (choice) {
  const { prepareChoice } = await import('./p12-choice.mjs');
  await prepareChoice(data, records);
}
const sourcePath = path.join(data, 'memory/records.json');
await fs.writeFile(sourcePath, JSON.stringify(records));
await fs.writeFile(path.join(data, 'memory/automatic-v1.json'), JSON.stringify({ schemaVersion: 1, enabled: false, records: [], decisions: [] }));
await fs.writeFile(path.join(data, 'memory/self-study-v1.json'), JSON.stringify({ schemaVersion: 1, enabled: studyCycle, biblicalTradition: 'catholic', phase: 'idle',
  lastStartedAt: null, lastCompletedAt: null, lastError: null, records: [] }));
if (learned) {
  const { prepareLearned } = await import('./learned-native.mjs');
  await prepareLearned(root,data);
}
let sampleHasSolution = false;
if (repair) {
  const sample = JSON.parse(await fs.readFile(path.join(root,solver ? 'runtime/artifacts/solver-sample.json' : 'runtime/artifacts/repair-sample.json'),'utf8'));
  sampleHasSolution = Boolean(sample.records[0]?.repair?.solution);
  assert.equal(sample.enabled,false);
  assert.equal(sample.records.length,1);
  assert.equal(sample.records[0].repair.step,'product');
  await fs.writeFile(path.join(data,'memory/self-study-v1.json'),JSON.stringify(sample));
}
const binary = path.join(root, '.cargo-target/debug/ceqia.exe');
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/(api[_-]?key|token|secret|pass(word|wd)?|cookie|authorization|credential|proxy|access[_-]?key|private[_-]?key)/i.test(name)
    || /^(CEQIA_|NYXIA_|ALICE_|FISH_|OPENAI_|ANTHROPIC_|GEMINI_|XAI_|OPENROUTER_|DEEPSEEK_|WEBVIEW2_)/.test(name)) delete env[name];
}

console.log(artifacts);
const hash = async () => createHash('sha256').update(await fs.readFile(sourcePath)).digest('hex');
const initial = await hash();
const build = spawnSync('cargo',['build','--locked','--no-default-features'],{
  cwd:path.join(root,'Backend/src-tauri'),stdio:'inherit',windowsHide:true
});
assert.equal(build.status,0);
const server = await startPreview({configFile:false,root:path.join(root,'Frontend'),preview:{host:preview.hostname,port:Number(preview.port),strictPort:true}});
const results = [];
const processes = new Set();

async function session(stage) {
  const port = await new Promise((resolve, reject) => {
    const server = net.createServer(); server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(error => error ? reject(error) : resolve(port)); });
  });
  Object.assign(env, { CEQIA_PROJECT_ROOT: root, CEQIA_DATA_DIR: data, CEQIA_NATIVE_TEST_EXE: binary,
    CARGO_TARGET_DIR: path.join(root, '.cargo-target'), TEMP: artifacts, TMP: artifacts,
    WEBVIEW2_USER_DATA_FOLDER: path.join(artifacts, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` });

  if (studyCycle) {
    env.CEQIA_IDLE_SNN = '1';
    if (rehearsal) {
      await fs.writeFile(path.join(artifacts,"study-rehearsal.marker"),"isolated");
      env.CEQIA_SNN_PROBE = 'rehearsal';
      env.CEQIA_RETRY_FIXTURE = blind ? 'blind' : retry ? 'product' : '';
    }
    env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS += ' --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows';
  }
  if (autonomy) env.CEQIA_SNN_PROBE = sensors ? 'sensors' : 'isolated';
  const child = spawn(binary, [], {cwd:path.join(root,'Backend/src-tauri'),env,stdio:'ignore',windowsHide:false});
  console.log(stage,child.pid);
  processes.add(child.pid);

  let launchError; child.on('error', error => { launchError = error; });
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(read, label, timeout = indirect ? 90000 : 20000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (launchError) throw launchError;
      if (child.exitCode !== null) throw Error(`Tauri terminó con código ${child.exitCode}. Registro: ${artifacts}`);
      const value = await read(); if (value) return value; await pause(200);
    }
    throw Error(`Tiempo agotado: ${label}. Registro: ${artifacts}`);
  }
  let socket, send;
  try {
    const target = await until(async () => {
      try {
        const targets = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) }).then(response => response.json());
        return targets.find(target => target.type === 'page' && target.url.startsWith(preview.origin));
      } catch { return null; }
    }, 'arranque de Tauri/WebView2', 30000);
    socket = new WebSocket(target.webSocketDebuggerUrl); await once(socket, 'open');
    let nextId = 0; const pending = new Map();
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data), request = pending.get(message.id); if (!request) return;
      pending.delete(message.id); clearTimeout(request.timer);
      if (message.error) request.reject(Error(message.error.message)); else request.resolve(message.result);
    });
    send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId, timer = setTimeout(() => { pending.delete(id); reject(Error(`Tiempo agotado: ${method}`)); }, indirect ? 90000 : studyCycle ? 60000 : 15000);
      pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result.value;
    };
    const screenshot = async name => {
      const shot = await send('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(path.join(artifacts, name), Buffer.from(shot.data, 'base64'));
    };
    const clickText = text => evaluate(`Array.from(document.querySelectorAll('.memory-associations button')).find(button=>button.textContent===${JSON.stringify(text)}).click()`);

    await until(() => evaluate('Boolean(document.querySelector(".dashboard-shortcut"))'),'Dashboard');
    const status = () => evaluate('__TAURI_INTERNALS__.invoke("knowledge_graph_associations")');
    const click = async selector => {
      await until(() => evaluate('Boolean(document.querySelector('+JSON.stringify(selector)+')?.matches(":enabled"))'),selector);
      await evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
    };
    const go = async task => {
      await openDashboardDestination(evaluate, until, task==='avatar' ? 'rostro':'nucleo');
      if (task==='avatar') {
        await click('button[data-tooltip="Avatar"]');
        await until(()=>evaluate('Boolean(document.querySelector(".avatar-viewer-state.state-ready") && document.querySelector(".avatar-viewer canvas") && document.querySelector(".avatar-chat"))'),'visor VRM',60000);
        await evaluate('document.querySelector(".avatar-chat").open=true');
      } else {
        await click(task==='flow'?'button[aria-label="Flujo cognitivo"]':'button[aria-label="Conversación con CEQIA"]');
      }
    };
    if(thousand){
      const snap=await evaluate('__TAURI_INTERNALS__.invoke("core_activity_snapshot")');
      console.log("usage",stage,snap.modelRequests,snap.modelTotals);
      assert.deepEqual(snap.modelRequests,[0,0,0]);
      assert.deepEqual(snap.modelTotals,process.env.CEQIA_TEST_USAGE_FILE?[2,1,1]:[0,0,0]);
    }
    if(aliases) {
      const {checkAliases}=await import("./aliases-native.mjs");
      return await checkAliases({stage,go,evaluate,until,click,send,screenshot,family,temporal});
    }
    if(motives) {
      await go("flow");
      await until(()=>evaluate('Boolean(document.querySelector(".episode-proposals summary"))'),"panel contextual");
      await evaluate('document.querySelector(".episode-proposals").open=true');
      if(stage==="approve") {
        await clickText("Rechazar sugerencia");
        await evaluate('document.querySelector(".episode-proposals select").value="people"');
        await clickText("Confirmar rechazo");
        await until(()=>evaluate('document.querySelector(".rejected-pairs")?.textContent.includes("Regla activa")'),"motivo persistido");
      } else {
        await evaluate('document.querySelector(".rejected-pairs").open=true');
        const panel=await evaluate('document.querySelector(".episode-proposals").textContent');
        assert(panel.includes("Pares omitidos 3") && panel.includes("Sugerencias locales (2)"),panel);
        await evaluate('document.querySelector(".episode-proposals").scrollIntoView()');
        await screenshot("regla.png");
        await click('.screen-tabs button[data-tooltip="Volumen cognitivo"]');
        await until(()=>evaluate('document.querySelector(".volume-live-recall")?.textContent.includes("2 coincidencias sin confirmar")'),"dos líneas de contexto");
        await evaluate('document.querySelector(".volume-live-recall").scrollIntoView({block:"start"})');
        await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
        assert(await evaluate('document.querySelector(".volume-live-recall").textContent.includes("persona 4")'));
        await screenshot("contexto.png");
      }
      assert.equal((await status()).revision,0);
      return;
    }
    if (studyCycle) {
      const { checkStudyCycle } = await import('./study-cycle-native.mjs');
      return await checkStudyCycle({blind,retry,click,rehearsal,evaluate,until,go,screenshot,data,artifacts});
    }
    if (autonomy) {
      const { checkAutonomy } = await import('./autonomy-native.mjs');
      return await checkAutonomy({sensors,evaluate,send,until,click,screenshot,go,data,artifacts});
    }
    if(stage==='approve' || stage==='measures'){
      await openDashboardDestination(evaluate,until,'puentes');
      await click('button[aria-label="Configuración"]');
      const gemma='Array.from(document.querySelectorAll(".settings-provider-list button")).find(b=>b.textContent.includes("Gemma"))';
      await until(()=>evaluate('Boolean('+gemma+')'),'opción Gemma local');
      await evaluate(gemma+'.click()');
      await until(()=>evaluate(gemma+'.classList.contains("selected")'),'selección de Gemma');
      if(stage==='measures'){
        await go('chat');
        if (contrast) {
          const { checkContrast } = await import('./contrast-native.mjs');
          return await checkContrast({evaluate,send,until,click,screenshot,data,artifacts,go},processes.size > 1);
        }
        if (discovery) {
          const { checkDiscovery } = await import('./discovery-native.mjs');
          return await checkDiscovery({ evaluate, send, until, click, screenshot, data, artifacts, go });
        }
        if (plans) {
          const { checkPlans } = await import('./plans-native.mjs');
          return await checkPlans({ evaluate, send, until, click, screenshot, data, artifacts, go });
        }
        if (learned) {
          const { checkLearned } = await import('./learned-native.mjs');
          return await checkLearned({ evaluate, send, until, click, screenshot, data, artifacts, go });
        }
        if (repair) {
          await click('.screen-tabs button[data-tooltip="Volumen cognitivo"]');
          const result = await until(async () => {
            const text = await evaluate('document.querySelector(".volume-live-result")?.innerText');
            if (solver || sampleHasSolution) return text?.includes('Gemma falló') &&
              text.includes('Rust verificó orden de operaciones · 2 × 3 = 6, 3 + 6 = 9') &&
              text.includes('Repaso pendiente') && text;
            return text?.includes('Corrección pendiente · multiplicar antes de sumar') && text;
          }, 'Diagnóstico del repaso persistido');
          console.log(result);
          await evaluate('document.querySelector(".volume-live-result").scrollIntoView({block:"center",behavior:"instant"})');
          await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
          await screenshot('volumen-correccion.png');
          return;
        }
        if (reasoning) {
          const { checkReasoning } = await import('./reasoning-native.mjs');
          return await checkReasoning({ evaluate, send, until, click, screenshot, data, artifacts });
        }
        if (choice) {
          const { checkChoice } = await import('./p12-choice.mjs');
          return await checkChoice({ evaluate, send, until, click, screenshot, data, artifacts });
        }
        if (transfer) {
          const { checkTransfer } = await import('./p12-transfer.mjs');
          return await checkTransfer({ evaluate, send, until, click, screenshot, data, artifacts });
        }
        const { checkMeasures } = await import('./p08-measures.mjs');
        return await checkMeasures({ evaluate, send, until, click, screenshot, data, artifacts });
      }
      if(indirect){
        await go("flow");
        await until(()=>evaluate('document.querySelector(".episode-proposals summary")?.textContent.includes("(3)")'),"tres propuestas");
        assert(await evaluate('document.querySelector(".episode-proposals").textContent.includes("guardar / almacenar")'));
        await evaluate('document.querySelector(".episode-proposals").open=true');
        await clickText("Rechazar sugerencia");
        await clickText("Confirmar rechazo");
        await until(()=>evaluate('document.querySelector(".rejected-pairs")?.textContent.includes("Guardar archivos")'),"rechazo guardado");
        await click('.screen-tabs button[data-tooltip="Volumen cognitivo"]');
        await until(()=>evaluate('document.querySelector(".volume-live-recall")?.textContent.includes("Pares rechazados 1")'),"rechazo en volumen");
        await evaluate('document.querySelector(".volume-live-recall").scrollIntoView({block:"center"})');
        if(entitiesOnly) assert(await evaluate('document.querySelector(".volume-live-recall").textContent.includes("persona 1 · lugar 1 · objeto 4")'));
        await screenshot("volumen-entidades.png");
        await click('.screen-tabs button[data-tooltip="Flujo cognitivo"]');
        await until(()=>evaluate('document.querySelector(".rejected-pairs")?.textContent.includes("Guardar archivos")'),"rechazo al volver");
        if(entitiesOnly) {
          await evaluate('document.querySelector(".episode-proposals").open=true');
          await evaluate('document.querySelector(".rejected-pairs").open=true');
          await clickText("Volver a permitir");
          await clickText("Confirmar restitución");
          await until(()=>evaluate('document.querySelector(".episode-proposals summary")?.textContent.includes("(3)")'),"restitución");
          assert.equal((await status()).revision,0);
          return;
        }
        const link=id=>"[[Memoria sincronizada/Recuerdos registrados/"+createHash("sha256").update(id).digest("hex")+"|Nota]]";
        await evaluate('document.querySelector(".episode-proposals").open=true');
        await evaluate('document.querySelector(".episode-proposals input").value='+JSON.stringify(link("a")+" → "+link("b")));
        await clickText("Buscar fichas");
        await until(()=>evaluate('document.querySelector(".episode-proposals div button")!==null'),"propuesta desde Obsidian");
        await evaluate('document.querySelector(".episode-proposals").scrollIntoView()');
        await until(()=>evaluate('document.querySelector(".episode-proposals")?.textContent.includes("Pregunta pendiente")'),"duda sobre el puente");
        await screenshot("propuestas.png");
        await clickText("Preparar revisión");
        await until(()=>evaluate('document.querySelectorAll(".memory-associations textarea")[1]?.value.includes("Cedro")'),"citas cargadas");
        await clickText("Revisar relación");
        await until(()=>evaluate('document.querySelector(".memory-associations")?.textContent.includes("Confirmar y guardar relación")'),"revisión");
        assert.equal((await status()).revision,0);
        await clickText("Confirmar y guardar relación");
        await until(async()=> (await status()).revision===1,"confirmación explícita");
        const graph=await evaluate('window.__TAURI_INTERNALS__.invoke("knowledge_graph_snapshot").then(g=>g.nodes.filter(n=>["a","b","c"].includes(n.lifecycle.recordId)))');
        for(const [expectedRevision,a,b,quote] of [[1,"b","c","Cedro"]]){
          const evidence=[a,b].map(recordId=>{
            const node=graph.find(n=>n.lifecycle.recordId===recordId);
            return {recordId,recordVersion:node.recordVersion,recordSha256:node.lifecycle.recordSha256,quote};
          });
          await evaluate('__TAURI_INTERNALS__.invoke("confirm_knowledge_graph_association",'+JSON.stringify({expectedRevision,confirmed:true,evidence})+')');
        }
        assert.equal((await status()).revision,2);
        await fs.cp(path.join(data,"memory"),path.join(artifacts,"approved","memory"),{recursive:true});
        return;
      }
      await go('flow');
      await until(() => evaluate('document.querySelectorAll(".memory-associations select").length===2'), 'fuentes nativas');
      for (const [index, id] of ['a', 'b'].entries()) {
        await evaluate(`(()=>{const select=document.querySelectorAll('.memory-associations select')[${index}]; select.value=${JSON.stringify(id)}; select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        await evaluate(`document.querySelectorAll('.memory-associations textarea')[${index}].focus()`);
        await send('Input.insertText', { text: 'Rust' });
      }
      await until(() => evaluate("Array.from(document.querySelectorAll('.memory-associations button')).find(button=>button.textContent==='Revisar relación')?.matches(':enabled')"), 'revisión habilitada');
      await clickText('Revisar relación');
      await until(() => evaluate('Boolean(document.querySelector(\'[aria-label="Confirmar relación revisada"]\'))'), 'revisión real de citas');
      assert.equal(await evaluate('document.querySelectorAll(".memory-associations article").length'), 0, 'Revisar no guarda');
      await clickText('Confirmar y guardar relación');
      await until(() => evaluate('document.querySelectorAll(".memory-associations article").length===1'), 'relación persistida por el backend real');
      assert.equal((await status()).revision,1);
      await screenshot('approved.png');
      return;
    }
    if(indirect) {
      const prefs=await evaluate('__TAURI_INTERNALS__.invoke("association_preferences")');
      assert.deepEqual(prefs.rejected,[["d","e"]]);
    }
    const state=await status();
    assert.equal(state.revision,indirect?(stage==='restart'?2:4):stage==='restart'?1:3);
    assert.equal(state.associations[0].sourcesCurrent,stage!=='changed');
    const ask=async (surface,expected)=>{
      const avatar=surface==='avatar';
      await go(surface);
      const input=avatar?'.avatar-chat textarea':'#ceqia-message';
      await until(()=>evaluate('Boolean(document.querySelector('+JSON.stringify(input)+'))'),input);
      if(!avatar){
        const toggle='.cloud-control label:nth-of-type(2) input';
        await evaluate('document.querySelector(".cloud-control").closest("details").open=true');
        if(await evaluate('document.querySelector('+JSON.stringify(toggle)+').checked') !== (expected!=='off')) await click(toggle);
      }
      const history=()=>evaluate('__TAURI_INTERNALS__.invoke("conversation_history_status")');
      const before=await history();
      assert.equal(before.exchangeCount,results.length);
      await evaluate('document.querySelector('+JSON.stringify(input)+').focus()');
      await send('Input.insertText',{text:indirect?"¿Qué recuerdos están relacionados con notebook?":thousand && ['on','restored'].includes(expected)?'¿Qué recuerdos están relacionados con Aurora?':'¿Qué vínculos confirmados tengo sobre Rust?'});
      if(avatar) await click('.avatar-chat button[type=submit]');
      else await until(()=>evaluate('(()=>{const b=Array.from(document.querySelectorAll("button:enabled")).find(b=>b.textContent.includes("Revisar mensaje")); if(b)b.click();return !!b})()'),'revisión de chat');
      const detail=avatar?'.avatar-chat pre':'.payload-detail pre';
      const payload=await until(()=>evaluate('document.querySelector('+JSON.stringify(detail)+')?.textContent'),"vista previa");
      if(thousand) assert(!payload.includes("Distractor"));
      if(!indirect) for(const record of records.slice(0,2)) assert.equal(payload.includes(record.intention),expected!=='off',payload);
      if(!indirect) assert.equal(payload.includes('RECUERDOS LOCALES RECUPERADOS'),expected!=='off');
      await click(avatar?'.avatar-chat section button':'.review-actions .primary');
      // The chat window only keeps the last twelve messages on screen.
      const current=await until(async()=>{
        const snapshot=await history();
        return snapshot.revisionId!==before.revisionId && snapshot.exchangeCount===before.exchangeCount+1 && snapshot.exchanges.at(-1);
      },'nuevo intercambio '+surface);
      assert.match(current.responseId,/^memory-links:/);
      const answer=current.assistantText;
      const rendered=avatar?'document.querySelector(".avatar-chat-response")?.textContent':
        'Array.from(document.querySelectorAll(".chat-message.assistant")).at(-1)?.querySelector("p")?.textContent';
      await until(async()=>await evaluate(rendered)===answer,'respuesta visible '+surface);
      console.log(surface,expected,answer);
      if(indirect){
        if(["on","restored"].includes(expected)){
          assert(answer.includes("Relación indirecta") && answer.includes("portátil") && answer.includes("ventilador"),answer);
          assert.equal(answer.match(/Vínculo aprobado entre/g)?.length,2);
        }else{
          assert(!answer.includes("ventilador") && !answer.includes("Relación indirecta"),answer);
          if(expected==="withdrawn")assert(answer.includes("Vínculo aprobado entre"));
        }
      }else if(expected==='on'||expected==='restored'){
        assert.match(answer,/Vínculo aprobado entre/);
        for(const record of records.slice(0,2)) assert.ok(answer.includes(record.intention));
        assert.equal(answer.match(/cita «Rust»/g)?.length,2);
      }else{
        assert.match(answer,expected==='off'?/necesito dos episodios/:/No consta un vínculo aprobado/);
        assert.ok(!answer.includes('ficha «'));
      }
      results.push({pid:child.pid,surface,expected,revision:(await status()).revision,answer});
      await screenshot(expected+'-'+surface+'.png');
    };
    const both=async expected=>{await ask('chat',expected);await ask('avatar',expected)};
    const change=async (action,revision)=>{
      if(indirect){
        const edge=(await status()).associations.find(a=>a.evidence.some(e=>e.recordId==="c"));
        const request={id:edge.id,withdrawn:revision===2,expectedRevision:revision,confirmed:true};
        await evaluate('__TAURI_INTERNALS__.invoke("set_knowledge_graph_association_withdrawn",'+JSON.stringify(request)+')');
        assert.equal((await status()).revision,revision+1);
        return;
      }
      await go('flow');
      await until(()=>evaluate('document.querySelector(".memory-associations article button")?.textContent==='+JSON.stringify(action)),action);
      await clickText(action);
      await until(()=>evaluate('Boolean(document.querySelector(\'[aria-label="Confirmar cambio de relación"]\'))'),'confirmación');
      await clickText('Confirmar cambio');
      await until(async()=>(await status()).revision===revision,'revisión '+revision);
    };
    if(stage==='restart'){
      await both('on');
      await both('off');
      await change('Retirar relación',2);
      await both('withdrawn');
      await change('Restaurar relación',3);
      await both('restored');
    }else await both('changed');
  } catch(error){
    if(send && socket?.readyState===WebSocket.OPEN){
      const dump=await send('Runtime.evaluate',{expression:'document.body.innerText',returnByValue:true}).catch(()=>null);
      if(dump)await fs.writeFile(path.join(artifacts,'failure.txt'),dump.result.value);
    }
    throw error;
  } finally {
    socket?.close();
    if(child.exitCode===null && child.pid){const closed=once(child,'exit');child.kill();await closed;}
  }
}
try {
  if (measures || transfer) {
    await session('measures');
    if (contrast) {
      await session('measures');
      assert.equal(processes.size,2);
    }
    assert.equal(await hash(),initial);
    console.log(rehearsal ? 'Ciclo con inactividad simulada' : studyCycle ? 'Ciclo automático verificado' : sensors ? 'Prueba de sensores SNN terminada' : autonomy ? 'SNN y atención del avatar OK' : plans ? 'Análisis documental en chat y avatar OK' : learned ? 'Transferencia NOD en chat y avatar OK' : repair ? 'Volumen y diagnóstico OK' : reasoning ? 'Razonamiento y NOD OK' : transfer ? 'P12 NOD OK' : 'P08 OK',artifacts);
  } else {
    await session('approve');
    if(aliases) {
      await session("restart");
      assert.equal(await hash(),initial);
      assert.equal(processes.size,2);
      console.log("Apodos y referente OK",artifacts);
    } else if(motives) {
      assert.equal(await hash(),initial);
      records[2].intention="Entrega de Luis Fernández";
      records[3].intention="Entrega de Luis Campos";
      await fs.writeFile(sourcePath,JSON.stringify(records));
      const updated=await hash();
      await session("restart");
      assert.equal(await hash(),updated);
      assert.equal(processes.size,2);
      console.log("Transferencia contextual OK",artifacts);
    } else if(entitiesOnly) {
      assert.equal(await hash(),initial);
      console.log("Entidades y restitución OK",artifacts);
    } else {
      await session('restart');
      assert.equal(await hash(),initial);
      records[1].intention='Experiencia nativa B revisada: aprender Rust';
      await fs.writeFile(sourcePath,JSON.stringify(records));
      const modified=await hash();
      await session('changed');
      assert.equal(await hash(),modified);
      assert.equal(processes.size,3);
      assert.equal(results.length,10);
      await fs.writeFile(path.join(artifacts,'result.json'),JSON.stringify(results,null,2));
      console.log('P13 OK',artifacts);
    }
  }
} finally {await server.close()}
