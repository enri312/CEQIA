import { describe, expect, it } from "vitest";
import { confirmedVolumeRecall, projectVolumeLiveActivity } from "./volume-live-activity";
import type { BrainSnapshot } from "./brain";
import type { SelfStudyRecord, SelfStudySnapshot } from "../memory/self-study";

const receipt: BrainSnapshot["retrievedMemory"] = { phase: "responded", contextMode: "full", responseId: "reply", count: 1, ids: ["a"], top: null };
const stamp = (ss: string) => "2026-12-02T18:00:" + ss + "Z";
const record = (track: SelfStudyRecord["track"], studiedAt: string, lastPassed: boolean, title: string): SelfStudyRecord => ({
  id: "study:" + track, lessonId: track, track, domain: "mathematics", studiedAt, lastPassed, title,
  active: lastPassed, attempts: 1, passes: Number(lastPassed), content: "Ejercicio de prueba",
  sourceTitle: "Anexo de prueba", sourceUrl: "https://example.invalid", lessonSha256: "sha256:" + "a".repeat(64),
});
const study: SelfStudySnapshot = {
  schemaVersion: 1, biblicalTradition: "catholic", enabled: true, phase: "consulting", lastStartedAt: stamp("10"), lastCompletedAt: stamp("05"),
  lastError: null, records: [record("probability", stamp("04"), false, "Regla de probabilidad"), record("logic", stamp("12"), true, "Ejercicio del ciclo aún abierto")],
};

describe("actividad visible respaldada por fuentes nativas", () => {
  it("distingue diagnóstico, corrección guiada y práctica posterior sin pista", () => {
    const view = (attempts: number) => {
      const item = { ...record("statistics", stamp("04"), attempts > 2, "Mediana"), lessonId: "statistics-2",
        repair: { step: "order" as const, attempt: 2 }, attempts, passes: attempts - 2 };
      return projectVolumeLiveActivity(true, "ready", { ...study, records: [item] }, new Set(), receipt).latestExercise;
    };
    expect(view(2)).toContain("Corrección pendiente · ordenar sin perder datos");
    expect(view(3)).toContain("Acierto con pista");
    expect(view(4)).toContain("Práctica posterior sin prueba independiente registrada");
  });
  it("atribuye la solución a Rust y distingue el intento anterior del actual", () => {
    const view = (attempts: number) => {
      const item = { ...record("statistics", stamp("04"), attempts > 2, "Mediana"), lessonId: "statistics-2",
        repair: { step: "order" as const, attempt: 2,
          solution: { method: "median" as const, work: "[3, 5, 9, 15] → (5 + 9) ÷ 2 = 7" } },
        attempts, passes: attempts - 2 };
      return projectVolumeLiveActivity(true, "ready", { ...study, records: [item] }, new Set(), receipt).latestExercise;
    };
    expect(view(2)).toContain("Gemma falló · ordenar sin perder datos · Rust verificó mediana");
    expect(view(2)).toContain("÷ 2 = 7 · Repaso pendiente");
    expect(view(3)).toContain("Acierto con pista");
    expect(view(3)).toContain("Corrección anterior (intento 2)");
    expect(view(3)).not.toContain("Gemma falló");
  });
  it("separa una consulta, su comprobación y un turno que espera, sin perder el ciclo anterior", () => {
    const view = (phase: SelfStudySnapshot["phase"]) => projectVolumeLiveActivity(true, "ready", { ...study, phase }, new Set(), receipt);
    expect(view("consulting")).toMatchObject({ label: "Consultando a Gemma", tone: "active", latestExercise: "Probabilidad · Regla de probabilidad · requiere repaso" });
    expect(view("checking").label).toBe("Verificando la respuesta");
    expect(view("waiting").tone).toBe("quiet");
    expect(view("partial").label).toBe("En espera");
    expect(view("waiting").lastCompleted).toBe(view("consulting").lastCompleted);
    expect(view("error").tone).toBe("attention");
  });

  it("no interpreta una lectura perdida o un repaso desactivado como trabajo", () => {
    expect(projectVolumeLiveActivity(true, "error", study, new Set(), receipt)).toMatchObject({ label: "Estado no disponible", tone: "attention", lastCompleted: expect.any(String) });
    expect(projectVolumeLiveActivity(true, "ready", { ...study, enabled: false }, new Set(), receipt).label).toBe("Autoestudio pausado");
    expect(projectVolumeLiveActivity(false, "ready", study, confirmedVolumeRecall(receipt), receipt)).toMatchObject({ label: "Solo vista previa", lastCompleted: null, latestExercise: null, memory: null });
    expect(projectVolumeLiveActivity(true, "loading", null, new Set(), receipt).lastCompleted).toBeNull();
  });

  it("no presenta un resultado sin hora de ciclo ni inventa cuál fue el último en caso de empate", () => {
    const tied = { ...study, records: [study.records[0], record("logic", stamp("04"), true, "Otro ejercicio")] };
    expect(projectVolumeLiveActivity(true, "ready", tied, new Set(), receipt).latestExercise).toBeNull();
    expect(projectVolumeLiveActivity(true, "ready", { ...study, lastCompletedAt: null }, new Set(), receipt).latestExercise).toBeNull();
  });

  it("requiere un recibo completo y distingue una coincidencia de una inclusión", () => {
    const prepared = { ...receipt, phase: "prepared" as const, contextMode: null, responseId: null };
    expect([...confirmedVolumeRecall(receipt)]).toEqual(["a"]);
    expect([...confirmedVolumeRecall(prepared)]).toEqual([]);
    expect([...confirmedVolumeRecall({ ...receipt, phase: "sending" })]).toEqual([]);
    expect([...confirmedVolumeRecall({ ...receipt, contextMode: "limited" })]).toEqual([]);
    expect([...confirmedVolumeRecall({ ...receipt, responseId: null })]).toEqual([]);
    expect(projectVolumeLiveActivity(true, "ready", study, confirmedVolumeRecall(prepared), prepared).memory).toContain("Todavía no se incluyeron");
    expect(projectVolumeLiveActivity(true, "ready", study, confirmedVolumeRecall(receipt), receipt).memory).toContain("Su fibra está iluminada");
  });
});

it("distingue la espera, el cálculo local, el contexto parcial y una consulta fallida", () => {
  const message = (recall: typeof receipt) => projectVolumeLiveActivity(true,"ready",study,confirmedVolumeRecall(recall),recall).memory;
  expect(message({...receipt,phase:"sending",count:0})).toContain("en curso");
  expect(message({...receipt,phase:"bypassed",responseId:"reasoning:test"})).toContain("Rust");
  expect(message({...receipt,phase:"bypassed",responseId:"workspace:recalled:test"})).toContain("reutilizó una corrección");
  expect(message({...receipt,phase:"bypassed",responseId:"workspace:study:test"})).toContain("lección aprobada");
  expect(message({...receipt,phase:"bypassed",responseId:"workspace:test"})).toContain("NOD");
  expect(message({...receipt,contextMode:"limited"})).toContain("parcial");
  expect(message({...receipt,phase:"failed"})).toContain("falló");
});

it("identifica el motivo del repaso solo con evidencia nativa vigente", () => {
  const data = {...study, retryLessonId:"probability"};
  const show = (native:boolean) => projectVolumeLiveActivity(native,"ready",data,new Set(),receipt);
  expect(show(true).detail).toContain("Repaso por error previo · Regla de probabilidad");
  expect(show(false).detail).not.toContain("Regla de probabilidad");
});

it("muestra solo visitas realizadas y nunca cuenta un control pendiente como fallo", () => {
  const t = 1800000000;
  const data:SelfStudySnapshot = {...study,phase:"completed",records:[{
    ...record("arithmetic",stamp("04"),true,"Producto"),attempts:6,passes:5,
    repair:{step:"product",attempt:2,checks:[4,5,6].map(attempt=>({attempt,answer:12,passed:true})),
      series:{before:{at:t-10,attempt:2},answer:0,passed:false,start:{at:t,attempt:5},
        day:{at:t+86400,attempt:6},week:null}}
  }]};
  const show = (native:boolean) => projectVolumeLiveActivity(native,"ready",data,new Set(),receipt);
  expect(show(true).detail).toContain("24 h 1/1 aciertos · 7 días sin medición");
  expect(show(false).detail).not.toContain("Retención");
});

it("separa acuerdo, conflicto y evidencia insuficiente sin atribuir fichas no verificadas",()=>{
  const show = (mode:"none"|"limited",result:string,native=true)=>{
    const observation:typeof receipt = {...receipt,phase: mode==="none"?"bypassed":"responded",
      contextMode:mode,responseId:"workspace:"+result+":abc"};
    const ids=confirmedVolumeRecall(observation);
    expect(ids.size).toBe(0);
    return projectVolumeLiveActivity(native,"ready",study,ids,observation).memory;
  };
  expect(show("limited","saved")).toContain("Corrección guardada");
  expect(show("limited","verified")).toContain("Corrección verificada en Conversación");
  expect(show("none","verified")).not.toContain("Corrección verificada");
  expect(show("limited","applied")).toContain("Corrección recordada");
  expect(show("limited","withdrawn")).toContain("Corrección retirada");
  expect(show("none","applied")).not.toContain("Corrección recordada");
  expect(show("limited","conflict")).toContain("Contradicción");
  expect(show("limited","agreement")).toContain("Coincidencia");
  expect(show("none","uncertain")).toContain("pendiente");
  expect(show("limited","conflict",false)).toBeNull();
  expect(show("none","agreement")).not.toContain("Coincidencia");
});

it("separa recuperación de errores y primer intento sin ayuda", () => {
  const data: SelfStudySnapshot = { ...study, phase: "idle", records: [{ ...study.records[0], practice: [
    { firstMode: "independent", firstError: "mean", passed: true },
    { firstMode: "independent", firstError: null, passed: true },
    { firstMode: "practice", firstError: "mean", passed: false },
  ] }] };
  const detail = projectVolumeLiveActivity(true,"ready",data,new Set(),receipt).detail;
  expect(detail).toContain("Errores corregidos 1/2 · Sin ayuda al primer intento 1/2");
  expect(detail).not.toContain("Retención");
});

it("distingue apodos ambiguos, resueltos y sin autorización",()=>{
  const show=(responseId:string,phase:"responded"|"bypassed",contextMode:"full"|"none")=>{
    const view={...receipt,responseId,phase,contextMode};
    return projectVolumeLiveActivity(true,"ready",study,confirmedVolumeRecall(view),view).memory;
  };
  expect(show("event-choice:1","responded","full")).toContain("Acontecimiento pendiente");
  expect(show("event-resolved:2","responded","full")).toContain("Acontecimiento personal");
  expect(show("relation-choice:1","responded","full")).toContain("Relación ambigua");
  expect(show("relation-resolved:1","responded","full")).toContain("Relación personal");
  expect(show("alias-choice:1","responded","full")).toContain("Apodo ambiguo");
  expect(show("alias-resolved:2","responded","full")).toContain("Fichas citadas 1");
  expect(show("alias-uncertain:3","bypassed","none")).toContain("Sin fichas verificadas");
  expect(show("alias-resolved:4","bypassed","none")).toBeNull();
});
