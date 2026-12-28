import { contextualPlan, eligible, entities, entitySummary, reasonLabels, pairKey } from "../../Frontend/src/core/memory/proposals.ts";
import terms from "../../Frontend/src/core/memory/association-terms.json" with { type: "json" };
import { validRepair } from "../../Frontend/src/core/memory/study-repair.ts";
/** Private, one-way projection. JSON remains the application's source of truth. */
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareNoteJob, renderNotesWithPython } from "./python-renderer.mjs";

const OWNER = "alice-continuum-obsidian-sync";
const MANAGED = "Memoria sincronizada";
const LEGACY_MANAGED = "CEQIA (sincronizado)";
const MARKER = ".alice-obsidian-owner";
const MANIFEST = ".alice-obsidian-manifest.json";
const SOURCE_LIMIT = 8 * 1024 * 1024;
const NOTE_LIMIT = 512 * 1024;
const SOURCE_LABELS = ["recuerdos confirmados", "recuerdos automaticos", "perfil"];
const STUDY_TRACKS = ["arithmetic", "algebra", "geometry", "trigonometry", "calculus", "linear-algebra", "probability", "statistics", "logic", "biblical-history", "emotional-intelligence", "empathy", "solidarity", "humility", "critical-thinking", "ethics", "ethics-specializations"];
const STUDY_LABELS = { arithmetic: "Aritmética", algebra: "Álgebra", geometry: "Geometría", trigonometry: "Trigonometría", calculus: "Cálculo", "linear-algebra": "Álgebra lineal", probability: "Probabilidad", statistics: "Estadística", logic: "Lógica", "biblical-history": "Historia bíblica católica", "emotional-intelligence": "Psicología e inteligencia emocional", empathy: "Empatía", solidarity: "Solidaridad", humility: "Humildad", "critical-thinking": "Pensamiento crítico", ethics: "Ética", "ethics-specializations": "Especializaciones en ética" };
const studyDomain = (track) => STUDY_TRACKS.indexOf(track) < 9 ? "mathematics"
  : track === "ethics-specializations" ? "ethics" : track;
const STUDY_PHASES = { idle: "Preparado para estudiar", studying: "Estudiando", completed: "Ciclo aprobado", partial: "Ciclo con ejercicios para repasar", deferred: "Estudio aplazado", error: "Requiere revisar el motor o los datos", disabled: "Pausado" };
const inFlight = new Map();
class SyncError extends Error {}
const fail = (message) => { throw new SyncError(message); };
const hash = (value) => createHash("sha256").update(value).digest("hex");
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value) => typeof value === "string" && value.trim().length > 0;

async function statOrMissing(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

// Check every ancestor, including configured roots: junctions must not redirect
// private reads or writes outside the chosen project/data directory.
async function noLinks(file) {
  const absolute = path.resolve(file);
  const root = path.parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = await statOrMissing(current);
    if (!stat) break;
    if (stat.isSymbolicLink()) fail("Se rechazo un enlace simbolico en las rutas de sincronizacion.");
  }
}

async function readBounded(file, maximum, label) {
  await noLinks(file);
  const stat = await statOrMissing(file);
  if (!stat) return null;
  if (!stat.isFile() || stat.size > maximum) fail(`Fuente no admitida o demasiado grande: ${label}.`);
  const bytes = await fs.readFile(file);
  if (bytes.length > maximum) fail(`Fuente demasiado grande: ${label}.`);
  return bytes;
}

async function readJson(file, label, maximum = SOURCE_LIMIT) {
  const bytes = await readBounded(file, maximum, label);
  if (bytes === null) return null;
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { fail(`JSON o UTF-8 no valido: ${label}.`); }
}

function records(value, maximum, label, required) {
  if (!Array.isArray(value) || value.length > maximum) fail(`Lista de registros no valida: ${label}.`);
  const ids = new Set();
  for (const record of value) {
    if (!object(record) || !text(record.id) || record.id.length > 512
      || ids.has(record.id.trim()) || required.some((key) => !text(record[key]))) {
      fail(`Registro incompleto o identificador duplicado: ${label}.`);
    }
    ids.add(record.id.trim());
  }
  return value;
}

function validateConfirmed(value) {
  if (value === null) return [];
  const list = records(value, 10_000, SOURCE_LABELS[0], ["kind", "intention", "startedAt"]);
  for (const record of list) {
    if (!["Facultad", "Proyecto", "Investigacion", "Investigación", "Juego", "Conversacion", "Conversación", "Enseñanza"].includes(record.kind)) {
      fail("Tipo de recuerdo confirmado no admitido.");
    }
    for (const [key, allowed] of Object.entries({
      memoryType: ["semantic", "procedural", "preference", "episodic"],
      memoryStatus: ["confirmed", "conflict", "archived"],
      accessibilityStatus: ["accessible", "dormant"],
      suppressionStatus: ["suppressed"], archiveStatus: ["archived"], deletionStatus: ["scheduled"],
    })) {
      if (record[key] != null && !allowed.includes(record[key])) fail("Estado de recuerdo confirmado no admitido.");
    }
    for (const key of ["summary", "nextStep", "source", "finishedAt"]) {
      if (record[key] != null && typeof record[key] !== "string") fail("Texto de recuerdo confirmado no valido.");
    }
  }
  return list;
}

function validateAutomatic(value) {
  if (value === null) return [];
  if (!object(value) || value.schemaVersion !== 1 || typeof value.enabled !== "boolean"
    || !Array.isArray(value.decisions) || value.decisions.length > 1000) fail("Documento de memoria automatica no valido.");
  const list = records(value.records, 2000, SOURCE_LABELS[1], ["evidence", "content", "memoryType", "reason", "sourceExchangeId", "sourceSha256", "createdAt", "updatedAt"]);
  for (const record of list) {
    if (typeof record.active !== "boolean" || typeof record.ownerCorrected !== "boolean"
      || !["semantic", "procedural", "preference", "episodic"].includes(record.memoryType)
      || !Number.isInteger(record.importance) || record.importance < 1 || record.importance > 5
      || !/^sha256:[a-f0-9]{64}$/i.test(record.sourceSha256)
      || [...record.evidence].length > 320 || [...record.content].length > 1000) fail("Registro automatico no valido.");
  }
  return list;
}

function validateProfile(value) {
  if (value === null) return [];
  if (!object(value) || value.schemaVersion !== 1 || !text(value.ownerName)
    || !text(value.confirmedBy) || !text(value.confirmedAt)
    || !Array.isArray(value.sourceFiles) || value.sourceFiles.length === 0 || value.sourceFiles.length > 64
    || value.sourceFiles.some((source) => !object(source) || !text(source.file) || !/^sha256:[a-f0-9]{64}$/i.test(source.sha256))) {
    fail("Documento de perfil no valido.");
  }
  const list = records(value.records, 64, SOURCE_LABELS[2], ["kind", "intention", "summary", "source", "memoryStatus"]);
  if (list.length === 0 || list.some((record) => record.kind !== "Perfil" || record.memoryStatus !== "confirmed")) fail("Registros de perfil no validos.");
  return list;
}

function validateStudy(value) {
  if (value === null) return [];
  const keys = ["schemaVersion", "enabled", "biblicalTradition", "phase", "lastStartedAt", "lastCompletedAt", "lastError", "records"];
  const recordKeys = ["id", "lessonId", "track", "domain", "title", "content", "sourceUrl", "sourceTitle", "lessonSha256", "studiedAt", "attempts", "passes", "lastPassed", "active"];
  const exactKeys = (item, allowed) => object(item) && Object.keys(item).length === allowed.length && allowed.every(key => Object.hasOwn(item, key));
  const date = item => typeof item === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(item) && Number.isFinite(Date.parse(item));
  const bounded = (item, maximum) => text(item) && [...item].length <= maximum;
  const uint = item => Number.isSafeInteger(item) && item >= 0 && item <= 0xffff_ffff;
  const source = item => {
    if (!bounded(item, 2048)) return false;
    try { const url = new URL(item); return url.protocol === "https:" && !url.username && !url.password; }
    catch { return false; }
  };
  if (!exactKeys(value, keys) || value.schemaVersion !== 1 || typeof value.enabled !== "boolean" || value.biblicalTradition !== "catholic"
    || !["idle", "studying", "completed", "partial", "deferred", "error", "disabled"].includes(value.phase)
    || ![value.lastStartedAt, value.lastCompletedAt].every(item => item === null || date(item))
    || !(value.lastError === null || bounded(value.lastError, 2000))) fail("Documento de autoestudio no valido.");
  const list = records(value.records, STUDY_TRACKS.length * 3, "autoestudio", ["lessonId", "track", "domain", "title", "content", "sourceUrl", "sourceTitle", "lessonSha256", "studiedAt"]);
  for (const record of list) {
    const repaired = Object.hasOwn(record, "repair");
    if (!(repaired ? exactKeys(record, [...recordKeys, "repair"]) && validRepair(record) : exactKeys(record, recordKeys)) || !/^[a-z0-9-]{1,96}$/.test(record.lessonId) || record.id !== `study:${record.lessonId}`
      || !STUDY_TRACKS.includes(record.track) || record.domain !== studyDomain(record.track)
      || !bounded(record.title, 240) || !bounded(record.content, 8000) || !bounded(record.sourceTitle, 300) || !source(record.sourceUrl)
      || !/^sha256:[a-f0-9]{64}$/i.test(record.lessonSha256) || !date(record.studiedAt)
      || !uint(record.attempts) || !uint(record.passes) || record.attempts < 1 || record.passes > record.attempts
      || typeof record.active !== "boolean" || typeof record.lastPassed !== "boolean" || (record.lastPassed && record.passes === 0)) fail("Leccion de autoestudio invalida o materia fuera del alcance.");
  }
  return list;
}

function safeRelative(relative) {
  if (typeof relative !== "string" || !relative || relative.includes("\\") || path.posix.isAbsolute(relative)) fail("Ruta administrada no valida.");
  for (const part of relative.split("/")) {
    if (!part || part === "." || part === ".." || /[<>:"|?*\x00-\x1f]/.test(part)
      || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) fail("Ruta administrada no valida.");
  }
  if (!relative.toLowerCase().endsWith(".md")) fail("Extension administrada no valida.");
  return relative;
}

function fence(value) {
  const content = String(value);
  const runs = content.match(/`+/g) ?? [];
  const delimiter = "`".repeat(runs.reduce((longest, run) => Math.max(longest, run.length + 1), 3));
  return `${delimiter}text\n${content}\n${delimiter}\n`;
}
const alias = (value) => String(value).replace(/[^\p{L}\p{N} .,_:-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 110) || "Nota";
const wiki = (relative, title) => `[[${MANAGED}/${relative.slice(0, -3)}|${alias(title)}]]`;
const inertHtml = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function recordNote(label, source, record) {
  const states = [
    `Vigencia: ${record.memoryStatus ?? "sin evaluacion explicita"}`,
    `Accesibilidad: ${record.accessibilityStatus ?? "sin evaluacion explicita"}`,
    `Supresion: ${record.suppressionStatus ?? "sin supresion declarada"}`,
    `Archivo: ${record.archiveStatus ?? (record.memoryStatus === "archived" ? "archived" : "sin archivo declarado")}`,
  ];
  if (typeof record.active === "boolean") {
    states.push(`Uso automatico: ${record.active ? "activo" : "retirado del contexto"}`);
    states.push(`Correccion del propietario: ${record.ownerCorrected ? "si" : "no"}`);
  }
  return `# ${label}\n\nCopia de consulta del proyecto. Editar esta nota no cambia la memoria de CEQIA.\n`
    + `Los estados se conservan como datos; esta vista no incorpora recuerdos al contexto.\n\n`
    + `## Tema\n\n${fence(record.intention ?? record.content)}\n`
    + `## Contenido\n\n${fence(record.summary ?? record.content ?? "Sin resumen guardado.")}\n`
    + `## Estado en CEQIA\n\n${fence(states.join("\n"))}\n`
    + `## Procedencia\n\n${fence(record.source ?? record.sourceExchangeId ?? "Ver registro tecnico.")}\n`
    + `## Fuente de almacenamiento\n\n${fence(source)}\n## Registro tecnico\n\n${fence(JSON.stringify(record, null, 2))}`;
}

async function walkNotes(directory, relative = "", result = [], depth = 0) {
  if (depth > 16) fail("Las notas existentes superan la profundidad admitida.");
  await noLinks(directory);
  const stat = await statOrMissing(directory);
  if (!stat) return result;
  if (!stat.isDirectory()) fail("La carpeta de notas existentes no es valida.");
  for (const entry of (await fs.readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink() || entry.name === ".obsidian") continue;
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await walkNotes(path.join(directory, entry.name), rel, result, depth + 1);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      if (result.length >= 500) fail("Las notas existentes superan el limite de 500.");
      const bytes = await readBounded(path.join(directory, entry.name), NOTE_LIMIT, "nota existente");
      try { result.push([rel, new TextDecoder("utf-8", { fatal: true }).decode(bytes)]); }
      catch { fail("Una nota existente no contiene UTF-8 valido."); }
    }
  }
  return result;
}

// Rust decides eligibility. Never infer edges from similar titles, nor
// interpret manually written wiki links as approval.
async function projectAssociations(memory, records, files) {
  const view = await readJson(path.join(memory,"obsidian-links-v1.json"),"relaciones aprobadas");
  const seen = new Set();
  if (!view) return await statOrMissing(path.join(memory,"associations-v1")) ? undefined : seen;
  if (view.schemaVersion !== 1 || !Number.isSafeInteger(view.revision) || view.revision < 1
      || view.revision > 1000 || !Array.isArray(view.pairs) || view.pairs.length > view.revision)
    fail("Proyección de relaciones inválida.");
  const source = await readBounded(path.join(memory,"records.json"),SOURCE_LIMIT,"recuerdos");
  if (!source || view.source !== "sha256:" + hash(source)) return;
  const journal = path.join(memory,"associations-v1");
  await noLinks(journal);
  if (!await statOrMissing(journal)) return;
  const entries = (await fs.readdir(journal)).filter(name=>name!=="writer.lock" && !name.endsWith(".tmp")).sort();
  if (entries.length !== view.revision) return;
  const active = new Map();
  let previous = null;
  for (const [i,name] of entries.entries()) {
    if (name !== String(i+1).padStart(6,"0")+".json") return;
    const bytes = await readBounded(path.join(journal,name),65536,"revisión de vínculos");
    if (!bytes) return;
    const row=JSON.parse(bytes.toString("utf8"));
    if (row.schemaVersion!==1 || row.revision!==i+1 || row.previousSha256!==previous
        || typeof row.withdrawn!=="boolean" || row.evidence?.length!==2) return;
    previous="sha256:"+hash(bytes);
    seen.add(pairKey(row.evidence[0].recordId,row.evidence[1].recordId));
    if (row.withdrawn) active.delete(row.associationId);
    else active.set(row.associationId,row.evidence.map(e=>hash(e.recordId)).join("/"));
  }
  if (previous!==view.head) return;
  const approved=new Set(active.values());
  const titles=new Map(records.filter(r=>r.kind==="Conversación").map(r=>[hash(r.id),r.intention]));
  const neighbors=new Map();
  for (const pair of view.pairs) {
    if (!Array.isArray(pair) || pair.length!==2 || !approved.has(pair.join("/"))
        || pair[0]===pair[1] || !pair.every(id=>titles.has(id))) continue;
    for (const [a,b] of [pair,[pair[1],pair[0]]]) {
      if (!neighbors.has(a)) neighbors.set(a,new Set());
      neighbors.get(a).add(b);
    }
  }
  const note=id=>"Recuerdos registrados/"+id+".md";
  for (const [id,others] of neighbors) {
    const direct=[...others].sort();
    const links=direct.map(target=>"- "+wiki(note(target),titles.get(target)));
    const words=titles.get(id).toLowerCase().split(/[^\p{L}\p{N}]+/u);
    const aliases=terms.filter(g=>g.some(term=>words.includes(term))).flat().filter(term=>!words.includes(term));
    const routes=[];
    // Use a wiki link only to the approved neighbor. Linking the endpoint
    // here would invent a direct edge in Obsidian's graph.
    outer: for (const via of direct) {
      for (const end of neighbors.get(via)) {
        if (id===end || others.has(end)) continue;
        if (routes.length===12) {routes.push("- Hay más rutas. Consultá los vínculos directos."); break outer;}
        routes.push("- A través de "+wiki(note(via),titles.get(via))+" → "+alias(titles.get(end)));
      }
    }
    let section="\n\n## Vínculos aprobados en CEQIA\n\n"+links.join("\n");
    if (aliases.length) section+="\n\nTérminos de búsqueda relacionados · "+aliases.join(", ");
    if (routes.length) section+="\n\n## Conexiones indirectas\n\nCada ruta pasa por dos vínculos aprobados. No implica causalidad.\n\n"+routes.join("\n");
    files.set(note(id),files.get(note(id)).trimEnd()+section+"\n");
  }
  return seen;
}

async function prepare(dataRoot, options) {
  const memory = path.join(dataRoot, "memory");
  const [confirmedSource, automaticSource, profileSource, studySource] = await Promise.all([
    readJson(path.join(memory, "records.json"), SOURCE_LABELS[0]),
    readJson(path.join(memory, "automatic-v1.json"), SOURCE_LABELS[1]),
    readJson(path.join(memory, "owner-profile.json"), SOURCE_LABELS[2]),
    readJson(path.join(memory, "self-study-v1.json"), "autoestudio"),
  ]);
  const confirmed = validateConfirmed(confirmedSource);
  const automatic = validateAutomatic(automaticSource);
  const profile = validateProfile(profileSource);
  const study = validateStudy(studySource);
  const legacy = await walkNotes(path.join(memory, "notes"));
  if (legacy.reduce((sum, [, content]) => sum + Buffer.byteLength(content), 0) > 16 * 1024 * 1024) fail("Las notas existentes superan el limite total de 16 MiB.");
  const legacySessions = confirmedSource === null && (await statOrMissing(path.join(memory, "sessions.json")))?.isFile();
  const files = new Map();
  const caseNames = new Set();
  const pythonNotes = [];
  const add = (relative, content) => {
    safeRelative(relative);
    const key = relative.toLowerCase();
    if (caseNames.has(key)) fail("Dos notas producen la misma ruta de destino.");
    caseNames.add(key);
    files.set(relative, content);
  };
  const index = ["# Recuerdos sincronizados", "", "Vista privada de los datos del proyecto. La sincronizacion es de CEQIA hacia Obsidian.",
    "", "## Origen de los recuerdos", "", fence(memory),
    `- ${wiki("Mapa de la memoria.md", "Mapa de la memoria guardada")}`, "",
    "Editar una copia genera un conflicto; mover la nota fuera de esta carpeta permite conservarla como nota manual.",
    "Los recuerdos retirados, en reposo, suprimidos o archivados mantienen sus estados. Esta vista no decide su recuperacion.", ""];
  for (const [label, folder, source, list] of [
    ["Recuerdo registrado", "Recuerdos registrados", "memory/records.json", confirmed],
    ["Recuerdo automatico", "Recuerdos automaticos", "memory/automatic-v1.json", automatic],
    ["Dato de perfil", "Perfil", "memory/owner-profile.json", profile],
  ]) {
    index.push(`## ${folder} (${list.length})`, "");
    for (const record of [...list].sort((a, b) => a.id.localeCompare(b.id))) {
      const relative = `${folder}/${hash(record.id)}.md`;
      if (options.recordFormatter === "python") {
        add(relative, ""); // Reserve the same map order; nothing is written before the whole projection succeeds.
        pythonNotes.push({ relative, job: prepareNoteJob(String(pythonNotes.length), label, source, record) });
      } else add(relative, recordNote(label, source, record));
      index.push(`- ${wiki(relative, record.intention ?? record.content)}`);
    }
    if (list.length === 0) index.push("Sin registros en esta fuente.");
    index.push("");
  }
  // The profile header also preserves owner confirmation and source references.
  if (profileSource !== null) {
    const header = { ...profileSource };
    delete header.records;
    add("Perfil/Confirmacion del perfil.md", `# Confirmacion del perfil\n\n${fence(JSON.stringify(header, null, 2))}`);
  }
  index.push(`## Autoestudio (${study.length})`, "", "Fuentes del curriculo permitido; no son declaraciones de Carlos ni recuerdos confirmados por el propietario.", "");
  for (const record of [...study].sort((a, b) => a.id.localeCompare(b.id))) {
    const relative = `Autoestudio/${hash(record.id)}.md`;
    const eligible = record.active && record.lastPassed && record.passes > 0;
    add(relative, `# Leccion de autoestudio\n\nCopia de consulta. Editar esta nota no cambia el aprendizaje de CEQIA.\n\n`
      + `Estado para conversacion: ${eligible ? "activa; ultimo ejercicio aprobado" : "fuera del contexto; retirada o ultimo ejercicio no aprobado"}.\n`
      + "Aprobar un ejercicio no demuestra dominio general ni verifica todos los hechos de la fuente.\n\n"
      + `## Tema\n\n${fence(record.title)}\n## Contenido\n\n${fence(record.content)}\n## Fuente\n\n${fence(`${record.sourceTitle}\n${record.sourceUrl}`)}\n`
      + `## Registro completo\n\n${fence(JSON.stringify(record, null, 2))}`);
    index.push(`- ${wiki(relative, record.title)} (${eligible ? "disponible" : "fuera del contexto"})`);
  }
  if (studySource !== null) {
    const progress = "Autoestudio/Progreso del curriculo.md";
    add(progress, "# Progreso del curriculo\n\nAutoestudio de fuentes curadas, separado de las declaraciones del propietario.\n\n"
      + `Tradicion biblica: catolica. Estado: ${STUDY_PHASES[studySource.phase]}. Autoestudio: ${studySource.enabled ? "habilitado" : "pausado"}.\n\n`
      + "| Materia | Lecciones registradas | Disponibles para conversacion | Intentos | Aprobados |\n| --- | ---: | ---: | ---: | ---: |\n"
      + STUDY_TRACKS.map(track => {
        const list = study.filter(record => record.track === track);
        return `| ${STUDY_LABELS[track]} | ${list.length} | ${list.filter(record => record.active && record.lastPassed && record.passes > 0).length} | ${list.reduce((sum, record) => sum + record.attempts, 0)} | ${list.reduce((sum, record) => sum + record.passes, 0)} |`;
      }).join("\n") + "\n\nLos resultados solo comprueban los ejercicios realizados, no el dominio general de una materia.\n");
    index.push("", `- ${wiki(progress, "Progreso del curriculo")}`, "");
  } else index.push("Sin registros de autoestudio en esta fuente.", "");
  for (const [relative, content] of legacy) add(`Fuentes existentes/${relative}`, inertHtml(content));
  add("Mapa de la memoria.md", "# Mapa de la memoria guardada\n\nOrigen de los datos que muestra esta boveda:\n\n" + fence(memory)
    + "\n| Origen | Funcion | Registros o notas |\n| --- | --- | ---: |\n"
    + `| records.json | Recuerdos y ensenanzas registrados | ${confirmed.length} |\n`
    + `| automatic-v1.json | Selecciones automaticas de conversaciones | ${automatic.length} |\n`
    + `| owner-profile.json | Perfil confirmado del propietario | ${profile.length} |\n`
    + `| self-study-v1.json | Lecciones e intentos de autoestudio | ${study.length} |\n`
    + `| notes/ | Fuentes Markdown existentes | ${legacy.length} |\n\n`
    + "Los respaldos, revisiones, auditorias e indices conservan sus funciones en la carpeta original. No se vuelven a importar como recuerdos nuevos.\n\n"
    + (legacySessions ? "Existe sessions.json de una version anterior y todavia falta records.json. Abre CEQIA para validar la migracion; esta vista no duplica ni migra esos datos por su cuenta.\n\n"
      : "sessions.json y sus respaldos pertenecen al formato anterior. CEQIA migra sessions.json solo cuando records.json no existe, conservando la fuente.\n\n")
    + `${wiki("Recuerdos sincronizados.md", "Consultar recuerdos y fuentes")}\n`);
  index.push(`## Fuentes existentes (${legacy.length})`, "", ...legacy.map(([relative]) => `- ${wiki(`Fuentes existentes/${relative}`, path.posix.basename(relative, ".md"))}`), "");
  add("Recuerdos sincronizados.md", index.join("\n"));
  if (pythonNotes.length) {
    let rendered;
    try { rendered = await renderNotesWithPython(pythonNotes.map(note => note.job), options); }
    catch (error) { fail(error.message); }
    for (const [index, note] of pythonNotes.entries()) files.set(note.relative, rendered[index]);
  }
  // Never rewrite user notes. Keep full generated JSON available in a
  // collapsed Obsidian callout, outside the readable body of the note.
  for (const [relative, text] of files) {
    if (!/^(Recuerdos registrados|Recuerdos automaticos|Perfil|Autoestudio)\/[0-9a-f]{64}\.md$/i.test(relative)) continue;
    const at = Math.max(text.lastIndexOf("\n## Registro tecnico\n"), text.lastIndexOf("\n## Registro completo\n"));
    if (at < 0) continue;
    const readable = text.slice(0, at).replace(/^SHA-256: [a-f0-9]{64}\r?\n/gim, "");
    const technical = text.slice(at + 1).split("\n").map(line => "> " + line).join("\n");
    files.set(relative, readable + "\n\n> [!info]- Registro técnico\n" + technical);
  }
  const seen = await projectAssociations(memory,confirmed,files);
  const prefs = await readJson(path.join(memory,"association-preferences-v1.json"),"rechazos",2*1024*1024);
  if (prefs!==null && (!Number.isSafeInteger(prefs?.revision) || prefs.revision<0 || !Array.isArray(prefs.rejected)
      || prefs.rejected.length>1000 || prefs.rejected.some(pair=>!Array.isArray(pair) || pair.length!==2 || pair[0]===pair[1]
      || !pair.every(id=>typeof id==="string" && id.length && Buffer.byteLength(id)<=256)))) fail("Rechazos inválidos.");
  const rejected=prefs?.rejected ?? [];
  for (const [a,b] of rejected) seen?.add(pairKey(a,b));
  const rules=prefs?.reasons??[];
  const rejectKeys=new Set(rejected.map(([a,b])=>pairKey(a,b)));
  if (!Array.isArray(rules) || rules.length>rejected.length || rules.some(rule=>
      !Array.isArray(rule?.pair) || rule.pair.length!==2 || !rejectKeys.has(pairKey(...rule.pair))
      || !Object.hasOwn(reasonLabels,rule.reason) || !Array.isArray(rule.quotes) || rule.quotes.length!==2
      || !rule.quotes.every(q=>typeof q==="string" && /^sha256:[a-f0-9]{64}$/.test(q)))) fail("Motivos de rechazo inválidos.");
  const visible=confirmed.filter(eligible);
  const plan=seen ? await contextualPlan(visible,seen,prefs??{revision:0,rejected:[]}) : null;
  const contexts=new Map();
  for (const {a,b,terms} of plan?.links??[]) {
    for(const r of [a,b]) contexts.set(r.id,terms[0]);
  }
  const visibleIds=new Set(visible.map(r=>r.id));
  const excludedCounts=new Map();
  for (const [a,b] of rejected) {
    if (!visibleIds.has(a) || !visibleIds.has(b)) continue;
    for (const id of [a,b]) excludedCounts.set(id,(excludedCounts.get(id)??0)+1);
  }
  for (const r of visible) {
    const labels=entities(r.intention).labels;
    const hint=plan?.hints.get(r.intention);
    if(hint && !labels.includes(hint)) labels.push(hint);
    const count=excludedCounts.get(r.id);
    if (!labels.length && !count && !contexts.has(r.id)) continue;
    const key="Recuerdos registrados/"+hash(r.id)+".md";
    const body=files.get(key).trimEnd();
    const lines=["## Contexto estimado"];
    if (labels.length) lines.push("Posibles menciones de "+labels.join(" y ")+".");
    if (contexts.has(r.id)) lines.push(alias(contexts.get(r.id))+" · Sin confirmar.");
    if (count) lines.push("Pares rechazados con otras fichas visibles · "+count);
    files.set(key,body+"\n\n"+lines.join("\n\n")+"\n");
  }
  const proposalLines = [
    "## Propuestas para revisar", "",
    entitySummary(visible.map(r=>r.intention),rejected.length,plan?.hints), "",
    "Los indicios son estimaciones. Consultá o revertí los rechazos en Flujo cognitivo. No crean enlaces en el grafo.", "",
    "En una nota personal fuera de esta carpeta, copiá dos enlaces de Recuerdos registrados del índice en modo fuente. Separalos con → en una línea y pegala en CEQIA, en Relaciones entre recuerdos → Proponer desde Obsidian. Revisá las citas antes de confirmar.", "",
  ];
  if (plan) {
    const {suggestions,gap}=plan;
    if(rules.length) {
      proposalLines.push("Motivos activos · "+plan.active.size+" · Pares omitidos por correcciones anteriores · "+plan.prevented.size,"");
      for (const reason of Object.keys(reasonLabels)) {
        const count=[...plan.active.values()].filter(r=>r===reason).length;
        if(count) proposalLines.push("- "+reasonLabels[reason]+" · "+count);
      }
      proposalLines.push("");
    }
    if (gap) proposalLines.push("**Pregunta pendiente** · " + gap.question, "", "Ficha común · " + alias(gap.via.intention), "");
    for (const { a,b,terms } of suggestions) {
      proposalLines.push("- " + alias(a.intention) + " ↔ " + alias(b.intention) + " · " + terms.map(t => t.split(" / ").map(alias).join(" / ")).join(", ") + " · ¿Es el mismo asunto?");
    }
  } else proposalLines.push("Historial pendiente de validación. Actualizá las relaciones desde CEQIA.");
  const indexFile = "Recuerdos sincronizados.md";
  files.set(indexFile, files.get(indexFile).trimEnd() + "\n\n" + proposalLines.join("\n") + "\n");
  return { files, memoryPath: memory, confirmedCount: confirmed.length, automaticCount: automatic.length, profileCount: profile.length, studyCount: study.length, legacyNoteCount: legacy.length };
}

function validateManifest(value) {
  if (!object(value) || value.schemaVersion !== 1 || value.owner !== OWNER || !object(value.files)
    || Object.keys(value.files).length > 13_000) fail("El manifiesto administrado no es valido.");
  const seen = new Set();
  for (const [relative, digest] of Object.entries(value.files)) {
    safeRelative(relative);
    if (seen.has(relative.toLowerCase()) || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) fail("El manifiesto administrado contiene rutas o huellas invalidas.");
    seen.add(relative.toLowerCase());
  }
  return value.files;
}

async function atomicWrite(file, content) {
  await noLinks(file);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await noLinks(file);
  const temporary = path.join(path.dirname(file), `.alice-sync-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, content, { flag: "wx" });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
  }
}

async function seedVault(vaultPath) {
  for (const [relative, content] of [
    ["Inicio.md", `# Memoria de Nyxia\n\nBóveda privada de la memoria guardada en data/memory.\n\n- ${wiki("Recuerdos sincronizados.md", "Recuerdos sincronizados")}\n- ${wiki("Mapa de la memoria.md", "Mapa de la memoria guardada")}\n\nLa sincronización va desde CEQIA hacia Obsidian. Los JSON siguen siendo la fuente de la aplicación.\nEditar las copias no cambia los recuerdos. Guardá las notas manuales fuera de ${MANAGED}.\n`],
    [".obsidian/app.json", "{}\n"],
  ]) {
    const file = path.join(vaultPath, ...relative.split("/"));
    await noLinks(file);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await noLinks(file);
    try { await fs.writeFile(file, content, { flag: "wx" }); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      const stat = relative === "Inicio.md" ? await statOrMissing(file) : null;
      if (stat?.isFile() && stat.size <= NOTE_LIMIT) {
        const original = await fs.readFile(file, "utf8");
        const updated = original.replaceAll(`[[${LEGACY_MANAGED}/`, `[[${MANAGED}/`)
          .replaceAll(`\`${LEGACY_MANAGED}/\``, `\`${MANAGED}/\``)
          .replace(`crear notas manuales fuera de ${LEGACY_MANAGED}.`, `crear notas manuales fuera de ${MANAGED}.`);
        if (updated !== original) await atomicWrite(file, updated);
      }
    }
  }
}

function dataRootFor(options) {
  const projectRoot = options?.projectRoot ?? ".";
  return path.resolve(options?.dataRoot ?? (process.env.CEQIA_DATA_DIR || process.env.NYXIA_DATA_DIR || process.env.ALICE_DATA_DIR || path.join(projectRoot, "data")));
}

// Bound I/O on small Windows machines. Drain outstanding operations before
// releasing the per-vault lock, even if one of the workers fails.
async function forEachNote(entries, work) {
  const iterator = entries[Symbol.iterator]();
  let failure;
  async function worker() {
    while (!failure) {
      const item = iterator.next();
      if (item.done) return;
      try { await work(item.value); }
      catch (error) { failure ??= error; }
    }
  }
  await Promise.all(Array.from({length:4},worker));
  if (failure) throw failure;
}

async function synchronize(options, dataRoot) {
  if (!object(options) || !text(options.projectRoot) || (options.dataRoot !== undefined && !text(options.dataRoot))) fail("Se requiere una ruta de proyecto valida.");
  const projectRoot = path.resolve(options.projectRoot);
  const recordFormatter = options.recordFormatter ?? "node";
  if (!["node", "python"].includes(recordFormatter)) fail("Formateador de notas no admitido.");
  await noLinks(projectRoot);
  await noLinks(dataRoot);
  if (!(await statOrMissing(projectRoot))?.isDirectory()) fail("La carpeta del proyecto no existe.");
  const prepared = await prepare(dataRoot, { ...options, projectRoot, recordFormatter }); // Validate and render everything before writing.
  const vaultPath = path.join(dataRoot, "obsidian");
  const managed = path.join(vaultPath, MANAGED);
  const legacy = path.join(vaultPath, LEGACY_MANAGED);
  await noLinks(managed);
  await noLinks(legacy);
  const managedStat = await statOrMissing(managed);
  const legacyStat = await statOrMissing(legacy);
  if (legacyStat && managedStat) fail("Coexisten las dos carpetas de proyección. Se conservaron ambas para revisión.");
  if ((legacyStat ?? managedStat)?.isDirectory() === false) fail("El destino administrado no es una carpeta.");
  const existing = legacyStat ? legacy : managed;
  const marker = await readBounded(path.join(existing, MARKER), 256, "marcador administrado");
  if (legacyStat && marker === null) fail("La carpeta anterior no tiene marcador de propiedad. Se conservó sin cambios.");
  let previous = {};
  if (marker !== null) {
    if (marker.toString("utf8") !== `${OWNER}\n`) fail("La carpeta administrada pertenece a otra fuente.");
    const manifest = await readJson(path.join(existing, MANIFEST), "manifiesto administrado", 2 * 1024 * 1024);
    if (manifest === null) fail("Falta el manifiesto administrado; se conservaron las notas.");
    previous = validateManifest(manifest);
  } else if (managedStat && (await fs.readdir(managed)).length > 0) {
    fail("El destino contiene notas sin marcador de propiedad; se conservaron sin cambios.");
  }
  const current = new Map();
  await forEachNote(new Set([...Object.keys(previous), ...prepared.files.keys()]), async relative => {
    const file = path.join(existing, ...relative.split("/"));
    const bytes = await readBounded(file, 16 * 1024 * 1024, "nota administrada");
    if (bytes !== null && previous[relative] === undefined) fail("Una nota manual ocupa una ruta administrada; se conservo sin cambios.");
    if (bytes !== null && hash(bytes) !== previous[relative]) fail("Hay una nota administrada editada manualmente; moverla fuera de la proyección antes de reintentar.");
    current.set(relative, bytes === null ? null : hash(bytes));
  });
  const next = Object.fromEntries([...prepared.files].map(([relative, content]) => [relative, hash(content)]));
  let changed = Boolean(legacyStat) || marker === null || JSON.stringify(previous) !== JSON.stringify(next);
  if (legacyStat) await fs.rename(legacy, managed);
  await fs.mkdir(managed, { recursive: true });
  await forEachNote(prepared.files, async ([relative,content]) => {
    if (current.get(relative) !== next[relative]) {
      await atomicWrite(path.join(managed, ...relative.split("/")), content);
      changed = true;
    }
  });
  for (const relative of Object.keys(previous)) {
    if (!prepared.files.has(relative) && current.get(relative) !== null) {
      await noLinks(path.join(managed, ...relative.split("/")));
      await fs.unlink(path.join(managed, ...relative.split("/")));
      changed = true;
    }
  }
  if (changed) {
    await atomicWrite(path.join(managed, MANIFEST), `${JSON.stringify({ schemaVersion: 1, owner: OWNER, files: next }, null, 2)}\n`);
    if (marker === null) await atomicWrite(path.join(managed, MARKER), `${OWNER}\n`);
  }
  await seedVault(vaultPath);
  const { files: _files, ...counts } = prepared;
  return { vaultPath, ...counts, changed, recordFormatter };
}

/** Export validated sources without modifying the application's JSON stores. */
export async function syncObsidianVault(options) {
  const key = dataRootFor(options);
  const earlier = inFlight.get(key) ?? Promise.resolve();
  const pending = earlier.catch(() => {}).then(() => synchronize(options, key)).catch((error) => {
    if (error instanceof SyncError) throw error;
    throw new SyncError("No se pudo actualizar la boveda de Obsidian; se conservaron las fuentes originales.");
  });
  inFlight.set(key, pending);
  try { return await pending; }
  finally { if (inFlight.get(key) === pending) inFlight.delete(key); }
}

/** Background development helper; no overlapping polls and no process keepalive. */
export function startObsidianSync(options) {
  if (options?.recordFormatter === "python") fail("El modo Python es puntual; no admite vigilancia automatica.");
  let closed = false;
  let pending;
  let lastError;
  let lastStamp;
  let lastFull = 0;
  async function sourceStamp() {
    const root = path.join(dataRootFor(options), "memory");
    await noLinks(root);
    const fields = [];
    for (const name of ["records.json","automatic-v1.json","owner-profile.json","self-study-v1.json","obsidian-links-v1.json","association-preferences-v1.json","associations-v1","notes"]) {
      const stat = await statOrMissing(path.join(root,name));
      fields.push(stat && [stat.size,stat.mtimeMs,stat.ctimeMs,stat.ino]);
    }
    return JSON.stringify(fields);
  }
  const tick = () => {
    if (closed || pending) return;
    pending = (async () => {
      try {
        const stamp = await sourceStamp();
        if (!lastError && stamp === lastStamp && Date.now()-lastFull < 60_000) return;
        await syncObsidianVault(options);
        lastFull = Date.now();
        lastStamp = stamp;
        lastError = undefined;
      }
      catch (error) {
        if (lastError !== error.message) console.error(`[Obsidian] ${error.message}`);
        lastError = error.message;
      } finally { pending = undefined; }
    })();
  };
  void tick();
  const timer = setInterval(() => { void tick(); }, 2000);
  timer.unref();
  return { async close() { closed = true; clearInterval(timer); await pending; } };
}

async function cli() {
  const options = { projectRoot: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..") };
  let watch = false;
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === "--watch") watch = true;
    else if (argument === "--formatter") {
      const value = args[++index];
      if (!["node", "python"].includes(value)) fail("Formateador de notas no admitido.");
      options.recordFormatter = value;
    }
    else if (argument === "--project-root" || argument === "--data-root") {
      const value = args[++index];
      if (!value || value.startsWith("--")) fail("Falta una ruta en las opciones de sincronizacion.");
      options[argument === "--project-root" ? "projectRoot" : "dataRoot"] = value;
    } else fail("Opcion de sincronizacion no admitida.");
  }
  if (watch && options.recordFormatter === "python") fail("El modo Python es puntual; no admite vigilancia automatica.");
  const result = await syncObsidianVault(options);
  const { vaultPath: _vaultPath, ...counts } = result;
  console.log(JSON.stringify(counts));
  if (watch) {
    const watcher = startObsidianSync(options);
    const keepalive = setInterval(() => {}, 60_000);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await watcher.close(); clearInterval(keepalive); });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli().catch((error) => { console.error(`[Obsidian] ${error instanceof SyncError ? error.message : "No se pudo sincronizar la boveda."}`); process.exitCode = 1; });
}
