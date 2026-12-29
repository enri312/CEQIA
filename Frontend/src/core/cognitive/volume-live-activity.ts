import type { BrainSnapshot } from "./brain";
import { practiceDetail, selfStudyTrackLabels, type SelfStudyPhase, type SelfStudySnapshot } from "../memory/self-study";

type SourceStatus = "loading" | "ready" | "error" | "unavailable";
type Tone = "quiet" | "active" | "attention";
const clock = new Intl.DateTimeFormat("es-PY", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const statuses: Record<SelfStudyPhase, [string, string, Tone]> = {
  idle: ["En espera", "Todavía no hay un repaso en curso.", "quiet"],
  studying: ["Autoestudio en curso", "El motor no informó una etapa más específica.", "active"],
  preparing: ["Preparando un repaso", "CEQIA está preparando el ejercicio local.", "active"],
  waiting: ["Esperando un turno libre", "Tu conversación y tu voz tienen prioridad.", "quiet"],
  consulting: ["Consultando a Gemma", "El modelo local está resolviendo un ejercicio.", "active"],
  checking: ["Verificando la respuesta", "CEQIA está comprobando el resultado con el currículo local.", "active"],
  completed: ["En espera", "Terminó el repaso. Ahora no hay otro en curso.", "quiet"],
  partial: ["En espera", "Terminó el repaso y todavía hay ejercicios pendientes.", "quiet"],
  deferred: ["En espera", "El repaso se pospuso. No se calificó como un fallo.", "quiet"],
  error: ["Repaso interrumpido", "El ciclo no terminó. Revisá el detalle en Autoestudio.", "attention"],
  disabled: ["Autoestudio pausado", "CEQIA no inicia repasos mientras esté desactivado.", "quiet"],
};

/** A search match or a limited receipt cannot attest the fragments in a reply. */
export function confirmedVolumeRecall(recall: BrainSnapshot["retrievedMemory"]): ReadonlySet<string> {
  return new Set(recall.phase === "responded" && recall.contextMode === "full" && recall.responseId ? recall.ids : []);
}

function retentionOverview(study: SelfStudySnapshot) {
  const series = study.records.flatMap(r => r.repair?.series?.start ? [r.repair] : []);
  const practice = study.records.flatMap(r => r.practice ?? []);
  const errors = practice.filter(p => p.firstError);
  const solo = practice.filter(p => p.firstMode === "independent");
  const metrics = [];
  if (errors.length) metrics.push("Errores corregidos " + errors.filter(p => p.passed).length + "/" + errors.length);
  if (solo.length) metrics.push("Sin ayuda al primer intento " + solo.filter(p => !p.firstError).length + "/" + solo.length);
  if (!series.length) return metrics.join(" · ") || null;
  const score = (which: "day" | "week") => {
    const visits = series.flatMap(fix => {
      const visit = fix.series?.[which];
      return visit ? (fix.checks ?? []).filter(c => c.attempt === visit.attempt) : [];
    });
    return visits.length ? visits.filter(c=>c.passed).length + "/" + visits.length + " aciertos" : "sin medición";
  };
  return (metrics.length ? metrics.join(" · ") + " · " : "") + "Retención · " + series.length + (series.length === 1 ? " lección" : " lecciones")
    + " · 24 h " + score("day") + " · 7 días " + score("week");
}

export function projectVolumeLiveActivity(native: boolean, source: SourceStatus, study: SelfStudySnapshot | null, receipt: ReadonlySet<string>, recall: BrainSnapshot["retrievedMemory"]) {
  const [label, detail, tone] = !native ? ["Solo vista previa", "El estado real está disponible en la aplicación de escritorio.", "quiet"]
    : source === "error" || source === "unavailable" ? ["Estado no disponible", "No se pudo verificar qué está haciendo CEQIA.", "attention"]
    : source !== "ready" || !study ? ["Leyendo el estado", "Todavía no llegó una lectura del autoestudio local.", "quiet"]
    : statuses[study.enabled ? study.phase : "disabled"];
  const retry = native && source === "ready" && study?.enabled && study.retryLessonId
    ? study.records.find(r => r.lessonId === study.retryLessonId && !r.lastPassed) : null;
  const focus = retry ? "Repaso por error previo · " + retry.title + " · " + (practiceDetail(retry) || "último intento fallido") : null;
  const end = study?.lastCompletedAt ? Date.parse(study.lastCompletedAt) : NaN;
  // Records are the latest evaluated attempt per lesson. Don't attach a newer
  // (possibly interrupted) attempt to the last completed cycle, or invent a
  // single topic if the latest timestamp is tied across multiple lessons.
  const records = (study?.records ?? []).filter(record => Date.parse(record.studiedAt) <= end)
    .sort((a, b) => Date.parse(b.studiedAt) - Date.parse(a.studiedAt));
  const record = records[0];
  const independent = record?.practice?.filter(p => p.firstMode === "independent") ?? [];
  const transfer = independent.length ? " · transferencia sin ayuda " + independent.filter(p => !p.firstError).length + "/" + independent.length : "";
  const latestExercise = record && (!records[1] || Date.parse(record.studiedAt) !== Date.parse(records[1].studiedAt))
    ? selfStudyTrackLabels[record.track] + " · " + record.title + " · " + (practiceDetail(record) || (record.lastPassed && record.active ? "aprobado" : "requiere repaso")) + transfer
    : null;
  const memory = recall.phase === "failed" ? "La consulta falló. No se confirmó el uso de recuerdos."
    : recall.phase==="responded" && receipt.size && recall.responseId?.startsWith("event-choice:") ? "Acontecimiento pendiente · "+receipt.size+" fichas consultadas · Falta verificar la fecha"
    : recall.phase==="responded" && receipt.size && recall.responseId?.startsWith("event-resolved:") ? "Acontecimiento personal · Fichas citadas "+receipt.size+" · Trazos rosa"
    : recall.phase==="responded" && receipt.size && recall.responseId?.startsWith("relation-choice:") ? "Relación ambigua · "+receipt.size+" fichas consultadas · Falta aclarar el vínculo"
    : recall.phase==="responded" && receipt.size && recall.responseId?.startsWith("relation-resolved:") ? "Relación personal · Fichas citadas "+receipt.size+" · Trazos rosa"
    : recall.phase==="responded" && receipt.size && recall.responseId?.startsWith("alias-choice:") ? "Apodo ambiguo · "+receipt.size+" fichas consultadas · Trazos rosa · Falta elegir a la persona"
    : recall.phase==="responded" && receipt.size && recall.responseId?.startsWith("alias-resolved:") ? "Identidad según apodo · Fichas citadas "+receipt.size+" · Trazos rosa"
    : recall.phase==="bypassed" && recall.responseId?.startsWith("alias-uncertain:") ? "Identidad pendiente · Sin fichas verificadas en esta respuesta."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("memory-contrast:conflict:") ? "Las fichas se contradicen. Falta confirmar cuál está vigente."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("memory-contrast:agreement:") ? "Las fichas coinciden en el campo consultado."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("memory-contrast:uncertain:") ? "Faltan dos fichas comparables y autorizadas."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("workspace:saved:") ? "Corrección guardada. Elegiste una versión del contraste entre fichas y NOD."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("workspace:verified:") ? "Corrección verificada en Conversación. NOD releyó el documento y Rust comprobó las fichas antes de responder."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("workspace:applied:") ? "Corrección recordada. Rust verificó las fichas y el documento de NOD antes de aplicar tu decisión."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("workspace:withdrawn:") ? "Corrección retirada. La contradicción entre fichas y NOD sigue abierta."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("workspace:conflict:") ? "Contradicción entre fuentes. Rust contrastó las fichas con NOD. Falta confirmar el dato vigente."
    : recall.phase === "responded" && recall.contextMode === "limited" && recall.responseId?.startsWith("workspace:agreement:") ? "Coincidencia entre fichas y NOD. Rust comprobó el mismo campo y asunto. La vigencia sigue sin verificar."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("workspace:uncertain:") ? "Contraste pendiente. No hay evidencia suficiente para comparar las fichas con NOD."
    : recall.phase === "responded" && recall.contextMode === "limited" ? "Contexto parcial. No se pueden identificar todas las fichas incluidas."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("reasoning:") ? "Última respuesta calculada en Rust, sin recuerdos."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("workspace:alert:") ? "NOD comparó documentos. Rust señaló diferencias para revisar. La causa sigue sin confirmar."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("workspace:plan:") ? "NOD comparó documentos. Rust completó el análisis sin marcar diferencias atípicas."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("workspace:recalled:") ? "NOD leyó el campo. Rust reutilizó una corrección de Autoestudio y verificó el cálculo."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("workspace:study:") ? "NOD leyó el campo. Rust verificó el cálculo con una lección aprobada."
    : recall.phase === "bypassed" && recall.responseId?.startsWith("workspace:") ? "Última consulta de NOD sin fichas confirmadas en el contexto."
    : receipt.size > 0 ? receipt.size === 1
    ? "1 recuerdo se incluyó como contexto en la última respuesta. Su fibra está iluminada."
    : receipt.size + " recuerdos se incluyeron como contexto en la última respuesta. Sus fibras están iluminadas."
    : recall.phase === "sending" && !recall.count ? "Consulta autorizada en curso. Todavía no llegó la respuesta."
    : recall.phase === "sending" && recall.count > 0 ? "Hay recuerdos seleccionados. Falta confirmar si llegaron a la respuesta."
      : recall.phase === "prepared" && recall.count > 0 ? "Hay coincidencias en la búsqueda. Todavía no se incluyeron en ninguna respuesta."
        : null;
  const overview = native && source === "ready" && study?.enabled
    && ["completed","partial","idle"].includes(study.phase) ? retentionOverview(study) : null;
  return { label, detail: focus ?? overview ?? detail, tone, lastCompleted: native && Number.isFinite(end) ? clock.format(end) : null, latestExercise: native ? latestExercise : null, memory: native ? memory : null };
}
