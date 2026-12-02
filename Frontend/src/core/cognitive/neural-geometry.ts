export type NeuralPoint = { x: number; y: number; z: number };

export function neuralSeed(id: string, salt = 0): number {
  let hash = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967295;
}

// Stable, bounded layout offsets. These values are derived from the ID.
export function neuralMemoryPosition(id: string): NeuralPoint {
  return {
    x: (neuralSeed(id, 11) - .5) * 1.6,
    y: (neuralSeed(id, 37) - .5) * 1.4,
    z: neuralSeed(id, 71) - .5,
  };
}
