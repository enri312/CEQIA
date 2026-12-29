import aliasForms from "./alias-forms.json" with { type: "json" };
import searchTerms from "./association-terms.json" with { type: "json" };

const aliasFormsRx = [aliasForms.label,aliasForms.explicit,aliasForms.relation,aliasForms.relative]
  .map(pattern=>({
    rx:new RegExp(pattern.replace("@role@",aliasForms.role),"iu"),
    nameIndex:pattern===aliasForms.relative ? 2 : 1,
  }));
const personName = new RegExp(aliasForms.name,"u");

// Context cues describe mentions, not verified identities or ownership.
const objectWords = /\b(?:notebook|portátil|portatil|laptop|celular|teléfono|móvil|computadora|ordenador|equipo|impresora|bicicleta|teclado|monitor|ventilador|cámara|pantalla|auriculares|router|tablet|dispositivo|auto|coche|libro|mochila|reloj|disco|batería|archivo|archivos|ficheros)\b/iu;
const names = /\b(?:de|a|con|en|hacia|desde|visitar|persona|señor|señora|doctor|doctora|objeto)\s+(\p{L}+(?:[-']\p{L}+)*)/giu;
export function entities(text:string) {
  const phrase = text.slice(0,400).normalize("NFC");
  const object = objectWords.test(phrase) || /\bobjeto\b/i.test(phrase);
  const objectNames = new Set<string>();
  for (const m of phrase.matchAll(/(\p{L}+)\s+(\p{Lu}[\p{L}\d-]+)/gu)) {
    if (objectWords.test(m[1]) || m[1].toLowerCase()==="objeto") objectNames.add(m[2].toLowerCase());
  }
  const people = new Set<string>(), places = new Set<string>(), owners = new Set<string>();
  const fullNames=new Map<string,string>();
  for (const {rx,nameIndex} of aliasFormsRx) {
    const declared=rx.exec(phrase.trim())?.[nameIndex];
    if(declared && personName.test(declared)) {
      const first=declared.split(" ")[0].toLowerCase();
      people.add(first);
      fullNames.set(first,declared.toLowerCase());
    }
  }
  for (const match of phrase.matchAll(names)) {
    if (!/^\p{Lu}/u.test(match[1])) continue;
    const name = match[1].toLowerCase();
    const suffix=phrase.slice(match.index!+match[0].length).match(/^(?:\s+(?:(?:de(?: la| los| las)?|del)\s+)?\p{Lu}[\p{L}'-]+){1,2}/u)?.[0];
    if(suffix) fullNames.set(name,name+suffix.toLowerCase().replace(/\s+/g," "));
    const cue = phrase.slice(0,match.index! + match[0].length - match[1].length).toLowerCase().trimEnd();
    if (/(?:^|\s)(?:en|desde|hacia|visitar|viajar a|viaje a|llegar a|ciudad de|país de|provincia de|municipio de|barrio de|capital de|ubicado en|vivo en)$/.test(cue)) places.add(name);
    else if (/(?:^|\s)(?:llamar a|llamé a|hablar con|hablé con|contactar a|escribir a|saludar a|persona|señor|señora|doctor|doctora|dueño de|dueña de)$/.test(cue)) people.add(name);
    else if (object && /(?:^|\s)de$/.test(cue) && !places.size && !people.size && !objectWords.test(match[1])) {
      people.add(name);
      owners.add(name);
    }
  }
  const labels = [people.size && "persona",places.size && "lugar",object && "objeto"].filter(Boolean) as string[];
  return {people,places,owners,object,objectNames,labels,fullNames};
}
type Mentions = ReturnType<typeof entities>;
const overlaps = (a:Set<string>,b:Set<string>) => [...a].some(name=>b.has(name));
export function incompatible(a:Mentions,b:Mentions) {
  for (const [first,full] of a.fullNames) {
    if (b.fullNames.has(first) && b.fullNames.get(first)!==full
        && ((a.people.has(first) && b.people.has(first)) || (a.places.has(first) && b.places.has(first)))) return true;
  }
  return overlaps(a.objectNames,b.places) || overlaps(a.objectNames,b.people)
    || overlaps(b.objectNames,a.places) || overlaps(b.objectNames,a.people)
    || overlaps(a.people,b.places) || overlaps(a.places,b.people)
    || (a.owners.size>0 && b.owners.size>0 && !overlaps(a.owners,b.owners));
}

export function entitySummary(texts: Iterable<string>, rejected:number, hints?:Map<string,string>) {
  let people=0,places=0,objects=0;
  for (const text of texts) {
    const info=entities(text);
    const hint=hints?.get(text);
    if(info.people.size || hint==="persona") people++;
    if(info.places.size || hint==="lugar") places++;
    if(info.object || hint==="objeto") objects++;
  }
  return "Fichas con indicios de persona " + people + " · lugar " + places + " · objeto " + objects + " · Pares rechazados " + rejected;
}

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
export function discover(records: Episode[], excluded: Set<string>, allow: (a:Episode,b:Episode)=>boolean = ()=>true) {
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
  return [...pairs.values()].filter(p => (p.named || p.terms.length >= 2)
      && !incompatible(entities(p.a.intention),entities(p.b.intention)) && allow(p.a,p.b))
    .sort((a,b) => b.score - a.score).slice(0, 6);
}

// Two candidate links support a question, never a new claim about their endpoints.
export function missingBridge(pairs: ReturnType<typeof discover>, excluded: Set<string>) {
  for (const [i,left] of pairs.entries()) for (const right of pairs.slice(i+1)) {
    const via = [left.a,left.b].find(r => r.id === right.a.id || r.id === right.b.id);
    if (!via || left.keys.some(t => right.keys.includes(t))) continue;
    const a = via.id === left.a.id ? left.b : left.a;
    const b = via.id === right.a.id ? right.b : right.a;
    if (incompatible(entities(a.intention),entities(b.intention)) || excluded.has(pairKey(a.id,b.id)) || pairs.some(p => pairKey(p.a.id,p.b.id) === pairKey(a.id,b.id))) continue;
    return { a, via, b, question: "¿Qué evidencia conecta «" + left.terms[0] + "» con «" + right.terms[0] + "» fuera de la ficha común?" };
  }
  return null;
}

export function parseProposal(line: string) {
  const link = String.raw`\[\[Memoria sincronizada/Recuerdos registrados/([a-f0-9]{64})(?:\|[^\[\]\r\n]{1,160})?\]\]`;
  const match = new RegExp("^" + link + " *(?:→|->) *" + link + "$").exec(line.trim());
  return match && match[1] !== match[2] ? match.slice(1) : null;
}

export const reasonLabels = { people:"Personas distintas", places:"Lugares distintos", objects:"Objetos distintos" };
type Reason = keyof typeof reasonLabels;
type Rule = { pair:[string,string]; reason:Reason; quotes:[string,string] };
export type Preferences = { revision:number; rejected:[string,string][]; reasons?:Rule[] };
type Mention = { name:string; type:Reason|null };

// Only one specific identity per episode. Never learn a ban on a first name or a common noun.
function mention(text:string):Mention|null {
  const phrase=text.slice(0,400).normalize("NFC");
  const marker=/\b(?:visitar|contacto|persona|lugar|objeto|equipo|proyecto|mensaje|entrega|nota|tarea|informe|reunión|ciudad|reserva)\s+/giu;
  const matches=phrase.replace(marker," ").match(/\p{Lu}[\p{Ll}'-]+(?:\s+(?:(?:de(?: la| los| las)?|del)\s+)?\p{Lu}[\p{Ll}'-]+){1,2}/gu);
  if(matches?.length!==1) return null;
  const name=matches[0].toLowerCase().replace(/\s+/g," ");
  const first=name.split(" ")[0];
  const info=entities(phrase);
  const types:Reason[]=[];
  if(info.people.has(first)||/\bcontacto\s/iu.test(phrase)) types.push("people");
  if(info.places.has(first)||/\blugar\s/iu.test(phrase)) types.push("places");
  if(info.objectNames.has(first)||/\bobjeto\s/iu.test(phrase)) types.push("objects");
  return types.length>1 ? null : {name,type:types[0]??null};
}

async function quoteDigest(r:Episode) {
  const quote=r.intention.slice(0,400).trim();
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(quote));
  return "sha256:"+Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
}

export async function contextualPlan(input:Episode[], history:Set<string>, prefs:Preferences) {
  const records=input.filter(eligible);
  const byId=new Map(records.map(r=>[r.id,r]));
  const mentions=new Map<string,Mention>();
  const types=new Map<string,Set<Reason>>();
  for (const r of records) {
    const m=mention(r.intention);
    if (!m) continue;
    mentions.set(r.id,m);
    if (!m.type) continue;
    const set=types.get(m.name)??new Set<Reason>();
    set.add(m.type);
    types.set(m.name,set);
  }
  const excluded=new Set(history);
  const rejected=new Set(prefs.rejected.map(([a,b])=>pairKey(a,b)));
  for(const key of rejected) excluded.add(key);
  const hints=new Map<string,string>();
  const categories={people:"persona",places:"lugar",objects:"objeto"};
  for(const [id,m] of mentions) {
    const known=types.get(m.name);
    if(known?.size===1) hints.set(byId.get(id)!.intention,categories[[...known][0]]);
  }
  const active=new Map<string,Reason>();
  const rules=new Map<string,string>();
  const hashes=new Map<string,Promise<string>>();
  for (const rule of prefs.reasons??[]) {
    const [x,y]=rule.pair;
    const key=pairKey(x,y);
    const a=mentions.get(x),b=mentions.get(y);
    if (!rejected.has(key)||!a||!b||a.name===b.name||!Object.hasOwn(reasonLabels,rule.reason)) continue;
    const identities=[a,b];
    if (identities.some(m=> (m.type && m.type!==rule.reason) ||
        [...types.get(m.name)??[]].some(t=>t!==rule.reason))) continue;
    const digests=await Promise.all(rule.pair.map(id=>{
      if(!hashes.has(id)) hashes.set(id,quoteDigest(byId.get(id)!));
      return hashes.get(id)!;
    }));
    if(digests.some((hash,i)=>hash!==rule.quotes[i])) continue;
    active.set(key,rule.reason);
    rules.set(pairKey(a.name,b.name),key);
  }
  const prevented=new Map<string,string>();
  function allow(a:Episode,b:Episode) {
    const x=mentions.get(a.id), y=mentions.get(b.id);
    if(!x||!y) return true;
    const source=rules.get(pairKey(x.name,y.name));
    if(source) {
      const key=pairKey(a.id,b.id);
      prevented.set(key,source);
      excluded.add(key);
      return false;
    }
    return true;
  }
  const suggestions=discover(records,excluded,allow);
  const links:Pair[]=[];
  const groups=new Map<string,Episode[]>();
  for(const [id,m] of mentions) {
    if(types.get(m.name)?.size!==1) continue;
    const group=groups.get(m.name)??[];
    if(group.length<11) group.push(byId.get(id)!);
    groups.set(m.name,group);
  }
  // A typed conversation can contextualize a matching mention, never confirm it.
  for (const [name,group] of groups) {
    if(group.length>10) continue;
    for(const [i,a] of group.entries()) for(const b of group.slice(i+1)) {
      const m=mentions.get(a.id)!, n=mentions.get(b.id)!;
      if(links.length>=6 || (!m.type&&!n.type) || a.intention===b.intention ||
         excluded.has(pairKey(a.id,b.id)) || incompatible(entities(a.intention),entities(b.intention))) continue;
      const kind=m.type??n.type;
      const label=kind==="people"?"persona":kind==="places"?"lugar":"objeto";
      links.push({a,b,terms:["Posible "+label+" en común · "+name],keys:[name],score:0,named:true});
    }
  }
  const pairs=new Set(links.map(p=>pairKey(p.a.id,p.b.id)));
  const ranked=[...links,...suggestions.filter(p=>!pairs.has(pairKey(p.a.id,p.b.id)))].slice(0,6);
  const gap=missingBridge(ranked,excluded);
  return {suggestions:ranked,links,active,prevented,excluded,hints,
    gap:gap && allow(gap.a,gap.b) ? gap : null};
}
