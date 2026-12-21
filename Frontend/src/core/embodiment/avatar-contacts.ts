import { BufferAttribute, Matrix4, Object3D, SkinnedMesh, Vector3 } from "three";

export const contactLimit = 0.012; // metres in avatar space
export class Capsule {
  private axis = new Vector3();
  private distance = new Vector3();
  private lengthSq = 0;
  constructor(private a: Vector3, private b: Vector3, private radius: number) {
    this.update();
  }
  update() {
    this.lengthSq = this.axis.subVectors(this.b, this.a).lengthSq();
  }
  project(p: Vector3) {
    const d = this.distance.subVectors(p, this.a);
    const t = this.lengthSq ? Math.max(0, Math.min(1, d.dot(this.axis) / this.lengthSq)) : 0;
    d.addScaledVector(this.axis, -t);
    const r2 = d.lengthSq();
    if (r2 >= this.radius ** 2) return;
    if (r2 < 1e-14) {
      // Choose a stable perpendicular even for a point exactly on the axis.
      d.set(0, 0, -1);
      if (this.lengthSq) d.addScaledVector(this.axis, this.axis.z / this.lengthSq);
      if (d.lengthSq() < 1e-10) d.set(1, 0, 0);
      p.addScaledVector(d.normalize(), this.radius);
    } else p.addScaledVector(d, this.radius / Math.sqrt(r2) - 1);
  }
}

type Part = { mesh: SkinnedMesh; position: BufferAttribute; id: number };
export function createContacts(root: Object3D, parts: Part[], dock: HTMLElement) {
  const joints: {bone: Object3D; point: Vector3}[] = [];
  let missing = false;
  function joint(name: string) {
    const bone = root.getObjectByName("J_Bip_" + name);
    const point = new Vector3();
    if (bone) joints.push({bone, point});
    else missing = true;
    return point;
  }
  const hips = joint("C_Hips"), chest = joint("C_UpperChest"), neck = joint("C_Neck");
  const left = joint("L_UpperArm"), right = joint("R_UpperArm");
  const hood = new Vector3(), back = new Vector3(), up = new Vector3();
  const torso = [new Capsule(hips, chest, .092), new Capsule(chest, neck, .083)];
  const hair = [...torso, new Capsule(hood, hood, .091)];
  const sleeves: Capsule[] = [];
  for (const side of ["L", "R"]) {
    const elbow = joint(side + "_LowerArm");
    sleeves.push(new Capsule(side === "L" ? left : right, elbow, .026),
      new Capsule(elbow, joint(side + "_Hand"), .021));
    hair.push(new Capsule(joint(side + "_UpperLeg"), joint(side + "_LowerLeg"), .071));
  }
  if (missing || !parts.length) return null;
  const inverse = new Matrix4(), skin = new Matrix4(), invSkin = new Matrix4();
  const original = new Vector3(), p = new Vector3(), moved = new Vector3(), offset = new Vector3();
  const stats = { frames: 0, hair: 0, hood: 0, sleeves: 0, capped: 0, invalid: 0, maxMm: 0 };
  const solvers = parts.map(({mesh, position, id}) => {
    const {skinIndex, skinWeight} = mesh.geometry.attributes;
    const group = id === 102 ? "sleeves" : id === 91 ? "hood" : "hair";
    const volumes = group === "hair" ? hair : group === "hood" ? torso : sleeves;
    const matrices = mesh.skeleton.bones.map(() => new Matrix4());
    const source = position.clone();
    let version = -1;
    let touched = false;
    return () => {
      // The morph pass writes an absolute pose only when its sample changes.
      if (version !== position.version) source.copyArray(position.array);
      if (touched) position.copyArray(source.array);
      const reset = touched;
      touched = false;
      mesh.skeleton.bones.forEach((bone, i) => matrices[i].multiplyMatrices(inverse, bone.matrixWorld)
        .multiply(mesh.skeleton.boneInverses[i]).multiply(mesh.bindMatrix));
      for (let i = 0; i < source.count; i++) {
        if (group === "hair" && source.getY(i) > 1.46) continue;
        // Match linear blend skinning, including mixed weights at the elbows.
        const e = skin.elements;
        e.fill(0);
        for (let j = 0; j < 4; j++) {
          const w = skinWeight.getComponent(i, j);
          if (!w) continue;
          const m = matrices[skinIndex.getComponent(i, j)].elements;
          for (let k = 0; k < 16; k++) e[k] += w * m[k];
        }
        original.fromBufferAttribute(source, i);
        p.copy(original).applyMatrix4(skin);
        moved.copy(p);
        for (const volume of volumes) volume.project(moved);
        const depth = moved.distanceTo(p);
        if (depth < 1e-7) continue;
        if (!Number.isFinite(depth) || Math.abs(skin.determinant()) < 1e-6) { stats.invalid++; continue; }
        if (depth > contactLimit) {
          moved.lerpVectors(p, moved, contactLimit / depth);
          stats.capped++;
        }
        offset.copy(moved).applyMatrix4(invSkin.copy(skin).invert());
        const localDepth = offset.distanceTo(original);
        if (!Number.isFinite(localDepth)) { stats.invalid++; continue; }
        // A folded joint can amplify the inverse displacement.
        if (localDepth > contactLimit) {
          offset.lerpVectors(original, offset, contactLimit / localDepth);
          if (depth <= contactLimit) stats.capped++;
        }
        position.setXYZ(i, offset.x, offset.y, offset.z);
        stats[group]++;
        stats.maxMm = Math.max(stats.maxMm, moved.copy(offset).applyMatrix4(skin).distanceTo(p) * 1000);
        touched = true;
      }
      if (reset || touched) position.needsUpdate = true;
      version = position.version;
    };
  });
  return () => {
    root.updateMatrixWorld(true);
    inverse.copy(root.matrixWorld).invert();
    for (const {bone, point} of joints) point.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverse);
    back.crossVectors(up.subVectors(neck, chest), back.subVectors(left, right)).normalize();
    hood.copy(neck).addScaledVector(back, .098);
    for (const volume of hair) volume.update();
    for (const volume of sleeves) volume.update();
    for (const solve of solvers) solve();
    if (stats.frames++ % 15 === 0) dock.dataset.ceqiaContacts = JSON.stringify(stats);
  };
}
