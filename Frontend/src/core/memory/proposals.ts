import searchTerms from "./association-terms.json" with { type: "json" };

export type Episode = { id: string; intention: string; kind: string; memoryType: string; memoryStatus: string;
  accessibilityStatus?: string; suppressionStatus?: string; archiveStatus?: string; deletionStatus?: string };
export const eligible = (r: Episode) => r.kind === "Conversación" && r.memoryType === "episodic"
  && r.memoryStatus === "confirmed" && r.accessibilityStatus !== "dormant"
  && !r.suppressionStatus && !r.archiveStatus && !r.deletionStatus && Boolean(r.intention?.trim());
export const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort());
const skip = new Set("sobre entre desde hasta cuando donde porque tiene tienen puede puedo quiero para como esta este estos estas pero tambien caso hacer otros otra otro mismo misma nuevo nueva cada todos todas despues antes informacion registro datos pregunta respuesta experiencia aprender explicar".split(" "));

// Contextual clues only. Keep broader terms out of confirmed graph search.
const groups = [...searchTerms,
  ["batería","bateria","carga eléctrica"], ["respaldo","copia de seguridad"],
  ["archivo","archivos","fichero","ficheros","documento","documentos"],
  ["correo","email"], ["contraseña","clave"], ["sonido","audio"],
  ["pantalla","monitor"], ["fallo","error"], ["impresora","imprimir"],
  ["teléfono","telefono","celular","móvil","movil"], ["wifi","inalámbrica","inalambrica"],
  ["foto","fotos","imagen","imágenes"], ["agenda","calendario"],
  ["cita","citas","reunión","reuniones"], ["guardar","almacenar"],
  ["carpeta","directorio"], ["revisión","inspección"], ["reparar","arreglar"],
  ["bicicleta","bici"], ["actualizar","actualización"], ["navegador","browser"],
  ["auriculares","audífonos"], ["conectar","enlazar"],
];
const concepts = new Map<string,string>();
for (const [first,...aliases] of groups) {
  const canonical = concepts.get(first) ?? first;
  for (const term of [first,...aliases]) concepts.set(term,canonical);
}
type Hit = { record: Episode; term: string; capitalized: boolean; internal: boolean };
type Pair = { a: Episode; b: Episode; terms: string[]; keys: string[]; score: number; named: boolean };

function clues(record: Episode) {
  const unique = new Map<string,Hit>();
  const words = record.intention.slice(0,400).normalize("NFC")
    .match(/copia de seguridad\b|carga eléctrica\b|[\p{L}\p{N}]+/giu) ?? [];
  for (const [index,raw] of words.entries()) {
    if (unique.size >= 32) break;
    const term = raw.toLowerCase();
    if (term.length < 4 || term.length > 40 || skip.has(term) || !/\p{L}/u.test(term)) continue;
    const key = concepts.get(term) ?? term;
    if (!unique.has(key)) unique.set(key,{record,term,capitalized:/^\p{Lu}/u.test(raw),internal:index>0});
  }
  return unique;
}

// Bound both the posting lists and vocabulary per episode. Never generate a graph edge.
export function discover(records: Episode[], excluded: Set<string>) {
  const postings = new Map<string, Hit[]>();
  const limit = Math.min(10, Math.max(2, Math.floor(records.length / 100)));
  for (const r of records.filter(eligible)) {
    for (const [key,hit] of clues(r)) {
      const list = postings.get(key) ?? [];
      if (list.length <= limit) list.push(hit);
      postings.set(key, list);
    }
  }
  const pairs = new Map<string,Pair>();
  for (const [concept, list] of postings) {
    if (list.length > limit) continue;
    for (const [i,x] of list.entries()) for (const y of list.slice(i + 1)) {
      const a=x.record, b=y.record;
      const key = pairKey(a.id, b.id);
      if (a.id === b.id || excluded.has(key) || a.intention === b.intention) continue;
      const pair: Pair = pairs.get(key) ?? { a,b,terms:[],keys:[],score:0,named:false };
      pair.keys.push(concept);
      pair.terms.push(x.term===y.term ? x.term : x.term+" / "+y.term);
      pair.named ||= !concepts.has(concept) && x.capitalized && y.capitalized && (x.internal || y.internal);
      pair.score += 1 / list.length;
      pairs.set(key, pair);
    }
  }
  return [...pairs.values()].filter(p => p.named || p.terms.length >= 2)
    .sort((a,b) => b.score - a.score).slice(0, 6);
}

// Two candidate links support a question, never a new claim about their endpoints.
export function missingBridge(pairs: ReturnType<typeof discover>, excluded: Set<string>) {
  for (const [i,left] of pairs.entries()) for (const right of pairs.slice(i+1)) {
    const via = [left.a,left.b].find(r => r.id === right.a.id || r.id === right.b.id);
    if (!via || left.keys.some(t => right.keys.includes(t))) continue;
    const a = via.id === left.a.id ? left.b : left.a;
    const b = via.id === right.a.id ? right.b : right.a;
    if (excluded.has(pairKey(a.id,b.id)) || pairs.some(p => pairKey(p.a.id,p.b.id) === pairKey(a.id,b.id))) continue;
    return { a, via, b, question: "¿Qué evidencia conecta «" + left.terms[0] + "» con «" + right.terms[0] + "» fuera de la ficha común?" };
  }
  return null;
}

export function parseProposal(line: string) {
  const link = String.raw`\[\[Memoria sincronizada/Recuerdos registrados/([a-f0-9]{64})(?:\|[^\[\]\r\n]{1,160})?\]\]`;
  const match = new RegExp("^" + link + " *(?:→|->) *" + link + "$").exec(line.trim());
  return match && match[1] !== match[2] ? match.slice(1) : null;
}
