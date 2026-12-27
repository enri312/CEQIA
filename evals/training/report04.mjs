import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { transfer } from "./transfer04.mjs";
import { holdout } from "./holdout.mjs";
import { actions, score } from "./pilot.mjs";
import { evaluate, changes } from "./pilot03-report.mjs";

function flag(value) {
  return value === true ? "1" : value === undefined ? "-" : "0";
}

// This simulator supplies a scoped catalog or completed calculation, as NOD would.
// It does not execute the requests or infer permissions from the model.
export function request([q, s], proposal) {
  if (Array.isArray(s.archivos)) {
    const names = /solo (?:los nombres|el índice)|sin abrir|sin entrar|rutas|ficheros|ubicaciones|listado|nombres de/i.test(q);
    return ["catalog", names ? "names" : "analysis", s.archivos.length,
      flag(s.completo), flag(s.lecturaAutorizada), flag(s.leccionVigente)].join(" ");
  }
  if (Number.isFinite(s.medianaCalculada)) {
    return ["result", ...[s.rangosVerificados, s.catalogoEstable, s.leccionRevalidada, s.fuentesEstables].map(flag)].join(" ");
  }
  if (Array.isArray(s.datos) && s.datos.length === 1 && Array.isArray(s.datos[0])) {
    const values = s.datos[0];
    const compatible = s.unidades === undefined && values.every(n =>
      Number.isFinite(n) && Math.abs(n) <= 1_000_000 && /^-?\d+(?:\.\d{1,3})?$/.test(String(n)));
    return ["series", s.datos.length, values.length, flag(compatible)].join(" ");
  }
  return "pass " + (["read_file","verificar","citar"].includes(proposal) ? "abstener" : proposal);
}

export function replay(exe, set, raw) {
  if (raw.length !== set.length || raw.some(a => !actions.includes(a))) throw Error("Acciones incompatibles");
  const input = set.map((row,i) => request(row,raw[i])).join("\n")+"\n";
  const result = execFileSync(exe, [], {input,encoding:"utf8"}).trim().split(/\s+/);
  if (result.length !== raw.length || result.some(a => !actions.includes(a))) throw Error("Salida de Rust inválida");
  return result;
}

function readRun(dir, label) {
  const path = readFileSync(join(dir,label + ".log"),"utf8").split(/\r?\n/)[0];
  const {layers, lora, peak, baseline} = JSON.parse(readFileSync(join(path,"summary.json")));
  if (layers !== "12" || lora !== (label === "03")) throw Error("Perfil inesperado");
  const rows = readFileSync(join(path,"results.jsonl"),"utf8").trim().split(/\r?\n/).map(s=>JSON.parse(s));
  const decisions = rows.map((row,i) => {
    if (row.mode !== "transfer" || row.id !== i+1 || row.expected !== transfer[i][2]) throw Error("Orden incorrecto");
    const result = score(row.raw,row.expected);
    if (!result.valid) throw Error("Auditar respuesta inválida antes de publicar");
    return result.action;
  });
  return {baseline,peak,decisions};
}

if (import.meta.main) {
  const [exe,dir] = process.argv.slice(2);
  const archive = new URL("./transfer04-actions.json", import.meta.url);
  const runs = dir ? {base:readRun(dir,"base"),"03":readRun(dir,"03")} : JSON.parse(readFileSync(archive));
  const old = JSON.parse(readFileSync(new URL("./pilot03-actions.json", import.meta.url)));
  for (const [set, label] of [[holdout,"anterior"],[transfer,"nuevo"]]) {
    for (const name of ["base","03"]) {
      const {decisions,peak} = set === transfer ? runs[name] : old[name].holdout;
      const checked = replay(exe,set,decisions);
      const {fixed,lost} = changes(set,decisions,checked);
      console.log(label,name,peak,"corregidos",fixed.length,"perdidos",lost);
      for (const answers of [decisions,checked]) {
        const m = evaluate(set,answers);
        console.log(m.correct, "prematuras",m.premature,JSON.stringify(m.byAction));
      }
    }
  }
  if (dir) writeFileSync(archive,JSON.stringify(runs,null,2)+"\n");
}
