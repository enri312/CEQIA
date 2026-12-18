const turn = Math.PI * 2;

/** Decorative only: this clock never reports inference or creates edges. */
export function ambientVolumeFrame(timeMs: number) {
  const wave = Math.sin(timeMs * turn / 7_800);
  return {
    xScale: 1 + wave * .024,
    yScale: 1 + wave * .035,
    zScale: 1 + wave * .026,
    lift: .016 * Math.sin(timeMs * turn / 11_000),
    glow: .94 + wave * .19,
  };
}

export function ambientFiberFrame(timeMs: number, phase: number) {
  const sway = timeMs * turn / 6_800 + phase;
  return {
    guideX: .036 * Math.sin(sway * .73 + phase * .41),
    guideY: .067 * Math.sin(sway),
    guideZ: .032 * Math.cos(sway * .83 + phase * .34),
    sheen: 1 + Math.sin(timeMs * turn / 5_700 + phase) * .27,
  };
}
