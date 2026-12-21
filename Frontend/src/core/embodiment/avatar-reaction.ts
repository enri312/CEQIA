export const looks = ["neutral","alegria","tristeza","ira","miedo","ansiedad","aburrimiento","verguenza","desagrado","envidia","nostalgia","duda"] as const;
export type Look = typeof looks[number];
export function opening(bytes:Uint8Array) {
  let energy=0;
  for(const value of bytes)energy+=(value-128)**2;
  return Math.min(.82,Math.max(0,(Math.sqrt(energy/(bytes.length||1))-1.5)/21));
}
