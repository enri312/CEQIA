import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { avatarEmotions, type AvatarEmotion } from "./avatar-brain";

const profiles: Record<AvatarEmotion,[string,number] | null> = {
  neutral:null, alegria:["happy",.48], tristeza:["sad",.46], ira:["angry",.42],
  sorpresa:["surprised",.43], calma:["relaxed",.39], desagrado:["angry",.25],
  miedo:["surprised",.29], aburrimiento:["relaxed",.23], verguenza:["sad",.20],
  concentracion:["relaxed",.18], ansiedad:["surprised",.22], envidia:["angry",.22], nostalgia:["sad",.20],
};
const presets = ["happy","sad","angry","surprised","relaxed"];
type IrisMaterial = THREE.Material & { map: THREE.Texture | null; color: THREE.Color };

export function createZephirFace(asset:unknown, host:HTMLElement) {
  const packageData = asset && typeof asset === "object" && "palette" in asset ? asset.palette : null;
  const palette = new Map<AvatarEmotion,THREE.Color>();
  if (packageData && typeof packageData === "object") for (const name of avatarEmotions) {
    const value = (packageData as Record<string,unknown>)[name];
    if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) palette.set(name,new THREE.Color(value));
  }
  const sourcePresets = asset && typeof asset === "object" && "presets" in asset ? asset.presets : null;
  const mixes = new Map<AvatarEmotion,Map<string,number>>();
  if (sourcePresets && typeof sourcePresets === "object") for (const name of avatarEmotions) {
    const raw = (sourcePresets as Record<string,unknown>)[name];
    if (!raw || typeof raw !== "object") continue;
    const accepted = new Map<string,number>();
    for (const [target,weight] of Object.entries(raw)) {
      if (/^Fcl_(?:BRW|MTH|EYE)_[A-Za-z0-9_]{1,32}$/.test(target) && typeof weight==="number" && Number.isFinite(weight) && weight>=0 && weight<=1) accepted.set(target,weight);
    }
    if (accepted.size) mixes.set(name,accepted);
  }
  const morphNames = new Set([...mixes.values()].flatMap(m=>[...m.keys()]));
  const morphs: { influences:number[]; index:number; key:string; baseline:number; value:number }[] = [];
  let faceBlend = 0;
  let activeMorphs:Map<string,number>|undefined;
  let desired:AvatarEmotion = "neutral";
  let remaining = 0;
  let lastColor:AvatarEmotion | null = null;
  let iris: { material:IrisMaterial; original:THREE.Texture; tinted:THREE.Texture|null; canvas:HTMLCanvasElement|null }[] = [];
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const hue = {h:0,s:0,l:0}, target = {h:0,s:0,l:0};
  const px = new THREE.Color();
  let loadedVrm:VRM|null = null;
  function bind(vrm:VRM) {
    const seen = new Set<IrisMaterial>();
    vrm.scene.traverse(obj=>{
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
        for (const [key,index] of Object.entries(obj.morphTargetDictionary)) if (morphNames.has(key))
          morphs.push({influences:obj.morphTargetInfluences,index,key,baseline:0,value:0});
      }
      for (const item of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        const m = item as IrisMaterial;
        if (!/eye.?iris/i.test(m.name) || !m.map || seen.has(m)) continue;
        seen.add(m); iris.push({material:m,original:m.map,tinted:null,canvas:null});
      }
    });
  }
  function recolor(emotion:AvatarEmotion) {
    const color = emotion==="neutral" ? undefined : palette.get(emotion);
    for (const eye of iris) {
      if (!color) { eye.material.map=eye.original; continue; }
      const image = eye.original.image as CanvasImageSource & {width:number;height:number};
      if (!image || !image.width || !image.height) continue;
      try {
        const canvas = eye.canvas ?? document.createElement("canvas");
        canvas.width=Math.min(512,image.width); canvas.height=Math.min(512,image.height);
        const ctx=canvas.getContext("2d",{willReadFrequently:true});
        if (!ctx)continue;
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const bitmap=ctx.getImageData(0,0,canvas.width,canvas.height);
        color.clone().convertLinearToSRGB().getHSL(target);
        for(let i=0;i<bitmap.data.length;i+=4) {
          if(bitmap.data[i+3]<25)continue;
          px.setRGB(bitmap.data[i]/255,bitmap.data[i+1]/255,bitmap.data[i+2]/255).getHSL(hue);
          if(hue.s<.22||hue.l<.12||hue.l>.88)continue;
          px.setHSL(target.h,THREE.MathUtils.lerp(hue.s,target.s,.65),hue.l);
          bitmap.data[i]=Math.round(px.r*255);bitmap.data[i+1]=Math.round(px.g*255);bitmap.data[i+2]=Math.round(px.b*255);
        }
        ctx.putImageData(bitmap,0,0);
        if(!eye.tinted){eye.tinted=eye.original.clone();eye.tinted.source=new THREE.Source(canvas);}
        eye.canvas=canvas;
        eye.tinted.needsUpdate=true;
        eye.material.map=eye.tinted;
      } catch { eye.material.map=eye.original; }
    }
    lastColor=emotion;
  }
  return {
    respond(emotion:AvatarEmotion){ desired=emotion;remaining=emotion==="neutral"?0:12; },
    apply(vrm:VRM|null,delta:number){
      if(!vrm)return;
      if(vrm!==loadedVrm){ loadedVrm=vrm;bind(vrm); }
      remaining=Math.max(0,remaining-delta);
      const current=motion.matches||remaining===0?"neutral":desired;
      if(host.dataset.zephirEmotion!==current)host.dataset.zephirEmotion=current;
      if(current!==lastColor)recolor(current);
      activeMorphs=morphs.length ? mixes.get(current) : undefined;
      faceBlend=1-Math.exp(-delta*8);
      for (const m of morphs) m.value=THREE.MathUtils.lerp(m.value,(activeMorphs?.get(m.key)??0)*.86,faceBlend);
      const active=activeMorphs ? null : profiles[current];const manager=vrm.expressionManager;
      for(const name of presets){
        const identity=manager?.getExpression(name);
        if(!identity||!manager)continue;
        const goal=active?.[0]===name ? active[1] : 0;
        const value=manager.getValue(name)??0;
        if(Math.abs(goal-value)>.001)manager.setValue(name,THREE.MathUtils.lerp(value,goal,1-Math.exp(-delta*9)));
      }
    },
    afterVrmUpdate(){
      for(const m of morphs) {
        m.baseline=m.influences[m.index];
        if(m.value>.001) m.influences[m.index]=Math.max(m.baseline,m.value);
      }
    },
    restore(){
      for(const m of morphs) m.influences[m.index]=m.baseline;
    },
    dispose(){ for(const eye of iris){eye.material.map=eye.original;eye.tinted?.dispose();} iris=[];delete host.dataset.zephirEmotion; },
  };
}
