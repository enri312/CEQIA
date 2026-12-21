import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { lightenCeqiaHair, applyAvatarClothingSurfaceDetail, avatarClothingFinish } from "./avatar-appearance";

describe("avatar clothing finish", () => {
  it("clasifica las capas reales de la ropa de CEQIA", () => {
    expect(avatarClothingFinish("N00_007_03_Tops_01_CLOTH_01 (Instance)")?.role).toBe("outerwear");
    expect(avatarClothingFinish("N00_005_01_Tops_01_CLOTH (Instance)")?.role).toBe("innerwear");
    expect(avatarClothingFinish("N00_002_04_Tops_01_CLOTH (Instance)")?.role).toBe("harness");
    expect(avatarClothingFinish("N00_010_01_Onepiece_00_CLOTH_01 (Instance)")?.role).toBe("onepiece");
    expect(avatarClothingFinish("N00_008_01_Shoes_01_CLOTH (Instance)")?.role).toBe("shoes");
    expect(avatarClothingFinish("N00_007_01_Accessory_Tie_01_CLOTH_01 (Instance)")?.role).toBe("accent");
  });

  it("coordinates jacket, dress, harness, boots and tie without flattening their material roles", () => {
    const jacket = avatarClothingFinish("N00_007_03_Tops_01_CLOTH_01");
    const dress = avatarClothingFinish("N00_010_01_Onepiece_00_CLOTH_01");
    const harness = avatarClothingFinish("N00_002_04_Tops_01_CLOTH");
    const boots = avatarClothingFinish("N00_008_01_Shoes_01_CLOTH");
    const tie = avatarClothingFinish("N00_007_01_Accessory_Tie_01_CLOTH_01");
    expect(jacket?.rim).toBeDefined();
    expect([dress, harness, boots, tie].every((piece) => piece?.rim === jacket?.rim)).toBe(true);
    expect(new Set([jacket?.tint, dress?.tint, harness?.tint, boots?.tint, tie?.tint]).size).toBe(5);
  });

  it("no modifica materiales de piel, ojos ni cabello", () => {
    expect(avatarClothingFinish("N00_000_00_Body_00_SKIN (Instance)")).toBeNull();
    expect(avatarClothingFinish("N00_000_Hair_00_HAIR (Instance)")).toBeNull();
    expect(avatarClothingFinish("N00_000_00_EyeIris_00_EYE (Instance)")).toBeNull();
  });

  it("aumenta muestreo y relieve sin tocar ningún parámetro de color", () => {
    const map = new THREE.Texture();
    const normalMap = new THREE.Texture();
    const material = {
      name: "N00_007_03_Tops_01_CLOTH_01 (Instance)",
      map,
      normalMap,
      normalScale: new THREE.Vector2(1, 1),
      alphaToCoverage: false,
      userData: {} as Record<string, unknown>,
      needsUpdate: false,
      color: new THREE.Color(0x334455),
      shadeColorFactor: new THREE.Color(0x112233),
      parametricRimColorFactor: new THREE.Color(0x445566),
      emissive: new THREE.Color(0x010203),
    };
    const colorsBefore = [material.color, material.shadeColorFactor, material.parametricRimColorFactor, material.emissive].map((color) => color.getHex());

    expect(applyAvatarClothingSurfaceDetail(material, 16)).toBe(true);
    expect(map.anisotropy).toBe(12);
    expect(normalMap.anisotropy).toBe(12);
    expect(normalMap.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(material.normalScale.x).toBeCloseTo(1.16);
    expect(material.alphaToCoverage).toBe(true);
    expect([material.color, material.shadeColorFactor, material.parametricRimColorFactor, material.emissive].map((color) => color.getHex())).toEqual(colorsBefore);

    expect(applyAvatarClothingSurfaceDetail(material, 16)).toBe(false);
    expect(material.normalScale.x).toBeCloseTo(1.16);
  });
});

it("aclara solo los dos materiales de cabello una vez y restaura los originales", () => {
  const root = new THREE.Group();
  const materials = ["Cabello completo - Azul pizarra", "Coleta - Azul pizarra y hebras", "Piel", "Iris emocional original"].map(name =>
    new THREE.MeshStandardMaterial({name:"Ligero | CEQIA | "+name}));
  root.add(new THREE.Mesh(undefined,materials),new THREE.Mesh(undefined,materials[0]));
  const change = lightenCeqiaHair(root);
  expect(change.count).toBe(2);
  expect(materials.map(m=>m.color.r)).toEqual([2.25,2.25,1,1]);
  change.restore();
  expect(materials.every(m=>m.color.equals(new THREE.Color(0xffffff)))).toBe(true);
});
