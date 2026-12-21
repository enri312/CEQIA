// Real Windows Tauri/WebView2 acceptance with a synthetic memory store.
// Fish receives only replies generated from the synthetic test questions.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { preview as startPreview } from 'vite';
import { openDashboardDestination } from './dashboard-navigation.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const arg = name => process.argv[process.argv.indexOf(name) + 1];
const p19 = process.argv.includes('--p19');
const authored = process.argv.includes('--authored');
const seconds = process.argv.includes('--seconds') ? Number(arg('--seconds')) : 1800;
assert(Number.isInteger(seconds) && seconds >= 60 && seconds <= 3600);
const out = path.resolve(arg('--out'));
assert(out.startsWith(path.resolve(root, 'runtime/artifacts') + path.sep));
const data = path.join(out, 'data');
await fs.mkdir(path.join(data, 'memory'), { recursive: true });
const cases = ['Mirlo','Yvoty','Laurel','Tordillo','Barro','Coral','Ciprés','Aliso','Cedro','Pampa','Nube','Faro'].map((name, index) => ({
  question: `${p19 ? "Estoy feliz. " : ""}¿Cuál es el código del pedido del proyecto ${name}?`,
  title: `Proyecto ${name}`,
  expected: `JADE-${43 + index}`,
  distractor: `LUNA-${73 + index}`,
}));
const records = cases.flatMap((c, i) => [
  { id: `p18-${i}-pedido`, intention: c.title, summary: `El código del pedido es ${c.expected}.` },
  { id: `p18-${i}-envio`, intention: c.title, summary: `El código del envío es ${c.distractor}.` },
].map(r => ({ ...r, kind:'Enseñanza', memoryType:'semantic', memoryStatus:'confirmed', source:'owner',
  startedAt:'2026-11-15T12:00:00Z', finishedAt:'2026-11-15T12:05:00Z' })));
const source = path.join(data, 'memory/records.json');
await fs.writeFile(source, JSON.stringify(records));
const sourceHash = () => fs.readFile(source).then(b => createHash('sha256').update(b).digest('hex'));
const initialHash = await sourceHash();
await fs.writeFile(path.join(data,'memory/automatic-v1.json'), JSON.stringify({schemaVersion:1,enabled:false,records:[],decisions:[]}));
await fs.writeFile(path.join(data,'memory/self-study-v1.json'), JSON.stringify({schemaVersion:1,enabled:false,
  biblicalTradition:'catholic',phase:'idle',lastStartedAt:null,lastCompletedAt:null,lastError:null,records:[]}));

// Preserve exactly the existing approved Fish voice profile, with no other
// private data copied into the test. The key stays in the child environment.
const realData = process.env.CEQIA_DATA_DIR || process.env.NYXIA_DATA_DIR || process.env.ALICE_DATA_DIR || path.join(root,'data');
const realVoice = path.join(realData, 'voice-profile.json');
try { await fs.copyFile(realVoice, path.join(data,'voice-profile.json')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/(api[_-]?key|token|secret|pass(word|wd)?|cookie|authorization|credential|proxy|access[_-]?key|private[_-]?key)/i.test(name)
      || /^(CEQIA_|NYXIA_|ALICE_|FISH_|OPENAI_|ANTHROPIC_|GEMINI_|XAI_|OPENROUTER_|DEEPSEEK_|WEBVIEW2_)/.test(name)) delete env[name];
}
for (const suffix of ['INFERENCE_HOME','AVATAR_PATH','ANIMATION_DIR','FISH_REFERENCE_ID','GPU_LAYERS','LFM3_CPU_ONLY','QWEN_CPU_ONLY']) {
  const value = process.env['CEQIA_'+suffix] || process.env['ALICE_'+suffix];
  if (value) env['CEQIA_'+suffix] = value;
}
assert(process.env.FISH_API_KEY?.trim(), 'Fish Audio requiere la clave configurada');
env.FISH_API_KEY = process.env.FISH_API_KEY;
env.CEQIA_INFERENCE_HOME ??= 'D:/CEQIA-model-evaluation';
env.CEQIA_DATA_DIR = data;
env.WEBVIEW2_USER_DATA_FOLDER = path.join(out,'webview');
env.TEMP = env.TMP = out;
const port = await new Promise((resolve,reject) => {
  const s = net.createServer().once('error',reject);
  s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(e=>e?reject(e):resolve(p));});
});
env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`;
const server = await startPreview({configFile:false,root:path.join(root,'Frontend'),
  preview:{host:'localhost',port:5173,strictPort:true}});
const child = spawn(path.join(root,'.cargo-target/debug/ceqia.exe'),[],{
  cwd:path.join(root,'Backend/src-tauri'),env,stdio:'ignore',windowsHide:false});
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const phase = async value => fs.writeFile(path.join(out,'phase.txt'),value);
let socket, send, evaluate, started = null, errorText = null;
const turns = [];
const actions = [];
let frameStats = null, actionFrameStats = null, rendererName = null, viewport = null;
await phase('setup');
async function until(read,label,timeout=30000) {
  const end = Date.now()+timeout;
  while(Date.now()<end) {
    if(child.exitCode!==null || child.signalCode) throw Error('Tauri terminó: '+(child.signalCode ?? child.exitCode));
    const value=await read();
    if(value) return value;
    await wait(200);
  }
  throw Error('Tiempo agotado: '+label);
}
try {
  const target=await until(async()=>{
    try {
      const pages=await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(1000)}).then(r=>r.json());
      return pages.find(p=>p.type==='page'&&p.url.startsWith('http://localhost:5173'));
    } catch { return null; }
  },'WebView2',60000);
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await once(socket,'open');
  const pending=new Map();
  let seq=0;
  socket.addEventListener('message',event=>{
    const m=JSON.parse(event.data), p=pending.get(m.id);
    if(!p)return;
    pending.delete(m.id);clearTimeout(p.timer);
    m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
  });
  send=(method,params={},timeout=20000)=>new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP '+method));},timeout);
    pending.set(id,{resolve,reject,timer});
    socket.send(JSON.stringify({id,method,params}));
  });
  evaluate=async(expression,timeout=20000)=>{
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true},timeout);
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);
    return result.result.value;
  };
  const screenshot=async name=>{
    const result=await send('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(out,name),Buffer.from(result.data,'base64'));
  };
  const click=async selector=>{
    const q=JSON.stringify(selector);
    await until(()=>evaluate(`Boolean(document.querySelector(${q})?.matches(':enabled'))`),selector);
    await evaluate(`document.querySelector(${q}).click()`);
  };
  const button=async text=>{
    const expr=`Array.from(document.querySelectorAll('.avatar-chat button')).find(b=>b.textContent===${JSON.stringify(text)}&&!b.disabled&&!b.hidden&&!b.closest('[hidden]'))`;
    await until(()=>evaluate('Boolean('+expr+')'),text,90000);
    await evaluate(expr+'.click()');
  };
  const invoke=(name,args={})=>evaluate(`__TAURI_INTERNALS__.invoke(${JSON.stringify(name)},${JSON.stringify(args)})`,120000);
  await until(()=>evaluate('Boolean(document.querySelector(".dashboard-shortcut"))'),'Dashboard');
  await openDashboardDestination(evaluate,until,'puentes');
  await click('button[aria-label="Configuración"]');
  const gemma='Array.from(document.querySelectorAll(".settings-provider-list button")).find(b=>b.textContent.includes("Gemma"))';
  await until(()=>evaluate('Boolean('+gemma+')'),'Gemma');
  await evaluate(gemma+'.click()');
  await until(()=>evaluate(gemma+'.classList.contains("selected")'),'selección Gemma');
  await invoke('start_local_runtime',{textOnly:true});
  await openDashboardDestination(evaluate,until,'rostro');
  await click('button[data-tooltip="Avatar"]');
  await until(()=>evaluate('Boolean(document.querySelector(".avatar-viewer-state.state-ready")&&document.querySelector(".avatar-viewer canvas")&&document.querySelector(".avatar-chat"))'),'avatar real',120000);
  await evaluate('document.querySelector(".avatar-chat").open=true');
  await send('Page.bringToFront').catch(()=>{});
  rendererName=await evaluate(`(()=>{
    const canvas=document.querySelector('.avatar-viewer canvas');
    const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
    const ext=gl?.getExtension('WEBGL_debug_renderer_info');
    return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null;
  })()`);
  await evaluate('document.querySelector(".avatar-viewer canvas").scrollIntoView({block:"center"})');
  await evaluate(`(()=>{
    const canvas=document.querySelector('.avatar-viewer canvas');
    const f=globalThis.__p18Frames={intervals:[],lost:0,hidden:0,frames:0};
    canvas.addEventListener('webglcontextlost',()=>f.lost++);
    let last=performance.now();
    const sample=t=>{if(document.hidden)f.hidden++;f.frames++;f.intervals.push(t-last);last=t;requestAnimationFrame(sample)};
    requestAnimationFrame(sample);
  })()`);
  await screenshot('avatar-inicio.png');
  if (p19) {
    viewport=await evaluate(`(async()=>{
      const layout=document.querySelector(".avatar-layout"), stage=document.querySelector(".avatar-stage");
      const view=document.querySelector(".avatar-viewer"), canvas=view.querySelector("canvas");
      const help=document.querySelector(".avatar-viewer-help");
      const inspector=document.querySelector(".avatar-inspector");
      const image=getComputedStyle(view).backgroundImage.match(/url\\("?(.*?)"?\\)/)?.[1];
      const imageLoaded=image && (await fetch(image)).ok;
      return {width:view.clientWidth,height:view.clientHeight,stageWidth:stage.clientWidth,layoutWidth:layout.clientWidth,
        inspectorBelow:inspector.getBoundingClientRect().top>=stage.getBoundingClientRect().bottom,
        helpBelow:help.getBoundingClientRect().top>=view.getBoundingClientRect().bottom-1 || getComputedStyle(help).display==="none",
        canvasWidth:canvas.width,canvasHeight:canvas.height,backgroundLoaded:Boolean(imageLoaded)};
    })()`);
    assert(viewport.stageWidth>=viewport.layoutWidth-4,"La escena debe usar todo el ancho disponible");
    assert(viewport.inspectorBelow,"El inspector debe quedar debajo de la escena");
    assert(viewport.helpBelow,"La ayuda debe quedar fuera del lienzo del avatar");
    assert(viewport.backgroundLoaded,"El fondo local debe estar disponible");
    assert(viewport.canvasWidth*viewport.canvasHeight<=1_010_000,"El framebuffer debe respetar el presupuesto de un megapíxel");
    if (authored) {
      const catalog = await invoke("avatar_zephir_clips");
      assert.equal(catalog.authored?.clips?.length,55,"El catálogo debe corresponder al VRM instalado");
      assert.equal(await evaluate('document.querySelector("[data-ceqia-hair-materials]")?.dataset.ceqiaHairMaterials'),"2","Cabello y coleta");
      const hair = await until(()=>evaluate('document.querySelector("[data-ceqia-authored-hair]")?.dataset.ceqiaAuthoredHair'),'cabello original');
      await until(()=>evaluate(`document.querySelector("[data-ceqia-authored-hair]")?.dataset.ceqiaAuthoredHair!==${JSON.stringify(hair)}`),'movimiento del cabello original');
    }
    const select = 'select[aria-label="Expresión de CEQIA"]';
    const looks = await evaluate(`Array.from(document.querySelector(${JSON.stringify(select)}).options).map(o=>o.value).filter(Boolean)`);
    assert.equal(looks.length,12);
    for (const [slot,look] of looks.entries()) {
      await evaluate(`(()=>{const s=document.querySelector(${JSON.stringify(select)});s.value=${JSON.stringify(look)};s.dispatchEvent(new Event('change'))})()`);
      await until(()=>evaluate(`document.querySelector('[data-ceqia-look]')?.dataset.ceqiaLook===${JSON.stringify(look)}`),look);
      await until(()=>evaluate(`(()=>{const d=document.querySelector('[data-ceqia-look]')?.dataset;return d&&Number(d.ceqiaExpressionWeight)>.95&&d.ceqiaIrisSlot===${JSON.stringify(String(slot))}})()`),'morfología e iris '+look);
      await screenshot('expresion-'+look+'.png');
      actions.push({name:'expression '+look,ok:true});
    }
    await evaluate(`document.querySelector(${JSON.stringify(select)}).value=''`);
    async function order(message, selector, expected) {
      await evaluate('document.querySelector(".avatar-chat textarea").focus()');
      await send('Input.insertText',{text:message});
      await click('.avatar-chat button[type=submit]');
      await until(()=>evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.startsWith(${JSON.stringify(expected)})`),message,40000);
      actions.push({name:message,ok:true});
      await evaluate('document.querySelector(".avatar-viewer canvas").scrollIntoView({block:"center"})');
      await screenshot('accion-'+actions.length+'.png');
    }
    async function rearView(name) {
      if (!authored) return;
      const {x,y,dx}=await evaluate(`(()=>{const r=document.querySelector(".avatar-viewer canvas").getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2,dx:r.height/4}})()`);
      for (const sign of [1,-1]) {
        const mouse=(type,x,buttons)=>send("Input.dispatchMouseEvent",{type,x,y,buttons,button:"left",clickCount:1});
        await mouse("mousePressed",x-sign*dx,1);
        await mouse("mouseMoved",x+sign*dx,1);
        await mouse("mouseReleased",x+sign*dx,0);
        await wait(1300);
        if (sign===1) await screenshot("espalda-"+name+".png");
      }
    }
    await order('CEQIA, sentate en la silla.','.avatar-zephir-chair','Levantarse');
    if(authored) assert(await evaluate('Number(document.querySelector("[data-ceqia-cloth-channels]")?.dataset.ceqiaClothChannels)>0'),"Ropa animada en silla");
    await rearView("silla");
    await order('Levantate.','.avatar-zephir-chair','Sentarse');
    await order('Sentate en el piso.','.avatar-zephir-floor','Levantarse');
    await rearView("piso");
    await order('Levantate.','.avatar-zephir-floor','Sentarse');
    for (const [message,amount] of [['Activar visor','1.000'],['Recoger visor','0.000']]) {
      await evaluate('document.querySelector(".avatar-chat textarea").focus()');
      await send('Input.insertText',{text:message});
      await click('.avatar-chat button[type=submit]');
      if(authored) {
        const action=amount==="1.000"?"visorOn":"visorOff";
        await until(()=>evaluate(`document.querySelector("[data-ceqia-authored-action]")?.dataset.ceqiaAuthoredAction===${JSON.stringify(action)}`),action);
        const arm=await evaluate('Number(document.querySelector("[data-ceqia-authored-arm]").dataset.ceqiaAuthoredArm)');
        await until(()=>evaluate(`(()=>{const d=document.querySelector("[data-ceqia-authored-action]")?.dataset;return d?.ceqiaAuthoredAction===${JSON.stringify(action)}&&Math.abs(Number(d.ceqiaAuthoredArm)-${arm})>.15&&Number(d.ceqiaVisorMorph)>.15})()`),'movimiento de brazo y visor '+action,10000);
        await evaluate('document.querySelector(".avatar-viewer canvas").scrollIntoView({block:"center"})');
        await screenshot('visor-movimiento-'+action+'.png');
      }
      await until(()=>evaluate(`document.querySelector('[data-ceqia-visor]')?.dataset.ceqiaVisor===${JSON.stringify(amount)}`),message);
      actions.push({name:message,ok:true});
      await evaluate('document.querySelector(".avatar-viewer canvas").scrollIntoView({block:"center"})');
      await screenshot('accion-'+actions.length+'.png');
    }
    if (authored) {
      async function authoredOrder(message, action) {
        await evaluate('document.querySelector(".avatar-chat textarea").focus()');
        await send('Input.insertText',{text:message});
        await click('.avatar-chat button[type=submit]');
        const status = `document.querySelector("[data-ceqia-authored-action]")?.dataset.ceqiaAuthoredAction`;
        await until(()=>evaluate(`${status}===${JSON.stringify(action)}`),action,20000);
        await until(()=>evaluate('Number(document.querySelector("[data-ceqia-authored-frame]")?.dataset.ceqiaAuthoredFrame)>3'),"cuadros "+action);
        if(action==="visorProject") await until(()=>evaluate('Number(document.querySelector("[data-ceqia-visor-morph]")?.dataset.ceqiaVisorMorph)>.7'),"proyección de visor",12000);
        await evaluate('document.querySelector(".avatar-viewer canvas").scrollIntoView({block:"center"})');
        await screenshot('blender-'+action+'.png');
        await until(()=>evaluate(`${status}==="idle"`),"fin "+action,25000);
        actions.push({name:message,original:action,ok:true});
      }
      for(const [message,action] of [
        ["Proyectar el visor","visorProject"],["Respirá suavemente","breathe"],
        ["Pensá un momento","think"],["Caminá","walk"],["Caminar hacia atrás","walkBack"],
        ["Corré","run"],["Da un paso a la izquierda","stepLeft"],["Da un paso a la derecha","stepRight"],
        ["Girá a la izquierda","turnLeft"],["Girá a la derecha","turnRight"],["Saltá","jump"],
      ]) await authoredOrder(message,action);
    }
    assert.equal(await invoke('avatar_plan_action',{message:'No activar visor'}),null);
    assert.equal(await invoke('avatar_plan_action',{message:'Explicame «sentate en el piso»'}),null);
    actionFrameStats=await evaluate(`(()=>{const f=globalThis.__p18Frames;const a=f.intervals.sort((a,b)=>a-b);
      const stats={frames:f.frames,contextLost:f.lost,hidden:f.hidden,p50ms:a[Math.floor(a.length*.5)],p95ms:a[Math.floor(a.length*.95)]};
      f.intervals=[];f.frames=f.hidden=f.lost=0;return stats})()`);
    assert.equal(actionFrameStats.contextLost,0);
    if (authored) {
      const contacts = await evaluate('JSON.parse(document.querySelector("[data-ceqia-contacts]").dataset.ceqiaContacts)');
      actionFrameStats.contacts = contacts;
      await fs.writeFile(path.join(out,'contacts.json'),JSON.stringify(actionFrameStats,null,2));
      assert(contacts.hair > 0 && contacts.sleeves > 0 && contacts.hood > 0);
      assert(contacts.maxMm <= 12.001 && contacts.invalid === 0);
    }
  }
  started=Date.now();
  await phase('idle');
  console.log('Avatar listo; inicio del período medido',new Date(started).toISOString());
  const interval = seconds>=1800 ? 150000 : Math.max(60000,seconds*1000);
  const deadline=started+seconds*1000;
  for(let index=0;Date.now()<deadline;index++){
    const c=cases[index%cases.length], turn={id:index+1,expected:c.expected};
    const begin=Date.now();
    try {
      await phase('model-'+turn.id);
      const before=await invoke('conversation_history_status');
      await evaluate('document.querySelector(".avatar-chat").open=true');
      await until(()=>evaluate('Boolean(document.querySelector(".avatar-chat textarea")?.matches(":enabled"))'),'entrada del avatar');
      await evaluate('(()=>{const input=document.querySelector(".avatar-chat textarea");input.focus();input.select()})()');
      await send('Input.insertText',{text:c.question});
      await until(()=>evaluate(`document.querySelector(".avatar-chat textarea").value===${JSON.stringify(c.question)}`),'pregunta introducida');
      await click('.avatar-chat button[type=submit]');
      const payload=await until(()=>evaluate('document.querySelector(".avatar-chat section:not([hidden]) pre")?.textContent'),'contexto autorizado');
      turn.sourceIncluded=payload.includes(c.expected);
      turn.distractorIncluded=payload.includes(c.distractor);
      assert(turn.sourceIncluded,'La ficha de prueba no fue recuperada');
      await button('Autorizar y enviar');
      if(authored) await until(()=>evaluate('document.querySelector("[data-ceqia-authored-action]")?.dataset.ceqiaAuthoredAction==="thinking"'),"pensamiento original desde el cerebro",12000);
      const exchange=await until(async()=>{
        const h=await invoke('conversation_history_status');
        return h.revisionId!==before.revisionId&&h.exchangeCount===before.exchangeCount+1&&h.exchanges.at(-1);
      },'respuesta real',230000);
      turn.modelSeconds=(Date.now()-begin)/1000;
      turn.response=exchange.assistantText;
      if (p19) {
        turn.presentation=await invoke('avatar_plan_presentation',{exchangeId:exchange.exchangeId});
        assert.equal(turn.presentation.responseId,exchange.responseId);
        assert.equal(turn.presentation.look,"alegria");
        await until(()=>evaluate('document.querySelector("[data-ceqia-look]")?.dataset.ceqiaLook==="alegria"'),'expresión automática de alegría');
        await evaluate('document.querySelector(".avatar-viewer canvas").scrollIntoView({block:"center"})');
        await screenshot('avatar-alegria-automatica.png');
        await until(()=>evaluate(`document.querySelector('[data-ceqia-expression-source]')?.dataset.ceqiaExpressionSource===${JSON.stringify(turn.presentation.source)}`),'plan de presentación');
      }
      turn.answerCorrect=turn.response.includes(c.expected)&&!turn.response.includes(c.distractor)&&/ficha|\[F\d+\]/i.test(turn.response);
      await phase('fish-'+turn.id);
      const voiceStart=Date.now();
      await button('Revisar voz de Fish Audio');
      await button('Autorizar envío a Fish Audio');
      await until(()=>evaluate('(()=>{const a=document.querySelector(".avatar-chat audio");return a&&!a.hidden&&a.readyState>=2&&Number.isFinite(a.duration)&&a.duration>0})()'),'audio de Fish',120000);
      turn.fishSeconds=(Date.now()-voiceStart)/1000;
      await evaluate('(()=>{const a=document.querySelector(".avatar-chat audio"); if(a.paused&&a.currentTime===0)return a.play();})()');
      await evaluate('document.querySelector(".avatar-viewer canvas").scrollIntoView({block:"center"})');
      await until(()=>evaluate('document.querySelector(".avatar-chat audio")?.currentTime>0'),'reproducción real');
      if(p19) {
        await until(()=>evaluate('Number(document.querySelector("[data-ceqia-mouth]")?.dataset.ceqiaMouth)>.01'),'labios movidos por voz',20000);
        turn.lipSync=true;
      }
      if(index===0)await screenshot('avatar-voz.png');
      await until(()=>evaluate('document.querySelector(".avatar-chat audio")?.ended'),'fin de reproducción',90000);
      turn.audioSeconds=await evaluate('document.querySelector(".avatar-chat audio").duration');
      turn.ok=turn.audioSeconds>0&&turn.response.length>0;
    } catch(error) {
      turn.ok=false;turn.error=String(error.message??error);
    }
    turns.push(turn);
    await fs.writeFile(path.join(out,'turns.json'),JSON.stringify(turns,null,2));
    console.log('Turno',turn.id,turn.ok,turn.modelSeconds,turn.fishSeconds,turn.error??'');
    if(index===0&&(!turn.ok||!turn.answerCorrect))throw Error('Falló la aceptación inicial: '+(turn.error??turn.response));
    await phase('idle');
    if(seconds>=1800 && (index===0||index===1)) {
      const label=index===0?'Sentarse':'Levantarse';
      const expected=index===0?'Levantarse':'Sentarse';
      const action={name:label,ok:false};
      try {
        await until(()=>evaluate(`(()=>{const b=document.querySelector('.avatar-zephir-chair');return b&&!b.hidden&&!b.disabled&&b.textContent.startsWith(${JSON.stringify(label)})})()`),label,20000);
        await click('.avatar-zephir-chair');
        await until(()=>evaluate(`document.querySelector('.avatar-zephir-chair')?.textContent.startsWith(${JSON.stringify(expected)})`),expected,30000);
        action.ok=true;
        await screenshot(index===0?'avatar-sentado.png':'avatar-levantado.png');
      } catch(error) { action.error=String(error.message??error); }
      actions.push(action);
      await fs.writeFile(path.join(out,'actions.json'),JSON.stringify(actions,null,2));
    }
    const next=Math.min(deadline,started+(index+1)*interval);
    while(Date.now()<next) {
      await until(()=>evaluate('Boolean(document.querySelector(".avatar-viewer-state.state-ready")&&document.querySelector(".avatar-viewer canvas"))'),'visor durante la sesión',5000);
      await wait(Math.min(5000,next-Date.now()));
    }
  }
  assert(Date.now()-started>=seconds*1000);
  frameStats=await evaluate(`(()=>{const f=globalThis.__p18Frames;const a=f.intervals.sort((a,b)=>a-b);return {
    frames:f.frames,hidden:f.hidden,contextLost:f.lost,p50ms:a[Math.floor(a.length*.5)],p95ms:a[Math.floor(a.length*.95)]}})()`);
  await screenshot('avatar-fin.png');
  assert.equal(await sourceHash(),initialHash,'El banco de fichas debe conservarse');
  assert(turns.every(t=>t.ok),'Al menos un turno falló');
  assert.equal(frameStats.contextLost,0);
} catch(error) {
  errorText=String(error.message??error);
  if(evaluate)await fs.writeFile(path.join(out,'failure.txt'),await evaluate('document.body.innerText').catch(()=>errorText));
} finally {
  await phase('cleanup');
  const elapsed=started===null?0:(Date.now()-started)/1000;
  await fs.writeFile(path.join(out,'native.json'),JSON.stringify({seconds,elapsed,turns,actions,frameStats,actionFrameStats,rendererName,viewport,error:errorText,sourceUnchanged:await sourceHash()===initialHash},null,2));
  if(evaluate)await evaluate('__TAURI_INTERNALS__.invoke("stop_local_runtime")',20000).catch(()=>{});
  socket?.close();
  if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}
  await server.httpServer.close();
}
if(errorText)throw Error(errorText);
