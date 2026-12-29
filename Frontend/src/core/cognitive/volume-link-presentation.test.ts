import { describe, expect, it } from "vitest";
import type { CognitiveVolumeEdge } from "./cognitive-volume";
import { volumeLinkEmphasis, volumeLinkIsLive } from "./volume-link-presentation";

const makeEdge = (kind: CognitiveVolumeEdge["kind"], signal = 1): CognitiveVolumeEdge =>
  ({ id: kind + ":sample", kind, from: "from", to: "to", evidenceCount: 2, signal });
const recent = new Set(["sample"]);

describe("jerarquía visual de enlaces del volumen", () => {
  it("en reposo no superpone enlaces históricos, asociaciones ni coaprendizaje", () => {
    for (const kind of ["audit", "association", "coLearning", "retrieval"] as const) {
      expect(volumeLinkEmphasis(makeEdge(kind), null, false, recent)).toBe("hidden");
    }
  });

  it("sin foco muestra solo señales actuales y con evidencia", () => {
    expect(volumeLinkEmphasis(makeEdge("audit"), null, true, recent)).toBe("quiet");
    expect(volumeLinkEmphasis(makeEdge("audit"), null, true, new Set())).toBe("hidden");
    expect(volumeLinkEmphasis(makeEdge("retrieval"), null, true, recent)).toBe("hidden");
    expect(volumeLinkEmphasis({...makeEdge("audit"), evidenceCount: 0}, null, true, recent)).toBe("hidden");
    expect(volumeLinkEmphasis(makeEdge("association"), null, true, recent)).toBe("hidden");
    expect(volumeLinkIsLive(makeEdge("coLearning"), true, recent)).toBe(false);
  });

  it("al explorar un nodo conserva sus enlaces directos aunque no sean actuales ni animados", () => {
    const edge = makeEdge("association");
    expect(volumeLinkEmphasis(edge, "from", false, recent)).toBe("focused");
    expect(volumeLinkEmphasis(edge, "to", true, recent)).toBe("focused");
    expect(volumeLinkEmphasis(makeEdge("audit"), "elsewhere", true, recent)).toBe("hidden");
    expect(volumeLinkEmphasis(makeEdge("retrieval"), "from", false, recent)).toBe("focused");
    expect(volumeLinkIsLive(edge, true, recent)).toBe(false);
  });
});

it("la hipótesis contextual permanece visible sin simular actividad",()=>{
  const edge=makeEdge("context",0);
  expect(volumeLinkEmphasis(edge,null,false,recent)).toBe("quiet");
  expect(volumeLinkIsLive(edge,true,recent)).toBe(false);
  expect(volumeLinkEmphasis(edge,"other",true,recent)).toBe("hidden");
});

it("una ruta de apodo queda visible sin atribuir actividad en vivo",()=>{
  const edge=makeEdge("alias",0);
  expect(volumeLinkEmphasis(edge,null,false,recent)).toBe("quiet");
  expect(volumeLinkIsLive(edge,true,recent)).toBe(false);
  expect(volumeLinkEmphasis(edge,"other",false,recent)).toBe("hidden");
});
