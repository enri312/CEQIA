import {it,expect} from "vitest";
import {lipFrame,opening,looks} from "./avatar-reaction";

it("contains the twelve authored expressions",()=>expect(new Set(looks).size).toBe(12));
it("closes on silence and bounds the mouth on loud audio",()=>{
  expect(opening(new Uint8Array(512).fill(128))).toBe(0);
  expect(opening(new Uint8Array([100,156]))).toBe(.82);
  expect(opening(new Uint8Array([120,136]))).toBeGreaterThan(0);
});

it("blends rounded and bright sounds, softens hiss and closes in silence", () => {
  const tone = (hz: number) => lipFrame(Uint8Array.from({ length: 512 },
    (_, i) => Math.round(128 + 20 * Math.sin(i * 2 * Math.PI * hz / 48000))), 48000);
  expect(tone(0)).toEqual({ level: 0, bright: 0 });
  expect(tone(300).bright).toBeLessThan(tone(1600).bright);
  expect(tone(1600).bright).toBeLessThan(tone(2500).bright);
  expect(tone(5600).level).toBeLessThan(tone(1600).level);
});
