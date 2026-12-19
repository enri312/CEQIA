import { calendarDate, calendarDayAfter, historicalComparison, historicalQuestion, localCalendarDay, normalizeCalendarDate } from "./memory-dates";
import { approvedCauseChoice, causeTextKey, clarificationMatchesCause, matchCauseVersion, possibleCauseVersions, splitFactCause } from "./timeline-causes";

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
  causeClarification?: { scope: string; detail: string; evidenceChanged: boolean };
  includeHistory: boolean;
  includeAssistantDialogue?: boolean;
  recentHistory: PayloadMessage[];
  includeMemory: boolean;
  citeMemories?: boolean;
  sharedReference?: string;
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

// Only the local Rust verifier sees these disputed values. Never add them to the model prompt.
export type LocalVersion = { ref: number; title: string; value: string };
export type CloudPayloadReview = {
  localVersions?: LocalVersion[];
  payload: string;
  causeFollowup?: { scope: string };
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

// Compare only a named subject and one supported fact. Different values in
// unrelated fields, historical entries and alternatives are not disagreements.
const codedValue = String.raw`\b([A-ZÁÉÍÓÚÑ]{2,}[0-9]*-\d+)\b`;
const crossTitleFacts = [
  { field: /\b(?:fecha|qu[eé] d[ií]a)\b/iu, evidence: /\b(?:fecha|se (?:har[aá] el|reprogram[oó] para el))/iu, value: new RegExp("\\b(?:fecha\\b[^.!?;]{0,45}?\\b(?:es|era|ser[aá]|queda para)|se (?:har[aá] el|reprogram[oó] para el))\\s+(?:el\\s+)?(" + calendarDate + ")", "iu"), dateValue: true },
  { field: /\bsala\b/iu, value: new RegExp(String.raw`\bsala\s+${codedValue}`, "iu") },
  { field: /\bmodelo\b/iu, value: new RegExp(String.raw`\bmodelo\b[^.!?;]{0,75}?\b(?:es|era|figura como|pas[aó] a ser|qued[aó] como)\s+${codedValue}`, "iu") },
  { field: /\b(?:respaldo|resguardo|copia de seguridad)\b/iu, value: new RegExp(String.raw`\barchivo\s+${codedValue}`, "iu") },
  { field: /\bqui[eé]n autoriz[oó](?!\p{L})/iu, evidence: /\bautoriz[oó](?!\p{L})/iu, value: /(?:^|[.!?]\s+)(\p{Lu}\p{L}+(?: \p{Lu}\p{L}+)?)\s+autorizó(?!\p{L})/u },
];
const previousOrAlternative = /\b(?:no (?:es|ser[aá]|se har[aá]|autoriz[oó])|anterior(?:es|mente)?|antigu[oa]s?|hist[oó]ric[oa]s?|alternativ[oa]s?|tentativ[oa]s?|reemplazad[oa]s?|revocad[oa]s?)\b/iu;
const subjectPattern = /\b(proyecto|reuni[oó]n|taller|equipo|informe|sensor|notebook|entrega de)\s+([\p{L}][\p{L}\p{N}-]*)/giu;

function namedSubjects(text: string) {
  return new Set([...text.normalize("NFC").matchAll(subjectPattern)]
    .filter(match => /^\p{Lu}/u.test(match[2])).map(match => `${match[1].normalize("NFD").replace(/\p{M}/gu, "")} ${match[2]}`.toLowerCase()));
}

const effectStart = /\b(?:desde|a partir del?|(?:entr[oó] en vigor|con efecto) el)\s+(?:el\s+)?(?:d[ií]a\s+)?/iu;
const effectEnd = /\bhasta\s+(?:el\s+)?(?:d[ií]a\s+)?/iu;
const datedChange = /^\s*el\s+(?:d[ií]a\s+)?/iu;
const changedOnDate = /\b(?:se traslad[oó]|se reprogram[oó]|pas[oó] a ser|qued[oó] (?:como|en))(?!\p{L})/iu;
const datePrefix = new RegExp("^(" + calendarDate + ")", "iu");
const negatedFact = /\bno (?:es|era|ser[aá]|se (?:har[aá]|traslad[oó]|reprogram[oó])|autoriz[oó])(?!\p{L})/iu;
const changedInForce = /\b(?:ahora|se traslad[oó]|se reprogram[oó]|pasa a ser|queda como|queda en)(?!\p{L})/iu;
const pendingFact = /\b(?:podr[ií]a|si se aprueba|si se confirma|propuest[oa]|a confirmar|por confirmar)\b/iu;

function effectiveDay(clause: string, cue: RegExp) {
  const marker = cue.exec(clause);
  if (!marker) return undefined;
  const date = datePrefix.exec(clause.slice(marker.index + marker[0].length))?.[1];
  return date ? normalizeCalendarDate(date) : "";
}

function collectFactEvidence(draft: string, memories: PayloadMemory[], history: boolean) {
  const facts = crossTitleFacts.filter(rule => rule.field.test(draft));
  const action = !history && /^¿?qui[eé]n (aprobó|revisó|firmó|solicitó|entregó)(?!\p{L})/iu.exec(draft.trim())?.[1];
  if (action) {
    facts.push({ field: new RegExp(action, "iu"), value: new RegExp(String.raw`^(?:Corrección (?:confirmada|aprobada):\s*)?(\p{Lu}\p{L}+(?: \p{Lu}\p{L}+){0,2})\s+${action}(?!\p{L})`, "u") });
  }
  const subjects = namedSubjects(draft);
  if (facts.length !== 1 || subjects.size !== 1) return undefined;
  const [subject] = subjects;
  const rule = facts[0];
  return memories.flatMap((memory, index) => {
    if (!semanticEvidenceTopic(memory)) return [];
    const summary = promptReferencePrefix(memory.summary ?? "").trim();
    const title = promptReferencePrefix(memory.intention);
    const names = namedSubjects(`${title} ${summary}`);
    const field = rule.evidence ?? rule.field;
    if (names.size !== 1 || !names.has(subject)) return [];
    const clauses = summary.split(/[;\n]|(?<=[.!?])\s+/u);
    return clauses.flatMap((original, i) => {
      const { fact: clause, cause } = history
        ? splitFactCause(original, clauses[i + 1] ?? "")
        : { fact: original, cause: undefined };
      if (!field.test(clause) && !field.test(title)) return [];
      // A second sentence can describe a different action or deadline.
      if (!history && (rule.dateValue || /^¿?qui[eé]n /iu.test(draft.trim()))
        && !namedSubjects([title, clause].join(" ")).has(subject)) return [];
      if (negatedFact.test(clause)) return [];
      const values = new Map([...clause.matchAll(new RegExp(rule.value, rule.value.flags + "g"))].map(match => {
        const display = rule.dateValue ? normalizeCalendarDate(match[1]) : match[1];
        return [display.toLowerCase(), display];
      }));
      const effect = effectiveDay(clause, effectStart)
        ?? (changedOnDate.test(clause) ? effectiveDay(clause, datedChange) : undefined);
      const end = effectiveDay(clause, effectEnd);
      const doubtful = effect === "" || end === "" || (effect && end && end < effect)
        || values.has("") || values.size > 1 || unresolvedEvidence.test(clause) || pendingFact.test(clause)
        || /^\s*(?:ese dato|esa versi[oó]n|todav[ií]a)\b[^.]*\b(?:sin confirmar|en revisi[oó]n|pendiente)\b/iu.test(clauses[i + 1] ?? "");
      const current = explicitCorrection.test(clause) || changedInForce.test(clause);
      if (!values.size || (!history && !current && !effect && !doubtful && previousOrAlternative.test(`${title} ${clause}`))) return [];
      const strength = !doubtful && (current || effect) ? effect ?? "undated" : undefined;
      const linkedCause = cause && crossTitleFacts.filter(fact => (fact.evidence ?? fact.field).test(clause)).length <= 1
        ? cause : undefined;
      const approved = approvedCauseChoice(clauses[i + 1] ?? "", memory.source);
      return [...values].map(([value, display]) => ({
        index, value, display, strength, doubtful, effect, end, current, clause: clause.trim(), cause: linkedCause, approved,
      }));
    });
  });
}

type FactEvidence = NonNullable<ReturnType<typeof collectFactEvidence>>[number];

function historicalCandidates(comparable: FactEvidence[], day: string) {
  comparable = comparable.filter(entry => !entry.approved);
  const eligible = comparable.filter(entry => entry.effect && entry.effect <= day);
  const latest = eligible.filter(entry => !entry.doubtful).map(entry => entry.effect).sort().at(-1);
  const active = eligible.filter(entry => !entry.doubtful && entry.effect === latest && (!entry.end || entry.end >= day));
  const uncertainty = comparable.filter(entry =>
    (entry.doubtful || (entry.current && !entry.effect))
    && (!entry.effect || (entry.effect <= day && (!latest || entry.effect >= latest)))
    && (!entry.end || entry.end >= day));
  const contenders = [...active, ...uncertainty];
  const values = new Set(contenders.map(entry => entry.value));
  return { eligible, latest, active, uncertainty, contenders, values };
}

type HistoricalDate = { day: string; factQuestion: string };

function compareMemoryFacts(draft: string, memories: PayloadMemory[], date?: HistoricalDate) {
  const labels = new Map<number, "conflict" | "replaced" | "future" | "historical-gap">();
  const chosen = new Map<number, string>();
  const result: { labels: typeof labels; chosen: typeof chosen; versions?: FactEvidence[]; historicalDay?: string; historicalGap?: boolean; value?: string } = { labels, chosen };
  if ((!date && !draft.trimEnd().endsWith("?")) || draft.split("?").length > 2
    || /\b(?:y|o)\s+(?:a\s+|en\s+)?(?:qu[eé]|cu[aá]l|qui[eé]n|cu[aá]ndo|d[oó]nde|cu[aá]nt[oa])\b/iu.test(draft)) return result;
  const today = localCalendarDay(new Date());
  const history = date ?? historicalQuestion(draft, today);
  if (!history && /\b(?:era|anterior|antes|original|inicial)\b|\d{4}-\d{2}-\d{2}/iu.test(draft)) return result;
  const entries = collectFactEvidence(history?.factQuestion ?? draft, memories, Boolean(history));
  if (!entries) return result;
  const day = history?.day ?? today;
  if (history) result.historicalDay = day;
  const comparable = history ? entries : entries.filter(entry => {
    if (!entry.effect || entry.effect <= day) return true;
    labels.set(entry.index, "future");
    return false;
  }).filter(entry => !entry.approved);
  if (history) {
    const { eligible, active, contenders, values } = historicalCandidates(comparable, day);
    const validDay = day && day <= today;
    if (validDay && active.length && values.size === 1 && !values.has("")) {
      result.value = active[0].display;
      for (const entry of comparable) labels.set(entry.index, entry.effect && entry.effect > day ? "future" : "replaced");
      for (const entry of active) {
        labels.delete(entry.index);
        chosen.set(entry.index, entry.clause);
      }
    } else if (validDay && values.size >= 2 && new Set(contenders.map(entry => entry.index)).size >= 2) {
      // Put distinct versions first so limiting the payload cannot hide disagreement.
      const first = contenders[0];
      const different = contenders.find(entry => entry.index !== first.index && entry.value !== first.value);
      // Use two separate fichas when possible. Several clauses in one ficha
      // can disagree even when a second ficha only corroborates one of them.
      const pair = different ? [first, different] : contenders;
      for (const entry of pair) labels.set(entry.index, "conflict");
      for (const entry of contenders) labels.set(entry.index, "conflict");
      for (const entry of comparable) if (!labels.has(entry.index)) labels.set(entry.index, "historical-gap");
    } else {
      result.historicalGap = true;
      const ordered = [...eligible].sort((a, b) => (b.effect ?? "").localeCompare(a.effect ?? ""));
      for (const entry of [...ordered, ...comparable]) labels.set(entry.index, "historical-gap");
    }
    return result;
  }
  // A recording date does not establish when the fact took effect.
  const strongest = comparable.filter(entry => entry.strength);
  const latestDay = strongest.map(entry => entry.strength!).filter(date => date !== "undated").sort().at(-1);
  const candidates = strongest.filter(entry => entry.strength === latestDay || entry.strength === "undated");
  const winningValues = new Set(candidates.map(entry => entry.value));
  const winner = winningValues.size === 1 ? candidates[0]?.value : undefined;
  if (winner && !comparable.some(entry => entry.doubtful && entry.value !== winner)) {
    const supporting = new Set(candidates.map(entry => entry.index));
    for (const entry of candidates) {
      labels.delete(entry.index);
      chosen.set(entry.index, entry.clause);
    }
    for (const entry of comparable) {
      if (entry.value !== winner && !supporting.has(entry.index)) labels.set(entry.index, "replaced");
    }
  } else if (new Set(comparable.map(entry => entry.value)).size >= 2) {
    for (const entry of comparable) labels.set(entry.index, "conflict");
  } else {
    for (const entry of comparable) {
      if (entry.doubtful) labels.set(entry.index, "conflict");
      else if (labels.get(entry.index) === "future") {
        labels.delete(entry.index);
        chosen.set(entry.index, entry.clause);
      }
    }
  }
  result.versions = comparable.filter(entry => labels.get(entry.index) === "conflict");
  return result;
}

type PossibleCause = NonNullable<ReturnType<typeof possibleCauseVersions>>;
type CauseReview = {
  day: string;
  decision: "confirmed" | "discarded";
  pending: boolean;
  index: number;
  text: string;
  ambiguous?: boolean;
  alternatives?: { missing: PossibleCause["missing"]; candidates: { text: string; refs: number[] }[] };
  savedClarifications?: { text: string; refs: number[]; candidateRefs: number[] }[];
};
type CauseVersion = {
  text: string;
  refs: number[];
  status?: "confirmed" | "discarded" | "uncertain";
  reviews?: CauseReview[];
  originals?: { text: string; refs: number[] }[];
};

type HistoricalCause = {
  state: "documented" | "uncertain" | "missing" | "reviewed";
  text?: string;
  refs: number[];
  versions?: CauseVersion[];
};

type HistoricalPoint = {
  day: string;
  state: "confirmed" | "conflict" | "uncertain" | "gap" | "invalid" | "future";
  value?: string;
  refs: number[];
  clauses: { index: number; text: string }[];
  key: string;
  cause?: HistoricalCause;
};

function explainHistoricalChange(entries: FactEvidence[], point: HistoricalPoint, today: string): HistoricalCause {
  const reports = entries.flatMap(entry => {
    if (!entry.cause || entry.effect !== point.day) return [];
    const review = entry.cause.revision;
    if (review && (review.day <= point.day || review.day > today)) return [];
    const matches = point.state === "confirmed"
      ? entry.value === point.value?.toLowerCase()
      : point.refs.includes(entry.index);
    return matches ? [{ ...entry.cause, doubtful: entry.cause.doubtful || Boolean(entry.doubtful), index: entry.index }] : [];
  });
  const refs = [...new Set(reports.map(report => report.index))];
  if (!reports.length) return { state: "missing", refs };
  const variants = new Map<string, CauseVersion>();
  const hasReviews = reports.some(report => report.revision);
  const originalsByKey = new Map<string, { text: string; refs: number[] }[]>();
  for (const report of reports.filter(report => !report.revision)) {
    const key = causeTextKey(report.text, true);
    const originals = originalsByKey.get(key) ?? [];
    const sameText = originals.find(original => original.text === report.text);
    if (!sameText) originals.push({ text: report.text, refs: [report.index] });
    else if (!sameText.refs.includes(report.index)) sameText.refs.push(report.index);
    originalsByKey.set(key, originals);
  }
  const originalKeys = [...originalsByKey.keys()];
  for (const report of reports) {
    const exact = causeTextKey(report.text, hasReviews);
    const matched = report.revision && originalKeys.length ? matchCauseVersion(report.text, originalKeys) : exact;
    const key = matched ?? "unlinked:" + exact;
    const version = variants.get(key) ?? { text: report.text, refs: [] };
    if (report.revision) {
      const pending = point.state !== "confirmed" || report.doubtful || !matched;
      const possible = matched ? undefined : possibleCauseVersions(report.text, originalKeys);
      const alternatives = possible && {
        missing: possible.missing,
        candidates: possible.keys.flatMap(key => originalsByKey.get(key) ?? []),
      };
      (version.reviews ??= []).push({
        ...report.revision, pending, index: report.index, text: report.text,
        ambiguous: matched ? undefined : true, alternatives,
      });
    } else {
      if (!version.refs.length) version.text = report.text;
      if (!version.refs.includes(report.index)) version.refs.push(report.index);
      if (hasReviews) version.originals = originalsByKey.get(key);
    }
    variants.set(key, version);
  }
  if (hasReviews) {
    const pending = [...variants.values()].flatMap(version => version.reviews ?? [])
      .filter(review => review.ambiguous && review.alternatives);
    for (const entry of entries) {
      if (!entry.approved || entry.doubtful || point.state !== "confirmed"
          || entry.effect !== point.day || entry.value !== point.value?.toLowerCase()) continue;
      const approval = entry.approved;
      const matching = pending.filter(review => review.day === approval.day && review.text === approval.review);
      if (matching.length !== 1) continue;
      const [review] = matching;
      const candidateRefs = review.alternatives!.candidates.filter(candidate => candidate.text === approval.text)
        .flatMap(candidate => candidate.refs);
      if (!candidateRefs.length) continue;
      const saved = review.savedClarifications ??= [];
      const existing = saved.find(choice => choice.text === approval.text);
      if (!existing) saved.push({ text: approval.text, refs: [entry.index], candidateRefs });
      else if (!existing.refs.includes(entry.index)) existing.refs.push(entry.index);
      if (!refs.includes(entry.index)) refs.push(entry.index);
    }
    for (const version of variants.values()) {
      version.reviews?.sort((left, right) => left.day.localeCompare(right.day));
      const decisive = version.reviews?.filter(review => !review.pending) ?? [];
      const latestDay = decisive.at(-1)?.day;
      const latest = new Set(decisive.filter(review => review.day === latestDay).map(review => review.decision));
      version.status = latest.size === 1 ? decisive.at(-1)?.decision : "uncertain";
    }
    return { state: "reviewed", refs, versions: [...variants.values()] };
  }
  if (point.state === "confirmed" && variants.size === 1 && reports.every(report => !report.doubtful)) {
    return { state: "documented", text: reports[0].text, refs };
  }
  return {
    state: "uncertain", refs,
    versions: [...variants.values()],
  };
}

function describeHistoricalDay(entries: FactEvidence[], day: string, today: string): HistoricalPoint {
  const point: HistoricalPoint = { day, state: "gap", refs: [], clauses: [], key: "gap" };
  if (!day || day > today) return { ...point, state: day ? "future" : "invalid" };
  const { active, values, contenders, uncertainty, eligible, latest } = historicalCandidates(entries, day);
  if (active.length && values.size === 1 && !values.has("")) {
    const [record] = active.sort((left, right) =>
      (right.end ?? "9999-12-31").localeCompare(left.end ?? "9999-12-31"));
    return {
      ...point, state: "confirmed", value: record.display, key: "confirmed:" + record.value,
      refs: [record.index], clauses: [{ index: record.index, text: record.clause }],
    };
  }
  const distinct = [...values].filter(Boolean).sort();
  if (distinct.length >= 2 || uncertainty.some(record => record.effect)) {
    const state = distinct.length >= 2 ? "conflict" : "uncertain";
    return {
      ...point, state, key: JSON.stringify([state, distinct, values.has("")]),
      refs: [...new Set(contenders.map(record => record.index))],
    };
  }
  const related = eligible.filter(record => !record.doubtful && record.effect === latest)
    .sort((left, right) => (right.end ?? "").localeCompare(left.end ?? ""))[0]
    ?? eligible.sort((left, right) => (right.effect ?? "").localeCompare(left.effect ?? ""))[0]
    ?? entries[0];
  return { ...point, refs: related ? [related.index] : [] };
}

function compareHistoricalDates(draft: string, memories: PayloadMemory[]) {
  const today = localCalendarDay(new Date());
  const comparison = historicalComparison(draft, today);
  if (!comparison || draft.split("?").length > 2) return undefined;
  const entries = collectFactEvidence(comparison.factQuestion, memories, true);
  if (!entries) return undefined;
  const dates = comparison.days.map(day => describeHistoricalDay(entries, day, today));
  const [first, last] = dates;
  const changes: HistoricalPoint[] = [];
  if (first.day && first.day < last.day && last.day <= today) {
    const boundaries = new Set(entries.flatMap(entry => [
      entry.effect, entry.end ? calendarDayAfter(entry.end) : undefined,
    ]).filter((day): day is string => Boolean(day && day > first.day && day <= last.day)));
    let previous = first;
    for (const day of [...boundaries].sort()) {
      const current = describeHistoricalDay(entries, day, today);
      if (current.key !== previous.key) changes.push({ ...current, cause: explainHistoricalChange(entries, current, today) });
      previous = current;
    }
  }
  return { dates, changes };
}

export function rankHistoricalMemoryIndexes(draft: string, memories: PayloadMemory[]) {
  const comparison = compareHistoricalDates(draft, memories);
  if (comparison) return [...new Set(
    [...comparison.dates, ...comparison.changes].flatMap(date => [...date.refs, ...(date.cause?.refs ?? [])]),
  )];
  if (!historicalQuestion(draft, localCalendarDay(new Date()))) return undefined;
  const { historicalDay, labels, chosen } = compareMemoryFacts(draft, memories);
  if (historicalDay === undefined) return undefined;
  if (chosen.size) return [...chosen.keys()];
  const conflicts = [...labels].filter(([, label]) => label === "conflict").map(([index]) => index);
  return conflicts.length ? conflicts : labels.size ? [...labels.keys()] : undefined;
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
    return `- [${memory.ownerReviewed ? "CORRECCIÓN DEL PROPIETARIO" : "DECLARACIÓN DE CARLOS · SELECCIÓN AUTOMÁTICA · SIN REVISIÓN MANUAL"}] Carlos declaró (el «yo» de la cita es de Carlos, no de CEQIA): ${quote(memory.summary || memory.intention)}. Fuente: ${quote(memory.source || "conversación local")}`;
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
    ? "DIÁLOGO RECIENTE AUTORIZADO · LAS RESPUESTAS DE CEQIA NO SON EVIDENCIA FACTUAL"
    : "HISTORIAL LOCAL AUTORIZADO · SOLO MENSAJES DEL PROPIETARIO";
  const quoteHistory = quote("history");
  const historyLines = history.map(item => {
    const author = item.role === "assistant" ? "CEQIA (respuesta anterior no verificada)"
      : input.includeAssistantDialogue ? "Carlos" : "Carlos Nuñez";
    return `${author}: ${quoteHistory(item.text)}`;
  });
  const quoteWindow = quote("window");
  const authorizedMemories = input.includeMemory ? input.memories : [];
  const followup = input.causeClarification;
  const scope = followup?.scope ?? input.draft;
  const comparison = input.includeMemory && input.citeMemories ? compareHistoricalDates(scope, authorizedMemories) : undefined;
  const pendingReviews = comparison?.changes.flatMap(point => (point.cause?.versions ?? []).flatMap(version =>
    (version.reviews ?? []).filter(review => review.alternatives?.candidates.length).map(review => ({ point, review })))) ?? [];
  const matches = followup && pendingReviews.flatMap(({ point, review }) => {
    const candidates = review.alternatives?.candidates.filter(candidate => clarificationMatchesCause(followup.detail, candidate.text)) ?? [];
    // Several fichas may describe the same candidate. A choice still has to
    // identify one original cause and one pending review.
    const distinct = new Map(candidates.map(candidate => [causeTextKey(candidate.text, true), candidate.text]));
    return [...distinct.values()].map(text => ({ day: point.day, reviewRef: review.index + 1, text, fact: point.clauses[0]?.text }));
  });
  const clarification = followup && (followup.evidenceChanged
    ? { status: "stale" }
    : matches?.length === 1 ? { status: "matched", ...matches[0] } : { status: "pending" });
  const { labels: factLabels, chosen, versions, historicalDay, historicalGap } = compareMemoryFacts(comparison ? "" : input.draft, authorizedMemories);
  // Never recover values hidden by a correction, historical scope or a trimmed reference.
  const localVersions = input.citeMemories && !comparison && historicalDay === undefined
    ? versions?.flatMap(entry => {
        const memory = authorizedMemories[entry.index]!;
        if (!entry.display || promptReferencePrefix(memory.intention) !== memory.intention
          || promptReferencePrefix(memory.summary ?? "") !== memory.summary) return [];
        return [{ ref: entry.index + 1, title: memory.intention, value: entry.display }];
      }) : undefined;
  const reviewPoints = (points: HistoricalPoint[]) => JSON.stringify(points.map(({ day, state, value, refs, cause }) => ({
    day, state, value, refs: refs.map(index => index + 1),
    cause: cause && {
      ...cause, refs: cause.refs.map(index => index + 1),
      versions: cause.versions?.map(version => ({
        ...version, refs: version.refs.map(index => index + 1),
        reviews: version.reviews?.map(({ index, alternatives, savedClarifications, ...review }) => ({
          ...review, ref: index + 1,
          alternatives: alternatives && {
            ...alternatives, candidates: alternatives.candidates.map(candidate => ({
              ...candidate, refs: candidate.refs.map(index => index + 1),
            })),
          },
          savedClarifications: savedClarifications?.map(({ text, refs, candidateRefs }) => ({
            text, refs: refs.map(index => index + 1), candidateRefs: candidateRefs.map(index => index + 1),
          })),
        })),
        originals: version.originals?.map(original => ({ ...original, refs: original.refs.map(index => index + 1) })),
      })),
    },
  })));
  const comparisonLine = comparison
    ? "COMPARACIÓN DE VIGENCIA " + reviewPoints(comparison.dates) + "\n"
      + "CRONOLOGÍA DE VIGENCIA " + reviewPoints(comparison.changes) + "\n"
      + (clarification ? "ACLARACIÓN DE CAUSA " + JSON.stringify(clarification) + "\n" : "")
    : "";
  const provisionalTopics = new Set<string>();
  authorizedMemories.forEach(memory => {
    const topic = semanticEvidenceTopic(memory);
    if (topic && [topic, promptReferencePrefix(memory.summary ?? "")].some(value => unresolvedEvidence.test(value))) {
      provisionalTopics.add(topic);
    }
  });
  const provisionalGuidance = (provisionalTopics.size || [...factLabels.values()].includes("conflict"))
    ? "Si el dato pedido corresponde a un TEMA SIN CONFIRMACIÓN, indica «No consta» y aclara que hay versiones pendientes. Usa un dato vigente si una corrección explícita lo confirma.\n"
    : "";
  const historicalGuidance = historicalGap
    ? (historicalDay ? "VIGENCIA HISTÓRICA SIN RESPALDO\nNo consta qué dato regía en el día consultado.\n"
      : "FECHA HISTÓRICA INDETERMINADA\nPedí una única fecha de calendario válida.\n")
    : historicalDay ? "Respondé para el día solicitado (" + historicalDay + "). Citá la ficha con evidencia para ese día.\n" : "";
  const correctionGuidance = historicalDay === undefined && [...factLabels.values()].some(label => label === "replaced" || label === "future")
    ? "Usa el dato vigente. Una ficha marcada DATO REEMPLAZADO es un antecedente. Una ficha de VIGENCIA FUTURA todavía no confirma un dato actual.\n"
    : "";
  const citationGuidance = input.citeMemories && authorizedMemories.length
    ? "Cita cada dato tomado de recuerdos al final de su frase con la marca exacta de su ficha, por ejemplo [F1]. Usa solo marcas de las fichas que respalden el dato. Cita la ficha vigente si hay una corrección. Si las fichas de ese dato discrepan, di que hay versiones distintas, que no hay un dato confirmado y cita ambas marcas.\n"
    : "";
  const memories = authorizedMemories.map((memory, index) => {
    const label = factLabels.get(index);
    const conflict = label === "conflict";
    const provisional = (conflict || provisionalTopics.has(semanticEvidenceTopic(memory)))
      && !explicitCorrection.test(promptReferencePrefix(memory.summary ?? "").trim());
    const quoteMemory = (value: string) => quoteReference(value, () => {
      trimmedSources.add("memory");
      trimmedMemoryIndexes.add(index);
    });
    const comparedClauses = comparison
      ? [...comparison.dates, ...comparison.changes].flatMap(point =>
        point.clauses.filter(clause => clause.index === index).map(clause => clause.text))
      : [];
    const formatted = comparison
      ? (comparedClauses?.length
        ? formatMemory({ ...memory, summary: [...new Set(comparedClauses)].join(" "), nextStep: undefined }, false, quoteMemory)
        : "- [FICHA REVISADA PARA LA COMPARACIÓN] " + quoteMemory(memory.intention) + ".")
      : label === "historical-gap"
      ? "- [VIGENCIA HISTÓRICA SIN RESPALDO] " + quoteMemory(memory.intention) + ": no permite establecer el dato para el día consultado."
      : label === "replaced"
      ? `- [DATO REEMPLAZADO] ${quoteMemory(memory.intention)}: ver la corrección confirmada.`
      : label === "future"
        ? `- [VIGENCIA FUTURA] ${quoteMemory(memory.intention)}: el cambio empieza después del día consultado.`
        : formatMemory(chosen.has(index) ? { ...memory, summary: chosen.get(index), nextStep: undefined } : memory, provisional, quoteMemory);
    const marker = conflict ? "[CONFLICTO DEL DATO PEDIDO] " : "";
    return input.citeMemories ? `- [F${index + 1}] ${quoteMemory(memory.intention)} ${marker}${formatted.slice(2)}` : formatted;
  });
  const association = input.citeMemories && input.sharedReference && memories.length === 2
    && !comparison && !historicalGuidance && !trimmedMemoryIndexes.size
    && /^(?:expediente|pedido|contrato|lote|caso) [A-Z]{2,12}-\d{2,10}$/u.test(input.sharedReference)
    ? 'REFERENCIA COMPARTIDA ' + input.sharedReference + '\nCoincidencia sin confirmar. Cita ambas fichas sin inferir causalidad.\n' : "";
  const roleGuidance = memories.length && /\ba\s+qui[eé]n\b/iu.test(input.draft) && /\b(?:pidi[oó]|encarg[oó]|solicit[oó])(?![\p{L}\p{N}])/iu.test(input.draft)
    ? "Lee el sujeto del verbo de la ficha para identificar al solicitante y el sujeto de la acción subordinada para identificar a quien debía atender el pedido. Responde sin omitir al destinatario. No uses el saludo para deducir roles.\n" : "";
  const memoryGuidance = input.includeMemory && input.memories.some(memory => memory.automaticLearning && !memory.studyLearning)
    ? "Una declaración de Carlos es evidencia de lo que te contó, no de un hecho externo. Si contiene el dato pedido, responde con ese dato y atribúyelo: «según me dijiste».\n"
    : "";
  const fragments = [
    fragment("history", "Historial reciente", true, historyLines.length ? [historyHeader, ...historyLines].join("\n") : null),
    fragment("memory", "Recuerdos relevantes", true, memories.length || comparisonLine
      ? `RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n${association}${comparisonLine}${historicalGuidance}${citationGuidance}${correctionGuidance}${provisionalGuidance}${roleGuidance}${memoryGuidance}${memories.join("\n")}`
      : null),
    fragment("window", "Ventana actual", true, input.includeWindow && input.observationEnabled && input.foregroundContext
      ? `VENTANA AUTORIZADA\nPrograma: ${quoteWindow(input.foregroundContext.processName)}\nTítulo: ${quoteWindow(input.foregroundContext.windowTitle)}`
      : null),
    fragment("message", "Mensaje actual", false, `MENSAJE ACTUAL\nCarlos Nuñez → CEQIA:\n${input.draft.trim()}`),
  ];
  const included = fragments.filter((item) => item.content !== null);
  const payload = included.map((item) => item.content).join("\n\n");
  const separator = "\n\n".repeat(Math.max(0, included.length - 1));

  return {
    payload,
    ...(localVersions?.length ? { localVersions } : {}),
    ...(pendingReviews.length && (!clarification || clarification.status === "pending") ? { causeFollowup: { scope } } : {}),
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
