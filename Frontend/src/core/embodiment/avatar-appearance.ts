import * as THREE from "three";

export type AvatarClothingRole = "outerwear" | "innerwear" | "harness" | "onepiece" | "shoes" | "accent";

export type AvatarClothingFinish = {
  role: AvatarClothingRole;
  tint: number;
  shade: number;
  rim: number;
  tintMix: number;
  shadeMix: number;
  rimMix: number;
  rimPower: number;
  toonFactor: number;
  emissive?: number;
  emissiveIntensity?: number;
};

// Grafito petróleo, marfil satinado y un único acento turquesa compartido.
const finishes: Record<AvatarClothingRole, AvatarClothingFinish> = {
  outerwear: { role: "outerwear", tint: 0x7bafbb, shade: 0x29566b, rim: 0x76cbd2, tintMix: .64, shadeMix: .61, rimMix: .46, rimPower: 4.8, toonFactor: .78 },
  innerwear: { role: "innerwear", tint: 0xe6e4d8, shade: 0x6c8798, rim: 0x76cbd2, tintMix: .62, shadeMix: .46, rimMix: .26, rimPower: 5.2, toonFactor: .72 },
  harness: { role: "harness", tint: 0x759aab, shade: 0x254452, rim: 0x76cbd2, tintMix: .40, shadeMix: .56, rimMix: .39, rimPower: 4.2, toonFactor: .84 },
  onepiece: { role: "onepiece", tint: 0xe6ded3, shade: 0x607f90, rim: 0x76cbd2, tintMix: .57, shadeMix: .48, rimMix: .29, rimPower: 4.7, toonFactor: .76 },
  shoes: { role: "shoes", tint: 0x7994a1, shade: 0x253e50, rim: 0x76cbd2, tintMix: .55, shadeMix: .56, rimMix: .37, rimPower: 4.0, toonFactor: .88 },
  accent: { role: "accent", tint: 0x90efdf, shade: 0x365b62, rim: 0x76cbd2, tintMix: .39, shadeMix: .42, rimMix: .51, rimPower: 3.8, toonFactor: .80, emissive: 0x286d70, emissiveIntensity: .24 },
};

export function avatarClothingFinish(materialName: string): AvatarClothingFinish | null {
  const name = materialName.toUpperCase();
  if (!name.includes("_CLOTH")) return null;
  if (name.includes("ACCESSORY_TIE")) return finishes.accent;
  if (name.includes("SHOES")) return finishes.shoes;
  if (name.includes("ONEPIECE")) return finishes.onepiece;
  if (name.includes("N00_002_04_TOPS")) return finishes.harness;
  if (name.includes("N00_005_01_TOPS")) return finishes.innerwear;
  return finishes.outerwear;
}

type DetailedClothingMaterial = {
  name: string;
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  normalScale: THREE.Vector2;
  alphaToCoverage: boolean;
  userData: Record<string, unknown>;
  needsUpdate: boolean;
};

const normalStrength: Record<AvatarClothingRole, number> = {
  outerwear: 1.16,
  innerwear: 1.08,
  harness: 1.24,
  onepiece: 1.12,
  shoes: 1.28,
  accent: 1.18,
};

function improveTextureSampling(texture: THREE.Texture | null, maximumAnisotropy: number) {
  if (!texture) return;
  texture.anisotropy = Math.max(1, Math.min(maximumAnisotropy, 12));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
}

/**
 * Refuerza únicamente la lectura de textura y relieve ya presentes en el VRM.
 * No recibe ni modifica parámetros cromáticos del material.
 */
export function applyAvatarClothingSurfaceDetail(material: DetailedClothingMaterial, maximumAnisotropy: number) {
  const finish = avatarClothingFinish(material.name);
  if (!finish || material.userData.ceqiaSurfaceDetailV1 === true) return false;
  improveTextureSampling(material.map, maximumAnisotropy);
  improveTextureSampling(material.normalMap, maximumAnisotropy);
  const strength = normalStrength[finish.role];
  material.normalScale.set(material.normalScale.x * strength, material.normalScale.y * strength);
  material.alphaToCoverage = true;
  material.userData.ceqiaSurfaceDetailV1 = true;
  material.needsUpdate = true;
  return true;
}

// Linear light gain preserves the authored blue-grey textures and strand detail.
export function lightenCeqiaHair(root: THREE.Object3D) {
  const names = new Set([
    "Ligero | CEQIA | Cabello completo - Azul pizarra",
    "Ligero | CEQIA | Coleta - Azul pizarra y hebras",
  ]);
  const originals = new Map<THREE.Material, THREE.Color>();
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of [node.material].flat()) {
      if (!names.has(material.name) || !(material.color instanceof THREE.Color) || originals.has(material)) continue;
      originals.set(material, material.color.clone());
      material.color.multiplyScalar(2.25);
    }
  });
  return {
    count: originals.size,
    restore() {
      for (const [material, color] of originals) (material as THREE.MeshStandardMaterial).color.copy(color);
    },
  };
}
