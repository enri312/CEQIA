import { calendarDate, normalizeCalendarDate } from "./memory-dates";

const inlineCause = /\s+(?:porque|debido a|a causa de|por motivo de|por razones de|por(?=\s+una?\s+(?:aver[ií]a|falla|reparaci[oó]n|mantenimiento|corte|inspecci[oó]n|problema|solicitud|indisponibilidad)))\s+/iu;
const adjacentCause = /^\s*(?:(posible|presunt[oa])\s+)?(?:motivo|causa|raz[oó]n)(?: del (?:cambio|traslado|ajuste|reemplazo|cierre))?\s*:\s*/iu;
const revisionLabel = new RegExp(
  "^\\s*(confirmaci[oó]n de (?:la )?causa|causa confirmada|descarte de (?:la )?causa|causa descartada)\\s+el\\s+("
    + calendarDate + ")\\s*:\\s*", "iu",
);
const narrativeRevision = new RegExp(
  "^\\s*(?:(?:el|la)\\s+(?:informe|acta|peritaje|registro)\\s+del?\\s+|el\\s+)(" + calendarDate
    + ")\\s+(confirma|descarta)\\s+(?:como causa\\s+(?:que\\s+)?|que\\s+(?:la causa|el motivo)\\s+fu(?:e|era)\\s+)", "iu",
);
const doubtfulCause = /(?:^|[\s(])(?:quiz[aá]s?|tal vez|al parecer|aparentemente|posibl(?:e|emente)|probabl(?:e|emente)|presunt[oa]|supuest[oa]|podr[ií]a|habr[ií]a|preliminar|sin confirmar|a confirmar|por confirmar|pendiente|se (?:investiga|presume)|seg[uú]n una versi[oó]n|en (?:duda|revisi[oó]n)|no (?:consta|se (?:sabe|confirm[oó])))(?!\p{L})/iu;

export function splitFactCause(clause: string, next: string) {
  const inline = inlineCause.exec(clause);
  const adjacent = adjacentCause.exec(next);
  const revision = revisionLabel.exec(next);
  const narrative = narrativeRevision.exec(next);
  const review = revision ?? narrative;
  const negation = inline && /\b(?:no|nunca)\s+(?:(?:fue|es|era|ser[aá])\s*)?$/iu.test(clause.slice(0, inline.index));
  const fact = inline && !negation ? clause.slice(0, inline.index) : clause;
  const explanation = inline && !negation
    ? clause.slice(inline.index + inline[0].length)
    : review ? next.slice(review[0].length) : adjacent ? next.slice(adjacent[0].length) : "";
  const text = explanation.trim().replace(/[.!?]+$/u, "");
  const rawRevisionDay = revision?.[2] ?? narrative?.[1];
  const revisionDay = rawRevisionDay ? normalizeCalendarDate(rawRevisionDay) : "";
  return {
    fact,
    cause: text && text.length <= 240 && (!review || revisionDay) ? {
      text, doubtful: (!inline && Boolean(adjacent?.[1])) || doubtfulCause.test(text),
      revision: !inline && review && revisionDay ? {
        day: revisionDay,
        decision: /descart/iu.test(revision?.[1] ?? narrative?.[2] ?? "") ? "discarded" as const : "confirmed" as const,
      } : undefined,
    } : undefined,
  };
}

export function causeTextKey(text: string, ignoreHedge = false) {
  const key = text.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
  return ignoreHedge ? key.replace(/^(?:quiz[aá]s?|posiblemente|probablemente|tal vez)\s+/iu, "") : key;
}

// Only compare complete predicates with the same affected entity. Words
// describing scope, polarity or qualification remain part of the match.
function causeMeaning(text: string) {
  const claim = causeTextKey(text, true).normalize("NFD").replace(/\p{M}/gu, "");
  if (/\b(?:no|nunca|sin|excepto|salvo|ni|o|posible|parcial|intermitente|simulad[oa])\b/u.test(claim)) return undefined;
  const patterns = [
    ["failure", /^(?:fallo|fallaron) (.+)$|^(.+) dej(?:o|aron) de funcionar$|^(?:(?:una?|la|el) )?(?:falla|averia|fallo) (?:de|del|en) (.+)$/u],
    ["expiry", /^(?:vencio|expiro|caduco) (.+)$|^(.+) (?:vencio|expiro|caduco)$|^(?:(?:el|la) )?(?:vencimiento|caducidad|expiracion) (?:de|del) (.+)$/u],
  ] as const;
  for (const [event, pattern] of patterns) {
    const groups = pattern.exec(claim);
    if (!groups) continue;
    const entity = groups.slice(1).find(Boolean)?.replace(/^(?:el|la|los|las|un|una) /u, "")
      .replace(/\bmodulo lector\b/u, "modulo de lectura");
    if (entity && !/[.,!?;:]/u.test(entity)) return { event, entity };
  }
  return undefined;
}

export function matchCauseVersion(text: string, originalKeys: string[]) {
  const exact = causeTextKey(text, true);
  if (originalKeys.includes(exact)) return exact;
  const meaning = causeMeaning(text);
  if (!meaning) return undefined;
  const matching = originalKeys.filter(key => {
    const original = causeMeaning(key);
    return original?.event === meaning.event && original.entity === meaning.entity;
  });
  return matching.length === 1 ? matching[0] : undefined;
}

export function possibleCauseVersions(text: string, originalKeys: string[]) {
  const meaning = causeMeaning(text);
  if (!meaning) return undefined;
  const matches = originalKeys.flatMap(key => {
    const original = causeMeaning(key);
    if (original?.event !== meaning.event) return [];
    const partial = original.entity.startsWith(meaning.entity + " ")
      || meaning.entity.startsWith(original.entity + " ");
    return original.entity === meaning.entity || partial ? [{ key, partial }] : [];
  });
  if (!matches.length) return undefined;
  const missing = matches.some(match => match.partial)
    ? (meaning.event === "failure" ? "component" : "contract")
    : "evidence";
  return { keys: matches.map(match => match.key), missing };
}
