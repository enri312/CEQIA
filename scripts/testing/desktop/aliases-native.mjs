import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

export async function checkAliases({stage,go,evaluate,until,click,send,screenshot,family,temporal}){
  const history=()=>evaluate('__TAURI_INTERNALS__.invoke("conversation_history_status")');
  const ask=async(avatar,text,kind,expected,options={})=>{
    await go(avatar?"avatar":"chat");
    const field=avatar?".avatar-chat textarea":"#ceqia-message";
    await until(()=>evaluate('Boolean(document.querySelector('+JSON.stringify(field)+'))'),field);
    if(!avatar){
      await evaluate('document.querySelector(".cloud-control").closest("details").open=true');
      for(const [index,active] of [[1,options.history!==false],[2,options.memory!==false]]) {
        const toggle=".cloud-control label:nth-of-type("+index+") input";
        if(await evaluate('document.querySelector('+JSON.stringify(toggle)+').checked')!==active) await click(toggle);
      }
    }
    const before=await history();
    console.log("consulta",avatar?"visor":"chat",text,before.exchangeCount);
    await evaluate('document.querySelector('+JSON.stringify(field)+').focus()');
    if(options.dictate && process.env.CEQIA_TEST_DICTATION_WAV) {
      await dictate({evaluate,click,until,send,screenshot});
      assert.equal((await history()).exchangeCount,before.exchangeCount);
    } else await send("Input.insertText",{text});
    if(avatar) await click(".avatar-chat button[type=submit]");
    else await until(()=>evaluate('(()=>{const b=Array.from(document.querySelectorAll("button:enabled")).find(b=>b.textContent.includes("Revisar mensaje")); if(b)b.click();return !!b})()'),"revisión");
    const detail=avatar?".avatar-chat pre":".payload-detail pre";
    const payload=await until(()=>evaluate('document.querySelector('+JSON.stringify(detail)+')?.textContent'),"vista previa");
    console.log("revisión",payload.slice(0,1200));
    assert(!payload.includes("Distractor"));
    if(options.memory===false) assert(!payload.includes("RECUERDOS LOCALES"));
    if(options.history===false) assert(!payload.includes("HISTORIAL LOCAL"));
    await click(avatar?".avatar-chat section button":".review-actions .primary");
    const current=await until(async()=>{
      const snapshot=await history();
      return snapshot.exchangeCount===before.exchangeCount+1 && snapshot.exchanges.at(-1);
    },"respuesta persistida");
    console.log("respuesta",current.responseId,current.assistantText);
    assert(current.responseId.startsWith((options.event?"event-":options.relation?"relation-":"alias-")+kind+":"));
    for(const item of options.exclude??[]) assert(!current.assistantText.includes(item));
    for(const item of expected) assert(current.assistantText.includes(item),item);
    if(kind==="uncertain") assert(!current.assistantText.includes("[F"));
    if(kind==="resolved" && !family) assert(!current.assistantText.includes("[F2]"));
    const rendered=avatar?'document.querySelector(".avatar-chat-response")?.textContent':
      'Array.from(document.querySelectorAll(".chat-message.assistant")).at(-1)?.querySelector("p")?.textContent';
    await until(async()=>await evaluate(rendered)===current.assistantText,"respuesta visible");
    if(options.speech){
      await click(".avatar-chat section:last-of-type button");
      const spoken=await until(()=>evaluate('document.querySelector(".avatar-chat section:last-of-type p").textContent'),"vista previa de voz");
      assert(spoken.startsWith("[confident, conversational] Según las fichas que revisaste, Ana López figura como tu hermana."));
      assert(!spoken.includes("[F"));
      console.log("Vista previa de Fish verificada");
      await click(".avatar-chat section:last-of-type button:nth-of-type(2)");
    }
    if(options.shot) await screenshot(options.shot+".png");
    if(options.volume){
      if(avatar) await go("chat");
      await click('.screen-tabs button[data-tooltip="Volumen cognitivo"]');
      await until(()=>evaluate('document.querySelector(".volume-live-recall")?.textContent.includes('+JSON.stringify(options.volume)+')'),"Volumen "+options.volume);
      await evaluate('document.querySelector(".volume-live-recall").scrollIntoView({block:"start"})');
      if(!family) await until(()=>evaluate('document.querySelector(".volume-live-recall").textContent.includes("persona 5")'),"cinco menciones en episodios");
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      await screenshot("volumen-"+(options.relation?"relacion-":"")+kind+".png");
    }
  };
  if(temporal) {
    if(stage==="approve"){
      await ask(false,"¿Qué hice en mayo de 2025?","resolved",["me mudé a Córdoba","[F1]"],{event:true,exclude:["avatar","diseño"]});
      await ask(false,"¿Qué hicimos juntos en mayo de 2025?","resolved",["empezamos el proyecto del avatar» [F1]","terminamos el primer diseño» [F2]"],{event:true,exclude:["Córdoba","visor"],shot:"memoria-temporal"});
      return;
    }
    await ask(true,"¿Y después?","resolved",["3 de junio de 2025","probamos el visor","[F1]"],{event:true,shot:"visor-despues"});
    await ask(false,"¿Y antes?","resolved",["18 de mayo de 2025","primer diseño"],{event:true,volume:"Acontecimiento personal"});
    await ask(false,"¿Y después?","uncertain",["fecha completa"],{history:false});
    await ask(false,"¿Qué hicimos en 2025?","uncertain",["autorizado"],{memory:false});
    return;
  }
  if(family) {
    if(stage==="approve"){
      await ask(false,"¿Quién es mi sobrino?","resolved",["Ana López","Juan Pérez","tu sobrino","[F1]","[F2]"],{relation:true});
      return;
    }
    await ask(true,"¿Cómo se llama el esposo de mi hermana?","resolved",["Ana López","Pablo Ruiz","tu cuñado","[F1]","[F2]"],{relation:true,dictate:true,shot:"visor-familia"});
    await ask(false,"¿Cuándo se graduó él?","resolved",["Pablo Ruiz","8 de mayo de 2023","[F1]","[F2]","[F3]"],{event:true,volume:"Acontecimiento personal"});
    await ask(true,"¿Cuándo cumple años mi hermana?","choice",["4 de junio","6 de junio","[F2]","[F3]","fechas distintas"],{event:true,shot:"fechas-distintas"});
    await ask(false,"¿Quién es mi cuñado?","uncertain",["autorizadas"],{memory:false});
    return;
  }
  if(stage==="approve"){
    await ask(false,"¿Quién es mi hermana?","resolved",["Ana López","tu hermana","[F1]"],{relation:true});
    await ask(false,"¿Quién es Majo?","resolved",["María López","Majo","[F1]"]);
    return;
  }
  await ask(true,"¿De quién hablábamos?","resolved",["María López","Majo","[F1]"],{shot:"visor-apodo"});
  await ask(false,"¿Quién es Lucho?","choice",["Luis Fernández","Luis Campos","[F1]","[F2]","¿A quién"],{volume:"Apodo ambiguo"});
  await ask(true,"Me refiero a Luis Campos","resolved",["Luis Campos","[F1]"]);
  await ask(false,"¿Y él?","resolved",["Luis Campos","[F1]"],{volume:"Identidad según apodo"});
  await ask(false,"¿Cómo se llama mi amigo?","choice",["Mateo Cano","Pedro Vega","[F1]","[F2]"],{relation:true,volume:"Relación ambigua"});
  await ask(true,"Me refiero a Pedro Vega","resolved",["Pedro Vega","tu amigo","[F1]"],{relation:true});
  await ask(false,"Cambiando de tema, ¿quién es mi hermana?","resolved",["Ana López","[F1]"],{relation:true,volume:"Relación personal"});
  await ask(true,"¿Y ella?","resolved",["Ana López","[F1]"],{relation:true,speech:true,shot:"visor-hermana"});
  await ask(false,"Otro tema, ¿y ella?","uncertain",["historial"]);
  await ask(false,"¿De quién hablábamos?","uncertain",["historial"],{history:false});
  await ask(false,"¿Quién es Majo?","uncertain",["autorizadas"],{memory:false});
}

// Use an isolated virtual stream. Never request the notebook microphone.
async function dictate({evaluate,click,until,send,screenshot}){
  const wav=await readFile(process.env.CEQIA_TEST_DICTATION_WAV);
  assert.equal(wav.subarray(0,4).toString(),"RIFF");
  assert(wav.length<2_000_000);
  const setup=await send("Runtime.evaluate",{userGesture:true,awaitPromise:true,returnByValue:true,expression:
    '(async()=>{const context=new AudioContext();await context.resume();const buffer=await context.decodeAudioData(Uint8Array.from(atob('+
    JSON.stringify(wav.toString("base64"))+'),c=>c.charCodeAt(0)).buffer);'+
    'const mic=()=>{const dst=context.createMediaStreamDestination();const source=context.createBufferSource();source.buffer=buffer;source.connect(dst);'+
    'window.fixture={stream:dst.stream,play:()=>new Promise(resolve=>{source.onended=()=>resolve(true);source.start()})};return Promise.resolve(dst.stream)};'+
    'Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:mic});return navigator.mediaDevices.getUserMedia===mic})()'});
  assert.equal(setup.result?.value,true);
  const record=async()=>{
    await click(".avatar-dictate");
    await until(async()=>{
      const status=await evaluate('document.querySelector(".avatar-message-actions span").textContent');
      if(status && !/^(Abriendo|Escuchando)/.test(status)) throw Error(status);
      return status.startsWith("Escuchando");
    },"inicio de captura");
  };
  const stopped=()=>evaluate('fixture.stream.getTracks().every(t=>t.readyState==="ended")');
  await record();
  await click(".avatar-cancel-dictation");
  assert(await stopped());
  await record();
  await evaluate('document.querySelector(".avatar-chat").open=false');
  await until(stopped,"cierre de pistas");
  await evaluate('document.querySelector(".avatar-chat").open=true');
  await record();
  await evaluate('fixture.play()');
  await click(".avatar-dictate");
  const draft=await until(async()=>{
    const result=await evaluate('document.querySelector(".avatar-message-actions span").textContent');
    if(!/^(Transcribiendo|Escuchando|Revisá el texto)/.test(result))throw Error(result);
    return evaluate('document.querySelector(".avatar-chat textarea").value');
  },"transcripción");
  assert(await stopped());
  console.log("Dictado local",draft);
  assert.match(draft,/^¿?c[oó]mo se llama el esposo de mi hermana[?.]?$/iu);
  assert(await evaluate('document.querySelector(".avatar-chat section").hidden'));
  await screenshot("dictado.png");
}
