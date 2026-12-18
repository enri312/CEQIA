import { describe, expect, it } from "vitest";
import { ambientFiberFrame, ambientVolumeFrame } from "./volume-ambient";

describe("movimiento ambiental decorativo", () => {
  it("se expande y se relaja suavemente, sin perder la forma", () => {
    expect(ambientVolumeFrame(1950).yScale).toBeCloseTo(1.035);
    expect(ambientVolumeFrame(5850).yScale).toBeCloseTo(.965);
    expect(ambientVolumeFrame(7800).xScale).toBeCloseTo(1);
    for (let t = 0; t < 24000; t += 93) {
      const f = ambientVolumeFrame(t);
      expect(Math.abs(f.lift)).toBeLessThanOrEqual(.017);
      expect(f.glow).toBeGreaterThan(.70);
      expect(f.glow).toBeLessThan(1.15);
    }
  });

  it("las fibras varían gradualmente y no se mueven todas a la vez", () => {
    const first = ambientFiberFrame(800, .3);
    const second = ambientFiberFrame(800, 2.9);
    expect(first).not.toEqual(second);
    expect(first).not.toEqual(ambientFiberFrame(1800, .3));
    expect(Math.abs(first.guideY - ambientFiberFrame(816, .3).guideY)).toBeLessThan(.002);
    expect(first).toEqual(ambientFiberFrame(800, .3));
  });
});
