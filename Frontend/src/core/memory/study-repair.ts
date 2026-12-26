const rules = {
  product: ["arithmetic-1", "multiplicar antes de sumar"],
  addition: ["arithmetic-1", "sumar el primer término al producto"],
  total: ["statistics-1", "sumar todos los datos"],
  count: ["statistics-1", "contar las observaciones"],
  average: ["statistics-1", "dividir el total por la cantidad"],
  order: ["statistics-2", "ordenar sin perder datos"],
  center: ["statistics-2", "promediar los dos valores centrales"],
  inputs: ["logic-2", "copiar P y Q en orden"],
  and: ["logic-2", "comprobar la conjunción"],
  or: ["logic-2", "comprobar la disyunción"],
  contra: ["logic-3", "elegir la contraposición"],
  argument: ["critical-thinking-2", "identificar la premisa o conclusión"],
} as const;

export type StudyRepair = { step: keyof typeof rules; attempt: number };

export function validRepair(record: Record<string, unknown>) {
  const fix = record.repair as Partial<StudyRepair> | null;
  if (!fix || typeof fix !== "object" || Object.keys(fix).length !== 2
    || typeof fix.step !== "string" || !Object.hasOwn(rules, fix.step)
    || rules[fix.step][0] !== record.lessonId || typeof fix.attempt !== "number"
    || typeof record.attempts !== "number" || typeof record.passes !== "number") return false;
  const streak = record.attempts - fix.attempt;
  return Number.isSafeInteger(fix.attempt) && fix.attempt >= 2 && streak >= 0
    && record.lastPassed === (streak > 0) && record.passes >= streak && record.passes < record.attempts;
}

export function repairDetail(fix: StudyRepair, attempts: number) {
  const streak = attempts - fix.attempt;
  const state = streak === 0 ? "Corrección pendiente" : streak === 1 ? "Acierto con pista"
    : "Aciertos sin pista tras corregir · " + (streak - 1);
  return state + " · " + rules[fix.step][1];
}
