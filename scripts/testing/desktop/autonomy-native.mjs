import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

export async function checkAutonomy({sensors,evaluate,send,until,click,screenshot,go,data,artifacts}) {
  const store = path.join(data,"memory/self-study-v1.json");
  const before = await fs.readFile(store,"utf8");
  assert.equal(JSON.parse(before).enabled,false);
  await evaluate(`(async()=>{
    window.probe=[];
    await __TAURI_INTERNALS__.invoke("plugin:event|listen",{
      event:"snn-probe-status",target:{kind:"Any"},
      handler:__TAURI_INTERNALS__.transformCallback(e=>window.probe.push(e.payload))
    });
    return true;
  })()`);
  await go("chat");
  await click('.screen-tabs button[data-tooltip="Volumen cognitivo"]');
  if (!sensors) await until(()=>evaluate('window.probe.length>=2'),"telemetría de Windows",8000);
  const nodes = 'Array.from(document.querySelectorAll(".observatory-select option")).filter(e=>e.value.startsWith("process:snn-")).map(e=>e.textContent)';
  if (sensors) {
    await until(()=>evaluate('window.probe.some(([,ready])=>ready) || window.probe.length>=12'), "muestras de reposo",380000);
    const observations = await evaluate("window.probe");
    assert(observations.every(([available])=>available));
    const admitted = observations.some(([,ready])=>ready);
    console.log("Muestras reales", observations.length, "admisión", admitted);
    if (admitted) {
      await until(()=>evaluate(`(${nodes}).includes("SNN · Repaso")`),"repaso real",4000);
      await evaluate(`(()=>{
        document.querySelector(".observatory-search").open=true;
        const el=document.querySelector(".observatory-select select");
        el.value="process:snn-2";
        el.dispatchEvent(new Event("change",{bubbles:true}));
        document.querySelector(".volume-workbench").scrollIntoView({block:"center"});
      })()`);
      await until(()=>evaluate('document.body.innerText.includes("consultar al coordinador")'),"inspector",4000);
      await screenshot("snn-real.png");
    } else assert.equal(await evaluate(`(${nodes}).length`),0);
    assert.equal(await fs.readFile(store,"utf8"),before);
    await fs.writeFile(path.join(artifacts,"sensors.json"),JSON.stringify({observations,admitted}));
    return;
  }
  const labels = await until(()=>evaluate(`(${nodes}).length===3 && ${nodes}`),"disparo de la SNN",30000);
  console.log(labels);
  await evaluate(`(()=>{
    document.querySelector(".observatory-search").open=true;
    const el=document.querySelector(".observatory-select select");
    el.value="process:snn-2";
    el.dispatchEvent(new Event("change",{bubbles:true}));
    el.scrollIntoView({block:"center"});
  })()`);
  await until(()=>evaluate('document.body.innerText.includes("consultar al coordinador")'),"inspector",5000);
  await screenshot("snn.png");
  await until(()=>evaluate(`(${nodes}).length===0`),"caducidad",11000);
  const telemetry = await evaluate("window.probe");
  assert(telemetry.some(([present])=>present));
  console.log("Windows",telemetry.length,"muestras, disparos reales",telemetry.filter(([,active])=>active).length);
  await go("avatar");
  await evaluate('document.querySelector(".avatar-chat").open=false');
  const state = 'document.querySelector("[data-ceqia-attention]")?.dataset';
  await until(()=>evaluate(`${state}?.ceqiaAttention==="observe" && Math.abs(Number(${state}?.ceqiaYaw))>.06`),"observación autónoma",60000);
  await screenshot("observacion.png");
  const canvas = 'document.querySelector(".avatar-viewer canvas")';
  await evaluate(`${canvas}.scrollIntoView({block:"center"})`);
  const {x,y} = await evaluate(`(()=>{const r=${canvas}.getBoundingClientRect();return {x:r.x+r.width*.82,y:r.y+r.height*.42}})()`);
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x,y});
  await until(()=>evaluate(`${state}?.ceqiaAttention==="orient" && Number(${state}?.ceqiaYaw)>.06`),"orientación",8000);
  // Values are radians: head, neck, pair of eyes for yaw followed by pitch.
  async function angles(direction) {
    const values = await until(async () => {
      const sample = await evaluate(`${state}?.ceqiaGaze`);
      const row = sample?.split(",").map(Number);
      return row?.length === 6 && row.every(Number.isFinite) &&
        row.slice(0,3).every(n => direction*n > .003) && row;
    }, "coordinación de los cuatro huesos", 3000);
    assert(Math.abs(values[0]+values[1]+values[2]) <= .181);
    assert(Math.abs(values[3]+values[4]+values[5]) <= .086);
    return values;
  }
  const rightAngles = await angles(1);
  await screenshot("orientacion.png");
  const left = await evaluate(`(()=>{const r=${canvas}.getBoundingClientRect();return r.x+r.width*.18})()`);
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:left,y});
  await until(()=>evaluate(`${state}?.ceqiaAttention==="orient" && Number(${state}?.ceqiaYaw)<-.06`),"orientación contraria",8000);
  const leftAngles = await angles(-1);
  await screenshot("izquierda.png");
  await until(()=>evaluate(`${state}?.ceqiaAttention==="rest" && Math.abs(Number(${state}?.ceqiaYaw))<.002`),"reposo");
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x,y});
  await until(()=>evaluate(`${state}?.ceqiaAttention==="blocked" && Number(${state}?.ceqiaYaw)===0`),"movimiento reducido");
  const allZero = async () => assert((await evaluate(`${state}.ceqiaGaze`)).split(",").every(n=>Number(n)===0));
  await allZero();
  await send("Emulation.setEmulatedMedia",{features:[]});
  await until(()=>evaluate(`${state}?.ceqiaAttention==="rest"`),"salida del modo reducido");
  await click(".avatar-pose");
  await until(()=>evaluate(`${state}?.ceqiaAttention==="blocked" && Number(${state}?.ceqiaYaw)===0`),"prioridad de la pose manual");
  await allZero();
  assert.equal(await fs.readFile(store,"utf8"),before);
  await fs.writeFile(path.join(artifacts,"autonomy.json"), JSON.stringify({labels,telemetry,rightAngles,leftAngles,attention:["observe","right","left","rest","reduced","manual"]}));
}
