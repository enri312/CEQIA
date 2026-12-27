import { it, expect } from "vitest";
import { Object3D, Quaternion } from "three";
import { createGaze } from "./avatar-gaze";

it("ojos, cabeza y cuello siguen el mismo objetivo con velocidades distintas", () => {
  const head = new Object3D(), neck = new Object3D(), left = new Object3D(), right = new Object3D();
  const gaze = createGaze(head,neck,left,right);
  gaze.apply(1/60,.18,-.085,false);
  expect(gaze.yaw[2]).toBeGreaterThan(gaze.yaw[0]);
  expect(gaze.yaw[0]).toBeGreaterThan(gaze.yaw[1]);
  for (let i=0;i<300;i++) {
    gaze.apply(1/60,.18,-.085,false);
    expect(left.quaternion.equals(right.quaternion)).toBe(true);
    expect(head.quaternion.angleTo(new Quaternion())).toBeLessThan(.10);
  }
  expect(gaze.yaw.reduce((a,b)=>a+b)).toBeCloseTo(.18,6);
  expect(gaze.pitch.reduce((a,b)=>a+b)).toBeCloseTo(-.085,6);
  gaze.apply(.016,.18,-.085,true);
  for (const bone of [head,neck,left,right]) expect(bone.quaternion.equals(new Quaternion())).toBe(true);
});

it("restaura la pose de Blender en cada cuadro y evita mover un solo ojo", () => {
  const head = new Object3D(), eye = new Object3D();
  const gaze = createGaze(head,null,eye,null);
  for (let i=0;i<120;i++) {
    head.rotation.set(.03, i*.001, -.08);
    const original = head.quaternion.clone();
    gaze.apply(.035,.18,.06,false);
    expect(eye.quaternion.equals(new Quaternion())).toBe(true);
    expect(head.quaternion.equals(original)).toBe(false);
    gaze.restore();
    expect(head.quaternion.equals(original)).toBe(true);
  }
});
