import { expect, it } from "vitest";
import { entities, entitySummary, discover, missingBridge, pairKey, parseProposal } from "./proposals";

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

it("dos conceptos distintos bastan, dos sinónimos del mismo concepto no", () => {
  const records = [make("a","Backup de fotos"),make("b","Respaldo de imágenes")];
  expect(discover(records,new Set())[0].terms).toEqual(["backup / respaldo","fotos / imágenes"]);
  expect(discover(records,new Set([pairKey("b","a")]))).toEqual([]);
  expect(discover([make("a","Backup y respaldo"),make("b","Respaldo y backup")],new Set())).toEqual([]);
  expect(discover([make("a","Banco del parque"),make("b","Banco de inversión")],new Set())).toEqual([]);
  expect(discover([records[0],{...records[1],suppressionStatus:"suppressed"}],new Set())).toEqual([]);
});

it("no construye una duda sobre dos variantes de un mismo concepto", () => {
  const records=[make("a","Laptop Alfa"),make("b","Notebook Alfa Beta"),make("c","Portátil Beta")];
  const pairs=discover([...records,...Array.from({length:297},(_,i)=>make(String(i),"Distractor"))],new Set());
  expect(pairs).toHaveLength(2);
  expect(missingBridge(pairs,new Set())).toBeNull();
});

it("separa tipos y propietarios sin eliminar coincidencias compatibles",()=>{
  const evaluate=(a:string,b:string)=>discover([make("a",a),make("b",b)],new Set());
  expect(evaluate("Visitar Rosario","Llamar a Rosario")).toHaveLength(0);
  expect(evaluate("Objeto Aurora","Visitar Aurora")).toHaveLength(0);
  expect(evaluate("Portátil de Luis","Notebook de Eva")).toHaveLength(0);
  expect(evaluate("Portátil de Luis","Notebook de Luis")).toHaveLength(1);
  expect(entities("Cámara de Luis").labels).toEqual(["persona","objeto"]);
  expect(entitySummary(["Llamar a Inés","Visitar Rosario","Portátil de Luis"],2))
    .toContain("persona 2 · lugar 1 · objeto 1 · Pares rechazados 2");
});

it("evita unir dos personas por un nombre cuando los apellidos difieren",()=>{
  expect(discover([make("a","Hablar con Mario Díaz"),make("b","Hablar con Mario López")],new Set())).toHaveLength(0);
});
