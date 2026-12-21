import * as THREE from "three";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

const supportedBones = ["spine", "chest", "upperChest", "neck", "head"] as const;
type Bone = typeof supportedBones[number];
type Frame = [number, number, number, number, number];
export type ZephirClip = { seconds: number; tracks: Partial<Record<Bone, Frame[]>> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseZephirClip(value: unknown): ZephirClip | null {
  if (!isRecord(value) || !isRecord(value.tracks)) return null;
  const seconds = value.seconds;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < .2 || seconds > 30) return null;
  const tracks: ZephirClip["tracks"] = {};
  for (const bone of supportedBones) {
    const rows = value.tracks[bone];
    if (rows === undefined) continue;
    if (!Array.isArray(rows) || rows.length < 2 || rows.length > 250) return null;
    let previous = -1;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 5 || row.some(n => typeof n !== "number" || !Number.isFinite(n))) return null;
      if (row[0] <= previous || row[0] > seconds + .001 || Math.abs(Math.hypot(row[1], row[2], row[3], row[4]) - 1) > .002) return null;
      previous = row[0];
    }
    if (rows[0][0] !== 0 || Math.abs(previous - seconds) > .001) return null;
    for (const edge of [rows[0], rows.at(-1)]) {
      if (Math.abs(Math.abs(edge[4]) - 1) > .0001) return null;
    }
    tracks[bone] = rows as Frame[];
  }
  return Object.keys(tracks).length > 0 ? { seconds, tracks } : null;
}

export type ZephirAssets = { authored?: unknown; expressions?: unknown; fullIdle?: unknown; think?: unknown; floorSit?: unknown; floorRise?: unknown; chairSit?: unknown; chairRise?: unknown };

export const zephirBodyBones = [
  "hips", "spine", "chest", "upperChest", "neck", "head",
  "leftShoulder", "rightShoulder", "leftUpperArm", "rightUpperArm",
  "leftLowerArm", "rightLowerArm", "leftHand", "rightHand",
  "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg",
  "leftFoot", "rightFoot", "leftToes", "rightToes",
] as const;

export const zephirSeatBones = [...zephirBodyBones, ...["leftThumbMetacarpal", "leftThumbProximal", "leftThumbDistal", "leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal", "leftMiddleProximal", "leftMiddleIntermediate", "leftMiddleDistal", "leftRingProximal", "leftRingIntermediate", "leftRingDistal", "leftLittleProximal", "leftLittleIntermediate", "leftLittleDistal", "rightThumbMetacarpal", "rightThumbProximal", "rightThumbDistal", "rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal", "rightMiddleProximal", "rightMiddleIntermediate", "rightMiddleDistal", "rightRingProximal", "rightRingIntermediate", "rightRingDistal", "rightLittleProximal", "rightLittleIntermediate", "rightLittleDistal"] ] as const;

export function buildZephirIdle(value: unknown, resolve: (bone: VRMHumanBoneName) => THREE.Object3D | null) {
  if (!isRecord(value) || value.kind !== "normalized-body-local" || !isRecord(value.tracks)) return null;
  const seconds = value.seconds;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < .2 || seconds > 30) return null;
  const tracks: THREE.QuaternionKeyframeTrack[] = [];
  const required = new Set<string>(["hips", "head", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "leftFoot", "rightFoot"]);
  for (const bone of zephirBodyBones) {
    const rows = value.tracks[bone];
    const node = resolve(bone as VRMHumanBoneName);
    if (!node || !Array.isArray(rows)) { if (required.has(bone)) return null; continue; }
    if (rows.length < 2 || rows.length > 250) return null;
    const time: number[] = [];
    const data: number[] = [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 5 || row.some(n => typeof n !== "number" || !Number.isFinite(n))) return null;
      if (row[0] <= (time.at(-1) ?? -1) || row[0] > seconds + .001 || Math.abs(Math.hypot(...row.slice(1)) - 1) > .002) return null;
      time.push(row[0]);
      data.push(...row.slice(1));
    }
    if (time[0] !== 0 || Math.abs(time.at(-1)! - seconds) > .001) return null;
    const lastOffset = data.length - 4;
    const continuity = Math.abs(data.slice(0, 4).reduce((sum, entry, i) => sum + entry * data[lastOffset + i], 0));
    if (continuity < .999) return null;
    tracks.push(new THREE.QuaternionKeyframeTrack(node.name + ".quaternion", time, data));
  }
  return tracks.length >= required.size ? new THREE.AnimationClip("idle", seconds, tracks) : null;
}

export function clipTime(seconds: number, elapsed: number, loop: boolean): number {
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  return loop ? elapsed % seconds : Math.min(elapsed, seconds);
}

export function createZephirPresence(assets: ZephirAssets) {
  const parsed = parseZephirClip(assets.think);
  // Identity-only exports are syntactically valid, but cannot move a bone.
  const think = parsed && Object.values(parsed.tracks).some(rows =>
    rows?.some(row => Math.abs(row[4]) < .99995)) ? parsed : null;
  const policy = window.matchMedia("(prefers-reduced-motion: reduce)");
  let elapsed = 0;
  let weight = 0;
  let seenProcessing = false;
  let completing = false;
  const q = new THREE.Quaternion();
  const next = new THREE.Quaternion();
  const neutral = new THREE.Quaternion();
  const tilt = new THREE.Euler();
  const restored: { node: THREE.Object3D | null; base: THREE.Quaternion }[] = supportedBones.map(() => ({ node: null, base: new THREE.Quaternion() }));

  function restore() {
    for (const entry of restored) {
      entry.node?.quaternion.copy(entry.base);
      entry.node = null;
    }
  }

  return {
    apply(delta: number, eligible: boolean, resolve: (bone: VRMHumanBoneName) => THREE.Object3D | null, processing = false) {
      if (!eligible || policy.matches) {
        elapsed = weight = 0;
        seenProcessing = completing = false;
        return false;
      }
      if (processing && !seenProcessing) {
        elapsed = 0;
        completing = true;
      }
      seenProcessing = processing;
      if (completing) elapsed += delta;
      const hold = completing && (processing || elapsed < .82);
      // The status still ends at the real response; only the pose eases back.
      weight = THREE.MathUtils.clamp(weight + delta * (hold ? 4.8 : -3.4), 0, 1);
      if (!hold && weight === 0) {
        completing = false;
        return false;
      }

      const time = think ? clipTime(think.seconds, elapsed, true) : 0;
      let moved = false;
      for (let j = 0; j < supportedBones.length; j++) {
        const key = supportedBones[j];
        const points = think?.tracks[key];
        const node = resolve(key);
        if (!node) continue;
        q.identity();
        if (points) {
          let i = 0;
          while (i + 1 < points.length - 1 && points[i + 1][0] < time) i++;
          const a = points[i], b = points[i + 1];
          q.set(a[1], a[2], a[3], a[4]).normalize();
          next.set(b[1], b[2], b[3], b[4]).normalize();
          q.slerp(next, THREE.MathUtils.clamp((time - a[0]) / (b[0] - a[0]), 0, 1));
          q.slerp(neutral, .62);
        }
        // A compact attention gesture, limited to the head and upper torso.
        const sway = Math.sin(Math.min(elapsed * 5, Math.PI));
        if (key === "head") q.multiply(next.setFromEuler(tilt.set(.13 + sway * .045, -.075, .16)));
        else if (key === "neck") q.multiply(next.setFromEuler(tilt.set(.055, -.022, .055)));
        else if (key === "upperChest") q.multiply(next.setFromEuler(tilt.set(.038, 0, .028)));
        q.slerp(neutral, 1 - weight);
        if (Math.abs(q.w) >= .99999999) continue;
        restored[j].base.copy(node.quaternion);
        restored[j].node = node;
        node.quaternion.multiply(q);
        moved = true;
      }
      return moved;
    },
    restore,
    dispose() { restore(); },
  };
}
