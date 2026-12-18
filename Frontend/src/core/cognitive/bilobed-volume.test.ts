import { describe,it,expect } from "vitest";
import { bilobedPosition,lobeCenters,lobeMesh,memoryImpactGlow,volumeLobePoint } from "./bilobed-volume";
describe("volumen entrelazado",()=>{
  it("superpone las dos esferas y cierra ambos polos",()=>{
    expect(lobeCenters[1].z).toBeGreaterThan(lobeCenters[-1].z);
    expect(volumeLobePoint(-1,0,0).x).toBeGreaterThan(volumeLobePoint(1,0,Math.PI).x);
    for(const {side,segments} of lobeMesh){
      const points=segments.flat();
      expect(points.some(p=>Math.abs(p.y-(lobeCenters[side].y-.65))<1e-6)).toBe(true);
      expect(points.some(p=>Math.abs(p.y-(lobeCenters[side].y+.65))<1e-6)).toBe(true);
      expect(points.some(p=>Math.abs(p.x-lobeCenters[side].x)>.60)).toBe(true);
    }
  });
  it("posiciona por ID, con recuerdos repartidos en la superficie y procesos más adentro",()=>{
    const all=Array.from({length:75},(_,i)=>bilobedPosition(String(i),"memory"));
    expect(all.some(p=>p.x<-.55)).toBe(true);
    expect(all.some(p=>p.x>.55)).toBe(true);
    expect(bilobedPosition("record-1","memory")).toEqual(bilobedPosition("record-1","memory"));
    expect(Math.abs(bilobedPosition("process-1","process").y)).toBeLessThan(.23);
  });
  it("da el mayor halo a importancia guardada alta, no a decoración",()=>{
    expect([null,1,2,3,4,5].map(memoryImpactGlow)).toEqual([0,0,0,0,.65,1]);
  });
});

import { buildVolumeFiberLayout, memoryFiberFor, memoryFiberTipRadius } from "./bilobed-volume";
import { buildCognitiveVolumeGraph } from "./cognitive-volume";
import { buildCognitiveMemoryNodes } from "../memory/cognitive-memory";

describe("una fibra por recuerdo retenido",()=>{
  it("usa la misma punta para la fibra y el nodo, y no fabrica fibras para procesos",()=>{
    const graph=buildCognitiveVolumeGraph(buildCognitiveMemoryNodes([
      {id:"a",intention:"Recuerdo A"},{id:"b",intention:"Recuerdo B"},
    ],[]),null,[],true);
    const layout=buildVolumeFiberLayout(graph.nodes);
    expect([...layout.fibers.keys()]).toEqual(["memory:a","memory:b"]);
    expect(layout.positions.get("process:runtime")).toBeDefined();
    expect(layout.fibers.has("process:runtime")).toBe(false);
    for(const [id,fiber] of layout.fibers) {
      expect(layout.positions.get(id)).toBe(fiber.end);
      expect(fiber).toEqual(memoryFiberFor(id));
    }
    expect(buildVolumeFiberLayout([]).fibers.size).toBe(0);
    expect(buildVolumeFiberLayout([...graph.nodes,graph.nodes[0]]).fibers.size).toBe(2);
  });
  it("solo dibuja lecciones disponibles y no cuenta recuerdos retirados o suprimidos",()=>{
    const graph=buildCognitiveVolumeGraph(buildCognitiveMemoryNodes([
      {id:"approved",intention:"Lección vigente",studyLearning:true,studyState:"available",studyPasses:1},
      {id:"review",intention:"Lección pendiente",studyLearning:true,studyState:"review"},
      {id:"withdrawn",intention:"Lección retirada",studyLearning:true,studyState:"withdrawn"},
      {id:"suppressed",intention:"Recuerdo suprimido",suppressionStatus:"suppressed"},
      {id:"archived",intention:"Recuerdo archivado",archiveStatus:"archived"},
    ],[]),null);
    expect([...buildVolumeFiberLayout(graph.nodes).fibers.keys()]).toEqual(["memory:approved"]);
  });
});

it("mantiene las puntas pequeñas incluso con mucho zoom", () => {
  const normal = memoryFiberTipRadius(null,1,1);
  const important = memoryFiberTipRadius(5,1,1);
  expect(normal).toBeLessThan(1.6);
  expect(important).toBeGreaterThan(normal);
  expect(important).toBeLessThan(2.3);
  expect(memoryFiberTipRadius(5,1.6,3.5)).toBeLessThanOrEqual(3.3);
});
