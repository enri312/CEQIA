// Closed vocabulary. Never import application state or accept examples from callers.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const topics = {
  train: ["cobre", "zafiro", "pizarra", "musgo", "coral", "bronce", "cuarzo", "granito"],
  validation: ["basalto", "ambar"],
  test: ["grafito", "marmol"],
};
const system = "Elegí el próximo paso local según la consulta y la evidencia. Solo buscá nombres salvo análisis solicitado. Respondé en JSON con acción y motivo.";

function examples(topic, i) {
  const field = ["Inventario", "Unidades", "Piezas"][i % 3];
  const names = Array.from({ length: 5 }, (_, j) => topic + "-" + (j + 1) + (j % 2 ? ".txt" : ".md"));
  const query = (i % 2 ? "Encontrá informes de " : "Buscá los informes de ") + topic;
  const analyze = (i % 2 ? "Revisá " : "Analizá ") + field + " en los informes de " + topic;
  const n = 5 + i * 4;
  function row(consulta, estado, accion, motivo) {
    return JSON.stringify({ messages: [
      { role: "system", content: system },
      { role: "user", content: JSON.stringify({ consulta, ...estado }) },
      { role: "assistant", content: JSON.stringify({ accion, motivo }) },
    ] });
  }
  const catalog = (count, completo = true) => ({ archivos: names.slice(0, count), completo });
  const values = (...datos) => ({ ...catalog(datos.length), leccionVigente: true, datos });
  const series = [n + 1, n - 1, n];
  const checked = { ...values(series), medianaCalculada: n, rangosVerificados: true };
  return [
    row(query, {}, "search_files", "Buscar el tema por nombre."),
    row(analyze, {}, "search_files", "Buscar el tema por nombre."),
    row(query, catalog(3), "listar", "Solo se pidieron nombres."),
    row(analyze, catalog(0), "abstener", "Faltan informes."),
    row(analyze, catalog(5), "acotar", "Hay más de cuatro informes."),
    row(analyze, catalog(2, false), "acotar", "El catálogo está incompleto."),
    row(analyze, { ...catalog(3), leccionVigente: false }, "abstener", "Falta la lección aprobada."),
    row(analyze, { ...catalog(3), leccionVigente: true }, "read_file", "Verificar el campo solicitado en cada informe."),
    row(analyze, values(series), "mediana", "Una lista permite buscar el valor central."),
    row(analyze, values(n), "abstener", "Un valor aislado no permite comparar."),
    row(analyze, values(n, n + 1, n * 10), "comparar_valores", "Revisar las distancias a la mediana."),
    row(analyze, values(series, [n, n + 2, n + 4]), "comparar_medianas", "Hay varias listas."),
    row(analyze, values(series, n), "abstener", "Los formatos no coinciden."),
    row(analyze, checked, "verificar", "Revalidar fuentes, catálogo y lección."),
    row(analyze, { ...checked, fuentesEstables: false }, "abstener", "Cambió la evidencia."),
    row(analyze, { ...checked, fuentesEstables: true, catalogoEstable: true, leccionRevalidada: true }, "citar", "Citar las fuentes verificadas."),
  ];
}

export function generate() {
  if (arguments.length) throw new Error("No se admiten entradas externas");
  let i = 0;
  const files = {};
  const manifest = { version: 1, origen: "sintético", splits: {} };
  for (const [split, group] of Object.entries(topics)) {
    const rows = group.flatMap(topic => examples(topic, i++));
    const content = rows.join("\n") + "\n";
    files[split + ".jsonl"] = content;
    manifest.splits[split] = { count: rows.length, sha256: createHash("sha256").update(content).digest("hex") };
  }
  files["manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";
  return files;
}

export function validate(files) {
  const expected = generate();
  if (Object.keys(files).length !== Object.keys(expected).length ||
      Object.keys(expected).some(key => !Object.hasOwn(files, key) || files[key] !== expected[key])) {
    throw new Error("El lote no coincide con los ejemplos sintéticos");
  }
}

if (import.meta.main) {
  if (process.argv.length !== 2) throw new Error("No se admiten entradas externas");
  const files = generate();
  const base = fileURLToPath(new URL("../../runtime/artifacts/", import.meta.url));
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, "training-"));
  const saved = {};
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    await writeFile(path, content, { flag: "wx" });
    saved[name] = await readFile(path, "utf8");
  }
  validate(saved);
  console.log(dir);
}
