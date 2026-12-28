import { expect, it } from "vitest";
import { discover, missingBridge, pairKey, parseProposal } from "./proposals";

const make = (id: string, intention: string) => ({ id, intention, kind: "Conversación", memoryType: "episodic", memoryStatus: "confirmed" });
it("descubre vocabulario nuevo y omite ruido, conflictos e historial en 5000 fichas", () => {
  const rows = Array.from({ length: 4996 }, (_, i) => make(String(i), "Informe frecuente " + i));
  rows.push(make("a","Informe cámara Ámbar"), make("b","Informe ámbar cámara rota"), make("c","Informe rota apagada"),
    {...make("d","Informe apagada cámara"),memoryStatus:"conflict"});
  const results = discover(rows, new Set([pairKey("c","b")]));
  expect(results.map(r => [r.a.id,r.b.id,r.terms])).toEqual([["a","b",["cámara","ámbar"]]]);
});

it("acepta solo dos enlaces locales de fichas diferentes", () => {
  const link = (ch:string) => "[[Memoria sincronizada/Recuerdos registrados/" + ch.repeat(64) + "|Alias]]";
  const valid = link("a") + " → " + link("b");
  expect(parseProposal(valid)).toEqual(["a".repeat(64),"b".repeat(64)]);
  for (const bad of [valid+" extra",valid.replace("registrados","../"),link("a")+" → "+link("a"), "https://example.invalid"]) {
    expect(parseProposal(bad)).toBeNull();
  }
});

it("formula una duda sobre el puente y respeta un retiro previo", () => {
  const pairs = discover([make("a","Faro Nácar"),make("b","Nácar con Delta"),make("c","Delta puerto")],new Set());
  expect(missingBridge(pairs,new Set())?.via.id).toBe("b");
  expect(missingBridge(pairs,new Set([pairKey("a","c")]))).toBeNull();
});
