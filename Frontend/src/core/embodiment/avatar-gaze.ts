import { Quaternion, type Object3D } from "three";

type Bone = Object3D | null;

// Normalized VRM bones share the same axes even when the authored eye pivots differ.
export function createGaze(head: Bone, neck: Bone, left: Bone, right: Bone) {
  const eyes = !!left && !!right;
  const bones = [head, neck, eyes ? left : null, eyes ? right : null];
  const bases = bones.map(() => new Quaternion());
  const yaw = [0,0,0], pitch = [0,0,0];
  const shares = [1 - (neck ? .21 : 0) - (eyes ? .32 : 0), neck ? .21 : 0, eyes ? .32 : 0];
  const rates = [10, 5, 35];
  let applied = false;

  function restore() {
    if (applied) bones.forEach((bone,i) => bone?.quaternion.copy(bases[i]));
    applied = false;
  }
  return {
    restore,
    yaw, pitch, eyes, neck: !!neck,
    apply(dt: number, horizontal: number, vertical: number, blocked: boolean) {
      restore();
      if (blocked || !head) {
        yaw.fill(0);
        pitch.fill(0);
        return;
      }
      for (let i = 0; i < 3; i++) {
        const k = 1 - Math.exp(-rates[i] * Math.min(.05, Math.max(0, dt)));
        yaw[i] += (horizontal * shares[i] - yaw[i]) * k;
        pitch[i] += (vertical * shares[i] - pitch[i]) * k;
        if (Math.abs(yaw[i]) < .00001) yaw[i] = 0;
        if (Math.abs(pitch[i]) < .00001) pitch[i] = 0;
      }
      if (!yaw.some(Boolean) && !pitch.some(Boolean)) return;
      applied = true;
      bones.forEach((bone,i) => {
        if (!bone) return;
        bases[i].copy(bone.quaternion);
        const j = Math.min(i,2);
        bone.rotateY(yaw[j]);
        bone.rotateX(pitch[j]);
      });
    },
  };
}
