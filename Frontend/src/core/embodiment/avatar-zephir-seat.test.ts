import { describe, expect, it } from "vitest";
import { parseFloorClip, seatPlaybackTime } from "./avatar-zephir-seat";

const points = [[0,0,0,0,1],[1,0,0,0,1]];
const tracks = Object.fromEntries(["hips","head","leftFoot","rightFoot","leftUpperLeg","rightUpperLeg"].map(key=>[key,points]));
const clip = { kind: "normalized-floor-local", seconds:1, tracks, positions:[[0,0,0,0],[1,0,-.76,0]] };
describe("transiciones de asiento de Zephir",()=>{
  it("suaviza los extremos sin cambiar duración, dirección ni la mitad del clip", () => {
    expect(seatPlaybackTime(0, 3)).toBe(0);
    expect(seatPlaybackTime(.2, 3)).toBeLessThan(.2);
    expect(seatPlaybackTime(1.5, 3)).toBeCloseTo(1.5);
    expect(seatPlaybackTime(2.8, 3)).toBeGreaterThan(2.8);
    expect(seatPlaybackTime(4, 3)).toBeCloseTo(3);
  });
  it("conserva el descenso de la cadera solo en un clip corporal válido",()=>{
    expect(parseFloorClip(clip)?.positions.at(-1)?.[2]).toBe(-.76);
    expect(parseFloorClip({...clip,kind:"normalized-body-local"})).toBeNull();
  });
  it("rechaza un descenso fuera del polígono esperado o sin pistas de piernas",()=>{
    expect(parseFloorClip({...clip,positions:[[0,0,0,0],[1,0,-2,0]]})).toBeNull();
    expect(parseFloorClip({...clip,tracks:{head:points}})).toBeNull();
  });
});
