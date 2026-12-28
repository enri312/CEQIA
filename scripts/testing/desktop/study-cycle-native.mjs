import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

// A separate, explicitly marked rehearsal accelerates the clock and substitutes idle duration.
export async function checkStudyCycle({blind,retry,click,rehearsal,evaluate,until,go,screenshot,data,artifacts}) {
  async function showScore() {
    await evaluate('document.querySelector(".volume-live-result")?.scrollIntoView({block:"center",behavior:"instant"})');
    await new Promise(resolve=>setTimeout(resolve,250));
  }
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
      if (retry && ["partial","completed"].includes(stage) && (await read()).records[0]?.attempts === 2) {
        await new Promise(resolve=>setTimeout(resolve,400));
        return false;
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
      assert.equal(saved.records[0].repair.series.before.attempt,2);
      assert.equal(saved.records[0].passes,1+Number(saved.records[0].lastPassed));
      assert(!("retryLessonId" in saved));
      await until(()=>evaluate('document.querySelector(".volume-live-result")?.innerText.includes("'+
        (saved.records[0].lastPassed ? 'Acierto con pista' : 'Ejercicio registrado')+'")'),"resultado en volumen",12000);
      const result = await evaluate('document.querySelector(".volume-live-result").innerText');
      console.log("Volumen",result);
      assert(result.includes(saved.records[0].title));
      if(saved.records[0].lastPassed) assert(result.includes("Acierto con pista"));
      await showScore();
      await screenshot("repaso-volumen.png");
    }
    if (blind) {
      for (let i = 1; i <= 2; i++) {
        await until(async () => {
          const s = await read();
          if (["error","deferred"].includes(s.phase)) throw Error(s.phase);
          return s.records[0].attempts === i+3 && ["partial","completed"].includes(s.phase);
        }, "prueba independiente " + i, 90000);
        const record = (await read()).records[0];
        assert.equal(record.repair.checks.length,i);
        const hits = record.repair.checks.filter(c=>c.passed).length;
        const score = "Sin pistas · " + hits + "/" + i;
        await until(()=>evaluate('document.querySelector(".volume-live-result")?.innerText.includes('+JSON.stringify(score)+')'),score,12000);
        console.log(score,record.repair.checks);
        if (i === 2 || !record.active) {
          assert(record.repair.series.start.at > 0);
          assert.equal(record.repair.series.day,null);
          assert.equal(record.repair.series.week,null);
          const visible = await evaluate('document.querySelector(".volume-live-result").innerText');
          assert(visible.includes("24 h") && visible.includes("7 días") && visible.includes("Antes"));
        }
        await showScore();
        await screenshot("sin-pistas-"+i+".png");
        await fs.writeFile(path.join(artifacts,"independent.json"),JSON.stringify(record.repair.checks));
        assert.equal(record.active,record.repair.checks.at(-1).passed);
        if (!record.active) break;
      }
    }
    const status=await evaluate('__TAURI_INTERNALS__.invoke("self_study_status")');
    assert.deepEqual(status.records,(await read()).records);
  } finally {
    await evaluate('__TAURI_INTERNALS__.invoke("stop_local_runtime")').catch(()=>{});
  }
}
