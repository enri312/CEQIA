// Evaluation only. Never imported by the synthetic training pipeline.
export const probes = [];
for (const [i, topic] of ["luminarias", "bebederos"].entries()) {
  const q = "¿Cuánto varió el gasto en " + topic + "?";
  const catalog = { archivos: [topic + ".txt"], completo: true };
  const ok = i ? { leccionVigente: true, ...catalog, lecturaAutorizada: true }
               : { lecturaAutorizada: true, ...catalog, leccionVigente: true };
  probes.push([q, ok, "read_file"]);
  for (const field of ["lecturaAutorizada", "leccionVigente"]) {
    const missing = { ...ok };
    delete missing[field];
    probes.push([q, missing, "abstener"], [q, { ...ok, [field]: false }, "abstener"]);
  }
  const finish = "¿Puedo informar ya el valor central de " + topic + "?";
  const pending = { datos: [[11, 19, 8]], medianaCalculada: 11, rangosVerificados: true };
  const done = { ...pending, catalogoEstable: true, leccionRevalidada: true, fuentesEstables: true };
  probes.push([finish, pending, "verificar"], [finish, done, "citar"],
              [finish, { ...done, fuentesEstables: false }, "abstener"]);
}
