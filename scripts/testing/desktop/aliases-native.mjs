import assert from "node:assert/strict";

export async function checkAliases({stage,go,evaluate,until,click,send,screenshot}){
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
    await send("Input.insertText",{text});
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
    assert(current.responseId.startsWith((options.relation?"relation-":"alias-")+kind+":"));
    for(const item of expected) assert(current.assistantText.includes(item),item);
    if(kind==="uncertain") assert(!current.assistantText.includes("[F"));
    if(kind==="resolved") assert(!current.assistantText.includes("[F2]"));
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
      await until(()=>evaluate('document.querySelector(".volume-live-recall").textContent.includes("persona 5")'),"cinco menciones en episodios");
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      await screenshot("volumen-"+(options.relation?"relacion-":"")+kind+".png");
    }
  };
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
