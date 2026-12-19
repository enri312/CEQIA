import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const root = new URL("../../../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const json = path => JSON.parse(read(path));
const version = json("package.json").version;
assert.match(version, /^\d+\.\d+\.\d+$/);
const lock = json("package-lock.json");
for (const manifest of [lock, lock.packages[""], lock.packages.Frontend, json("Frontend/package.json"), json("Backend/src-tauri/tauri.conf.json")]) {
  assert.equal(manifest.version, version, "Las versiones de npm y Tauri deben coincidir");
}
for (const file of ["Cargo.toml", "Cargo.lock"]) {
  const manifest = read("Backend/src-tauri/" + file);
  assert.equal(manifest.match(/name = "ceqia"\r?\nversion = "([^"]+)"/)?.[1], version, file);
}
const ledger = "docs/architecture/AVANCE_CEQIA.md";
const source = read(ledger);
const phase = source.match(/^# CEQIA [\d.]+ (Alfa|Beta|Estable) · /)?.[1];
assert.ok(phase, "Falta la fase del producto");
const rows = [...source.matchAll(/^- \[([ x])\] P(\d\d) · (.+)$/gm)];
assert.deepEqual(rows.map(m => Number(m[2])), Array.from({length: 20}, (_, i) => i + 1), "Revisar hitos P01–P20");
const done = rows.filter(m => m[1] === "x").length;
if (phase !== "Alfa") assert.ok(rows.slice(0, 18).every(m => m[1] === "x"), "Quedan requisitos de Beta");
if (phase === "Estable") assert.equal(done, 20);
const short = version.endsWith(".0") ? version.slice(0, -2) : version;
const label = "CEQIA " + short + " " + phase + " · " + done * 5 + " % del plan para 1.0";
const update = process.argv.includes("--actualizar");
for (const file of [ledger, "README.md", "Roadmap.md"]) {
  const content = read(file);
  const marker = /CEQIA [\d.]+ (?:Alfa|Beta|Estable) · \d+ % del plan para 1\.0/g;
  const matches = content.match(marker);
  assert.equal(matches?.length, 1, file);
  if (matches[0] !== label && update) writeFileSync(new URL(file, root), content.replace(marker, label));
  else assert.equal(matches[0], label, "Indicador desactualizado en " + file);
}
console.log(label + " (" + done + "/" + rows.length + " hitos)");
for (const row of rows.filter(m => m[1] !== "x")) console.log("Pendiente P" + row[2] + " · " + row[3]);
