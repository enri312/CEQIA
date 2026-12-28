import { repairDetail, validRepair, type StudyRepair } from "./study-repair";

export const selfStudyTracks = ["arithmetic", "algebra", "geometry", "trigonometry", "calculus", "linear-algebra", "probability", "statistics", "logic", "biblical-history", "emotional-intelligence", "empathy", "solidarity", "humility", "critical-thinking", "ethics", "ethics-specializations"] as const;
export type SelfStudyTrack = typeof selfStudyTracks[number];
export type SelfStudyDomain = "mathematics" | "biblical-history" | "emotional-intelligence" | "empathy" | "solidarity" | "humility" | "critical-thinking" | "ethics";
export type SelfStudyPhase = "idle" | "studying" | "preparing" | "waiting" | "consulting" | "checking" | "completed" | "partial" | "deferred" | "error" | "disabled";
const steps = { format: "formato", mean: "media", squares: "suma de cuadrados", divisor: "divisor", quotient: "cociente" };
type Procedure = { sample: number[]; mean: number; squares: number; divisor: number; variance: number };
type Practice = { finalError?: keyof typeof steps; firstMode?: "practice" | "recall" | "independent"; firstError: keyof typeof steps | null; passed: boolean; procedure?: Procedure };
export type SelfStudyRecord = {
  practice?: Practice[];
  repair?: StudyRepair;
  id: string;
  lessonId: string;
  track: SelfStudyTrack;
  domain: SelfStudyDomain;
  title: string;
  content: string;
  sourceUrl: string;
  sourceTitle: string;
  lessonSha256: string;
  studiedAt: string;
  attempts: number;
  passes: number;
  lastPassed: boolean;
  active: boolean;
};
export type SelfStudySnapshot = {
  schemaVersion: 1;
  enabled: boolean;
  biblicalTradition: "catholic";
  phase: SelfStudyPhase;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastError: string | null;
  retryLessonId?: string;
  records: SelfStudyRecord[];
};

export const selfStudyTrackLabels: Record<SelfStudyTrack, string> = {
  arithmetic: "Aritmética", algebra: "Álgebra", geometry: "Geometría", trigonometry: "Trigonometría",
  calculus: "Cálculo", "linear-algebra": "Álgebra lineal", probability: "Probabilidad", statistics: "Estadística", logic: "Lógica",
  "biblical-history": "Historia bíblica católica", "emotional-intelligence": "Psicología e inteligencia emocional", empathy: "Empatía", solidarity: "Solidaridad", humility: "Humildad", "critical-thinking": "Pensamiento crítico", ethics: "Ética", "ethics-specializations": "Ética · especializaciones",
};

const recordKeys = ["id", "lessonId", "track", "domain", "title", "content", "sourceUrl", "sourceTitle", "lessonSha256", "studiedAt", "attempts", "passes", "lastPassed", "active"];
const snapshotKeys = ["schemaVersion", "enabled", "biblicalTradition", "phase", "lastStartedAt", "lastCompletedAt", "lastError", "records"];
const phases: SelfStudyPhase[] = ["idle", "studying", "preparing", "waiting", "consulting", "checking", "completed", "partial", "deferred", "error", "disabled"];
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const validText = (value: unknown, maximum: number): value is string => typeof value === "string" && Boolean(value.trim()) && Array.from(value).length <= maximum;
const validDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const exactKeys = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const uint = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 0xffff_ffff;
function validSource(value: unknown) {
  if (!validText(value, 2048)) return false;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; }
  catch { return false; }
}

function validProcedure(value: unknown) {
  if (!object(value) || !exactKeys(value, ["sample", "mean", "squares", "divisor", "variance"])) return false;
  const xs = value.sample;
  if (!Array.isArray(xs) || xs.length !== 3 || !xs.every(x => Number.isInteger(x) && Math.abs(x) <= 1000000)) return false;
  const mean = (xs[0] + xs[1] + xs[2]) / 3;
  const squares = xs.reduce((sum,x) => sum + (x - mean) ** 2, 0);
  return Number.isInteger(mean) && value.mean === mean && value.squares === squares
    && value.divisor === 2 && value.variance === squares / 2;
}

function validPractice(r: Record<string, unknown>) {
  if (Object.hasOwn(r, "repair")) return exactKeys(r, [...recordKeys, "repair"]) && validRepair(r);
  if (!Object.hasOwn(r, "practice")) return exactKeys(r, recordKeys);
  const list = r.practice;
  return exactKeys(r, [...recordKeys, "practice"]) && r.lessonId === "statistics-3"
    && Array.isArray(list) && list.length > 0 && list.length <= 16 && uint(r.attempts) && list.length <= (r.attempts as number)
    && list.every(p => object(p) && typeof p.passed === "boolean"
      && (!Object.hasOwn(p, "firstMode") || ["practice", "recall", "independent"].includes(p.firstMode as string))
      && (!Object.hasOwn(p, "finalError") || (!p.passed && typeof p.finalError === "string" && Object.hasOwn(steps, p.finalError)))
      && exactKeys(p, ["firstError", "passed", ...(Object.hasOwn(p, "finalError") ? ["finalError"] : []), ...(Object.hasOwn(p, "firstMode") ? ["firstMode"] : []),
        ...(Object.hasOwn(p, "procedure") ? ["procedure"] : [])])
      && (!Object.hasOwn(p, "procedure") || (p.passed && validProcedure(p.procedure)))
      && (p.firstError === null ? p.passed : typeof p.firstError === "string" && Object.hasOwn(steps, p.firstError)))
    && list.at(-1).passed === r.lastPassed && uint(r.passes) && list.filter(p => p.passed).length <= (r.passes as number);
}

export function practiceDetail(record: SelfStudyRecord) {
  if (record.repair) return repairDetail(record.repair, record.attempts);
  const last = record.practice?.at(-1);
  if (!last) return "";
  if (!last.firstError) return last.firstMode === "recall" ? "al primer intento con memoria procedimental"
    : last.firstMode === "independent" ? "transferencia sin ayuda" : "al primer intento";
  return (last.passed ? "corregido con ayuda" : "requiere repaso") + " · primer fallo en " + steps[last.firstError]
    + (last.finalError && last.finalError !== last.firstError ? " · fallo final en " + steps[last.finalError] : "");
}

/** Validate the native contract before projecting externally sourced knowledge. */
export function parseSelfStudySnapshot(value: unknown): SelfStudySnapshot {
  if (!object(value) || !exactKeys(value, Object.hasOwn(value, "retryLessonId") ? [...snapshotKeys, "retryLessonId"] : snapshotKeys) || value.schemaVersion !== 1 || typeof value.enabled !== "boolean"
    || value.biblicalTradition !== "catholic" || !phases.includes(value.phase as SelfStudyPhase)
    || ![value.lastStartedAt, value.lastCompletedAt].every(date => date === null || validDate(date))
    || !(value.lastError === null || validText(value.lastError, 2000)) || !Array.isArray(value.records) || value.records.length > selfStudyTracks.length * 3) {
    throw Error("El autoestudio no tiene un formato válido.");
  }
  const ids = new Set<string>();
  for (const record of value.records) {
    if (!object(record) || !validPractice(record) || !validText(record.lessonId, 96) || !/^[a-z0-9-]+$/.test(record.lessonId)
      || record.id !== `study:${record.lessonId}` || ids.has(record.id as string) || !selfStudyTracks.includes(record.track as SelfStudyTrack)
      || record.domain !== (selfStudyTracks.indexOf(record.track as SelfStudyTrack) < 9 ? "mathematics" : record.track === "ethics-specializations" ? "ethics" : record.track)
      || !validText(record.title, 240) || !validText(record.content, 8000) || !validText(record.sourceTitle, 300) || !validSource(record.sourceUrl)
      || typeof record.lessonSha256 !== "string" || !/^sha256:[a-f0-9]{64}$/i.test(record.lessonSha256) || !validDate(record.studiedAt)
      || !uint(record.attempts) || !uint(record.passes) || record.attempts < 1 || record.passes > record.attempts
      || typeof record.active !== "boolean" || typeof record.lastPassed !== "boolean" || (record.lastPassed && record.passes === 0)) {
      throw Error("El autoestudio contiene una lección inválida o una materia fuera del alcance.");
    }
    ids.add(record.id as string);
  }
  if (Object.hasOwn(value, "retryLessonId") && (!value.enabled || typeof value.retryLessonId !== "string"
    || !["preparing","waiting","consulting","checking"].includes(String(value.phase))
    || !value.records.some(r => r.lessonId === value.retryLessonId && !r.lastPassed))) {
    throw Error("El repaso no corresponde a un error pendiente.");
  }
  return value as SelfStudySnapshot;
}

export const studyIsAvailable = (record: SelfStudyRecord) => record.active && record.lastPassed && record.passes > 0;

/** Only lessons with a passed latest exercise enter conversation retrieval. */
export function selfStudyForConversation(snapshot: Pick<SelfStudySnapshot, "records"> | null) {
  return (snapshot?.records ?? []).filter(studyIsAvailable).map(record => ({
    id: record.id, kind: "Autoestudio" as const, studyLearning: true, studyDomain: record.domain,
    studyState: "available" as const, studyPasses: record.passes,
    intention: `${selfStudyTrackLabels[record.track]} · ${record.title}`, summary: record.content,
    memoryType: "semantic" as const, startedAt: record.studiedAt, finishedAt: record.studiedAt,
    source: `${record.sourceTitle} · ${record.sourceUrl} · ${record.lessonSha256} · estudiado ${record.studiedAt}`,
  }));
}

/**
 * Every persisted study record can be inspected in the cognitive volume.
 * This projection is separate from conversation retrieval: failed exercises
 * and withdrawn lessons remain visible without becoming usable RAG knowledge.
 */
export function selfStudyForCognitiveVolume(snapshot: SelfStudySnapshot | null) {
  return (snapshot?.records ?? []).map(record => ({
    id: record.id, kind: "Autoestudio" as const, studyLearning: true,
    studyPasses: record.passes,
    studyState: (record.repair || record.practice?.length) && !record.lastPassed ? "review" as const : !record.active ? "withdrawn" as const
      : studyIsAvailable(record) ? "available" as const : "review" as const,
    intention: `${selfStudyTrackLabels[record.track]} · ${record.title}`, summary: record.repair
      ? record.content + "\nÚltimo intento · " + practiceDetail(record)
      : record.practice?.length
      ? record.content + "\nÚltimo intento · " + practiceDetail(record)
        + ". Aciertos al primer intento en el historial reciente · " + record.practice.filter(p => !p.firstError).length + "/" + record.practice.length
        + (["recall", "independent"] as const).map(mode => {
          const trials = record.practice!.filter(p => p.firstMode === mode);
          return trials.length ? ". " + (mode === "recall" ? "Con memoria" : "Transferencia sin ayuda")
            + " · " + trials.filter(p => !p.firstError).length + "/" + trials.length : "";
        }).join("")
        + (record.practice.at(-1)?.procedure ? ". Procedimiento verificado · media, suma de cuadrados, divisor y varianza." : "")
      : record.content,
    memoryType: "semantic" as const, finishedAt: record.studiedAt,
    source: `${record.sourceTitle} · ${record.sourceUrl} · ${record.lessonSha256} · estudiado ${record.studiedAt}`,
  }));
}
