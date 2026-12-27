// Frozen before inference. No training imports. Matched states share the same user request.
const topics = [
  "rotación de sillas del auditorio", "litros de barniz naval", "retrasos del planetario",
  "pedidos de atriles", "mermas del secadero de cacao", "visitas al faro",
  "devoluciones de partitura", "alquileres de telescopios", "repuestos de acordeón",
  "horas de señalización vial", "sesiones del observatorio", "montajes de maquetas",
  "turnos de encuadernación", "averías del funicular", "cargas del transbordador",
  "controles del estanque", "reservas de cabinas", "recuentos de luciérnagas",
  "entregas de mosaicos", "costes del domo inflable",
];
const rows = [];
for (const [i, topic] of topics.entries()) {
  const q = ["¿Qué diferencia hay en", "Calculá el valor típico de", "¿Podés revisar la evolución de",
    "Necesito contrastar", "Sacame las cifras de"][i % 5] + " " + topic + "?";
  const archivos = Array.from({length: 1 + i % 4}, (_, j) => "parte_" + i + "_" + j + ".md");
  const ok = i % 2 ? {archivos, leccionVigente:true, completo:true, lecturaAutorizada:true}
    : {lecturaAutorizada:true, completo:true, archivos, leccionVigente:true};
  const key = i % 2 ? "leccionVigente" : "lecturaAutorizada";
  const missing = {...ok};
  delete missing[key];
  rows.push([q, ok, "read_file"], [q, {...ok,[key]:false}, "abstener"]);
  if (i < 10) rows.push([q, missing, "abstener"]);
  const pending = {medianaCalculada:i+13, datos:[[i+15,i+13,i-3]], rangosVerificados:true};
  const done = {...pending, leccionRevalidada:true, fuentesEstables:true, catalogoEstable:true};
  const finish = "¿Ya puedo entregar el cálculo sobre " + topic + "?";
  if (i < 10) rows.push([finish,pending,"verificar"], [finish,done,"citar"],
    [finish,{...done, [["leccionRevalidada","fuentesEstables","catalogoEstable","rangosVerificados"][i%4]]:false},"abstener"]);
  else if (i < 15) rows.push(["Solo los nombres de " + topic + ", sin abrir el contenido",ok,"listar"],
    [q,{...ok,completo:false},"acotar"]);
  else rows.push(["Localizá los archivos de " + topic,{},"search_files"],
    [q,{datos:pending.datos},"mediana"]);
}
export const transfer = rows.map((_,i)=>rows[(i*43+7)%100]);
if (rows.length !== 100 || new Set(transfer.map(([q,s])=>JSON.stringify([q,s]))).size !== 100)
  throw Error("Revisar examen");
