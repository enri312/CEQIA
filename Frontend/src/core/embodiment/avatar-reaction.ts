export const looks = ["neutral","alegria","tristeza","ira","miedo","ansiedad","aburrimiento","verguenza","desagrado","envidia","nostalgia","duda"] as const;
export type Look = typeof looks[number];
export function opening(bytes:Uint8Array) {
  let energy=0;
  for(const value of bytes)energy+=(value-128)**2;
  return Math.min(.82,Math.max(0,(Math.sqrt(energy/(bytes.length||1))-1.5)/21));
}

// Relative slope estimates brightness in the same window as the envelope.
// This drives a continuous blend, not a phoneme classifier.
export function lipFrame(bytes: Uint8Array, rate: number) {
  const level = opening(bytes);
  if (!level) return { level: 0, bright: 0 };
  let power = 0, difference = 0;
  for (let i = 1; i < bytes.length; i++) {
    power += (bytes[i] - 128) ** 2;
    difference += (bytes[i] - bytes[i - 1]) ** 2;
  }
  const hz = Math.sqrt(difference / Math.max(1, power)) * rate / (2 * Math.PI);
  const bright = Math.min(1, Math.max(0, (hz - 450) / 1650));
  return { level: level * (hz > 3500 ? .42 : 1), bright };
}
