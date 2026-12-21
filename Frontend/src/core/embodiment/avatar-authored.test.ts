import { describe, expect, it } from "vitest";
import { parseAuthoredCatalog, parseAuthoredClip, interpolateMorphs } from "./avatar-authored";
import { interpolateSeatRow } from "./avatar-ceqia";

const meta = {id:19,name:"Ponerse el visor",frames:2,face:false,seat:0};
const row = [0,0,0,0,0,0,1,1,1,1];
describe("authored pose data", () => {
  it("checks count, frame alignment, bone names and quaternion normalization", () => {
    expect(parseAuthoredCatalog({schemaVersion:1,fps:30,clips:[meta]})).toEqual([meta]);
    expect(parseAuthoredCatalog({schemaVersion:1,fps:30,clips:[meta,meta]})).toBeNull();
    const clip = {id:19,frames:2,tracks:{Zephir_Visor:[row,row]},morphs:[{},{"90":{"0":1}}]};
    expect(parseAuthoredClip(clip,meta,new Set(["Zephir_Visor"]))).toEqual(clip);
    expect(parseAuthoredClip(clip,meta,new Set(["other"]))).toBeNull();
    expect(parseAuthoredClip({...clip,tracks:{Zephir_Visor:[row,[0,0,0,0,0,0,0,1,1,1]]}},meta,new Set(["Zephir_Visor"]))).toBeNull();
    expect(parseAuthoredClip({...clip,morphs:[{},{"90":{"0":3}}]},meta,new Set(["Zephir_Visor"]))).toBeNull();
  });
  it("interpolates the sparse authored morph channels and seat hair without jumps", () => {
    expect(interpolateMorphs({"80":{"2":1}},{"80":{"3":1}},.5)).toEqual({"80":{"2":.5,"3":.5}});
    const a={m:{"80":{"2":1}},q:[[0,0,0,1]],h:[0,0,0,0,0,0],p:[[0,0,0],[0,0,0]]};
    const b={m:{"80":{"3":1}},q:[[0,1,0,0]],h:[1,1,1,1,1,1],p:[[1,1,1],[1,1,1]]};
    const middle=interpolateSeatRow(a,b,.5);
    expect(middle.m).toEqual({"80":{"2":.5,"3":.5}});
    expect(middle.h[0]).toBe(.5);
    expect(Math.hypot(...middle.q[0])).toBeCloseTo(1);
    expect(middle.p[1][2]).toBe(.5);
  });
});
