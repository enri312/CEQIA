import {looks, type Look} from "./avatar-reaction";
import type { AvatarPresentation } from "./avatar-brain";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";

type Row = { m: Record<string, Record<string, number>>; q: number[][]; h: number[]; p: number[][] };
export type SeatSample = { row: Row; weight: number; frame: number };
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
export async function prepareCeqia(gltf:GLTF, vrm:VRM, dock:HTMLElement, asset:unknown) {
  const manager=vrm.expressionManager;
  if (!manager?.getExpression("ceqia_duda") || !manager.getExpression("visor")) return null;
  const lens=vrm.scene.getObjectByName("Zephir_Visor");
  const data=(asset as {ceqiaLens?:number[][]}|null)?.ceqiaLens;
  const frames=Array.isArray(data)&&data.length===71&&data.every(row=>Array.isArray(row)&&row.length===8&&row.every(x=>Number.isFinite(x)&&Math.abs(x)<=1)) ? data : null;
  const parts: Array<(sample:SeatSample|null)=>void>=[];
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
  for(const id of [71,72,75,80,91,92,93,94,95,96,97,98,99,100,101,103,108,109,110]){
    const node:THREE.Object3D=await gltf.parser.getDependency("node",id);
    node.traverse(o=>{
      if(!(o instanceof THREE.SkinnedMesh))return;
      const g=o.geometry, attr=g.getAttribute("position"), targets=g.morphAttributes.position;
      if(!targets?.length || !g.morphTargetsRelative || !(attr instanceof THREE.BufferAttribute))return;
      const next=attr.clone(), base=attr.array;
      g.setAttribute("position",next);
      delete g.morphAttributes.position;
      const hair=id===71||id===72||id===80;
      const plate=id===108 && attr.count===771;
      let last:Row|undefined;
      parts.push(sample=>{
        if(last===sample?.row)return;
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
          if(plate)for(let i=0;i<out.length;i+=3){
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
  const select=document.createElement("select"), visor=document.createElement("button");
  select.setAttribute("aria-label","Expresión de CEQIA");
  select.add(new Option("Automática",""));
  looks.forEach((name,i)=>select.add(new Option(labels[i],name)));
  visor.type="button";visor.textContent="Activar visor";
  let target=0, amount=0, time=0, blinkAt=3.1;
  function requestVisor(open: boolean) {
    if (!lens || !frames) return false;
    target = open ? 1 : 0;
    visor.textContent = target ? "Recoger visor" : "Activar visor";
    return true;
  }
  visor.onclick=()=>requestVisor(!target);
  dock.append(select);
  if(lens && frames)dock.append(visor);
  const q=new THREE.Quaternion();
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
  let feeling:Look="neutral", remaining=0, mouth=0, nod=0;
  const head=vrm.humanoid.getNormalizedBoneNode("head");
  const baseHead=new THREE.Quaternion();
  let moved=false;
  return {
    requestVisor,
    respond(plan: AvatarPresentation){
      feeling=plan.look;
      dock.dataset.ceqiaExpressionSource = plan.source;
      remaining=6;
      nod=0.95;
    },
    restore(){if(moved && head)head.quaternion.copy(baseHead);moved=false},
    before(delta:number,playing:boolean,level:number,gesture:boolean){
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
      mouth=THREE.MathUtils.lerp(mouth,level,1-Math.exp(-delta*24));
      if(mouth<.005)mouth=0;
      manager.setValue("aa",mouth*.84);
      manager.setValue("oh",mouth*.16);
      nod=Math.max(0,nod-delta);
      if(head && gesture && !reduced.matches && (nod>0||mouth>0)){
        baseHead.copy(head.quaternion);
        moved=true;
        const beat=Math.sin(Math.PI*nod/.95)**2;
        head.rotateX(beat*(look==="alegria"?.095:.052)+mouth*.025);
        head.rotateZ(beat*(look==="duda"?.115:-.024));
      }
      if(select.value)for(const key of ["happy","sad","angry","surprised","relaxed"])manager.setValue(key,0);
      amount=reduced.matches?target:THREE.MathUtils.clamp(amount+Math.sign(target-amount)*delta*1.5,0,1);
      if(lens && frames){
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
      for(const update of parts)update(sample);
    },
    dispose(){select.remove();visor.remove()}
  };
}
