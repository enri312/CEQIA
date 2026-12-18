import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { clipTime, createZephirPresence, parseZephirClip } from "./avatar-zephir";

const points = [[0, 0, 0, 0, 1], [.5, 0, 0, .017452, .999848], [1, 0, 0, 0, 1]];

describe("Capa de presencia de Zephir", () => {
  it("admite rotaciones de atención sin mover la raíz ni los pies", () => {
    expect(parseZephirClip({ seconds: 1, tracks: { head: points, hips: points } })?.tracks).toEqual({ head: points });
    expect(parseZephirClip({ seconds: 1, tracks: { hips: points } })).toBeNull();
  });
  it("rechaza tiempos repetidos, extremos sin retorno y cuaterniones inválidos", () => {
    expect(parseZephirClip({ seconds: 1, tracks: { head: [points[0], points[0], points[2]] } })).toBeNull();
    expect(parseZephirClip({ seconds: .5, tracks: { head: [points[0], points[1]] } })).toBeNull();
    expect(parseZephirClip({ seconds: 1, tracks: { head: [points[0], [.5, 0, 0, 0, 0], points[2]] } })).toBeNull();
  });
  it("repite el reposo pero no el gesto de pensar", () => {
    expect(clipTime(2, 2.5, true)).toBe(.5);
    expect(clipTime(2, 2.5, false)).toBe(2);
  });
});


afterEach(() => vi.unstubAllGlobals());

describe("Gesto de pensar ligado al turno", () => {
  it("mueve la cabeza incluso con el clip exportado sin rotaciones", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches:false }) });
    const identityOnly = [[0,0,0,0,1],[1,0,0,0,1]];
    const presence = createZephirPresence({think:{seconds:1,tracks:{head:identityOnly}}});
    const head = new THREE.Object3D();
    const resolve = (bone:string) => bone === "head" ? head : null;
    const rest = head.quaternion.clone();
    expect(presence.apply(.05,true,resolve,false)).toBe(false);
    expect(presence.apply(.08,true,resolve,true)).toBe(true);
    expect(head.quaternion.angleTo(rest)).toBeGreaterThan(.06);
    presence.restore();
    expect(head.quaternion.angleTo(rest)).toBeLessThan(.00001);
    // A short response still lets the animation finish instead of snapping back.
    expect(presence.apply(.10,true,resolve,false)).toBe(true);
    presence.restore();
    for(let i=0;i<18;i++) { presence.apply(.08,true,resolve,false); presence.restore(); }
    expect(presence.apply(.08,true,resolve,false)).toBe(false);
    expect(head.quaternion.angleTo(rest)).toBeLessThan(.00001);
  });
  it("respeta movimiento reducido y no interfiere con otra postura", () => {
    const setting = {matches:true};
    vi.stubGlobal("window", { matchMedia: () => setting });
    const head = new THREE.Object3D(), presence = createZephirPresence({});
    expect(presence.apply(.2,true,() => head,true)).toBe(false);
    setting.matches = false;
    expect(presence.apply(.2,false,() => head,true)).toBe(false);
    expect(head.quaternion.w).toBe(1);
  });
});
