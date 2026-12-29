import aliasPattern from "./alias-query.json";
import aliasForms from "../memory/alias-forms.json";
const aliasQuestion = new RegExp(aliasPattern.replace("@role@",aliasForms.role),"iu");
import associationTerms from "../memory/association-terms.json";
import { invoke } from "@tauri-apps/api/core";
import { approveWorkspaceAction, cancelWorkspaceApproval, prepareWorkspaceApproval, type WorkspaceApproval } from "./workspace-approval";
import type { CloudRequest, CloudResponse, CloudStatus, ConversationMessage, HybridRetrievalPreview, HybridRetrievalRequest, SendAuthorization } from "./conversation-contracts";
import { isPublicWebCommand, PUBLIC_WEB_RESPONSE_PREFIX } from "./conversation-contracts";
import type { ConversationLearningApproval, ConversationLearningCandidate, ConversationLearningPreview } from "./conversation-learning";
import { buildCloudPayloadReview, promptReferencePrefix, type TrimmedContextSource } from "./cloud-payload";
import { historicalComparison, localCalendarDay } from "./memory-dates";
import { clarificationDetail } from "./timeline-causes";
import { affectPalette } from "../cognitive/affect";
import { buildRetrievalQuery, memoryCanEnterContext, retrieveMemories, selectRetrievableMemories } from "../memory/memory-retrieval";
import type { CognitiveMemoryInput } from "../memory/cognitive-memory";
import { memoryContentKey, prepareMemoryRetrieval, type MemoryRetrievalObservation } from "../memory/retrieval-observation";
import { selectReinforceableMemoryIds, type RetrievalOutcome } from "../memory/memory-consolidation";

type MemoryExcerpt = CognitiveMemoryInput & { nextStep?: string };

type VoiceStatus = {
  active: boolean;
  pending: string | null;
  statusLabel: string;
  statusTone: string;
};

export type ConversationPageInputs = {
  desktopApp: boolean;
  cloudPending?: boolean;
  draft: string;
  status: CloudStatus;
  provider: string;
  model: string;
  messages: ConversationMessage[];
  memories: MemoryExcerpt[];
  showFullHistory?: boolean;
  observationEnabled: boolean;
  foregroundContext: { windowTitle: string; processName: string } | null;
  automaticLearning?: { enabled: boolean; count: number; phase: "idle" | "evaluating" | "error"; onOpen: () => void };
  voice: VoiceStatus;
  onToggleObservation: () => void | Promise<void>;
  onDraftChange: (draft: string) => void;
  onMemoryRetrieval: (observation: MemoryRetrievalObservation) => void;
  onHybridRetrieve: (request: HybridRetrievalRequest) => Promise<HybridRetrievalPreview>;
  onPreviewConversationLearning: (exchangeId: string) => Promise<ConversationLearningPreview>;
  onConfirmConversationLearning: (preview: ConversationLearningPreview, candidate: ConversationLearningCandidate, approval: ConversationLearningApproval) => Promise<{ recordId: string; recordCount: number; alreadyConfirmed: boolean }>;
  onSend: (request: CloudRequest, recalledMemoryIds: string[], retrieval?: MemoryRetrievalObservation, authorization?: SendAuthorization) => Promise<CloudResponse>;
  onRetrievalOutcome: (recordId: string, contentKey: string, outcome: RetrievalOutcome) => Promise<void>;
  onOpenSettings: () => void;
};

type ExternalView = { voice: unknown; vision: unknown; document: unknown; identification: unknown };
type PreparedReview = {
  request: CloudRequest;
  fragments: ReturnType<typeof buildCloudPayloadReview>["budget"];
  memoryIds: string[];
  retrieval: MemoryRetrievalObservation;
  protectionNotice: string;
  causeFollowup?: { scope: string; evidence: string };
};
export type CauseFollowupState = { latest?: NonNullable<PreparedReview["causeFollowup"]> & { exchangeId: string } };
type FeedbackReference = { key: string; recordId: string; contentKey: string };

function locateFeedbackMemory(memories: MemoryExcerpt[], reference: FeedbackReference) {
  return memories.find(memory => memory.id === reference.recordId && memory.memoryStatus === "confirmed" && memoryCanEnterContext(memory)
    && memoryContentKey(memory) === reference.contentKey);
}

const time = new Intl.DateTimeFormat("es-PY", { hour: "2-digit", minute: "2-digit" });
const memoryTypes = { semantic: "SEMÁNTICA", preference: "PREFERENCIA", episodic: "EPISÓDICA" };
const isLocal = (provider: string) => provider === "ollama" || provider === "llamacpp";
const formatCount = (value: number) => value.toLocaleString("es-PY");
const listSources = new Intl.ListFormat("es-PY");
const contextSourceLabels = { history: "el historial", memory: "los recuerdos", window: "los datos de la ventana" };

function contextProtectionNotice(sources: TrimmedContextSource[], inSearch = false) {
  if (!sources.length) return "";
  const scope = inSearch ? " al ampliar la búsqueda" : "";
  return `CEQIA detectó un posible intento de inyección en ${listSources.format(sources.map(source => contextSourceLabels[source]))}${scope}. Recortó el contexto y conservó el texto original.`;
}

function protectedRetrievalQuery(draft: string, history: ConversationMessage[]) {
  return buildRetrievalQuery(draft, history.map(item => item.role === "user"
    ? { ...item, text: promptReferencePrefix(item.text) } : item));
}

function retrievalCandidates(draft: string, memories: MemoryExcerpt[]) {
  return selectRetrievableMemories(draft, memories).eligibleMemories
    .filter(memory => !memory.automaticLearning && Boolean(memory.id))
    .slice(0, 24).map(memory => ({
      memory,
      id: memory.id!,
      text: memory.kind === "Conversación" ? memory.intention.trim()
        : [memory.intention, memory.summary, memory.nextStep].filter(value => value?.trim()).join("\n"),
    })).filter(candidate => candidate.text.length > 0);
}

// The local memory switch follows the session across chat and avatar remounts.
// Never share a local opt-in with an external provider.
export type LocalMemoryChoice = { included?: boolean };

export function createConversationPage(
  getInputs: () => ConversationPageInputs,
  onChange: () => void,
  { avatarText = false, causeFollowup = {}, localMemory = {} }: { avatarText?: boolean; causeFollowup?: CauseFollowupState; localMemory?: LocalMemoryChoice } = {},
) {
  const correctionQuestion = /^¿?(?:qu[eé] corregimos|(?:recordame|recu[eé]rdame|decime|dime|cu[aá]l (?:es|era|fue)) (?:lo|el|la)(?: (?:c[oó]digo(?: del pedido)?|fecha(?: de entrega)?|estado|sala|cantidad))? que corregimos)(?: (?:hoy|ayer))?[?.]?$/iu;
  const field = /^(?:el |la )?(c[oó]digo(?: del pedido)?|fecha(?: de entrega)?|estado|sala|cantidad)(?:: | es )/iu;
  const associationQuestion = /^¿?(?:qu[eé] )?(?:(?:v[ií]nculos confirmados|asociaciones confirmadas)(?: tengo| hay)? sobre|recuerdos (?:est[aá]n )?relacionados con) ([\p{L}\p{N}]{2,60})[?.]?$/iu;
  const episodes = (input: ConversationPageInputs) => input.memories.filter(m => m.id && m.kind === "Conversación" && memoryCanEnterContext(m));
  async function related(cards: ReturnType<typeof episodes>, topic: string) {
    type Edge = {withdrawn:boolean; sourcesCurrent:boolean; evidence:{recordId:string}[]};
    const graph = await invoke<{associations: Edge[]}>("knowledge_graph_associations");
    const byId = new Map(cards.map((m,i) => [m.id,i]));
    const found = new Set<number>();
    const terms = associationTerms.find(group => group.includes(topic)) ?? [topic];
    const edges: [number, number][] = [];
    for (const edge of graph.associations) {
      if (edge.withdrawn || !edge.sourcesCurrent || edge.evidence.length !== 2) continue;
      const [a,b] = edge.evidence.map(e => byId.get(e.recordId));
      if (a === undefined || b === undefined) continue;
      edges.push([a,b]);
      if (![a,b].some(i => cards[i].intention.toLowerCase().split(/[^\p{L}\p{N}]+/u).some(word=>terms.includes(word)))) continue;
      found.add(a);
      found.add(b);
    }
    // Freeze the first hop. Journal ordering must not extend the traversal.
    const direct = new Set(found);
    for (const [a,b] of edges) {
      if (direct.has(a)) found.add(b);
      if (direct.has(b)) found.add(a);
    }
    if (found.size > 4) throw new Error("Hay varias relaciones. Indicá un tema más preciso.");
    return [...found];
  }
  const shortlist = new Set<string>();
  let aliasIds:string[]=[];
  function ownerHistory(input:ConversationPageInputs) {
    return includeHistory ? input.messages.filter(m=>!m.id.startsWith(PUBLIC_WEB_RESPONSE_PREFIX))
      .slice(-10).filter(m=>m.role==="user").map(m=>m.text) : [];
  }
  function identityMatches(input:ConversationPageInputs, ids:string[]) {
    const matches=ids.flatMap(id=>{
      const memory=input.memories.find(m=>m.id===id && !m.studyLearning && !m.automaticLearning
        && m.memoryStatus==="confirmed" && memoryCanEnterContext(m));
      return memory ? [{memory,score:1,matchedTerms:[] as string[],reason:"Apodo o relación · verificar identidad"}] : [];
    });
    return matches.length===ids.length ? matches : [];
  }
  async function previewAliases(input:ConversationPageInputs) {
    const draft=input.draft;
    const history=ownerHistory(input);
    const revision=hybridRevision;
    aliasIds=[];
    hybridPending=true;
    review=null;
    try {
      const ids=await invoke<string[]>("alias_preview",{message:draft.trim(),history});
      const current=read();
      if(disposed || !includeMemory || current.provider!=="llamacpp" || current.draft!==draft
        || JSON.stringify(history)!==JSON.stringify(ownerHistory(current)) || revision!==hybridRevision) return;
      aliasIds=ids;
      review=prepare(current);
      current.onMemoryRetrieval(review.retrieval);
    } catch(cause) {error=String(cause);}
    finally { hybridPending=false; if(!disposed) changed(); }
  }
  function correctionCards(input: ConversationPageInputs) {
    const requested = input.draft.match(/ (c[oó]digo(?: del pedido)?|fecha(?: de entrega)?|estado|sala|cantidad) que corregimos/iu)?.[1].toLowerCase().replace("codigo","código");
    return input.memories.filter(m => {
      const key = m.summary?.match(field)?.[1].toLowerCase().replace("codigo","código");
      return key && (!requested || key === requested) && memoryCanEnterContext(m)
        && m.kind === "Enseñanza" && !m.studyLearning && !m.automaticLearning;
    });
  }
  async function findCandidates(input: ConversationPageInputs, cards: ReturnType<typeof correctionCards>, topic?: string) {
    const draft = input.draft;
    const revision = hybridRevision;
    const keys = cards.map(memoryContentKey);
    const topics = topic ? [] : cards.map(m => [m.intention, m.summary!.match(field)![1].toLowerCase().replace("codigo","código")]);
    const when = draft.trim().match(/ (hoy|ayer)[?.]?$/iu)?.[1].toLowerCase() ?? "";
    hybridPending = true;
    review = null;
    shortlist.clear();
    try {
      const indices = topic ? await related(cards,topic) : await invoke<number[]>("correction_indexes", { topics, when });
      const current = read();
      if (disposed || !includeMemory || revision !== hybridRevision || current.provider !== "llamacpp"
        || current.draft !== draft || JSON.stringify((topic ? episodes(current) : correctionCards(current)).map(memoryContentKey)) !== JSON.stringify(keys)) return;
      for (const index of indices) shortlist.add(keys[index]);
      review = prepare(current);
      current.onMemoryRetrieval(review.retrieval);
    } catch (cause) {
      error = String(cause);
    } finally {
      hybridPending = false;
      if (!disposed) changed();
    }
  }
  let previousInputs = getInputs();
  let includeHistory = isLocal(previousInputs.provider);
  let includeMemory = includeHistory && (localMemory.included ?? true);
  let includeWindow = false;
  let review: PreparedReview | null = null;
  let sending = false;
  let error = "";
  let lastProtectionNotice = "";
  let disposed = false;
  let workspace: WorkspaceApproval | null = null;
  let workspaceBusy = false;
  let workspaceReceipt = "";
  async function decideWorkspace(id: unknown, approve: boolean) {
    const pending = workspace;
    if (!pending || pending.request.requestId !== id || workspaceBusy || (approve && (isSending(read().cloudPending) || read().voice.active))) return;
    workspaceBusy = true;
    workspaceReceipt = "";
    changed();
    try {
      if (approve) {
        workspaceReceipt = await approveWorkspaceAction(pending, () => !disposed && workspace === pending);
      } else {
        await cancelWorkspaceApproval(pending);
        workspaceReceipt = "Acción cancelada. No se modificó ningún archivo.";
      }
    } catch (cause) {
      await cancelWorkspaceApproval(pending).catch(() => undefined);
      workspaceReceipt = "No se pudo completar o verificar la acción: " + String(cause);
    } finally {
      workspace = null;
      workspaceBusy = false;
      changed();
    }
  }
  let hybridPending = false;
  let hybridRevision = 0;
  let hybrid: { query: string; input: ConversationPageInputs; candidates: HybridRetrievalRequest["candidates"]; preview: HybridRetrievalPreview } | null = null;
  let learning: ConversationLearningPreview | null = null;
  let learningPending: string | null = null;
  let learningMessage = "";
  let importance: Record<string, number> = Object.create(null) as Record<string, number>;
  let retrievals: FeedbackReference[] = [];
  let feedbackPending: string | null = null;
  let voiceHistoryBaseline = new Set<string>();
  let enteredDraft: { base: string; value: string } | null = null;
  let lastRetrieval = "";

  function isSending(cloudPending = false) {
    return sending || cloudPending;
  }

  function invalidateHybrid() {
    hybrid = null;
    hybridRevision++;
  }

  const reviewChanged = "Cambió el motor o el contexto. Revisá nuevamente el mensaje antes de procesarlo.";

  function stillMatches(prepared: PreparedReview, inputs: ConversationPageInputs) {
    const current = prepare(inputs);
    return JSON.stringify(prepared.request) === JSON.stringify(current.request)
      && prepared.protectionNotice === current.protectionNotice
      && JSON.stringify(prepared.memoryIds) === JSON.stringify(current.memoryIds)
      && JSON.stringify(prepared.retrieval.references) === JSON.stringify(current.retrieval.references)
      && JSON.stringify(prepared.causeFollowup) === JSON.stringify(current.causeFollowup);
  }

  function read() {
    const input = getInputs();
    if (input.provider !== previousInputs.provider) {
      includeHistory = isLocal(input.provider);
      includeMemory = includeHistory && (localMemory.included ?? true);
      causeFollowup.latest = undefined;
    }
    if (isLocal(input.provider) && localMemory.included !== undefined && includeMemory !== localMemory.included) {
      includeMemory = localMemory.included;
      review = null;
      invalidateHybrid();
    }
    if (input.provider !== previousInputs.provider || input.model !== previousInputs.model) {
      review = null;
      invalidateHybrid();
    }
    if (previousInputs.observationEnabled && !input.observationEnabled) {
      includeWindow = false;
      review = null;
    }
    // Background refreshes can recreate the list while the owner reads the review.
    // Rebuild the request before retaining it. Never send on a refresh.
    if (input.memories !== previousInputs.memories) {
      if (!hybrid || JSON.stringify(hybrid.input.memories) !== JSON.stringify(input.memories)) {
        invalidateHybrid();
      } else {
        hybrid.input = input;
      }
      if (review && !stillMatches(review, input)) {
        review = null;
        error = reviewChanged;
      }
    }
    previousInputs = input;
    if (enteredDraft?.base === input.draft && enteredDraft.value !== input.draft) {
      return { ...input, draft: enteredDraft.value };
    }
    enteredDraft = null;
    return input;
  }

  function changed() {
    if (!disposed) onChange();
  }

  function invalidateReview() {
    review = null;
  }

  function setDraft(value: string) {
    const inputs = getInputs();
    enteredDraft = { base: inputs.draft, value };
    inputs.onDraftChange(value);
    review = null;
    invalidateHybrid();
    changed();
  }

  function setVoiceDraft(value: string) {
    if (!disposed) setDraft(value);
  }

  function startVoiceSession() {
    voiceHistoryBaseline = new Set(read().messages.map(message => message.id));
    review = null;
    changed();
  }

  function context(input: ConversationPageInputs) {
    if (isPublicWebCommand(input.draft)) {
      return { history: [], query: "", matches: [], hybridActive: false };
    }
    const history = input.messages.filter(message => !message.id.startsWith(PUBLIC_WEB_RESPONSE_PREFIX)).slice(-10);
    const detail = includeMemory && input.provider === "llamacpp" ? clarificationDetail(input.draft) : undefined;
    const lastCauseFollowup = causeFollowup.latest;
    const followup = detail && lastCauseFollowup && input.messages.at(-1)?.exchangeId === lastCauseFollowup.exchangeId
      ? { scope: lastCauseFollowup.scope, detail, evidence: lastCauseFollowup.evidence }
      : undefined;
    const scope = followup?.scope ?? input.draft;
    const query = protectedRetrievalQuery(scope, !followup && includeHistory ? history : []);
    if (input.provider==="llamacpp" && aliasQuestion.test(input.draft.trim())) {
      const matches=includeMemory ? identityMatches(input,aliasIds) : [];
      return {history,query,matches,hybridActive:false};
    }
    if (includeMemory && input.provider === "llamacpp" && shortlist.size && associationQuestion.test(scope.trim())) {
      const matches = episodes(input).filter(m => shortlist.has(memoryContentKey(m))).map(memory => ({
        memory, score: 1, matchedTerms: [] as string[], reason: "Relación aprobada y vigente",
      }));
      return { history, query, matches, hybridActive: false };
    }
    if (includeMemory && input.provider === "llamacpp" && !followup && correctionQuestion.test(scope.trim())) {
      const eligible = correctionCards(input);
      const chosen = eligible.length <= 4 ? eligible : eligible.filter(m => shortlist.has(memoryContentKey(m)));
      const matches = chosen.length > 4 ? [] : chosen.map(memory => ({
        memory, score: 1, matchedTerms: [] as string[], reason: "Posible referencia de una corrección aprobada",
      }));
      return { history, query, matches, hybridActive: false };
    }
    const comparison = input.provider === "llamacpp" && historicalComparison(scope, localCalendarDay(new Date()));
    // Una cronología explícita se ordena con su propia pregunta; el historial
    // queda como recurso cuando la consulta no alcanza para identificar fichas.
    const scopedTimeline = comparison && query !== scope.trim()
      ? retrieveMemories(scope.trim(), input.memories, 3, scope, true) : undefined;
    const lexical = scopedTimeline?.some(match => match.historicalEvidence)
      ? scopedTimeline : retrieveMemories(query, input.memories, 3, scope, Boolean(comparison), includeMemory && input.provider === "llamacpp" && !followup);
    const activePreview = includeMemory && hybrid && hybrid.query === query && hybrid.input.memories === input.memories
      && hybrid.input.provider === input.provider && hybrid.input.model === input.model ? hybrid : null;
    const candidates = activePreview ? retrievalCandidates(input.draft, input.memories) : [];
    const ranked = activePreview
      ? activePreview.preview.matches.flatMap(match => {
        const reviewed = activePreview.candidates.find(candidate => candidate.id === match.id);
        const current = candidates.find(candidate => candidate.id === match.id && candidate.text === reviewed?.text);
        return current ? [{ memory: current.memory, score: 4 - match.rank, matchedTerms: [], reason: match.reason, rank: match.rank }] : [];
      }) : [];
    const hybridActive = ranked.length === 3 && !comparison && !lexical.some(match => match.historicalEvidence);
    const matches = hybridActive ? ranked : lexical;
    return { history, query, matches, hybridActive, followup };
  }

  function prepare(input: ConversationPageInputs) {
    const publicWeb = isPublicWebCommand(input.draft);
    const discovery = input.provider === "llamacpp" && /informes de /i.test(input.draft)
      ? /^(?:busc[aá]|encontr[aá]) /i.test(input.draft.trim()) ? "NOD buscará solo nombres en el espacio de trabajo local."
        : /^(?:analiz[aá]|revis[aá]) /i.test(input.draft.trim()) ? "NOD buscará por tema y leerá hasta cuatro archivos locales .md o .txt para analizar el campo solicitado." : ""
      : "";
    const { history, matches, hybridActive, followup } = context(input);
    const memories = matches.map(match => match.memory);
    const evidence = JSON.stringify(memories.map(memoryContentKey).sort());
    const payload = buildCloudPayloadReview({
      draft: input.draft, includeHistory: !publicWeb && includeHistory, recentHistory: history,
      includeMemory: !publicWeb && includeMemory, memories,
      sharedReference: matches[1] && "sharedReference" in matches[1] ? matches[1].sharedReference : undefined,
      citeMemories: !publicWeb && input.provider === "llamacpp",
      includeWindow: !publicWeb && includeWindow, observationEnabled: input.observationEnabled, foregroundContext: input.foregroundContext,
      causeClarification: followup && { scope: followup.scope, detail: followup.detail, evidenceChanged: evidence !== followup.evidence },
    });
    const completeMatches = includeMemory ? matches.filter((_, index) => !payload.trimmedMemoryIndexes.includes(index)) : [];
    return {
      request: {
        ...(payload.localVersions ? { localVersions: payload.localVersions } : {}),
        ...(avatarText ? { avatarText: true as const } : {}),
        message: input.draft.trim(), payload: payload.payload, provider: input.provider, model: input.model,
        historyCount: includeHistory ? history.filter(item => item.role === "user").length : 0,
        memoryCount: includeMemory ? memories.length : 0,
      },
      fragments: payload.budget,
      protectionNotice: [contextProtectionNotice(payload.trimmedSources), discovery].filter(Boolean).join(" "),
      causeFollowup: payload.causeFollowup && { scope: payload.causeFollowup.scope, evidence },
      memoryIds: input.provider==="llamacpp" && aliasQuestion.test(input.draft.trim()) ? [] : selectReinforceableMemoryIds(completeMatches.filter(match => !("sharedReference" in match)).map(match => match.memory)),
      retrieval: prepareMemoryRetrieval(completeMatches, hybridActive ? "rank" : "lexical", true, input.draft.trim()),
    } satisfies PreparedReview;
  }

  async function runHybrid(input: ConversationPageInputs) {
    if (isPublicWebCommand(input.draft)) return;
    if (!includeMemory || input.voice.active || isSending(input.cloudPending) || hybridPending || !input.desktopApp || input.provider !== "llamacpp") return;
    const { history, query } = context(input);
    const candidates = retrievalCandidates(input.draft, input.memories).map(({ id, text }) => ({ id, text }));
    if (!query || candidates.length < 3) return;
    const revision = hybridRevision;
    hybridPending = true;
    review = null;
    error = "";
    const historyTrimmed = includeHistory && buildRetrievalQuery(input.draft, history) !== query;
    lastProtectionNotice = contextProtectionNotice(historyTrimmed ? ["history"] : [], true);
    changed();
    try {
      const preview = await input.onHybridRetrieve({ query, candidates });
      if (disposed || !includeMemory || context(read()).query !== query || revision !== hybridRevision) return;
      const validIds = new Set(candidates.map(candidate => candidate.id));
      if (preview.persisted || preview.truthVerified || !preview.requiresOwnerReview || preview.matches.length !== 3
          || new Set(preview.matches.map(match => match.id)).size !== 3 || preview.matches.some(match => !validIds.has(match.id))) {
        throw new Error("Gemma devolvió una previsualización que no cumple el contrato local de R8.3.");
      }
      hybrid = { query, input, candidates, preview };
      if (preview.trimmedCandidates) {
        const sources: TrimmedContextSource[] = historyTrimmed ? ["history", "memory"] : ["memory"];
        lastProtectionNotice = contextProtectionNotice(sources, true);
      }
    } catch (cause) {
      hybrid = null;
      if (!disposed && revision === hybridRevision) error = `No se pudo ampliar la búsqueda con Gemma: ${String(cause)}`;
    } finally {
      hybridPending = false;
      changed();
    }
  }

  async function propose(input: ConversationPageInputs, exchangeId: string) {
    if (!input.desktopApp || input.provider !== "llamacpp" || learningPending || input.messages.at(-1)?.exchangeId !== exchangeId) return;
    learningPending = exchangeId;
    learningMessage = "";
    error = "";
    changed();
    try {
      learning = await input.onPreviewConversationLearning(exchangeId);
      importance = Object.create(null) as Record<string, number>;
      learningMessage = learning.candidates.length
        ? "Propuesta lista: no se guardó nada. Revisá cada candidato antes de confirmar."
        : "Gemma no detectó información estable y explícita para proponer desde tu mensaje.";
    } catch (cause) {
      learning = null;
      error = `No se pudo revisar el intercambio para aprendizaje: ${String(cause)}`;
    } finally {
      learningPending = null;
      changed();
    }
  }

  async function confirmLearning(input: ConversationPageInputs, id: string) {
    const candidate = learning?.candidates.find(item => item.candidateId === id);
    if (!input.desktopApp || !learning || !candidate || learningPending) return;
    const explanation = learning.model === "cronologia-local"
      ? "Se guardará una ficha nueva que vincula tu aclaración con la revisión. Las fichas anteriores se conservan."
      : "La propuesta se basó sólo en tu mensaje. También se guardará cualquier interpretación emocional que figure en la propuesta.";
    if (!window.confirm(`¿Confirmás guardar este recuerdo?\n\n${candidate.intention}\n\n${explanation}`)) return;
    learningPending = id;
    learningMessage = "";
    error = "";
    changed();
    try {
      const result = await input.onConfirmConversationLearning(learning, candidate, {
        intention: candidate.intention, summary: candidate.summary, memoryType: candidate.memoryType, importance: importance[id] ?? 3,
      });
      learning = null;
      learningMessage = result.alreadyConfirmed ? "Ese recuerdo ya estaba confirmado; no se duplicó."
        : `Recuerdo confirmado y guardado localmente. Memoria actual: ${result.recordCount} registros.`;
    } catch (cause) {
      error = `No se confirmó el recuerdo: ${String(cause)}`;
    } finally {
      learningPending = null;
      changed();
    }
  }

  async function rate(input: ConversationPageInputs, key: string, outcome: RetrievalOutcome) {
    const item = retrievals.find(entry => entry.key === key);
    if (!input.desktopApp || !item || feedbackPending) return;
    if (!locateFeedbackMemory(input.memories, item)) {
      retrievals = retrievals.filter(entry => entry.key !== key);
      changed();
      return;
    }
    feedbackPending = key;
    error = "";
    changed();
    try {
      await input.onRetrievalOutcome(item.recordId, item.contentKey, outcome);
      retrievals = retrievals.filter(entry => entry.key !== key);
    } catch (cause) {
      error = `No se guardó la evaluación del recuerdo: ${String(cause)}`;
    } finally {
      feedbackPending = null;
      changed();
    }
  }

  async function authorize(input: ConversationPageInputs) {
    if (!review || isSending(input.cloudPending) || input.voice.active || !input.desktopApp || workspace || workspaceBusy) return;
    if (avatarText && (input.provider !== "llamacpp" || isPublicWebCommand(review.request.message))) return;
    if (!isPublicWebCommand(review.request.message)
        && (!input.status.providers.find(item => item.id === input.provider)?.configured || !review.request.model.trim())) return;
    const prepared = review;
    if (!stillMatches(prepared, input)) {
      review = null;
      error = reviewChanged;
      changed();
      return;
    }
    sending = true;
    error = "";
    lastProtectionNotice = prepared.protectionNotice;
    changed();
    try {
      const includesWindow = prepared.fragments.fragments.some(fragment => fragment.id === "window" && fragment.included);
      const response = await input.onSend(prepared.request, prepared.memoryIds, prepared.retrieval, {
        window: includesWindow ? input.foregroundContext ?? undefined : undefined,
        verifyReview: () => {
          const latest = read();
          if (disposed || review !== prepared || !stillMatches(prepared, latest)) {
            review = null;
            throw new Error(reviewChanged);
          }
        },
      });
      const exchangeId = response.conversationHistory?.exchanges.find(exchange => exchange.responseId === response.responseId)?.exchangeId;
      causeFollowup.latest = prepared.causeFollowup && exchangeId && response.responseId.startsWith("memory-timeline:")
        && response.memoryContextMode === "full" ? { ...prepared.causeFollowup, exchangeId } : undefined;
      if (!disposed && response.workspaceProposal !== undefined && response.responseId.startsWith("workspace:")
          && prepared.request.provider === "llamacpp") {
        const candidate = await prepareWorkspaceApproval(response.workspaceProposal);
        if (disposed) void cancelWorkspaceApproval(candidate).catch(() => undefined);
        else workspace = candidate;
      }
      if (prepared.memoryIds.length && response.memoryContextMode === "full") {
        for (const reference of prepared.retrieval.references) {
          if (prepared.memoryIds.includes(reference.id)) retrievals.push({
            key: `${response.responseId}:${reference.id}:${crypto.randomUUID()}`, recordId: reference.id, contentKey: reference.contentKey,
          });
        }
      }
      if (response.workingMemoryError) error = `La respuesta llegó, pero la memoria de trabajo informó: ${response.workingMemoryError}`;
      if (response.conversationHistoryError) error = `La respuesta llegó, pero el historial local no pudo guardarse: ${response.conversationHistoryError}`;
      if (!disposed && read().draft === input.draft) setDraft("");
      review = null;
      return response;
    } catch (cause) {
      error = String(cause);
    } finally {
      sending = false;
      changed();
    }
  }

  async function processSpokenTurn(text: string, sessionId: string) {
    const input = read();
    if (disposed || isSending(input.cloudPending)) throw new Error("Ya hay un turno en curso.");
    const history = input.messages.filter(item => !item.id.startsWith(PUBLIC_WEB_RESPONSE_PREFIX)
      && (includeHistory || !voiceHistoryBaseline.has(item.id))).slice(-10);
    const identity=aliasQuestion.test(text.trim());
    const owners=history.filter(item=>item.role==="user").map(item=>item.text);
    const revision=hybridRevision;
    const matches = !includeMemory ? [] : identity
      ? identityMatches(input,await invoke<string[]>("alias_preview",{message:text.trim(),history:owners}))
      : retrieveMemories(protectedRetrievalQuery(text, history), input.memories, 3, text);
    if (disposed || revision!==hybridRevision || isSending(read().cloudPending))
      throw new Error("El contexto cambió. Repetí la consulta de voz.");
    const payload = buildCloudPayloadReview({
      draft: text, includeHistory: history.length > 0, includeAssistantDialogue: !identity, citeMemories: identity, recentHistory: history,
      includeMemory, memories: matches.map(match => match.memory), includeWindow: false, observationEnabled: false, foregroundContext: null,
    });
    const completeMatches = matches.filter((_, index) => !payload.trimmedMemoryIndexes.includes(index));
    const retrieval = prepareMemoryRetrieval(completeMatches, "lexical", true, text.trim());
    input.onMemoryRetrieval(retrieval);
    sending = true;
    error = "";
    lastProtectionNotice = contextProtectionNotice(payload.trimmedSources);
    changed();
    try {
      const response = await input.onSend({
        message: text, payload: payload.payload, provider: "llamacpp", model: "gemma-4-E2B-it-Q4_K_M", voiceSessionId: sessionId,
        historyCount: history.filter(item => item.role === "user").length, memoryCount: matches.length,
      }, [], retrieval);
      const exchangeId = response.conversationHistory?.exchanges.find(item => item.responseId === response.responseId)?.exchangeId;
      if (!exchangeId) throw new Error("La respuesta llegó, pero no pudo guardarse el historial para darle voz.");
      return { exchangeId };
    } finally {
      sending = false;
      changed();
    }
  }

  function dispatch(rawAction: unknown) {
    if (disposed || !rawAction || typeof rawAction !== "object" || !("type" in rawAction)) return false;
    const action = rawAction as { type: unknown; value?: unknown; key?: unknown; included?: unknown };
    const input = read();
    const sendPending = isSending(input.cloudPending);
    switch (action.type) {
      case "approveWorkspace":
      case "cancelWorkspace":
        void decideWorkspace(action.value, action.type === "approveWorkspace");
        return true;
      case "draft":
        if (!sendPending && !input.voice.active && typeof action.value === "string") setDraft(action.value);
        return true;
      case "history":
      case "memory":
      case "window":
        if (sendPending || input.voice.active || typeof action.included !== "boolean") return true;
        if (action.type === "history") { includeHistory = action.included; invalidateHybrid(); }
        if (action.type === "memory") {
          includeMemory = action.included;
          if (isLocal(input.provider)) localMemory.included = includeMemory;
          invalidateHybrid();
        }
        if (action.type === "window" && input.observationEnabled && input.foregroundContext) includeWindow = action.included;
        invalidateReview();
        break;
      case "review":
        if (avatarText && isPublicWebCommand(input.draft)) {
          review = null;
          error = "Abrí Conversación para autorizar una lectura web.";
          break;
        }
        if (!sendPending && !hybridPending && input.draft.trim() && !input.voice.active && !workspace) {
          error = "";
          if (includeMemory && input.provider==="llamacpp" && aliasQuestion.test(input.draft.trim())) {
            void previewAliases(input);
            break;
          }
          const topic = associationQuestion.exec(input.draft.trim())?.[1];
          if (includeMemory && input.provider === "llamacpp" && topic) {
            void findCandidates(input, episodes(input), topic.toLowerCase());
            break;
          }
          if (includeMemory && input.provider === "llamacpp" && correctionQuestion.test(input.draft.trim())) {
            const cards = correctionCards(input);
            if (cards.length > 4) {
              void findCandidates(input, cards);
              break;
            }
          }
          review = prepare(input);
          input.onMemoryRetrieval(review.retrieval);
        }
        break;
      case "cancelReview":
        if (!sendPending) invalidateReview();
        break;
      case "authorize":
        if (!workspace && !workspaceBusy) {
          workspaceReceipt = "";
          void authorize(input);
        }
        return true;
      case "hybrid":
        void runHybrid(input);
        return true;
      case "propose":
        if (typeof action.value === "string") void propose(input, action.value);
        return true;
      case "importance":
        if (typeof action.key === "string" && learning?.candidates.some(item => item.candidateId === action.key)
            && typeof action.value === "number" && Number.isInteger(action.value) && action.value >= 1 && action.value <= 5 && !learningPending) {
          importance[action.key] = action.value;
        }
        break;
      case "confirmLearning":
        if (typeof action.value === "string") void confirmLearning(input, action.value);
        return true;
      case "closeLearning":
        if (!learningPending) { learning = null; learningMessage = ""; }
        break;
      case "feedback":
        if (typeof action.key === "string" && (action.value === "helpful" || action.value === "not-helpful")) void rate(input, action.key, action.value);
        return true;
      case "openMemory": input.automaticLearning?.onOpen(); return true;
      case "openSettings": input.onOpenSettings(); return true;
      case "toggleObservation": void input.onToggleObservation(); return true;
      default: return false;
    }
    changed();
    return true;
  }

  function snapshot(external: ExternalView) {
    const input = read();
    const sendPending = isSending(input.cloudPending);
    const { history, matches, hybridActive } = context(input);
    const provider = input.status.providers.find(item => item.id === input.provider);
    const localInference = isLocal(input.provider);
    const configured = Boolean(provider?.configured);
    const newestExchangeId = input.messages.at(-1)?.exchangeId;
    const latest = input.showFullHistory ? input.messages : input.messages.slice(-12);
    const auto = input.automaticLearning;
    const automaticLabel = auto?.phase === "evaluating" ? "CEQIA está evaluando qué recordar…"
      : auto?.phase === "error" ? "No pudo evaluar este turno · revisa Memoria"
      : auto?.enabled ? `${input.provider === "llamacpp" ? "Aprendizaje automático activo" : "Aprendizaje preparado · usa Gemma local"} · ${auto.count} recuerdos`
      : auto ? "Aprendizaje automático pausado" : null;
    const reviewProvider = input.status.providers.find(item => item.id === review?.request.provider);
    const publicWeb = isPublicWebCommand(input.draft);
    const reviewView = review && {
      publicWeb,
      model: publicWeb ? "Fuente pública" : review.request.model,
      provider: publicWeb ? "Lectura web" : reviewProvider?.label ?? review.request.provider,
      local: !publicWeb && isLocal(review.request.provider),
      payload: publicWeb ? review.request.message : review.request.payload,
      canSend: !sendPending && !input.voice.active && input.desktopApp
        && (publicWeb || (configured && Boolean(review.request.model.trim()))),
      fragments: review.fragments.fragments.map(item => ({
        id: item.id, label: item.optional ? item.label + " · opcional" : item.label, included: item.included,
        characters: formatCount(item.characters), bytes: formatCount(item.utf8Bytes),
      })),
      separatorCharacters: formatCount(review.fragments.separatorCharacters),
      separatorBytes: formatCount(review.fragments.separatorUtf8Bytes),
      totalCharacters: formatCount(review.fragments.totalCharacters),
      totalBytes: formatCount(review.fragments.totalUtf8Bytes),
    };
    return {
      ...external, draft: input.draft, sending: sendPending, error, configured, desktopApp: input.desktopApp,
      protectionNotice: review?.protectionNotice ?? lastProtectionNotice,
      localInference, configuredProvider: provider?.label ?? input.provider,
      automaticLabel, includeHistory, includeMemory, includeWindow,
      observationEnabled: input.observationEnabled, windowProcess: input.foregroundContext?.processName ?? null,
      voiceBusy: input.voice.active, voicePending: input.voice.pending,
      statusLabel: input.voice.statusLabel || (sendPending ? "CEQIA está respondiendo"
        : error ? "Hay un problema que revisar"
        : review ? "Revisa el mensaje antes de enviarlo" : "Micrófono apagado"),
      statusTone: input.voice.statusLabel ? input.voice.statusTone : sendPending ? "busy" : error ? "error" : "idle",
      workspaceApproval: workspace && {
        id: workspace.request.requestId, label: workspace.label, details: workspace.details, busy: workspaceBusy,
      },
      workspaceReceipt,
      canReview: Boolean(input.draft.trim()) && !sendPending && !hybridPending && !input.voice.active && !workspace,
      review: reviewView, historyAvailable: history.length > 0, historyCount: history.filter(item => item.role === "user").length,
      memoryCount: input.memories.length, dormantCount: input.memories.filter(item => item.accessibilityStatus === "dormant").length,
      suppressedCount: input.memories.filter(item => item.suppressionStatus === "suppressed").length,
      memoryMatches: matches.map(match => ({
        title: match.memory.intention, rank: "rank" in match ? `#${match.rank}` : "studyHint" in match ? "—" : match.score.toFixed(3), reason: match.reason,
      })),
      hybridCount: !publicWeb && includeMemory && input.desktopApp && input.provider === "llamacpp" ? retrievalCandidates(input.draft, input.memories).length : 0,
      hybridActive, hybridPending, hybridElapsed: hybridActive && hybrid ? formatCount(hybrid.preview.elapsedMs) : null,
      messages: latest.map(item => ({
        id: item.id, role: item.role, text: item.text, model: item.model ?? null,
        time: Number.isFinite(Date.parse(item.createdAt)) ? time.format(new Date(item.createdAt)) : "",
        exchangeId: item.role === "assistant" && item.exchangeId === newestExchangeId ? item.exchangeId ?? null : null,
      })),
      canLearn: input.desktopApp && input.provider === "llamacpp",
      learningMessage, learningPending,
      learning: learning?.candidates.map(candidate => ({
        id: candidate.candidateId, title: candidate.intention, description: candidate.summary,
        score: learning?.model === "cronologia-local" ? "ACLARACIÓN VINCULADA" : `${memoryTypes[candidate.memoryType]} · ${Math.round(candidate.confidence * 100)}%`,
        evidence: candidate.evidence, importance: importance[candidate.candidateId] ?? 3,
        affects: (candidate.affects ?? []).map(item => {
          const channel = affectPalette.find(option => option.id === item.emotion);
          return { id: item.emotion, color: channel?.color ?? "", label: channel?.label ?? item.emotion,
            intensity: Math.round(item.intensity * 100), evidence: item.evidence };
        }),
      })) ?? null,
      retrievals: retrievals.flatMap(item => {
        const memory = locateFeedbackMemory(input.memories, item);
        return memory ? [{ key: item.key, title: memory.intention }] : [];
      }),
      feedbackPending,
    };
  }

  function observeRetrieval() {
    if (disposed) return;
    const input = read();
    if (input.voice.active || isSending(input.cloudPending)) return;
    const { matches, hybridActive } = context(input);
    const observation = prepareMemoryRetrieval(includeMemory ? matches : [], hybridActive ? "rank" : "lexical", Boolean(input.draft.trim()), input.draft.trim());
    const key = JSON.stringify(observation);
    if (key !== lastRetrieval) {
      lastRetrieval = key;
      input.onMemoryRetrieval(observation);
    }
  }

  function textReview() {
    const input = read();
    const provider = input.status.providers.find(item => item.id === input.provider);
    const available = input.desktopApp && (!avatarText || input.provider === "llamacpp")
      && Boolean(provider?.configured && input.model.trim());
    return { busy: isSending(input.cloudPending), error, available, engine: input.model,
      protectionNotice: review?.protectionNotice ?? lastProtectionNotice,
      payload: review?.request.payload, memoryCount: review?.request.memoryCount };
  }

  return { dispatch, snapshot, textReview, authorizeText: () => authorize(read()), processSpokenTurn, startVoiceSession, setVoiceDraft, invalidateReview, isSending,
    observeRetrieval, dispose: () => {
      disposed = true;
      if (workspace && !workspaceBusy) void cancelWorkspaceApproval(workspace).catch(() => undefined);
    } };
}
