import { describe, expect, it } from "vitest";
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from "three";
import { Capsule, contactLimit, createContacts } from "./avatar-contacts";

describe("contactos de CEQIA", () => {
  it("resuelve el eje, los extremos y una esfera sin alterar puntos exteriores", () => {
    const origin = new Vector3(), end = new Vector3(0,1,0);
    const volume = new Capsule(origin,end,.1);
    for (const y of [0,.3,1,1.04]) {
      const point = new Vector3(0,y,0);
      volume.project(point);
      expect(point.distanceTo(new Vector3(0,Math.min(y,1),0))).toBeCloseTo(.1);
    }
    end.copy(origin);
    volume.update();
    const point = new Vector3();
    volume.project(point);
    expect(point.length()).toBeCloseTo(.1);
    point.set(1,0,0);
    volume.project(point);
    expect(point.toArray()).toEqual([1,0,0]);
  });

  it("aplica un desplazamiento limitado sin deriva y recupera la última pose al salir", () => {
    const root = new Group(), bone = new Bone();
    root.add(bone);
    const joints = ["C_Hips","C_UpperChest","C_Neck",...["L","R"].flatMap(side =>
      ["UpperArm","LowerArm","Hand","UpperLeg","LowerLeg"].map(name=>side+"_"+name))].map(name=>{
        const joint = new Bone();
        joint.name = "J_Bip_"+name;
        root.add(joint);
        return joint;
      });
    const position = new Float32BufferAttribute([0,0,.02],3);
    const geometry = new BufferGeometry()
      .setAttribute("position",position)
      .setAttribute("skinIndex",new Uint16BufferAttribute([0,0,0,0],4))
      .setAttribute("skinWeight",new Float32BufferAttribute([1,0,0,0],4));
    const mesh = new SkinnedMesh(geometry);
    root.add(mesh);
    mesh.bind(new Skeleton([bone]));
    root.scale.setScalar(2);
    root.rotation.y = .7;
    const solve = createContacts(root,[{mesh,position,id:91}],{dataset:{}} as HTMLElement)!;
    for (let i=0;i<100;i++) solve();
    expect(position.getZ(0)).toBeCloseTo(.02+contactLimit,6);
    position.setZ(0,.085);
    position.needsUpdate = true;
    solve();
    expect(position.getZ(0)).toBeCloseTo(.092,6);
    for (const joint of joints) joint.position.x = 1;
    solve();
    expect(position.getZ(0)).toBeCloseTo(.085,6);
    expect(createContacts(new Group(),[{mesh,position,id:91}],{dataset:{}} as HTMLElement)).toBeNull();
  });
});
