import type { CognitiveVolumeNode } from "./cognitive-volume";
import { neuralSeed, type NeuralPoint } from "./neural-geometry";

export type VolumeLobe = -1 | 1;
export const volumeLobes: readonly VolumeLobe[] = [-1, 1];
export const lobeCenters = {
  [-1]: { x: -.38, y: .025, z: -.25 },
  [1]: { x: .28, y: .015, z: .30 },
};

export function volumeLobePoint(side: VolumeLobe, u: number, theta: number, radius = 1): NeuralPoint {
  const radial = Math.sqrt(Math.max(0, 1 - u * u));
  const g = lobeCenters[side];
  return { x: g.x + .67 * radial * Math.cos(theta) * radius,
    y: g.y + .65 * u * radius, z: g.z + .61 * radial * Math.sin(theta) * radius };
}

/** A record's ID fixes its position on either globe, without fabricating links. */
export function bilobedPosition(id: string, kind: "memory" | "process"): NeuralPoint {
  const side = neuralSeed(id, 17) < .5 ? -1 : 1;
  const u = neuralSeed(id, 188) * 1.86 - .93;
  const theta = neuralSeed(id, 229) * Math.PI * 2;
  return volumeLobePoint(side, u, theta, kind === "process" ? .34 : .64 + neuralSeed(id, 643) * .48);
}

export function memoryImpactGlow(importance: number | null): number {
  return importance === 5 ? 1 : importance === 4 ? .65 : 0;
}

const rings = 17, slices = 28;
/** Full shell, including both poles and the longitude seam on both lobes. */
export const lobeMesh = volumeLobes.map(side => {
  const at = (ring: number, slice: number) => volumeLobePoint(side, Math.cos(ring * Math.PI / rings),
    (slice + (ring % 2) * .5) * 2 * Math.PI / slices);
  const segments: [NeuralPoint, NeuralPoint][] = [];
  for (let r = 0; r <= rings; r++) for (let s = 0; s < slices; s++) {
    if (r > 0 && r < rings) segments.push([at(r,s), at(r,s+1)]);
    if (r < rings) {
      segments.push([at(r,s), at(r+1,s)]);
      if (r > 0 && r < rings-1) segments.push([at(r,s), at(r+1,s+(r%2 ? 1 : -1))]);
    }
  }
  return { side, segments };
});

export type MemoryFiber = { start: NeuralPoint; guide: NeuralPoint; end: NeuralPoint; phase: number; };

export function memoryFiberFor(id: string): MemoryFiber {
  const side = neuralSeed(id, 17) < .5 ? -1 : 1;
  const u = neuralSeed(id,188) * 1.92 - .96;
  const theta = neuralSeed(id,229) * Math.PI * 2;
  const drift = (neuralSeed(id,101)-.5)*.34;
  const start = {x:(neuralSeed(id,21)-.5)*.47,y:(neuralSeed(id,43)-.5)*.79,z:(neuralSeed(id,65)-.5)*.57};
  const guide = volumeLobePoint(side,u*.82,theta+drift,.50+neuralSeed(id,71)*.23);
  const end = volumeLobePoint(side,u,theta,1.08+neuralSeed(id,279)*.29);
  end.x += side*.14*(1-Math.abs(u)*.34);
  end.y *= .88;
  return {start,guide,end,phase:neuralSeed(id,197)*Math.PI*2};
}

export function canDrawVolumeFiber(memory: NonNullable<CognitiveVolumeNode["memory"]>): boolean {
  return !memory.suppressed && !memory.archived && !memory.deletionScheduled
    && memory.status !== "conflict" && memory.status !== "archived"
    && (memory.origin !== "study" || memory.studyState === "available");
}

export function buildVolumeFiberLayout(nodes: readonly CognitiveVolumeNode[]) {
  const positions = new Map<string, NeuralPoint>(), fibers = new Map<string, MemoryFiber>();
  for (const node of nodes) {
    if (positions.has(node.id)) continue;
    if (node.kind === "process") {
      positions.set(node.id, bilobedPosition(node.id,"process"));
      continue;
    }
    const memory = node.memory;
    if (!memory || !canDrawVolumeFiber(memory)) continue;
    const fiber = memoryFiberFor(node.id);
    fibers.set(node.id,fiber);
    positions.set(node.id,fiber.end);
  }
  return {positions,fibers};
}


/** Rendered radius in CSS px; click targets are deliberately independent. */
export function memoryFiberTipRadius(importance: number | null, perspective: number, zoom: number) {
  const emphasis = memoryImpactGlow(importance);
  return Math.max(1.1, Math.min(3.3, (1.48 + .72 * emphasis)
    * Math.min(1.28,Math.max(.8,perspective)) * Math.sqrt(Math.max(.55,zoom))));
}
