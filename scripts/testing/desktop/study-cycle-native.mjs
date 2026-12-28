import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

// A separate, explicitly marked rehearsal accelerates the clock and substitutes idle duration.
export async function checkStudyCycle({retry,click,rehearsal,evaluate,until,go,screenshot,data,artifacts}) {
  const file = path.join(data,"memory/self-study-v1.json");
  const read = async () => JSON.parse(await fs.readFile(file,"utf8"));
  assert.equal((await read()).lastStartedAt,null);
  await go("avatar");
  await evaluate(`(async()=>{
    document.querySelector(".avatar-chat").open=false;
    const dock=document.querySelector("[data-ceqia-attention]");
    window.cycle={phases:[],focus:[],spikes:[],gestures:[]};
    const register=(event,onData)=>__TAURI_INTERNALS__.invoke("plugin:event|listen",{
      event,target:{kind:"Any"},handler:__TAURI_INTERNALS__.transformCallback(e=>onData(e.payload))
    });
    await register("idle-snn-spikes",s=>cycle.spikes.push(s));
    await register("self-study-updated",s=>{cycle.phases.push(s.phase);if(s.retryLessonId)cycle.focus.push(s.retryLessonId)});
    new MutationObserver(()=>{
      const action=dock.dataset.ceqiaAttention;
      if (["review","study","retry"].includes(action)) cycle.gestures.push([action,dock.dataset.ceqiaGaze]);
    }).observe(dock,{attributes:true,attributeFilter:["data-ceqia-attention"]});
    return true;
  })()`);
  const state = () => evaluate("window.cycle");
  const started = Date.now();
  let last = "", captured = false;
  try {
    await until(async()=>{
      const trace = await state();
      const stage = trace.phases.at(-1) ?? "idle";
      if (stage !== last) { console.log("Estado", stage, Math.round((Date.now()-started)/1000)); last=stage; }
      if (!captured && (retry ? trace.gestures.some(([g])=>g==="retry") : trace.gestures.length)) {
        captured = true;
        await screenshot("repaso-avatar.png");
        if (retry) {
          await go("chat");
          await click('.screen-tabs button[data-tooltip="Volumen cognitivo"]');
          // A fast model can finish before navigation. Record only what was actually visible.
          const live = await evaluate('document.body.innerText.includes("Repaso por error previo")');
          console.log("Motivo visible durante la consulta",live);
          if (live) await screenshot("repaso-en-curso.png");
        }
      }
      if (["error","deferred","partial","completed"].includes(stage)) return true;
      await new Promise(resolve=>setTimeout(resolve,stage==="idle" ? 1200 : 150));
    },"repaso programado",rehearsal ? 180000 : 900000);
    const trace=await state();
    const saved=await read();
    const report={retry,rehearsal,...trace,phase:saved.phase,error:saved.lastError,records:saved.records.map(
      ({lessonId,attempts,passes,lastPassed,active})=>({lessonId,attempts,passes,lastPassed,active}))};
    console.log(JSON.stringify(report));
    await fs.writeFile(path.join(artifacts,"cycle.json"),JSON.stringify(report,null,2));
    assert(trace.spikes.some(s=>s[2]));
    for (const p of ["preparing","consulting","checking"]) assert(trace.phases.includes(p),p);
    assert(trace.gestures.some(([g])=>g==="review"));
    assert(["partial","completed"].includes(saved.phase) && saved.lastCompletedAt);
    assert.equal(saved.records.length,1);
    assert.equal(saved.records[0].attempts,retry ? 3 : 1);
    if (retry) {
      assert(trace.focus.includes("arithmetic-1"));
      assert(trace.gestures.some(([g])=>g==="retry"));
      assert.equal(saved.records[0].lessonId,"arithmetic-1");
      assert.equal(saved.records[0].passes,1+Number(saved.records[0].lastPassed));
      assert(!("retryLessonId" in saved));
      await until(()=>evaluate('document.querySelector(".volume-live-result")?.innerText.includes("Ejercicio registrado")'),"resultado en volumen",12000);
      const result = await evaluate('document.querySelector(".volume-live-result").innerText');
      console.log("Volumen",result);
      assert(result.includes(saved.records[0].title));
      if(saved.records[0].lastPassed) assert(result.includes("Acierto con pista"));
      await screenshot("repaso-volumen.png");
    }
    const status=await evaluate('__TAURI_INTERNALS__.invoke("self_study_status")');
    assert.deepEqual(status.records,saved.records);
  } finally {
    await evaluate('__TAURI_INTERNALS__.invoke("stop_local_runtime")').catch(()=>{});
  }
}
