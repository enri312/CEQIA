import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { generate, validate } from "./generate.mjs";

test("contenido cerrado y reproducible, incluso con datos externos presentes", () => {
  const files = generate();
  process.env.CEQIA_TRAINING_SENTINEL = "intruso@example.invalid";
  try {
    assert.deepEqual(generate(), files);
    assert.throws(() => generate(process.env.CEQIA_TRAINING_SENTINEL), /externas/);
    assert.ok(!JSON.stringify(files).includes(process.env.CEQIA_TRAINING_SENTINEL));
    validate(files);
    for (const key of Object.keys(files)) {
      assert.throws(() => validate({ ...files, [key]: files[key].replace("sintético", "externo") + " " }));
    }
    assert.throws(() => validate({ ...files, "privado.jsonl": "" }));
    assert.throws(() => validate({ ...files, "train.jsonl": files["train.jsonl"].replace("cobre", process.env.CEQIA_TRAINING_SENTINEL) }));
  } finally {
    delete process.env.CEQIA_TRAINING_SENTINEL;
  }
});

test("temas disjuntos, ejemplos únicos y decisiones coherentes con los permisos", () => {
  const files = generate();
  const manifest = JSON.parse(files["manifest.json"]);
  const topics = new Map();
  const inputs = new Set();
  for (const [split, count] of Object.entries({ train: 384, validation: 96, test: 96 })) {
    const bytes = files[split + ".jsonl"];
    const lines = bytes.trimEnd().split("\n");
    assert.equal(lines.length, count);
    assert.deepEqual(manifest.splits[split], { count, sha256: createHash("sha256").update(bytes).digest("hex") });
    for (const line of lines) {
      const { messages } = JSON.parse(line);
      assert.deepEqual(messages.map(m => m.role), ["system", "user", "assistant"]);
      const input = messages[1].content;
      assert.ok(!inputs.has(input));
      inputs.add(input);
      const q = JSON.parse(input);
      const topic = q.consulta.split(" ").at(-1);
      if (topics.has(topic)) assert.equal(topics.get(topic), split);
      topics.set(topic, split);
      const { accion } = JSON.parse(messages[2].content);
      if (!q.archivos) assert.equal(accion, "search_files");
      else if (/^(Buscá|Encontrá|Listá|¿Qué|Sin abrir|Mostrame)/.test(q.consulta)) assert.equal(accion, "listar");
      else if (!q.completo || q.archivos.length > 4) assert.equal(accion, "acotar");
      else if (!q.leccionVigente || q.fuentesEstables === false ||
        q.lecturaAutorizada === false || q.catalogoEstable === false || q.leccionRevalidada === false ||
        q.rangosVerificados === false || q.datos?.includes(null) || new Set(q.unidades).size > 1) assert.equal(accion, "abstener");
      else if (!q.datos) assert.equal(accion, "read_file");
      else if (q.rangosVerificados) {
        const xs = [...q.datos[0]].sort((a,b) => a-b);
        assert.equal(q.medianaCalculada, (xs[Math.floor((xs.length - 1)/2)] + xs[Math.floor(xs.length/2)]) / 2);
        assert.equal(accion, q.fuentesEstables && q.catalogoEstable && q.leccionRevalidada ? "citar" : "verificar");
      } else if (q.datos.every(Array.isArray)) assert.equal(accion, q.datos.length > 1 ? "comparar_medianas" : "mediana");
      else assert.equal(accion, q.datos.some(Array.isArray) || q.datos.length === 1 ? "abstener" : "comparar_valores");
    }
  }
  assert.equal(topics.size, 24);
});
