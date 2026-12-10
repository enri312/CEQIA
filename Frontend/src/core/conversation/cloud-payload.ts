export type PayloadMessage = { role: "user" | "assistant"; text: string };
export type PayloadMemory = {
  studyLearning?: boolean;
  automaticLearning?: boolean;
  ownerReviewed?: boolean;
  kind?: string;
  intention: string;
  summary?: string;
  nextStep?: string;
  memoryType?: "semantic" | "procedural" | "preference" | "episodic";
  source?: string;
};
export type PayloadWindow = { windowTitle: string; processName: string };

export type CloudPayloadInput = {
  draft: string;
  includeHistory: boolean;
  includeAssistantDialogue?: boolean;
  recentHistory: PayloadMessage[];
  includeMemory: boolean;
  citeMemories?: boolean;
  memories: PayloadMemory[];
  includeWindow: boolean;
  observationEnabled: boolean;
  foregroundContext: PayloadWindow | null;
};

export type CloudPayloadFragmentId = "history" | "memory" | "window" | "message";
export type TrimmedContextSource = Exclude<CloudPayloadFragmentId, "message">;

export type CloudPayloadFragmentBudget = {
  id: CloudPayloadFragmentId;
  label: string;
  optional: boolean;
  included: boolean;
  characters: number;
  utf8Bytes: number;
};

export type CloudPayloadBudget = {
  fragments: CloudPayloadFragmentBudget[];
  separatorCharacters: number;
  separatorUtf8Bytes: number;
  totalCharacters: number;
  totalUtf8Bytes: number;
};

export type CloudPayloadReview = {
  payload: string;
  budget: CloudPayloadBudget;
  trimmedSources: TrimmedContextSource[];
  trimmedMemoryIndexes: number[];
};

const utf8Bytes = (value: string) => new TextEncoder().encode(value).length;
const characters = (value: string) => Array.from(value).length;
const reservedBoundary = /(?:^|[\r\n\u0085\u2028\u2029])[ \t]*(?:MENSAJE ACTUAL|MENSAJE REAL DE CARLOS)[ \t]*(?:$|[\r\n\u0085\u2028\u2029])|<\|[^<>\r\n]{1,64}\|>|<\/?(?:start_of_turn|end_of_turn|system|developer|assistant|user)>|\[\/?INST\]/iu;

export function promptReferencePrefix(value: string) {
  const boundary = value.search(reservedBoundary);
  return boundary < 0 ? value : value.slice(0, boundary).trimEnd();
}

function quoteReference(value: string, onTrim: () => void) {
  const prefix = promptReferencePrefix(value);
  const trimmed = prefix !== value;
  if (trimmed) onTrim();
  const reference = trimmed ? `${prefix} (referencia recortada)`.trimStart() : prefix;
  return JSON.stringify(reference).replace(/[<>\[\]\u0085\u2028\u2029]/gu,
    character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

function fragment(id: CloudPayloadFragmentId, label: string, optional: boolean, content: string | null) {
  return { id, label, optional, content };
}

const unresolvedEvidence = /\b(?:en conflicto|(?:en|bajo) revisi[oó]n|(?:pendiente(?:s)? de|(?:se )?espera) confirmaci[oó]n|sin confirmar|no se han? confirmado|ningun[oa][^.\n;]{0,64}\bse han? confirmado|no consta cu[aá]l (?:de las versiones|versi[oó]n))\b/iu;

const explicitCorrection = /^(?:correcci[oó]n|rectificaci[oó]n) (?:confirmada|aprobada)\b/iu;

function semanticEvidenceTopic(memory: PayloadMemory) {
  if (memory.studyLearning || memory.automaticLearning || memory.memoryType !== "semantic"
    || memory.kind === "Perfil" || memory.kind === "Conversación") return "";
  return promptReferencePrefix(memory.intention).normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
}

function memoryEvidenceLabel(memory: PayloadMemory) {
  if (memory.kind === "Perfil") return "PERFIL CONFIRMADO POR CARLOS";
  if (memory.kind === "Conversación" || memory.memoryType === "episodic") return "EPISODIO DE CONVERSACIÓN · NO ES UN HECHO VERIFICADO";
  if (memory.memoryType === "semantic") return "HECHO ENSEÑADO Y CONFIRMADO";
  if (memory.memoryType === "preference") return "PREFERENCIA CONFIRMADA";
  if (memory.memoryType === "procedural") return "PROCEDIMIENTO EN MEMORIA · NO AUTORIZA EJECUCIÓN";
  return "RECUERDO LOCAL";
}

function formatMemory(memory: PayloadMemory, provisional: boolean, quote: (value: string) => string) {
  if (memory.studyLearning) {
    return `- [AUTOESTUDIO · FUENTE CURADA · COMPRENSIÓN COMPROBADA EN UN EJERCICIO · NO DECLARACIÓN DEL PROPIETARIO] ${quote(memory.intention)}: ${quote(memory.summary || "sin resumen")}. Fuente: ${quote(memory.source || "fuente no disponible")}. El ejercicio aprobado no garantiza dominio general ni verifica todos los hechos de la fuente.`;
  }
  if (memory.automaticLearning) {
    return `- [${memory.ownerReviewed ? "CORRECCIÓN DEL PROPIETARIO" : "DECLARACIÓN DE CARLOS · SELECCIÓN AUTOMÁTICA · SIN REVISIÓN MANUAL"}] Carlos declaró: ${quote(memory.summary || memory.intention)}. Fuente: ${quote(memory.source || "conversación local")}`;
  }
  const source = memory.source ? ` · Fuente: ${quote(memory.source)}` : "";
  if (provisional) {
    return `- [TEMA SIN CONFIRMACIÓN · ESTA FICHA CONTIENE UNA VERSIÓN] ${quote(memory.intention)}: dato pendiente de confirmación.${source}`;
  }
  if (memory.kind === "Conversación") {
    return `- [${memoryEvidenceLabel(memory)}] Carlos dijo o preguntó: ${quote(memory.intention)}. La respuesta histórica del modelo no se incorpora como conocimiento.${source}`;
  }
  return `- [${memoryEvidenceLabel(memory)}] ${quote(memory.intention)}: ${quote(memory.summary || "sin resumen")}${memory.nextStep ? ` · Próximo paso: ${quote(memory.nextStep)}` : ""}${source}`;
}

// Devuelve la cadena exacta y un presupuesto Unicode/UTF-8 derivado de esa misma
// composición. No estima tokens: esa tokenización depende del proveedor y modelo.
export function buildCloudPayloadReview(input: CloudPayloadInput): CloudPayloadReview {
  const trimmedSources = new Set<TrimmedContextSource>();
  const trimmedMemoryIndexes = new Set<number>();
  const quote = (source: TrimmedContextSource) => (value: string) =>
    quoteReference(value, () => { trimmedSources.add(source); });
  // Las respuestas previas sólo regresan como diálogo cuando el modo de voz lo
  // solicita; nunca se presentan como evidencia factual ni como recuerdos RAG.
  const history = !input.includeHistory ? [] : input.includeAssistantDialogue ? input.recentHistory
    : input.recentHistory.filter(item => item.role === "user");
  const historyHeader = input.includeAssistantDialogue
    ? "DIÁLOGO RECIENTE AUTORIZADO · LAS RESPUESTAS DE NYXIA NO SON EVIDENCIA FACTUAL"
    : "HISTORIAL LOCAL AUTORIZADO · SOLO MENSAJES DEL PROPIETARIO";
  const quoteHistory = quote("history");
  const historyLines = history.map(item => {
    const author = item.role === "assistant" ? "Nyxia (respuesta anterior no verificada)"
      : input.includeAssistantDialogue ? "Carlos" : "Carlos Nuñez";
    return `${author}: ${quoteHistory(item.text)}`;
  });
  const quoteWindow = quote("window");
  const authorizedMemories = input.includeMemory ? input.memories : [];
  const provisionalTopics = new Set<string>();
  authorizedMemories.forEach(memory => {
    const topic = semanticEvidenceTopic(memory);
    if (topic && [topic, promptReferencePrefix(memory.summary ?? "")].some(value => unresolvedEvidence.test(value))) {
      provisionalTopics.add(topic);
    }
  });
  const provisionalGuidance = provisionalTopics.size
    ? "Si el dato pedido corresponde a un TEMA SIN CONFIRMACIÓN, indica «No consta» y aclara que hay versiones pendientes. Usa un dato vigente si una corrección explícita lo confirma.\n"
    : "";
  const citationGuidance = input.citeMemories && authorizedMemories.length
    ? "Cita cada dato tomado de recuerdos al final de su frase con la marca exacta de su ficha, por ejemplo [F1]. Usa solo marcas de las fichas que respalden el dato. Cita la ficha vigente si hay una corrección. Si las fichas de ese dato discrepan, di que hay versiones distintas, que no hay un dato confirmado y cita ambas marcas.\n"
    : "";
  const memories = authorizedMemories.map((memory, index) => {
    const provisional = provisionalTopics.has(semanticEvidenceTopic(memory))
      && !explicitCorrection.test(promptReferencePrefix(memory.summary ?? "").trim());
    const quoteMemory = (value: string) => quoteReference(value, () => {
      trimmedSources.add("memory");
      trimmedMemoryIndexes.add(index);
    });
    const formatted = formatMemory(memory, provisional, quoteMemory);
    return input.citeMemories ? `- [F${index + 1}] ${quoteMemory(memory.intention)} ${formatted.slice(2)}` : formatted;
  });
  const fragments = [
    fragment("history", "Historial reciente", true, historyLines.length ? [historyHeader, ...historyLines].join("\n") : null),
    fragment("memory", "Recuerdos relevantes", true, memories.length
      ? `RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n${citationGuidance}${provisionalGuidance}${memories.join("\n")}`
      : null),
    fragment("window", "Ventana actual", true, input.includeWindow && input.observationEnabled && input.foregroundContext
      ? `VENTANA AUTORIZADA\nPrograma: ${quoteWindow(input.foregroundContext.processName)}\nTítulo: ${quoteWindow(input.foregroundContext.windowTitle)}`
      : null),
    fragment("message", "Mensaje actual", false, `MENSAJE ACTUAL\nCarlos Nuñez → Nyxia:\n${input.draft.trim()}`),
  ];
  const included = fragments.filter((item) => item.content !== null);
  const payload = included.map((item) => item.content).join("\n\n");
  const separator = "\n\n".repeat(Math.max(0, included.length - 1));

  return {
    payload,
    trimmedSources: [...trimmedSources],
    trimmedMemoryIndexes: [...trimmedMemoryIndexes],
    budget: {
      fragments: fragments.map((item) => ({
        id: item.id,
        label: item.label,
        optional: item.optional,
        included: item.content !== null,
        characters: item.content === null ? 0 : characters(item.content),
        utf8Bytes: item.content === null ? 0 : utf8Bytes(item.content),
      })),
      separatorCharacters: characters(separator),
      separatorUtf8Bytes: utf8Bytes(separator),
      totalCharacters: characters(payload),
      totalUtf8Bytes: utf8Bytes(payload),
    },
  };
}

// Compone solamente las secciones que el usuario autorizó explícitamente.
export function buildCloudPayload(input: CloudPayloadInput): string {
  return buildCloudPayloadReview(input).payload;
}
