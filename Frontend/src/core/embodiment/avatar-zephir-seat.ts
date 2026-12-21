import { seatRows, interpolateSeatRow, type SeatSample } from "./avatar-ceqia";
import * as THREE from "three";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";
import { zephirSeatBones } from "./avatar-zephir";

type Rotation = [number, number, number, number, number];
type Position = [number, number, number, number];
type Body = typeof zephirSeatBones[number];
export type FloorClip = { seconds:number; tracks: Partial<Record<Body, Rotation[]>>; positions:Position[] };
type FloorPhase = "standing" | "sitting-down" | "floor-idle" | "standing-up";

function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function checkedRows(rows: unknown, components: number, seconds: number): rows is number[][] {
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 250) return false;
  let previous = -1;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== components || row.some(n => typeof n !== "number" || !Number.isFinite(n))) return false;
    if (row[0] <= previous || row[0] > seconds + .001) return false;
    previous = row[0];
  }
  return rows[0][0] === 0 && Math.abs(previous - seconds) <= .001;
}
export function parseFloorClip(value: unknown): FloorClip | null {
  if (!record(value) || value.kind !== "normalized-floor-local" || !record(value.tracks)) return null;
  const { seconds, positions } = value;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < .5 || seconds > 20 || !checkedRows(positions,4,seconds)) return null;
  if (positions.some(row => row.slice(1).some(n => Math.abs(n) > 1.6))) return null;
  const tracks: FloorClip["tracks"] = {};
  for (const key of zephirSeatBones) {
    const rows = value.tracks[key];
    if (rows === undefined) continue;
    if (!checkedRows(rows,5,seconds) || rows.some(row => Math.abs(Math.hypot(...row.slice(1))-1) > .002)) return null;
    tracks[key] = rows as Rotation[];
  }
  if (!tracks.hips || !tracks.leftFoot || !tracks.rightFoot || !tracks.head || !tracks.leftUpperLeg || !tracks.rightUpperLeg) return null;
  return { seconds, tracks, positions: positions as Position[] };
}

export function seatPlaybackTime(elapsed: number, seconds: number): number {
  const progress = THREE.MathUtils.clamp(elapsed / seconds, 0, 1);
  return seconds * (progress - .085 * Math.sin(2 * Math.PI * progress));
}

function segment<T extends readonly number[]>(rows:T[], t:number): [T,T,number] {
  let i = 0;
  while (i + 1 < rows.length - 1 && rows[i+1][0] < t) i++;
  const a = rows[i], b = rows[i+1];
  return [a,b,THREE.MathUtils.clamp((t-a[0])/(b[0]-a[0]),0,1)];
}

export function createZephirSeat(host: HTMLElement, sitAsset: unknown, riseAsset: unknown, seat: "floor" | "chair", buttonMount = host) {
  const sit = parseFloorClip(sitAsset);
  const rise = parseFloorClip(riseAsset);
  const descending=sit && seatRows(sitAsset,sit.seconds);
  const ascending=rise && seatRows(riseAsset,rise.seconds);
  let sample:SeatSample|null=null;
  let cached: {rows: NonNullable<typeof descending>; frame:number; row:SeatSample["row"]}|null=null;
  const location = seat === "floor" ? "en el piso" : "en la silla";
  const from = seat === "floor" ? "del piso" : "de la silla";
  const datasetKey = seat === "floor" ? "zephirFloor" : "zephirChair";
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const button = sit && rise ? document.createElement("button") : null;
  let elapsed = 0;
  let seatedElapsed = 0;
  let phase:FloorPhase = "standing";
  let allowed = false;
  const current = new THREE.Quaternion(), next = new THREE.Quaternion(), lead = new THREE.Quaternion();
  const breath = new THREE.Quaternion(), breathAxis = new THREE.Vector3(1, 0, 0);
  const offset = new THREE.Vector3(), oldPosition = new THREE.Vector3();
  let hips:THREE.Object3D | null = null;
  const saved = zephirSeatBones.map(() => ({ node:null as THREE.Object3D|null, q:new THREE.Quaternion() }));
  const motionDuration = .42;
  const restore = () => {
    for (const x of saved) { x.node?.quaternion.copy(x.q); x.node = null; }
    if (hips) hips.position.copy(oldPosition);
    hips = null;
  };
  if (button) {
    button.type = "button";
    button.hidden = true;
    button.className = `avatar-zephir-${seat}`;
    button.textContent = `Sentarse ${location}`;
    button.addEventListener("click", () => request(phase === "standing" ? "sit" : "stand"));
    buttonMount.appendChild(button);
  }
  function request(action: "sit" | "stand"): boolean {
    if (!button || motion.matches || !allowed) return false;
    if (action === "sit" && phase === "standing") phase = "sitting-down";
    else if (action === "stand" && phase === "floor-idle") phase = "standing-up";
    else return false;
    elapsed = 0;
    return true;
  }
  return {
    request,
    get drop() { return hips ? Math.max(0, -offset.y) : 0; },
    get sample(){return sample},
    get active() { return phase !== "standing"; },
    apply(delta:number, eligible:boolean, resolve:(bone:VRMHumanBoneName)=>THREE.Object3D|null) {
      sample=null;
      if (!sit || !rise || !button) return;
      allowed = eligible && !motion.matches && !!resolve("hips" as VRMHumanBoneName);
      if (!allowed) { phase = "standing"; elapsed = 0; }
      seatedElapsed = phase === "floor-idle" ? seatedElapsed + delta : 0;
      if (phase === "sitting-down" || phase === "standing-up") {
        elapsed += delta;
        if (phase === "sitting-down" && elapsed >= sit.seconds) { phase = "floor-idle"; elapsed = sit.seconds; }
        if (phase === "standing-up" && elapsed >= rise.seconds) { phase = "standing"; elapsed = 0; }
      }
      button.hidden = !eligible;
      button.disabled = !allowed || phase === "sitting-down" || phase === "standing-up";
      const label = phase === "standing" ? `Sentarse ${location}` : phase === "floor-idle" ? `Levantarse ${from}` : phase === "sitting-down" ? `Sentándose ${location}…` : `Levantándose ${from}…`;
      if (button.textContent !== label) button.textContent = label;
      if (host.dataset[datasetKey] !== phase) host.dataset[datasetKey] = phase;
      if (phase === "standing") return;
      const clip = phase === "standing-up" ? rise : sit;
      const t = seatPlaybackTime(elapsed, clip.seconds);
      const weight = phase === "sitting-down" ? THREE.MathUtils.smoothstep(t,0,motionDuration)
        : phase === "standing-up" ? THREE.MathUtils.smoothstep(clip.seconds-t,0,motionDuration) : 1;
      const rows=phase==="standing-up"?ascending:descending;
      if(rows){
        const frame=Math.min(rows.length-1,Math.floor(t*60)/2);
        if (cached?.rows!==rows || cached.frame!==frame) {
          const index=Math.floor(frame);
          cached={rows,frame,row:interpolateSeatRow(rows[index],rows[Math.min(rows.length-1,index+1)],frame-index)};
        }
        sample={row:cached.row,weight:Math.round(weight*50)/50,frame:seat==="floor"?-1:frame+(phase==="standing-up"?251:32)};
      }
      for (const [i,key] of zephirSeatBones.entries()) {
        const rows = clip.tracks[key];
        const node = rows ? resolve(key as VRMHumanBoneName) : null;
        if (!node || !rows) continue;
        const finger = /(?:Thumb|Index|Middle|Ring|Little)/.test(key);
        const fingerLag = finger ? .07 * Math.sin(Math.PI * (t / clip.seconds)) : 0;
        const [a,b,k] = segment(rows, Math.max(0,t-fingerLag));
        current.set(a[1],a[2],a[3],a[4]).normalize();
        next.set(b[1],b[2],b[3],b[4]).normalize();
        current.slerp(next,k);
        const seated = phase === "standing-up" ? sit.tracks[key]?.at(-1) : undefined;
        if (seated && t < motionDuration) {
          lead.set(seated[1],seated[2],seated[3],seated[4]).normalize();
          current.copy(lead.slerp(current,THREE.MathUtils.smoothstep(t,0,motionDuration)));
        }
        saved[i].node = node;
        saved[i].q.copy(node.quaternion);
        node.quaternion.slerp(current,weight);
        if (phase === "standing-up" && (key === "spine" || key === "chest" || key === "neck")) {
          // Transferencia breve de peso antes de terminar de extender las piernas.
          const progress = THREE.MathUtils.clamp(t / (rise.seconds * .55), 0, 1);
          const impulse = Math.sin(Math.PI * progress) ** 2;
          const amount = key === "chest" ? .10 : key === "spine" ? .045 : -.055;
          breath.setFromAxisAngle(breathAxis, impulse * amount);
          node.quaternion.multiply(breath);
        }
        if (phase === "floor-idle" && (key === "upperChest" || key === "neck")) {
          const inhale = (1 - Math.cos(seatedElapsed * (2 * Math.PI / 4.8))) * .5;
          breath.setFromAxisAngle(breathAxis, inhale * (key === "upperChest" ? .009 : -.004));
          node.quaternion.multiply(breath);
        }
      }
      const [a,b,k] = segment(clip.positions,t);
      const first = sit.positions[0];
      offset.set(THREE.MathUtils.lerp(a[1],b[1],k)-first[1],
        THREE.MathUtils.lerp(a[2],b[2],k)-first[2],
        THREE.MathUtils.lerp(a[3],b[3],k)-first[3]).multiplyScalar(weight);
      hips = resolve("hips" as VRMHumanBoneName);
      if (hips) { oldPosition.copy(hips.position); hips.position.add(offset); }
    },
    restore,
    dispose() { restore(); button?.remove(); delete host.dataset[datasetKey]; },
  };
}
