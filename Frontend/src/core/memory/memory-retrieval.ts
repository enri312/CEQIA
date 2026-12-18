import { promptReferencePrefix, rankHistoricalMemoryIndexes } from "../conversation/cloud-payload";

export type RetrievableMemory = {
  id?: string;
  kind?: string;
  studyLearning?: boolean;
  automaticLearning?: boolean;
  ownerReviewed?: boolean;
  studyDomain?: string;
  studyState?: "available" | "review" | "withdrawn" | null;
  studyPasses?: number;
  intention: string;
  summary?: string;
  nextStep?: string;
  finishedAt?: string;
  memoryStatus?: "confirmed" | "conflict" | "archived";
  accessibilityStatus?: "accessible" | "dormant";
  suppressionStatus?: "suppressed";
  archiveStatus?: "archived";
  deletionStatus?: "scheduled";
};

export type MemoryMatch<T extends RetrievableMemory = RetrievableMemory> = {
  memory: T;
  score: number;
  matchedTerms: string[];
  reason: string;
  studyHint?: true;
  historicalEvidence?: true;
  sharedReference?: string;
};

export type RetrievalHistoryMessage = { role: "user" | "assistant"; text: string };

export function buildRetrievalQuery(currentMessage: string, recentHistory: RetrievalHistoryMessage[], priorUserMessages = 2) {
  const current = currentMessage.trim();
  if (!current) return "";
  const prior = recentHistory
    .filter((message) => message.role === "user" && message.text.trim())
    .slice(-Math.max(0, priorUserMessages))
    .map((message) => message.text.trim());
  return [...prior, current].filter(Boolean).join("\n");
}

const stopwords = new Set([
  "a", "al", "algo", "como", "con", "cual", "cuando", "de", "del", "donde", "el", "ella", "en", "es", "esa", "ese", "esto", "fue", "ha", "hay", "la", "las", "lo", "los", "me", "mi", "mis", "para", "pero", "por", "que", "se", "sin", "sobre", "su", "sus", "te", "tu", "un", "una", "y", "ya",
]);

type MemoryFact = "price" | "recipient" | "unit" | "date";

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

const requestedFacts: ReadonlyArray<readonly [MemoryFact, RegExp]> = [
  ["price", /^(?:cuanto\s+(?:costo|costaba|cuesta|pagaron|pagamos|pague)|(?:cual|cuanto)\s+(?:es|fue|era)\s+el\s+(?:precio|costo|importe))\b/u],
  ["recipient", /^(?:a quien\s+(?:(?:se|le)\s+)*entreg\w*|quien\s+(?:recibio|recibira|recibe)|cual\s+(?:es|fue|era)\s+el\s+destinatario)\b/u],
  ["unit", /^(?:(?:en|con)\s+que\s+unidad(?:es)?\b|cual\s+(?:es|fue|era)\s+la\s+unidad\s+de\s+medida\b)/u],
  ["date", /^(?:(?:en\s+)?que\s+(?:dia|fecha)\b|cual\s+(?:es|fue|era)\s+la\s+fecha(?:\s+de)?\b)/u],
];

const priceMarker = /\b(?:precio|costo|importe|total|costaba|cuesta|pagaron|pagamos|pague)\b\s*(?:final\s*)?(?:es\s+|fue\s+|era\s+|de\s+|:\s*)?(?:\p{Sc}\s*)?\d[\d., ]*(?:\s*(?:\p{Sc}|gs\b|pyg\b|usd\b|eur\b|pesos?\b|guaranies\b|dolares?\b|euros?\b))?/iu;
const recipientMarker = /(?:\bdestinatari[oa]\s*(?:es\s+|fue\s+|:\s*)|\bentreg\w*\s+(?:a|para)\s+)([^.,;!?\n]+)/giu;
const unitMarker = /\b(?:unidad(?:es)?\s+(?:de\s+medida\s*)?(?:es\s+|son\s+|:\s*)|(?:mide|registra|expresa|reporta)\s+(?:las\s+mediciones\s+|mediciones\s+|los\s+datos\s+)?en\s+)(?:grados?(?:\s+celsius)?|°\s*[cf]|voltios?|amperios?|ohmios?|pascales?|bares?|metros?|centimetros?|milimetros?|kilogramos?|gramos?|litros?|mililitros?|hercios?|hertz|por ciento|%|(?:mv|v|ma|a|pa|kpa|m|cm|mm|kg|g|l|ml|hz)\b)(?=$|[\s.,;!?])/iu;
const datedDay = /\b(?:[1-9]|[12]\d|3[01]|0[1-9])\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/iu;
const dateWeekday = /\b(?:(?:el|los|cada|este|proximo|pasado)\s+)(?:(?:proximo|pasado)\s+)?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/iu;
const dateIso = /\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/u;

const hasPrice = (text: string) => priceMarker.test(text);
const hasUnit = (text: string) => unitMarker.test(text);
const hasDate = (text: string) => datedDay.test(text) || dateWeekday.test(text) || dateIso.test(text);

function hasRecipient(text: string) {
  for (const [, destination] of text.matchAll(recipientMarker)) {
    if (/^(?:\p{Lu}[\p{L}-]+|(?:el\s+|la\s+)?(?:equipo|area|secretaria|departamento|empresa)\s+\p{L})/u.test(destination.trim())) {
      return true;
    }
  }
  return false;
}

const evidenceChecks = { price: hasPrice, recipient: hasRecipient, unit: hasUnit, date: hasDate };

function requestedMemoryFact(message: string): MemoryFact | undefined {
  const question = fold(message).toLowerCase().trim().replace(/^¿\s*/u, "");
  if (/\?\s*\S|\b(?:y|ademas)\s+(?:(?:a|en|con)\s+)?(?:que|quien|cual|cuando|donde|cuanto)\b|\b(?:dia|fecha)\s+y\s+hora\b/u.test(question)) {
    return undefined;
  }
  const fact = requestedFacts.find(([, pattern]) => pattern.test(question))?.[0];
  // A backup's storage drive is not a unit of measurement.
  if (fact === "unit" && backupDocument.test(normalize(message))
    && !/\b(?:medida|mide|miden|mediciones|voltios|metros)\b/u.test(question)) return undefined;
  return fact;
}

function memoryHasRequestedFact(fact: MemoryFact, title: string, summary: string): boolean {
  const check = evidenceChecks[fact];
  return check(fold(title)) || check(fold(summary));
}

const purchaseDocument = /\b(?:facturas?|(?:comprobantes?|justificantes?) de (?:la )?(?:compra|adquisicion))\b/u;
const backupDocument = /\b(?:respaldos?|resguardos?|backups?|copias? de seguridad)\b/u;

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

function stem(token: string) {
  if (token.length < 5) return token;
  return token
    .replace(/(amientos|imientos|aciones|adores|adoras)$/u, "")
    .replace(/(mente|acion|idades|idad|ando|iendo)$/u, "")
    .replace(/(es|os|as|s)$/u, "");
}

function tokens(value: string) {
  return [...new Set(normalize(value).split(/\s+/).filter((token) => token.length > 1 && !stopwords.has(token)).map(stem))];
}

function readableTokens(value: string) {
  return [...new Set(normalize(value).split(/\s+/).filter((token) => token.length > 1 && !stopwords.has(token)))];
}

// Local Spanish vocabulary. Keep groups narrow: a single synonym is not enough
// to retrieve a memory. This is lexical expansion, not an embedding model.
const relatedVocabulary = [
  ["portátil", "portátiles", "notebook", "laptop", "computadora portátil"],
  ["respaldo", "respaldar", "respaldé", "backup", "copia de seguridad", "copias de seguridad"],
  ["neumático", "neumáticos", "rueda", "ruedas", "cubierta", "cubiertas"],
  ["utilitario", "camioneta", "furgoneta", "pickup"],
  ["presión de neumáticos", "presión de ruedas", "aire de las ruedas", "inflado de cubiertas"],
  ["auricular", "auriculares", "audífono", "audífonos", "headset"],
  ["inalámbrico", "inalámbrica", "sin cable", "sin cables"],
  ["asignatura", "materia", "cátedra"],
  ["examen", "exámenes", "evaluación", "evaluaciones", "prueba escrita"],
  ["calendario", "cronograma", "agenda"],
  ["vencimiento", "fecha límite", "plazo", "cierre de entrega"],
  ["aplazar", "aplazó", "posponer", "pospuso", "postergar", "postergó", "reprogramar", "reprogramó"],
  ["proyector", "video proyector", "cañón de proyección"],
  ["almacenamiento", "espacio en disco", "capacidad del disco"],
  ["contraseña", "clave de acceso", "password"],
  ["falla", "fallo", "avería", "desperfecto"],
  ["arreglar", "arregló", "reparar", "reparó", "reparé"],
  ["equipo de trabajo", "grupo de trabajo"],
  ["aviso", "comunicado", "notificación"],
  ["verificar", "verificó", "verifico", "comprobar", "comprobó", "compruebo", "corroborar"],
  ["reenviar", "reenvío", "compartir", "difundir"],
  ["alquiler", "arrendamiento", "renta"],
  ["suspender", "suspendió", "cancelar", "canceló", "cancelación"],
  ["perímetro", "contorno", "borde"],
  ["promedio", "media aritmética"],
  ["regular mis reacciones", "manejar lo que siento", "regular mis emociones", "autorregulación emocional"],
];

const vocabularyIndex = new Map(relatedVocabulary.flatMap((group, index) =>
  group.map(variant => [tokens(variant).join(" "), index] as const)));


function relatedConcepts(value: string) {
  const terms = normalize(value).split(/\s+/).filter(Boolean);
  const concepts = new Set<number>();
  // Full normalized token sequences only. No substring matching.
  for (let start = 0; start < terms.length; start++) {
    for (let size = 1; size <= 5 && start + size <= terms.length; size++) {
      const span = terms.slice(start, start + size);
      if (stopwords.has(span[0]) || stopwords.has(span[span.length - 1])) continue;
      const phrase = [...new Set(span.filter(term => term.length > 1 && !stopwords.has(term)).map(stem))].join(" ");
      const concept = vocabularyIndex.get(phrase);
      if (concept !== undefined) concepts.add(concept);
    }
  }
  return concepts;
}

// Vocabulary for retrieval only. Each rule points to an existing curriculum lesson.
const studyHints = [
  { id: "study:geometry-1", reason: "cerrar un terreno de dos dimensiones", clues: [
    /\b(?:cerca(?! de\b)|cercar|valla|vallar|alambre|alambrado|contorno|bordear)\b/u,
    /\b(?:rectangul\w*|terreno|patio|parcela|jardin|huerta)\b/u,
    /\b(?:metros por|metros de largo|largo|ancho|costados|lados)\b/u,
  ], excluded: /\b(?:circular|redond[oa]|circunferencia|hexagon\w*|triangul\w*)\b/u },
  { id: "study:algebra-1", reason: "hallar la cantidad de cada grupo con un sobrante aparte", clues: [
    /\b(?:cajas|bolsas|paquetes|sobres|recipientes)\b/u,
    /\b(?:iguales|identic[ao]s|misma cantidad|mismo contenido)\b/u,
    /\b(?:suelt[ao]s?|aparte|sobran|fuera)\b/u,
    /\b(?:cuant[oa]s?|cantidad|numero)\b/u,
    /\bcada (?:caja|bolsa|paquete|sobre|recipiente|un[ao])\b/u,
  ] },
  { id: "study:statistics-1", reason: "repartir por igual varias cantidades observadas", clues: [
    /\b(?:repart\w*|(?:re)?distribu\w*|igualar|uniformar)\b/u,
    /\b(?:por igual|a partes iguales|igualar|uniformar|la misma cantidad)\b/u,
    /\b(?:\d+ \d+(?: \d+)* y \d+|(?:varias|distintas|diferentes) (?:tandas|mediciones|observaciones)|(?:varios|distintos|diferentes) lotes)\b/u,
  ] },
  { id: "study:humility-1", reason: "pedir ayuda y reconocer un límite personal", clues: [
    /\b(?:pedir|pido|pedirle|acept\w*) ayuda\b/u,
    /\b(?:sin desvalorizar|sin negar mis capacidades|(?:reconoc\w*|admit\w*) (?:mis? |los propios )?limites?)\b/u,
  ] },
  { id: "study:critical-thinking-1", reason: "verificar un aviso antes de compartirlo", clues: [
    /\b(?:mensaje|aviso|cadena|rumor|noticia|captura sin fecha|suspension de clases|cancel\w* clases)\b/u,
    /\b(?:compr(?:ob|ueb)\w*|verific\w*|confirm\w*|fuente oficial)\b/u,
    /\b(?:compart\w*|reenv\w*|difund\w*)\b/u,
  ] },
  { id: "study:ethics-1", reason: "justificar un criterio justo para asignar un recurso compartido", clues: [
    /\b(?:criterio (?:justo|concreto)|regla justa|decision justa|quien (?:tiene|deberia tener) prioridad)\b/u,
    /\b(?:justific\w*|decid\w*)\b/u,
    /\b(?:dos (?:grupos|equipos)|mism[ao] (?:aula|hora|sala|espacio)|unic[ao] (?:aula|sala|espacio)|recurso compartido)\b/u,
  ] },
];

export function memoryCanEnterContext(memory: RetrievableMemory) {
  return (memory.memoryStatus === undefined || memory.memoryStatus === "confirmed")
    && memory.accessibilityStatus !== "dormant" && memory.suppressionStatus !== "suppressed"
    && memory.archiveStatus !== "archived" && memory.deletionStatus !== "scheduled"
    && (!memory.studyLearning || (memory.studyState === undefined && memory.studyPasses === undefined)
      || (memory.studyState === "available" && Number.isSafeInteger(memory.studyPasses) && (memory.studyPasses ?? 0) > 0));
}

// En una conversación, el resumen es una respuesta previa del asistente.
function searchableFields(memory: RetrievableMemory) {
  return memory.kind === "Conversación"
    ? { title: memory.intention, summary: "", nextStep: "" }
    : { title: memory.intention, summary: memory.summary ?? "", nextStep: memory.nextStep ?? "" };
}

function namedMemorySubject(message: string): string | undefined {
  // A topic label followed by a proper name is stronger evidence than a shared word such as "sala".
  const mentions = [...message.normalize("NFC").matchAll(
    /\b(?:proyecto|reuni[oó]n|taller|equipo|informe|sensor|notebook|etiqueta|baliza|casillero)\s+([\p{L}][\p{L}\p{N}-]*)/giu,
  )].map(([, name]) => name).filter(name => /^\p{Lu}/u.test(name));
  const subjects = new Set(mentions.map(name => fold(name).toLowerCase()));
  return subjects.size === 1 ? subjects.values().next().value : undefined;
}

export function selectRetrievableMemories<T extends RetrievableMemory>(currentMessage: string, memories: T[]) {
  const current = normalize(currentMessage);
  const hints = studyHints.filter(rule => !rule.excluded?.test(current) && rule.clues.every(clue => clue.test(current)));
  const hint = hints.length === 1 ? hints[0] : undefined;
  const fact = requestedMemoryFact(currentMessage);
  const subject = namedMemorySubject(currentMessage);
  const available = memories.filter(memory => {
    if (!memoryCanEnterContext(memory)) return false;
    if (memory.studyLearning && memory.id === hint?.id) return true;
    if (!subject && !fact) return true;
    const { title, summary } = searchableFields(memory);
    if (subject && !fold(`${title} ${summary}`).toLowerCase().match(/[\p{L}\p{N}-]+/gu)?.includes(subject)) return false;
    return !fact || memoryHasRequestedFact(fact, title, summary);
  });
  const studyDomain = hint && available.find(memory => memory.studyLearning && memory.id === hint.id)?.studyDomain;
  const eligibleMemories = studyDomain ? available.filter(memory =>
    !memory.studyLearning || !memory.studyDomain || memory.studyDomain === studyDomain
  ) : available;
  return { eligibleMemories, hint };
}

// An explicit request may follow one shared, typed reference. This is a
// contextual match, never a new confirmed relation in the persistent graph.
function sharedReference<T extends RetrievableMemory>(message: string, memories: T[], ranked: MemoryMatch<T>[], limit: number) {
  if (limit < 2 || ranked.length !== 1 || !/\b(?:fichas|recuerdos) (?:relacionad[ao]s|vinculad[ao]s|asociad[ao]s)\b/u.test(normalize(message))) return;
  const anchor = ranked[0].memory;
  const subject = namedMemorySubject(message);
  const trusted = (m: T) => m.id && m.memoryStatus === "confirmed" && memoryCanEnterContext(m)
    && [m.intention, m.summary ?? ""].every(field => field === promptReferencePrefix(field))
    && !m.studyLearning && m.kind !== "Conversación" && (!m.automaticLearning || m.ownerReviewed);
  if (!subject || !trusted(anchor) || !tokens(anchor.intention).includes(stem(subject))) return;
  const refs = (m: T) => new Set([m.intention, m.summary ?? ""].flatMap(field =>
    [...field.matchAll(/(?:^|\s)(expediente|pedido|contrato|lote|caso)\s+([A-Z]{2,12}-\d{2,10})(?=$|[\s.,;:!?])/giu)]
      .map(([, type, code]) => type.toLowerCase() + " " + code.toUpperCase())));
  const keys = refs(anchor);
  if (keys.size !== 1) return;
  const [key] = keys;
  const candidates = memories.filter(m => m.id !== anchor.id && trusted(m) && refs(m).has(key));
  if (candidates.length !== 1) return;
  return { memory: candidates[0], sharedReference: key, score: ranked[0].score / 2, matchedTerms: [],
    reason: "Posible vínculo por " + key + " compartido. Relación sin confirmar." };
}

export function retrieveMemories<T extends RetrievableMemory>(query: string, memories: T[], limit = 3, currentMessage = query, includeTimeline = false, allowAssociation = false): MemoryMatch<T>[] {
  const queryTerms = readableTokens(query);
  const queryTokens = tokens(query);
  const currentText = normalize(currentMessage);
  const asksForPurchase = purchaseDocument.test(currentText);
  const asksForBackup = backupDocument.test(currentText);
  const documentFocus = asksForPurchase === asksForBackup ? null :
    asksForPurchase ? { requested: purchaseDocument, other: backupDocument } :
      { requested: backupDocument, other: purchaseDocument };
  const documentQueryTerms = documentFocus ? new Set(tokens(currentMessage)) : null;
  const queryConcepts = relatedConcepts(currentMessage);
  const currentTerms = new Set(tokens(currentMessage));
  if (!queryTokens.length || !memories.length || limit <= 0) return [];
  const { eligibleMemories, hint } = selectRetrievableMemories(currentMessage, memories);
  const documentTokens = eligibleMemories.map((memory) => {
    const fields = searchableFields(memory);
    const title = new Set(tokens(fields.title));
    const summary = new Set(tokens(fields.summary));
    const nextStep = new Set(tokens(fields.nextStep));
    return { title, summary, nextStep, all: new Set([...title, ...summary, ...nextStep]) };
  });
  const documentFrequency = new Map<string, number>();
  for (const token of queryTokens) {
    documentFrequency.set(token, documentTokens.filter((document) => document.all.has(token)).length);
  }

  const normalizedQuery = normalize(query);
  const ranked = eligibleMemories
    .map((memory, index): MemoryMatch<T> | null => {
      const studyHint = memory.studyLearning && hint?.id === memory.id ? hint : undefined;
      const { title, summary, nextStep } = searchableFields(memory);
      const terms = documentTokens[index];
      const matchedTerms: string[] = [];
      const matchedFields = new Set<string>();
      let score = 0;

      for (const token of queryTokens) {
        const frequency = documentFrequency.get(token) ?? 0;
        const inverseFrequency = Math.log((eligibleMemories.length + 1) / (frequency + 1)) + 1;
        let weight = 0;
        if (terms.title.has(token)) { weight += 2.4; matchedFields.add("tema"); }
        if (terms.summary.has(token)) { weight += 1.45; matchedFields.add("resumen"); }
        if (terms.nextStep.has(token)) { weight += .9; matchedFields.add("próximo paso"); }
        if (weight) {
          matchedTerms.push(queryTerms.find((term) => stem(term) === token) ?? token);
          score += weight * inverseFrequency;
        }
      }

      const fullText = normalize(`${title} ${summary} ${nextStep}`);
      const matchesDocument = documentFocus?.requested.test(fullText);
      if (!studyHint && !matchesDocument && documentFocus?.other.test(fullText)) {
        return null;
      }
      if (normalizedQuery.length > 4 && fullText.includes(normalizedQuery)) score += 3;
      if (matchesDocument && matchedTerms.some(term => documentQueryTerms?.has(stem(term)))) {
        score += 3;
      }
      let relatedMatches = 0;
      if (queryConcepts.size > 0) {
        const documentConcepts = new Set([title, summary, nextStep].flatMap(field => [...relatedConcepts(field)]));
        const sharedConcepts = [...queryConcepts].filter(concept => documentConcepts.has(concept));
        // Do not count the same concept again as an independent exact anchor.
        const exactConcepts = new Set(matchedTerms.flatMap(term => [...relatedConcepts(term)]));
        const exactAnchor = matchedTerms.some(term => stem(term).length >= 4
          && currentTerms.has(stem(term)) && relatedConcepts(term).size === 0);
        if (sharedConcepts.length >= 2 || (sharedConcepts.length === 1 && exactAnchor)) {
          relatedMatches = sharedConcepts.filter(concept => !exactConcepts.has(concept)).length;
          score += Math.min(relatedMatches, 3) * 1.3;
        }
      }
      if (!matchedTerms.length && !relatedMatches && !studyHint) return null;

      score = score > 0 ? score / Math.sqrt(queryTokens.length) + 0.04 / (index + 1) : 0;
      return {
        memory,
        score: Number(score.toFixed(3)),
        matchedTerms,
        ...(studyHint ? { studyHint: true } : {}),
        reason: studyHint ? `Autoestudio · ${studyHint.reason}.`
          : relatedMatches ? (matchedTerms.length
            ? `Coincidencia en ${[...matchedFields].join(" y ")} y vocabulario relacionado: ${matchedTerms.join(", ")}`
            : "Coincidencia por vocabulario relacionado en varios conceptos.")
          : `Coincidencia en ${[...matchedFields].join(" y ")}: ${matchedTerms.join(", ")}`,
      };
    })
    .filter((match): match is MemoryMatch<T> => Boolean(match))
    .sort((left, right) => Number(Boolean(right.studyHint)) - Number(Boolean(left.studyHint)) || right.score - left.score)
  const lead = ranked[0];
  const historical = rankHistoricalMemoryIndexes(currentMessage, ranked.map(match => match.memory));
  if (historical) return (includeTimeline ? historical : historical.slice(0, limit)).map(index => ({
    ...ranked[index], historicalEvidence: true, reason: "Ficha del asunto y dato consultados en el período indicado.",
  }));
  // When an exact topic is strongly established, do not send weak, trailing
  // matches that may answer a different question. Retain guided study results.
  const narrowed = lead && !lead.studyHint && lead.matchedTerms.filter(term => stem(term).length >= 4 && currentTerms.has(stem(term))).length >= 3
    ? ranked.filter(match => match.score >= lead.score * 0.50 ||
      (/\b(?:dia|fecha)\b.*\bhora\b|\bhora\b.*\b(?:dia|fecha)\b/u.test(currentText) &&
        normalize(match.memory.intention) === normalize(lead.memory.intention) &&
        (/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/u.test(match.memory.summary ?? "") || hasDate(fold(match.memory.summary ?? "")))))
    : ranked;
  const linked = allowAssociation && !includeTimeline && sharedReference(currentMessage, memories, ranked, limit);
  if (linked) return [...ranked, linked];
  return narrowed.slice(0, limit);
}
