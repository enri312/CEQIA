import { rankHistoricalMemoryIndexes } from "../conversation/cloud-payload";

export type RetrievableMemory = {
  id?: string;
  kind?: string;
  studyLearning?: boolean;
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
  return requestedFacts.find(([, pattern]) => pattern.test(question))?.[0];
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

function containsToken(value: string, token: string) {
  return tokens(value).includes(token);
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
    /\b(?:repart\w*|distribu\w*|igualar|uniformar)\b/u,
    /\b(?:por igual|a partes iguales|igualar|uniformar|la misma cantidad)\b/u,
    /\b(?:\d+ \d+(?: \d+)* y \d+|(?:varias|distintas|diferentes) (?:tandas|mediciones|observaciones)|(?:varios|distintos|diferentes) lotes)\b/u,
  ] },
  { id: "study:humility-1", reason: "pedir ayuda y reconocer un límite personal", clues: [
    /\b(?:pedir|pido|pedirle|acept\w*) ayuda\b/u,
    /\b(?:sin desvalorizar|sin negar mis capacidades|(?:reconoc\w*|admit\w*) (?:mis? |los propios )?limites?)\b/u,
  ] },
  { id: "study:critical-thinking-1", reason: "verificar un aviso antes de compartirlo", clues: [
    /\b(?:mensaje|aviso|cadena|rumor|noticia)\b/u,
    /\b(?:compr(?:ob|ueb)\w*|verific\w*|confirm\w*|fuente oficial)\b/u,
    /\b(?:compart\w*|reenv\w*|difund\w*)\b/u,
  ] },
  { id: "study:ethics-1", reason: "justificar un criterio justo para asignar un recurso compartido", clues: [
    /\b(?:criterio justo|regla justa|decision justa)\b/u,
    /\b(?:justific\w*|decid\w*)\b/u,
    /\b(?:dos (?:grupos|equipos)|misma (?:aula|hora|sala)|mismo espacio|recurso compartido)\b/u,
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
    /\b(?:proyecto|reuni[oó]n|taller|equipo|informe|sensor|notebook)\s+([\p{L}][\p{L}\p{N}-]*)/giu,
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

export function retrieveMemories<T extends RetrievableMemory>(query: string, memories: T[], limit = 3, currentMessage = query, includeTimeline = false): MemoryMatch<T>[] {
  const queryTerms = readableTokens(query);
  const queryTokens = tokens(query);
  const currentText = normalize(currentMessage);
  const asksForPurchase = purchaseDocument.test(currentText);
  const asksForBackup = backupDocument.test(currentText);
  const documentFocus = asksForPurchase === asksForBackup ? null :
    asksForPurchase ? { requested: purchaseDocument, other: backupDocument } :
      { requested: backupDocument, other: purchaseDocument };
  const documentQueryTerms = documentFocus ? new Set(tokens(currentMessage)) : null;
  if (!queryTokens.length || !memories.length || limit <= 0) return [];
  const { eligibleMemories, hint } = selectRetrievableMemories(currentMessage, memories);
  const documentTokens = eligibleMemories.map((memory) => {
    const fields = searchableFields(memory);
    return new Set(tokens(`${fields.title} ${fields.summary} ${fields.nextStep}`));
  });
  const documentFrequency = new Map<string, number>();
  for (const token of queryTokens) {
    documentFrequency.set(token, documentTokens.filter((document) => document.has(token)).length);
  }

  const normalizedQuery = normalize(query);
  const ranked = eligibleMemories
    .map((memory, index): MemoryMatch<T> | null => {
      const studyHint = memory.studyLearning && hint?.id === memory.id ? hint : undefined;
      const { title, summary, nextStep } = searchableFields(memory);
      const matchedTerms: string[] = [];
      const matchedFields = new Set<string>();
      let score = 0;

      for (const token of queryTokens) {
        const frequency = documentFrequency.get(token) ?? 0;
        const inverseFrequency = Math.log((eligibleMemories.length + 1) / (frequency + 1)) + 1;
        let weight = 0;
        if (containsToken(title, token)) { weight += 2.4; matchedFields.add("tema"); }
        if (containsToken(summary, token)) { weight += 1.45; matchedFields.add("resumen"); }
        if (containsToken(nextStep, token)) { weight += .9; matchedFields.add("próximo paso"); }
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
      if (!matchedTerms.length && !studyHint) return null;

      score = matchedTerms.length ? score / Math.sqrt(queryTokens.length) + 0.04 / (index + 1) : 0;
      return {
        memory,
        score: Number(score.toFixed(3)),
        matchedTerms,
        ...(studyHint ? { studyHint: true } : {}),
        reason: studyHint ? `Autoestudio · ${studyHint.reason}.` : `Coincidencia en ${[...matchedFields].join(" y ")}: ${matchedTerms.join(", ")}`,
      };
    })
    .filter((match): match is MemoryMatch<T> => Boolean(match))
    .sort((left, right) => Number(Boolean(right.studyHint)) - Number(Boolean(left.studyHint)) || right.score - left.score);
  const historical = rankHistoricalMemoryIndexes(currentMessage, ranked.map(match => match.memory));
  if (historical) return (includeTimeline ? historical : historical.slice(0, limit)).map(index => ({
    ...ranked[index], historicalEvidence: true, reason: "Ficha del asunto y dato consultados en el período indicado.",
  }));
  return ranked.slice(0, limit);
}
