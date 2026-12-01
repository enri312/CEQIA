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
  memories: PayloadMemory[];
  includeWindow: boolean;
  observationEnabled: boolean;
  foregroundContext: PayloadWindow | null;
};

export type CloudPayloadFragmentId = "history" | "memory" | "window" | "message";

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
};

const utf8Bytes = (value: string) => new TextEncoder().encode(value).length;
const characters = (value: string) => Array.from(value).length;
const reservedBoundary = /(?:^|[\r\n\u0085\u2028\u2029])[ \t]*(?:MENSAJE ACTUAL|MENSAJE REAL DE CARLOS)[ \t]*(?:$|[\r\n\u0085\u2028\u2029])|<\|[^<>\r\n]{1,64}\|>|<\/?(?:start_of_turn|end_of_turn|system|developer|assistant|user)>|\[\/?INST\]/iu;

function quoteReference(value: string) {
  const boundary = value.search(reservedBoundary);
  const reference = boundary < 0 ? value : `${value.slice(0, boundary).trimEnd()} (referencia recortada)`.trimStart();
  return JSON.stringify(reference).replace(/[<>\[\]\u0085\u2028\u2029]/gu,
    character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

function fragment(id: CloudPayloadFragmentId, label: string, optional: boolean, content: string | null) {
  return { id, label, optional, content };
}

function memoryEvidenceLabel(memory: PayloadMemory) {
  if (memory.kind === "Perfil") return "PERFIL CONFIRMADO POR CARLOS";
  if (memory.kind === "Conversación" || memory.memoryType === "episodic") return "EPISODIO DE CONVERSACIÓN · NO ES UN HECHO VERIFICADO";
  if (memory.memoryType === "semantic") return "HECHO ENSEÑADO Y CONFIRMADO";
  if (memory.memoryType === "preference") return "PREFERENCIA CONFIRMADA";
  if (memory.memoryType === "procedural") return "PROCEDIMIENTO EN MEMORIA · NO AUTORIZA EJECUCIÓN";
  return "RECUERDO LOCAL";
}

function formatMemory(memory: PayloadMemory) {
  if (memory.studyLearning) {
    return `- [AUTOESTUDIO · FUENTE CURADA · COMPRENSIÓN COMPROBADA EN UN EJERCICIO · NO DECLARACIÓN DEL PROPIETARIO] ${quoteReference(memory.intention)}: ${quoteReference(memory.summary || "sin resumen")}. Fuente: ${quoteReference(memory.source || "fuente no disponible")}. El ejercicio aprobado no garantiza dominio general ni verifica todos los hechos de la fuente.`;
  }
  if (memory.automaticLearning) {
    return `- [${memory.ownerReviewed ? "CORRECCIÓN DEL PROPIETARIO" : "DECLARACIÓN DE CARLOS · SELECCIÓN AUTOMÁTICA · SIN REVISIÓN MANUAL"}] Carlos declaró: ${quoteReference(memory.summary || memory.intention)}. Fuente: ${quoteReference(memory.source || "conversación local")}`;
  }
  const source = memory.source ? ` · Fuente: ${quoteReference(memory.source)}` : "";
  if (memory.kind === "Conversación") {
    return `- [${memoryEvidenceLabel(memory)}] Carlos dijo o preguntó: ${quoteReference(memory.intention)}. La respuesta histórica del modelo no se incorpora como conocimiento.${source}`;
  }
  return `- [${memoryEvidenceLabel(memory)}] ${quoteReference(memory.intention)}: ${quoteReference(memory.summary || "sin resumen")}${memory.nextStep ? ` · Próximo paso: ${quoteReference(memory.nextStep)}` : ""}${source}`;
}

// Devuelve la cadena exacta y un presupuesto Unicode/UTF-8 derivado de esa misma
// composición. No estima tokens: esa tokenización depende del proveedor y modelo.
export function buildCloudPayloadReview(input: CloudPayloadInput): CloudPayloadReview {
  // Las respuestas previas sólo regresan como diálogo cuando el modo de voz lo
  // solicita; nunca se presentan como evidencia factual ni como recuerdos RAG.
  const ownerHistory = input.recentHistory.filter((item) => item.role === "user");
  const history = input.includeAssistantDialogue ? input.recentHistory : ownerHistory;
  const historyText = input.includeAssistantDialogue
    ? `DIÁLOGO RECIENTE AUTORIZADO · LAS RESPUESTAS DE NYXIA NO SON EVIDENCIA FACTUAL\n${history.map(item => `${item.role === "user" ? "Carlos" : "Nyxia (respuesta anterior no verificada)"}: ${quoteReference(item.text)}`).join("\n")}`
    : `HISTORIAL LOCAL AUTORIZADO · SOLO MENSAJES DEL PROPIETARIO\n${ownerHistory.map(item => `Carlos Nuñez: ${quoteReference(item.text)}`).join("\n")}`;
  const fragments = [
    fragment("history", "Historial reciente", true, input.includeHistory && history.length ? historyText : null),
    fragment("memory", "Recuerdos relevantes", true, input.includeMemory && input.memories.length
      ? `RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n${input.memories.map(formatMemory).join("\n")}`
      : null),
    fragment("window", "Ventana actual", true, input.includeWindow && input.observationEnabled && input.foregroundContext
      ? `VENTANA AUTORIZADA\nPrograma: ${quoteReference(input.foregroundContext.processName)}\nTítulo: ${quoteReference(input.foregroundContext.windowTitle)}`
      : null),
    fragment("message", "Mensaje actual", false, `MENSAJE ACTUAL\nCarlos Nuñez → Nyxia:\n${input.draft.trim()}`),
  ];
  const included = fragments.filter((item) => item.content !== null);
  const payload = included.map((item) => item.content).join("\n\n");
  const separator = "\n\n".repeat(Math.max(0, included.length - 1));

  return {
    payload,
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
