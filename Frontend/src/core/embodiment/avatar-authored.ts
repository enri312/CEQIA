import { invoke } from "@tauri-apps/api/core";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { AvatarAction } from "./avatar-brain";

type Morphs = Record<string, Record<string, number>>;
type Metadata = { id: number; name: string; frames: number; face: boolean; seat: number };
type Clip = { id: number; frames: number; tracks: Record<string, number[][]>; morphs: Morphs[] };
type Sample = { clip: Clip; position: number; weight: number };
const hairNames = ["Zephir_Coleta_Gravedad", "Zephir_Coleta_Espalda", "Zephir_Coleta_Puntas"];
const visorShape = "90";
const visorActions = new Set<AvatarAction>(["visorOn", "visorOff", "visorProject"]);
const actions: Partial<Record<AvatarAction, number[]>> = {
  visorOn: [19], visorOff: [20], visorProject: [24], breathe: [1], think: [21],
  walk: [27, 2, 28], walkBack: [4], run: [5], stepLeft: [6], stepRight: [7],
  turnLeft: [8], turnRight: [9], jump: [10],
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseAuthoredCatalog(value: unknown): Metadata[] | null {
  if (!record(value) || value.schemaVersion !== 1 || value.fps !== 30 || !Array.isArray(value.clips)) return null;
  if (!value.clips.length || value.clips.length > 64) return null;
  const clips: Metadata[] = [];
  for (const item of value.clips) {
    if (!record(item) || !Number.isInteger(item.id) || Number(item.id) < 0 || Number(item.id) > 63 ||
        typeof item.name !== "string" || item.name.length > 200 || !Number.isInteger(item.frames) ||
        Number(item.frames) < 2 || Number(item.frames) > 900 || typeof item.face !== "boolean" ||
        ![0, 1, 2].includes(Number(item.seat))) return null;
    clips.push(item as Metadata);
  }
  return new Set(clips.map(clip => clip.id)).size === clips.length ? clips : null;
}

export function parseAuthoredClip(value: unknown, metadata: Metadata, bones: Set<string>): Clip | null {
  if (!record(value) || value.id !== metadata.id || value.frames !== metadata.frames ||
      !record(value.tracks) || !Array.isArray(value.morphs) || value.morphs.length !== metadata.frames) return null;
  for (const [name, rows] of Object.entries(value.tracks)) {
    if (!bones.has(name) || !Array.isArray(rows) || rows.length !== metadata.frames ||
        !rows.every(row => Array.isArray(row) && row.length === 10 &&
          row.every(n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 4) &&
          Math.abs(Math.hypot(...row.slice(3,7)) - 1) < .002)) return null;
  }
  for (const row of value.morphs) {
    if (!record(row)) return null;
    for (const [node, weights] of Object.entries(row)) {
      if (!/^\d{1,3}$/.test(node) || !record(weights) ||
          Object.entries(weights).some(([index, weight]) => !/^\d{1,3}$/.test(index) ||
            typeof weight !== "number" || !Number.isFinite(weight) || Math.abs(weight) > 2)) return null;
    }
  }
  return value as unknown as Clip;
}

function framePair(position: number, frames: number) {
  const start = Math.min(frames - 1, Math.max(0, Math.floor(position)));
  return [start, Math.min(frames - 1, start + 1), Math.min(1, Math.max(0, position - start))] as const;
}

export function interpolateMorphs(a: Morphs, b: Morphs, t: number): Morphs {
  const result: Morphs = {};
  for (const node of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const weights: Record<string, number> = {};
    for (const key of new Set([...Object.keys(a[node] ?? {}), ...Object.keys(b[node] ?? {})])) {
      const weight = THREE.MathUtils.lerp(a[node]?.[key] ?? 0, b[node]?.[key] ?? 0, t);
      if (Math.abs(weight) > 1e-7) weights[key] = weight;
    }
    if (Object.keys(weights).length) result[node] = weights;
  }
  return result;
}

const duration = (clip: Clip) => (clip.frames - 1) / 30;
const ease = (value: number) => THREE.MathUtils.smoothstep(value, 0, 1);

export async function createAuthoredPlayer(gltf: GLTF, vrm: VRM, catalog: unknown, dock: HTMLElement) {
  const parsed = parseAuthoredCatalog(catalog);
  if (!parsed) return null;
  const metadata = parsed;
  const nodes = new Map<string, THREE.Object3D>();
  vrm.scene.traverse(node => { if (node.name) nodes.set(node.name, node); });
  const boneNames = new Set(nodes.keys());
  const clips = new Map<number, Clip>();
  const core = new Set([0, 19, 20, 21, 24]);
  async function load(id: number) {
    const cached = clips.get(id);
    if (cached) return cached;
    const item = metadata.find(entry => entry.id === id && !entry.face);
    if (!item) return null;
    const clip = parseAuthoredClip(await invoke("avatar_authored_clip", { id }), item, boneNames);
    if (!clip) return null;
    clips.set(id, clip);
    return clip;
  }
  try {
    const loaded = await Promise.all([...core].map(load));
    if (loaded.some(clip => !clip)) return null;
  } catch { return null; }
  const lens = nodes.get("Zephir_Visor");
  const visorMesh: THREE.Object3D = await gltf.parser.getDependency("node", Number(visorShape));
  const visorInfluences: number[][] = [];
  visorMesh.traverse(node => {
    if (node instanceof THREE.Mesh && node.morphTargetInfluences?.length === 2) visorInfluences.push(node.morphTargetInfluences);
  });
  if (!lens || !visorInfluences.length) return null;
  const down = clips.get(19)!;
  if (!down.tracks.Zephir_Visor || !clips.get(20)!.tracks.Zephir_Visor || !clips.get(24)!.tracks.Zephir_Visor) return null;
  let current: { action: AvatarAction; clips: Clip[]; elapsed: number; total: number } | null = null;
  let loading = false, eligible = false, canRequest = false, closed = false, idleElapsed = 0, thinkingElapsed = 0, thinkingWeight = 0;
  let visorOpen = false, visorAmount = 0, visorWeight = 0, projection = 0;
  let sample: Sample | null = null;
  let visorSample: Sample = { clip: down, position: 0, weight: 1 };
  let hairSample: Sample | null = null;
  const touched = new Set<THREE.Object3D>();
  const saved = new Map<THREE.Object3D, { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }>();
  const nextVector = new THREE.Vector3();
  const position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), next = new THREE.Quaternion(), scale = new THREE.Vector3();
  const rootRotation = new THREE.Quaternion();
  const hand = nodes.get("J_Bip_R_UpperArm");
  const handRest = hand?.quaternion.clone();
  let lastMorph: { clip: Clip; position: number; value: Morphs } | null = null;

  function transform(node: THREE.Object3D, rows: number[][], frame: Sample, weight = frame.weight) {
    const [a,b,t] = framePair(frame.position, rows.length);
    position.fromArray(rows[a]).lerp(nextVector.fromArray(rows[b]), t);
    quaternion.fromArray(rows[a],3).slerp(next.fromArray(rows[b],3),t).normalize();
    scale.fromArray(rows[a],7).lerp(nextVector.fromArray(rows[b],7),t);
    node.position.lerp(position,weight);
    node.quaternion.slerp(quaternion,weight);
    node.scale.lerp(scale,weight);
  }
  function save(node: THREE.Object3D) {
    let savedPose = saved.get(node);
    if (!savedPose) {
      savedPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() };
      saved.set(node,savedPose);
    }
    touched.add(node);
    savedPose.position.copy(node.position);
    savedPose.quaternion.copy(node.quaternion);
    savedPose.scale.copy(node.scale);
  }

  function readMorph(frame: Sample, node: string, index: string) {
    const [a,b,t] = framePair(frame.position, frame.clip.frames);
    return THREE.MathUtils.lerp(frame.clip.morphs[a][node]?.[index] ?? 0, frame.clip.morphs[b][node]?.[index] ?? 0,t);
  }

  function finish() {
    if (!current) return;
    if (current.action === "visorOn") visorOpen = true;
    if (current.action === "visorOff" || current.action === "visorProject") visorOpen = false;
    if (current.action === "turnLeft" || current.action === "turnRight") {
      const root = current.clips[0].tracks.Root;
      if (root) vrm.scene.quaternion.multiply(rootRotation.fromArray(root[0],3).invert().multiply(next.fromArray(root.at(-1)!,3))).normalize();
    }
    current = null;
  }

  return {
    get busy() { return loading || current !== null; },
    get visorOpen() { return visorOpen; },
    get visorAmount() { return visorAmount; },
    get visorWeight() { return visorWeight; },
    get projection() { return projection; },
    get sample() { return sample; },
    async request(action: AvatarAction) {
      const ids = actions[action];
      if (!ids || closed || !canRequest || loading || current) return false;
      if (action === "visorOn" && visorOpen || action === "visorOff" && !visorOpen) return false;
      loading = true;
      try {
        const sequence = await Promise.all((action === "visorProject" && visorOpen ? [20,...ids] : ids).map(load));
        if (closed || !canRequest || sequence.some(clip => !clip)) return false;
        const loaded = sequence as Clip[];
        current = { action, clips: loaded, elapsed: 0, total: loaded.reduce((sum,clip) => sum+duration(clip),0) };
        for (const id of clips.keys()) if (!core.has(id) && !loaded.some(clip => clip.id === id)) clips.delete(id);
        return true;
      } catch { return false; }
      finally { loading = false; }
    },
    update(delta: number, allowed: boolean, processing: boolean, reduced: boolean) {
      eligible = allowed && !reduced;
      canRequest = eligible && !processing;
      sample = null;
      hairSample = null;
      if (!eligible) current = null;
      if (current) {
        current.elapsed += delta;
        if (current.elapsed >= current.total) finish();
      }
      if (current) {
        let elapsed = current.elapsed;
        let clip = current.clips[0];
        for (const candidate of current.clips) {
          clip = candidate;
          if (elapsed < duration(clip)) break;
          elapsed -= duration(clip);
        }
        const turning = current.action === "turnLeft" || current.action === "turnRight";
        const weight = ease(current.elapsed/.18) * (turning ? 1 : ease((current.total-current.elapsed)/.18));
        sample = { clip, position: elapsed*30, weight };
        dock.dataset.ceqiaAuthoredAction = current.action;
        dock.dataset.ceqiaAuthoredFrame = String(Math.floor(sample.position));
      } else {
        dock.dataset.ceqiaAuthoredAction = "idle";
        dock.dataset.ceqiaAuthoredFrame = "0";
      }
      if (eligible && !current && (processing || thinkingWeight > 0)) {
        thinkingWeight = THREE.MathUtils.clamp(thinkingWeight + delta*(processing ? 3 : -4),0,1);
        const think = clips.get(21)!;
        thinkingElapsed = processing ? (thinkingElapsed + delta) % duration(think) : thinkingElapsed;
        if (thinkingWeight > 0) {
          sample = { clip: think, position: thinkingElapsed*30, weight: ease(thinkingWeight) };
          dock.dataset.ceqiaAuthoredAction = "thinking";
        }
      } else { thinkingElapsed = 0; thinkingWeight = 0; }
      if (eligible && !sample) {
        const idle = clips.get(0)!;
        idleElapsed = (idleElapsed + delta) % duration(idle);
        hairSample = {clip:idle,position:idleElapsed*30,weight:1};
      }
      visorSample = sample && current && visorActions.has(current.action)
        ? sample : {clip:down,position:visorOpen ? down.frames-1 : 0,weight:1};
      visorWeight = readMorph(visorSample,visorShape,"0");
      projection = readMorph(visorSample,visorShape,"1");
      visorAmount = current?.action === "visorOn" ? Math.min(.999,current.elapsed/current.total)
        : current?.action === "visorOff" ? Math.max(.001,1-current.elapsed/current.total)
          : current?.action === "visorProject" ? visorWeight : Number(visorOpen);
      dock.dataset.ceqiaVisorMorph = projection.toFixed(3);
    },
    morphs() {
      if (!sample) { lastMorph = null; return null; }
      const frame = Math.floor(sample.position*2)/2;
      if (lastMorph?.clip !== sample.clip || lastMorph.position !== frame) {
        const [a,b,t] = framePair(frame,sample.clip.frames);
        lastMorph = {clip:sample.clip,position:frame,value:interpolateMorphs(sample.clip.morphs[a],sample.clip.morphs[b],t)};
      }
      return {m: lastMorph.value, weight: Math.round(sample.weight*50)/50};
    },
    apply() {
      const frame = sample ?? hairSample;
      if (frame) for (const [name,rows] of Object.entries(frame.clip.tracks)) {
        if (name === "Zephir_Visor" || name.includes("FaceEye") || name.endsWith("Jaw") || (!sample && !hairNames.includes(name))) continue;
        const node = nodes.get(name);
        if (!node) continue;
        save(node);
        transform(node,rows,frame);
      }
      transform(lens,visorSample.clip.tracks.Zephir_Visor,visorSample,1);
      for (const influence of visorInfluences) influence[1] = projection;
      dock.dataset.ceqiaAuthoredArm = hand && handRest ? hand.quaternion.angleTo(handRest).toFixed(4) : "0";
      const hair = nodes.get(hairNames[0]);
      dock.dataset.ceqiaAuthoredHair = hair ? hair.quaternion.toArray().map(n=>n.toFixed(5)).join(",") : "";
    },
    restore() {
      for (const node of touched) {
        const pose = saved.get(node)!;
        node.position.copy(pose.position);
        node.quaternion.copy(pose.quaternion);
        node.scale.copy(pose.scale);
      }
      touched.clear();
    },
    dispose() { closed = true; current = null; clips.clear(); },
  };
}
