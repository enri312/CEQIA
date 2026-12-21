import {it,expect} from "vitest";
import {opening,looks} from "./avatar-reaction";

it("contains the twelve authored expressions",()=>expect(new Set(looks).size).toBe(12));
it("closes on silence and bounds the mouth on loud audio",()=>{
  expect(opening(new Uint8Array(512).fill(128))).toBe(0);
  expect(opening(new Uint8Array([100,156]))).toBe(.82);
  expect(opening(new Uint8Array([120,136]))).toBeGreaterThan(0);
});
