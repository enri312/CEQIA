import { describe, expect, it } from "vitest";
import { parseSelfStudySnapshot, selfStudyForConversation, selfStudyForCognitiveVolume, type SelfStudyRecord, type SelfStudySnapshot } from "./self-study";
import { retrieveMemories } from "./memory-retrieval";
import { selectReinforceableMemoryIds } from "./memory-consolidation";
import { buildCloudPayload } from "../conversation/cloud-payload";
import { buildCognitiveMemoryNodes } from "./cognitive-memory";
import { buildCognitiveVolumeGraph } from "../cognitive/cognitive-volume";
import { buildBrainSnapshot } from "../cognitive/brain";
import { beginMemoryRetrieval, completeMemoryRetrieval, prepareMemoryRetrieval } from "./retrieval-observation";
import { createVolumeLearningCheckpoint, diffVolumeLearningCheckpoints } from "../cognitive/volume-learning";
import { buildMemoryCatalog } from "./memory-catalog";
import type { MemorySession } from "./memory-record";

const record: SelfStudyRecord = {
  id: "study:arithmetic-fractions", lessonId: "arithmetic-fractions", domain: "mathematics", track: "arithmetic",
  title: "Fracciones equivalentes", content: "Multiplicar numerador y denominador por el mismo número distinto de cero conserva la fracción.",
  sourceUrl: "https://example.org/mathematics/fractions", sourceTitle: "Fuente sintética de matemáticas",
  lessonSha256: `sha256:${"a".repeat(64)}`, studiedAt: "2026-11-10T12:00:00Z", attempts: 2, passes: 1, lastPassed: true, active: true,
};
const snapshot: SelfStudySnapshot = {
  schemaVersion: 1, enabled: true, biblicalTradition: "catholic", phase: "partial",
  lastStartedAt: record.studiedAt, lastCompletedAt: null, lastError: null, records: [record],
};

describe("autoestudio separado y recuperable", () => {
  it("conserva el diagnóstico en el visor sin autorizar un fallo como contexto", () => {
    const pending = { ...record, id: "study:arithmetic-1", lessonId: "arithmetic-1", lastPassed: false,
      active: false, repair: { step: "product", attempt: 2 } };
    const parse = (repair: unknown) => parseSelfStudySnapshot({ ...snapshot, records: [{ ...pending, repair }] });
    const saved = parse(pending.repair);
    const tested = { ...pending, attempts:4, passes:3, lastPassed:true, active:true,
      repair:{...pending.repair,checks:[{attempt:4,answer:15,passed:true}]} };
    const testedState = parseSelfStudySnapshot({...saved, records:[tested]});
    expect(selfStudyForCognitiveVolume(testedState)[0].summary).toContain("Sin pistas · 1/1");
    const failed = { ...tested, attempts:5, active:false, lastPassed:false,
      repair:{step:"resultOnly",attempt:5,checks:[...tested.repair.checks,{attempt:5,answer:21,passed:false}]} };
    const failedState = parseSelfStudySnapshot({...saved,records:[failed]});
    expect(selfStudyForConversation(failedState)).toEqual([]);
    expect(selfStudyForCognitiveVolume(failedState)[0].summary).toContain("Sin pistas · 1/2 · Fallo independiente");
    for (const invalid of [[], [null], [{attempt:4,answer:15,passed:false}], [...tested.repair.checks,...tested.repair.checks]]) {
      expect(() => parseSelfStudySnapshot({...saved,records:[{...tested,repair:{...tested.repair,checks:invalid}}]})).toThrow();
    }
    const t = 1800000000;
    const series = {before:{at:t-120,attempt:2},answer:0,passed:false,start:{at:t,attempt:5},
      day:{at:t+86400,attempt:6},week:{at:t+604800,attempt:7}};
    const follow = {...tested, attempts:7,passes:6,repair:{...tested.repair,series,
      checks:[4,5,6,7].map(attempt=>({attempt,answer:12,passed:true}))}};
    const followView = (s:unknown) => selfStudyForCognitiveVolume(parseSelfStudySnapshot({...saved,
      records:[{...follow,repair:{...follow.repair,series:s}}]}))[0].summary;
    expect(followView(series)).toContain("Antes fallo · Después 2/2 · 24 h acierto a las 24 h 0 min · 7 días acierto a las 168 h 0 min");
    expect(()=>followView({...series,week:{at:t+604799,attempt:7}})).toThrow();
    expect(()=>followView({...series,day:series.week})).toThrow();
    expect(()=>followView({...series,day:null})).toThrow();
    const live = { ...saved, phase:"consulting", retryLessonId:pending.lessonId };
    expect(parseSelfStudySnapshot(live).retryLessonId).toBe(pending.lessonId);
    expect(() => parseSelfStudySnapshot({...live, phase:"completed"})).toThrow();
    expect(() => parseSelfStudySnapshot({...live, retryLessonId:"missing"})).toThrow();
    const solution = { method: "precedence", work: "2 × 3 = 6, 3 + 6 = 9" };
    const repaired = parse({ ...pending.repair, solution });
    expect(selfStudyForConversation(repaired)).toEqual([]);
    expect(selfStudyForCognitiveVolume(repaired)[0].summary).toContain("Rust verificó orden de operaciones");
    for (const wrong of [null, { ...solution, method: "mean" }, { ...solution, work: "" }, { ...solution, extra: true }]) {
      expect(() => parse({ ...pending.repair, solution: wrong })).toThrow();
    }
    expect(selfStudyForConversation(saved)).toEqual([]);
    expect(selfStudyForCognitiveVolume(saved)[0]).toMatchObject({ studyState: "review",
      summary: expect.stringContaining("Corrección pendiente · multiplicar antes de sumar") });
    for (const invalid of [{ step: "order", attempt: 2 }, { step: "product", attempt: 3 },
      { ...pending.repair, answer: "privado" }, null]) expect(() => parse(invalid)).toThrow();
  });
  it("cuenta sólo los recuerdos disponibles y conserva los registros restringidos para el inspector", () => {
    const episode: MemorySession = {
      id: "available", kind: "Conversación", intention: "Turnos de la biblioteca",
      startedAt: record.studiedAt, finishedAt: record.studiedAt, memoryStatus: "confirmed",
    };
    const sessions: MemorySession[] = [
      episode,
      { ...episode, id: "dormant", accessibilityStatus: "dormant" },
      { ...episode, id: "hidden", suppressionStatus: "suppressed" },
      { ...episode, id: "conflict", memoryStatus: "conflict" },
      { ...episode, id: "archived", archiveStatus: "archived" },
      { ...episode, id: "pending-deletion", deletionStatus: "scheduled" },
    ];
    const catalog = buildMemoryCatalog({
      ownerProfile: null, automaticMemory: null, sessions, finishedIndices: sessions.map((_, index) => index),
      selfStudy: snapshot, approvedStudyIndices: [0],
    });
    expect(catalog.availableMemoryCount).toBe(2);
    expect(catalog.conversationalMemories).toHaveLength(7);
    expect(catalog.cognitiveMemories.map(memory => memory.id)).toContain("hidden");
  });

  it.each(["critical-thinking", "ethics", "ethics-specializations"] as const)("acepta %s y conserva los registros anteriores", track => {
    const lesson = { ...record, id: `study:${track}-1`, lessonId: `${track}-1`, domain: track === "ethics-specializations" ? "ethics" : track, track };
    const parsed = parseSelfStudySnapshot({ ...snapshot, records: [record, lesson] });
    expect(parsed.records).toEqual([record, lesson]);
    expect(selfStudyForConversation(parsed)).toHaveLength(2);
  });
  it.each(["error", "deferred"] as const)("conserva el conocimiento aprobado sin inventar cambios cuando el ciclo queda en %s", (phase) => {
    const interrupted = parseSelfStudySnapshot({ ...snapshot, phase, lastError: "No se pudo evaluar el ejercicio; se conserva el conocimiento anterior." });
    const available = selfStudyForConversation(interrupted);
    expect(retrieveMemories("fracciones equivalentes", available, 3).map(match => match.memory.id)).toEqual([record.id]);
    expect(interrupted.records[0]).toEqual(record);
    const before = buildCognitiveMemoryNodes(selfStudyForCognitiveVolume(snapshot));
    const after = buildCognitiveMemoryNodes(selfStudyForCognitiveVolume(interrupted));
    expect(after[0]).toMatchObject({ id: record.id, studyState: "available", studyPasses: 1 });
    expect(diffVolumeLearningCheckpoints(createVolumeLearningCheckpoint(before), createVolumeLearningCheckpoint(after))).toEqual({ addedIds: [], changedIds: [], removedIds: [] });
  });

  it("recupera una lección con fuente sin atribuirla al propietario ni reforzar registros canónicos", () => {
    const memories = selfStudyForConversation(parseSelfStudySnapshot(snapshot));
    const selected = retrieveMemories("Explícame las fracciones equivalentes", memories, 3).map(match => match.memory);
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({ kind: "Autoestudio", studyLearning: true, summary: record.content });
    expect(selected[0]).not.toHaveProperty("memoryStatus");
    expect(selected[0]).not.toHaveProperty("automaticLearning");
    expect(selectReinforceableMemoryIds(selected)).toEqual([]);
    const payload = buildCloudPayload({ draft: "Explícame las fracciones", includeMemory: true, memories: selected, includeHistory: false, recentHistory: [], includeWindow: false, observationEnabled: false, foregroundContext: null });
    expect(payload).toContain("AUTOESTUDIO · FUENTE CURADA");
    expect(payload).toContain("NO DECLARACIÓN DEL PROPIETARIO");
    expect(payload).toContain(record.sourceUrl);
    expect(payload).toContain(record.lessonSha256);
    expect(payload).not.toContain("HECHO ENSEÑADO Y CONFIRMADO");
    expect(payload).not.toContain("Carlos declaró");
  });

  it("excluye retirada y último ejercicio fallido aunque existan aprobaciones anteriores", () => {
    const failed = { ...record, lastPassed: false, attempts: 3 };
    expect(selfStudyForConversation({ ...snapshot, records: [failed] })).toEqual([]);
    expect(selfStudyForConversation({ ...snapshot, records: [{ ...record, active: false }] })).toEqual([]);
    expect(selfStudyForConversation({ ...snapshot, records: [{ ...record, passes: 0, lastPassed: false }] })).toEqual([]);
    expect(selfStudyForConversation(null)).toEqual([]);
    expect(snapshot.records).toEqual([record]);
  });

  it("mantiene disponibles las lecciones aprobadas al pausar futuros ciclos", () => {
    expect(selfStudyForConversation(parseSelfStudySnapshot({ ...snapshot, enabled: false, phase: "disabled" }))).toHaveLength(1);
  });

  it("proyecta todos los estudios guardados sin convertir los pendientes o retirados en RAG", () => {
    const records: SelfStudyRecord[] = [
      record,
      { ...record, id: "study:pending", lessonId: "pending", passes: 0, lastPassed: false },
      { ...record, id: "study:review", lessonId: "review", lastPassed: false },
      { ...record, id: "study:withdrawn", lessonId: "withdrawn", active: false },
    ];
    const study = parseSelfStudySnapshot({ ...snapshot, records });
    const before = structuredClone(study);
    const projected = selfStudyForCognitiveVolume(study);
    expect(projected.map(memory => [memory.id, memory.studyState, memory.studyPasses])).toEqual([
      [record.id, "available", 1], ["study:pending", "review", 0], ["study:review", "review", 1], ["study:withdrawn", "withdrawn", 1],
    ]);
    expect(selfStudyForConversation(study).map(memory => memory.id)).toEqual([record.id]);
    const nodes = buildCognitiveMemoryNodes(projected, records.map(item => item.id));
    expect(nodes).toHaveLength(4);
    expect(nodes.filter(node => node.retrieved).map(node => node.id)).toEqual([record.id]);
    expect(nodes.find(node => node.id === "study:pending")?.status).toBe("historical");
    expect(nodes.every(node => node.accessibility === "notAssessed" && !node.archived)).toBe(true);
    expect(study).toEqual(before);
    expect(selfStudyForCognitiveVolume(null)).toEqual([]);
  });

  it("mantiene el nodo después de fallar o retirar una lección y bloquea la recuperación tardía", () => {
    const approved = buildCognitiveMemoryNodes(selfStudyForCognitiveVolume(snapshot));
    for (const changed of [{ ...record, lastPassed: false }, { ...record, active: false }]) {
      const changedSnapshot = { ...snapshot, records: [changed] };
      const nodes = buildCognitiveMemoryNodes(selfStudyForCognitiveVolume(changedSnapshot), [record.id]);
      expect(buildCognitiveVolumeGraph(nodes, null).persistentNodeCount).toBe(1);
      expect(nodes[0].id).toBe(approved[0].id);
      expect(nodes[0].retrieved).toBe(false);
      expect(selfStudyForConversation(changedSnapshot)).toEqual([]);
    }
  });

  it("dibuja la conexión de una lección sólo si el recibo confirma su contexto completo", () => {
    const query = "Explícame las fracciones equivalentes";
    const matches = retrieveMemories(query, selfStudyForConversation(snapshot));
    const sent = beginMemoryRetrieval(prepareMemoryRetrieval(matches, "lexical", true, query));
    expect(sent.ids).toEqual([record.id]);
    const memories = selfStudyForCognitiveVolume(snapshot);

    for (const mode of ["full", "limited", "none"] as const) {
      const receipt = completeMemoryRetrieval(sent, "response-1", mode);
      const brain = buildBrainSnapshot({ memories, memoryRetrievalObservation: receipt, conversationCount: 2,
        retrievedMemoryCount: sent.count, retrievedMemoryTop: sent.top, retrievedMemoryIds: sent.ids,
        observerEnabled: false, foregroundContext: null, cloudConfigured: true, cloudPending: false });
      const graph = buildCognitiveVolumeGraph(brain.memoryNodes, null);
      expect(brain.retrievedMemory).toMatchObject({ contextMode: mode, responseId: "response-1" });
      expect(graph.persistentNodeCount).toBe(1);
      expect(graph.edges.filter(edge => edge.kind === "retrieval").map(edge => edge.from))
        .toEqual(mode === "full" ? [`memory:${record.id}`] : []);
    }
  });

  it("preserva la compatibilidad de la proyección aprobada anterior sin adivinar un número de aprobaciones", () => {
    const [current] = selfStudyForConversation(snapshot);
    expect(current).toMatchObject({ studyState: "available", studyPasses: record.passes });
    const { studyState, studyPasses, ...legacy } = current;
    const [node] = buildCognitiveMemoryNodes([legacy], [record.id]);
    expect(node).toMatchObject({ status: "learned", studyState: "available", studyPasses: null, retrieved: true });
  });

  it.each([
    { ...record, domain: "medicine" }, { ...record, track: "programming" },
    { ...record, track: "humility", domain: "mathematics" }, { ...record, id: "canonical-owner-memory" },
    { ...record, passes: 3 }, { ...record, passes: 0 }, { ...record, attempts: -1 },
    { ...record, sourceUrl: "javascript:alert(1)" }, { ...record, sourceUrl: "https://user:secret@example.org" },
    { ...record, studiedAt: "invalid-date" }, { ...record, lessonSha256: "invented" },
    { ...record, ownerReviewed: true },
  ])("rechaza materia, procedencia o resultados inválidos antes de recuperar", invalid => {
    expect(() => parseSelfStudySnapshot({ ...snapshot, records: [invalid] })).toThrow();
  });

  it("rechaza duplicados, campos extra y otra tradición bíblica", () => {
    expect(() => parseSelfStudySnapshot({ ...snapshot, records: [record, record] })).toThrow();
    expect(() => parseSelfStudySnapshot({ ...snapshot, autoExecute: true })).toThrow();
    expect(() => parseSelfStudySnapshot({ ...snapshot, biblicalTradition: "other" })).toThrow();
  });
});

it("muestra el error inicial en Volumen sin crear otro recuerdo ni llevarlo al chat", () => {
  const base = { ...record, id: "study:statistics-3", lessonId: "statistics-3", track: "statistics" as const };
  const lesson = { ...base, practice: [{ firstError: "divisor", passed: true }] };
  const data = parseSelfStudySnapshot({ ...snapshot, records: [lesson] });
  expect(selfStudyForConversation(data)).toEqual(selfStudyForConversation({records:[base]}));
  const nodes = selfStudyForCognitiveVolume(data);
  expect(nodes).toHaveLength(1);
  expect(nodes[0].summary).toContain("corregido con ayuda · primer fallo en divisor");
  for (const firstError of ["invento", "constructor", 42]) {
    expect(() => parseSelfStudySnapshot({ ...snapshot, records:[{ ...lesson, practice:[{firstError,passed:true}] }] })).toThrow();
  }
  const failed = parseSelfStudySnapshot({ ...snapshot, records:[{ ...lesson, active:false, lastPassed:false, practice:[{firstError:"mean",passed:false}] }] });
  expect(selfStudyForConversation(failed)).toHaveLength(0);
  expect(selfStudyForCognitiveVolume(failed)[0].studyState).toBe("review");
});

it("valida un procedimiento sin agregarlo al contexto conversacional", () => {
  const procedure = { sample:[2,4,6], mean:4, squares:8, divisor:2, variance:4 };
  const lesson = { ...record, id:"study:statistics-3", lessonId:"statistics-3", track:"statistics", practice:[{firstError:null,passed:true,procedure}] };
  const data = parseSelfStudySnapshot({...snapshot,records:[lesson]});
  expect(selfStudyForCognitiveVolume(data)[0].summary).toContain("Procedimiento verificado");
  expect(selfStudyForConversation(data)[0].summary).toBe(record.content);
  procedure.divisor = 3;
  expect(() => parseSelfStudySnapshot({...snapshot,records:[lesson]})).toThrow();
});


it("distingue recuperación procedimental, transferencia independiente e historial previo", () => {
  const lesson = { ...record, id: "study:statistics-3", lessonId: "statistics-3",
    track: "statistics", attempts: 4, passes: 3, practice: [
      { firstError: null, passed: true },
      { firstMode: "recall", firstError: null, passed: true },
      { firstMode: "independent", firstError: "squares", finalError: "divisor", passed: false },
      { firstMode: "independent", firstError: null, passed: true }
    ] };
  const data = parseSelfStudySnapshot({ ...snapshot, records: [lesson] });
  const summary = selfStudyForCognitiveVolume(data)[0].summary;
  expect(summary).toContain("Con memoria · 1/1");
  expect(summary).toContain("Transferencia sin ayuda · 1/2");
  expect(selfStudyForConversation(data)[0].summary).toBe(lesson.content);
  const failed = { ...lesson, active: false, lastPassed: false, attempts: 3, passes: 2, practice: lesson.practice.slice(0,3) };
  const failedData = parseSelfStudySnapshot({ ...snapshot, records: [failed] });
  expect(selfStudyForCognitiveVolume(failedData)[0].summary).toContain("fallo final en divisor");
  expect(() => parseSelfStudySnapshot({ ...snapshot, records: [{ ...lesson,
    practice: [...lesson.practice.slice(0,3), { firstMode: "independent", firstError: null, finalError: "divisor", passed: true }]
  }] })).toThrow();
  lesson.practice[1].firstMode = "unknown";
  expect(() => parseSelfStudySnapshot({ ...snapshot, records: [lesson] })).toThrow();
});
