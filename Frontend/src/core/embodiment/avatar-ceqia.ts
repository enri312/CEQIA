import { isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { createGaze } from "./avatar-gaze";
import { createAttention } from "./avatar-attention";
import { lightenCeqiaHair } from "./avatar-appearance";
import { createContacts } from "./avatar-contacts";
import {looks, type Look} from "./avatar-reaction";
import { createAuthoredPlayer, interpolateMorphs } from "./avatar-authored";
import type { AvatarAction, AvatarPresentation } from "./avatar-brain";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";

export type Row = { m: Record<string, Record<string, number>>; q: number[][]; h: number[]; p: number[][] };
export type SeatSample = { row: Row; weight: number; frame: number };
export function interpolateSeatRow(a: Row, b: Row, t: number): Row {
  const blend = (x:number[], y:number[]) => x.map((value,index) => THREE.MathUtils.lerp(value,y[index],t));
  return {
    m: interpolateMorphs(a.m,b.m,t),
    q: a.q.map((value,index) => new THREE.Quaternion().fromArray(value).slerp(new THREE.Quaternion().fromArray(b.q[index]),t).toArray()),
    h: blend(a.h,b.h),
    p: a.p.map((value,index) => blend(value,b.p[index])),
  };
}
const smooth = (x:number) => THREE.MathUtils.smoothstep(x,0,1);
export function seatRows(asset:unknown, seconds:number):Row[] | null {
  const rows = (asset as {ceqia1?:Row[]} | null)?.ceqia1;
  const vector = (v:unknown,n:number) => Array.isArray(v) && v.length===n && v.every(x=>Number.isFinite(x)&&Math.abs(x)<=2);
  if (!Array.isArray(rows) || rows.length!==Math.round(seconds*30)+1) return null;
  return rows.every(r=>r && r.m && typeof r.m==="object" &&
    Object.values(r.m).every(m=>m && typeof m==="object" && Object.values(m).every(w=>Number.isFinite(w)&&Math.abs(w)<=2)) &&
    vector(r.h,6) && Array.isArray(r.q) && r.q.length===3 && r.q.every(v=>vector(v,4)) &&
    Array.isArray(r.p) && r.p.length===2 && r.p.every(v=>vector(v,3))) ? rows : null;
}


const labels = ["Neutral","Alegría","Tristeza","Enojo","Miedo","Ansiedad","Aburrimiento","Vergüenza","Desagrado","Envidia","Nostalgia","Duda"];
export async function prepareCeqia(gltf:GLTF, vrm:VRM, dock:HTMLElement, canvas: HTMLCanvasElement, asset:unknown, catalog:unknown) {
  const manager=vrm.expressionManager;
  if (!manager?.getExpression("ceqia_duda") || !manager.getExpression("visor")) return null;
  const lens=vrm.scene.getObjectByName("Zephir_Visor");
  const data=(asset as {ceqiaLens?:number[][]}|null)?.ceqiaLens;
  const frames=Array.isArray(data)&&data.length===71&&data.every(row=>Array.isArray(row)&&row.length===8&&row.every(x=>Number.isFinite(x)&&Math.abs(x)<=1)) ? data : null;
  const authored = await createAuthoredPlayer(gltf, vrm, catalog, dock).catch(() => null);
  const parts: Array<(sample:SeatSample|null)=>void>=[];
  const surfaces: Parameters<typeof createContacts>[1] = [];
  const maps=new Set<THREE.Texture>();

  vrm.scene.traverse(o=>{
    if(o instanceof THREE.Mesh) for(const m of [o.material].flat()){
      if(m.name.includes("Iris emocional original") && m.map) maps.add(m.map);
    }
  });
  const hairBones=["Zephir_Coleta_Gravedad","Zephir_Coleta_Espalda","Zephir_Coleta_Puntas"].map(name=>{
    const bone=vrm.scene.getObjectByName(name);
    return bone ? {bone, rest:bone.quaternion.clone()} : null;
  });
  // Only deform the active clothing channels. Avoid uploading dense morph textures.
  for(const id of [71,72,75,80,91,92,93,94,95,96,97,98,99,100,101,102,103,108,109,110]){
    const node:THREE.Object3D=await gltf.parser.getDependency("node",id);
    node.traverse(o=>{
      if(!(o instanceof THREE.SkinnedMesh))return;
      const g=o.geometry, attr=g.getAttribute("position"), targets=g.morphAttributes.position;
      if(!targets?.length || !g.morphTargetsRelative || !(attr instanceof THREE.BufferAttribute))return;
      const next=attr.clone(), base=attr.array;
      g.setAttribute("position",next);
      delete g.morphAttributes.position;
      const hair=id===71||id===72||id===80;
      if(hair || id===91 || id===102) surfaces.push({mesh:o,position:next,id});
      const plate=id===108 && attr.count===771;
      let last:Row|undefined;
      let lastWeight = -1, lastFrame = -2;
      parts.push(sample=>{
        if(last===sample?.row && lastWeight===(sample?.weight??0) && lastFrame===(sample?.frame??-1))return;
        lastWeight=sample?.weight??0;
        lastFrame=sample?.frame??-1;
        last=sample?.row;
        const out=next.array;
        out.set(base);
        if(sample){
          const {row,weight,frame}=sample;
          for(const [key,value] of Object.entries(row.m[id]??{})){
            const delta=targets[Number(key)]?.array;
            if(!delta)continue;
            const k=value*weight;
            for(let i=0;i<out.length;i++)out[i]+=delta[i]*k;
          }
          if(plate && row.p.length===2)for(let i=0;i<out.length;i+=3){
            const v=row.p[Number(base[i]<0)];
            for(let j=0;j<3;j++)out[i+j]+=v[j]*weight;
          }
          if(hair && frame>=0){
            const a=smooth((frame-32)/28)*smooth((340-frame)/28);
            const b=a*(1-smooth((frame-71)/18)*smooth((301-frame)/18));
            for(let i=0;i<out.length;i+=3){
              const y=base[i+1], u=smooth((1.48-y)/.17);
              const f=THREE.MathUtils.clamp((1.506-y)/.91,0,1);
              for(let j=0;j<2;j++){
                const v=row.h;
                out[i+2*j]+=weight*smooth(f)*((1-f)**2*v[j]+2*f*(1-f)*v[j+2]+f*f*v[j+4]);
              }
              out[i+1]-=weight*u*(a*.008+b*.033*Math.exp(-(((y-1.24)/.218)**2)));
              out[i+2]+=weight*u*(a*(.006+.008*Math.exp(-(((y-1.34)/.128)**2)))+b*.036*Math.exp(-(((y-1.265)/.201)**2)));
            }
          }
        }
        next.needsUpdate=true;
      });
    });
  }
  const hairTone = lightenCeqiaHair(vrm.scene);
  dock.dataset.ceqiaHairMaterials = String(hairTone.count);
  const contacts = createContacts(vrm.scene, surfaces, dock);
  const select=document.createElement("select"), visor=document.createElement("button");
  select.setAttribute("aria-label","Expresión de CEQIA");
  select.add(new Option("Automática",""));
  looks.forEach((name,i)=>select.add(new Option(labels[i],name)));
  visor.type="button";visor.textContent="Activar visor";
  let target=0, amount=0, time=0, blinkAt=3.1;
  async function requestVisor(open: boolean) {
    if (authored) return authored.request(open ? "visorOn" : "visorOff");
    if (!lens || !frames) return false;
    target = open ? 1 : 0;
    visor.textContent = target ? "Recoger visor" : "Activar visor";
    return true;
  }
  visor.onclick=()=>void requestVisor(authored ? !authored.visorOpen : !target);
  dock.append(select);
  if(authored || lens && frames)dock.append(visor);
  let authoredRow: Row | null = null;
  const q=new THREE.Quaternion();
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
  let feeling:Look="neutral", remaining=0, mouth=0, brightness=0, nod=0;
  const hasEe = !!manager.getExpression("ee");
  const head=vrm.humanoid.getNormalizedBoneNode("head");
  const baseHead=new THREE.Quaternion();
  let moved=false;
  const attention = createAttention();
  const gaze = createGaze(head, vrm.humanoid.getNormalizedBoneNode("neck"),
    vrm.humanoid.getNormalizedBoneNode("leftEye"), vrm.humanoid.getNormalizedBoneNode("rightEye"));
  const off: UnlistenFn[] = [];
  let closed = false;
  if (isTauri()) {
    const connect = (event: string, accept: (payload: unknown) => void) => {
      void listen(event, ({payload}) => { if (!closed) accept(payload); })
        .then(stop => { if (closed) stop(); else off.push(stop); })
        .catch(() => console.warn("No se pudo conectar el gesto del avatar", event));
    };
    connect("idle-snn-spikes", attention.spike);
    connect("self-study-updated", attention.lesson);
  }
  let dragging = false;
  const beginDrag = () => { dragging = true; attention.reset(); };
  const endDrag = () => { dragging = false; };
  const notice = (event: PointerEvent) => {
    if (event.buttons || event.pointerType !== "mouse") { attention.reset(); return; }
    const rect = canvas.getBoundingClientRect();
    if (rect.width && rect.height) attention.notice(
      (event.clientX - rect.left) * 2 / rect.width - 1,
      (event.clientY - rect.top) * 2 / rect.height - 1);
  };
  canvas.addEventListener("pointermove", notice);
  canvas.addEventListener("pointerdown", beginDrag);
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  window.addEventListener("blur", endDrag);
  canvas.addEventListener("pointerleave", attention.reset);
  document.addEventListener("visibilitychange", attention.reset);
  return {
    requestVisor,
    get authored() { return !!authored; },
    get busy() { return authored?.busy ?? false; },
    requestAction(action: AvatarAction) { return authored?.request(action) ?? Promise.resolve(false); },
    respond(plan: AvatarPresentation){
      feeling=plan.look;
      dock.dataset.ceqiaExpressionSource = plan.source;
      remaining=6;
      nod=0.95;
    },
    restore(){authored?.restore();gaze.restore();if(moved && head)head.quaternion.copy(baseHead);moved=false},
    before(delta:number,playing:boolean,lips:{level:number;bright:number},gesture:boolean,allowed:boolean,processing:boolean){
      remaining=playing?1.25:Math.max(0,remaining-delta);
      const emotion=remaining>0?feeling:"neutral";
      const look=select.value||emotion;
      const slot=Math.max(0,looks.indexOf(look as Look));
      const easing=1-Math.exp(-delta*10);
      for(let i=1;i<looks.length;i++){
        const key="ceqia_"+looks[i];
        const current=manager.getValue(key)??0;
        manager.setValue(key,THREE.MathUtils.lerp(current,i===slot?1:0,easing));
      }
      mouth=THREE.MathUtils.lerp(mouth,lips.level,1-Math.exp(-delta*(lips.level>mouth?45:30)));
      if(!playing || mouth<.005)mouth=0;
      brightness=mouth ? THREE.MathUtils.lerp(brightness,lips.bright,1-Math.exp(-delta*26)) : 0;
      const round=mouth*(.08+.55*(1-brightness)**2);
      const wide=hasEe ? mouth*.62*brightness**2 : 0;
      manager.setValue("aa",mouth-round-wide);
      manager.setValue("oh",round);
      if(hasEe)manager.setValue("ee",wide);
      dock.dataset.ceqiaLipShape=mouth===0?"rest":round>mouth*.4?"oh":wide>mouth*.35?"ee":"aa";
      nod=Math.max(0,nod-delta);
      const focus = attention.step(delta, !!head && allowed && gesture && !processing && !playing &&
        !mouth && !remaining && !nod && !authored?.busy && !select.value &&
        !dragging && !reduced.matches && !document.hidden);
      if (dock.dataset.ceqiaAttention !== focus.state) dock.dataset.ceqiaAttention = focus.state;
      const angle = focus.yaw.toFixed(3);
      if (dock.dataset.ceqiaYaw !== angle) dock.dataset.ceqiaYaw = angle;
      gaze.apply(delta,focus.yaw,focus.pitch,focus.state === "blocked");
      const angles = [...gaze.yaw,...gaze.pitch].map(value => value.toFixed(4)).join(",");
      if (dock.dataset.ceqiaGaze !== angles) dock.dataset.ceqiaGaze = angles;
      if(head && gesture && !reduced.matches && (nod>0||mouth>0)){
        baseHead.copy(head.quaternion);
        moved=true;
        const beat=Math.sin(Math.PI*nod/.95)**2;
        head.rotateX(beat*(look==="alegria"?.095:.052)+mouth*.025);
        head.rotateZ(beat*(look==="duda"?.115:-.024));
      }
      if(select.value)for(const key of ["happy","sad","angry","surprised","relaxed"])manager.setValue(key,0);
      authored?.update(delta,allowed,processing,reduced.matches);
      if (authored) {
        amount=authored.visorAmount;
        manager.setValue("visor",authored.visorWeight);
        visor.disabled=authored.busy || !allowed || processing;
        visor.textContent = authored.busy ? "Acción en curso…" : authored.visorOpen ? "Recoger visor" : "Activar visor";
      } else amount=reduced.matches?target:THREE.MathUtils.clamp(amount+Math.sign(target-amount)*delta*1.5,0,1);
      if(!authored && lens && frames){
        const row=frames[Math.round(amount*70)];
        lens.position.fromArray(row);
        lens.quaternion.fromArray(row,3).normalize();
        manager.setValue("visor",row[7]);
      }
      time+=delta;
      if(time>blinkAt+.22)blinkAt=time+2.8+1.1*Math.sin(time);
      manager.setValue("blink",reduced.matches?0:Math.sin(Math.PI*THREE.MathUtils.clamp((time-blinkAt)/.22,0,1))**2);
      dock.dataset.ceqiaLook = look;
      const weight = slot ? manager.getValue("ceqia_" + look) ?? 0
        : 1 - Math.max(...looks.slice(1).map(name => manager.getValue("ceqia_" + name) ?? 0));
      dock.dataset.ceqiaExpressionWeight = weight.toFixed(3);
      dock.dataset.ceqiaMouth = mouth.toFixed(3);
      dock.dataset.ceqiaVisor = amount.toFixed(3);
      return slot;
    },
    after(sample:SeatSample|null,slot:number){
      for(const map of maps)map.offset.set(slot%4/4,Math.floor(slot/4)/3);
      const iris = maps.values().next().value;
      dock.dataset.ceqiaIrisSlot = iris ? String(Math.round(iris.offset.x * 4) + 4 * Math.round(iris.offset.y * 3)) : "missing";
      hairBones.forEach((h,i)=>{
        if(!h)return;
        h.bone.quaternion.copy(h.rest);
        if(sample)h.bone.quaternion.slerp(q.fromArray(sample.row.q[i]).normalize(),sample.weight);
        h.bone.updateWorldMatrix(true,true);
      });
      const motion = authored?.morphs();
      if (motion) {
        if (authoredRow?.m !== motion.m) authoredRow = {m:motion.m,q:[],h:[],p:[]};
        // Raw authored morphs use their original node indices. The seating
        // correction is only applied to the existing adapted seat samples.
        const frame = {row:authoredRow!,weight:motion.weight,frame:-1};
        for(const update of parts)update(frame);
      } else {
        for(const update of parts)update(sample);
      }
      const weights = motion?.m ?? sample?.row.m ?? {};
      dock.dataset.ceqiaClothChannels = String(Object.values(weights).reduce((sum,channels)=>sum+Object.keys(channels).length,0));
      authored?.apply();
      contacts?.();
    },
    dispose(){
      closed = true;
      off.forEach(stop => stop());
      gaze.restore();
      delete dock.dataset.ceqiaGaze;
      canvas.removeEventListener("pointermove", notice);
      canvas.removeEventListener("pointerdown", beginDrag);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("blur", endDrag);
      canvas.removeEventListener("pointerleave", attention.reset);
      document.removeEventListener("visibilitychange", attention.reset);
      delete dock.dataset.ceqiaAttention;
      delete dock.dataset.ceqiaYaw;
      hairTone.restore();delete dock.dataset.ceqiaHairMaterials;authored?.dispose();select.remove();visor.remove()}
  };
}
