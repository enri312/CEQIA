import { calendarDate, normalizeCalendarDate } from "./memory-dates";

const inlineCause = /\s+(?:porque|debido a|a causa de|por motivo de|por razones de|por(?=\s+una?\s+(?:aver[ií]a|falla|reparaci[oó]n|mantenimiento|corte|inspecci[oó]n|problema|solicitud|indisponibilidad)))\s+/iu;
const adjacentCause = /^\s*(?:(posible|presunt[oa])\s+)?(?:motivo|causa|raz[oó]n)(?: del (?:cambio|traslado|ajuste|reemplazo|cierre))?\s*:\s*/iu;
const revisionLabel = new RegExp(
  "^\\s*(confirmaci[oó]n de (?:la )?causa|causa confirmada|descarte de (?:la )?causa|causa descartada)\\s+el\\s+("
    + calendarDate + ")\\s*:\\s*", "iu",
);
const doubtfulCause = /(?:^|[\s(])(?:quiz[aá]s?|tal vez|al parecer|aparentemente|posibl(?:e|emente)|probabl(?:e|emente)|presunt[oa]|supuest[oa]|podr[ií]a|habr[ií]a|preliminar|sin confirmar|a confirmar|por confirmar|pendiente|se (?:investiga|presume)|seg[uú]n una versi[oó]n|en (?:duda|revisi[oó]n)|no (?:consta|se (?:sabe|confirm[oó])))(?!\p{L})/iu;

export function splitFactCause(clause: string, next: string) {
  const inline = inlineCause.exec(clause);
  const adjacent = adjacentCause.exec(next);
  const revision = revisionLabel.exec(next);
  const negation = inline && /\b(?:no|nunca)\s+(?:(?:fue|es|era|ser[aá])\s*)?$/iu.test(clause.slice(0, inline.index));
  const fact = inline && !negation ? clause.slice(0, inline.index) : clause;
  const explanation = inline && !negation
    ? clause.slice(inline.index + inline[0].length)
    : revision ? next.slice(revision[0].length) : adjacent ? next.slice(adjacent[0].length) : "";
  const text = explanation.trim().replace(/[.!?]+$/u, "");
  const revisionDay = revision && normalizeCalendarDate(revision[2]);
  return {
    fact,
    cause: text && text.length <= 240 && (!revision || revisionDay) ? {
      text, doubtful: (!inline && Boolean(adjacent?.[1])) || doubtfulCause.test(text),
      revision: !inline && revision && revisionDay ? {
        day: revisionDay,
        decision: /descart/iu.test(revision[1]) ? "discarded" as const : "confirmed" as const,
      } : undefined,
    } : undefined,
  };
}
