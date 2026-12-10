const months = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
const month = "(?:" + [...months, "setiembre"].join("|") + ")";
export const calendarDate = "(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{4}|(?:\\d{1,2}|primer[oa]|1\\.?º)\\s+de\\s+" + month + "\\s+del?\\s+\\d{4})\\b";
const relativeDate = "(?:anteayer|ayer|hoy|hace\\s+\\d{1,4}\\s+d[ií]as?)\\b";
const dates = new RegExp("\\b(?:" + calendarDate + "|" + relativeDate + ")", "giu");

function isoDate(year: number, monthIndex: number, day: number) {
  const iso = [year, monthIndex, day].map((part, index) => String(part).padStart(index ? 2 : 4, "0")).join("-");
  const stamp = Date.parse(iso);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().startsWith(iso) ? iso : "";
}

export function normalizeCalendarDate(text: string) {
  if (text.includes("-")) {
    const [year, monthIndex, day] = text.split("-").map(Number);
    return isoDate(year, monthIndex, day);
  }
  if (text.includes("/")) {
    const [day, monthIndex, year] = text.split("/").map(Number);
    return isoDate(year, monthIndex, day);
  }
  const [day, , name, , year] = text.toLowerCase().split(/\s+/u);
  const dayNumber = /^primer[oa]$/u.test(day) ? 1 : parseInt(day, 10);
  return isoDate(Number(year), months.indexOf(name === "setiembre" ? "septiembre" : name) + 1, dayNumber);
}

export function localCalendarDay(now: Date) {
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

const historicalCue = /\b(?:era|fue|estaba|estuvo|ten[ií]a|tuvo|hab[ií]a|reg[ií]a|val[ií]a|segu[ií]a vigente|(?:a |con )fecha del?|en esa fecha|hasta (?:el|la))\b/iu;
const partialDate = new RegExp("\\b(?:" + month + "|la semana pasada|el mes pasado|el a[ñn]o pasado)\\b", "iu");

export function historicalQuestion(draft: string, today: string) {
  const found = [...draft.matchAll(dates)];
  const hasReference = found.length > 0 || partialDate.test(draft);
  const temporal = historicalCue.test(draft) || /\bal\s+(?:d[ií]a\s+)?\d{1,2}\s+de\b/iu.test(draft)
    || found.some(match => /(?:\b(?:al|para el)\s+|\bvigen(?:te|cia)\b[^?]{0,65}\bel\s+)$/iu.test(draft.slice(0, match.index)));
  if (!temporal || !hasReference) return undefined;
  if (found.length !== 1 || /\b(?:entre|desde)\s+(?:el\s+)?$/iu.test(draft.slice(0, found[0]?.index))) {
    return { day: "", factQuestion: draft };
  }
  const [{ 0: raw, index }] = found;
  const relative = new RegExp("^" + relativeDate + "$", "iu").test(raw);
  const word = raw.toLowerCase();
  const daysAgo = word === "hoy" ? 0 : word === "ayer" ? 1 : word === "anteayer" ? 2 : Number(raw.match(/\d+/u)?.[0]);
  const day = relative
    ? new Date(Date.parse(today) - daysAgo * 86_400_000).toISOString().slice(0, 10)
    : normalizeCalendarDate(raw);
  const beforeDate = draft.slice(0, index).replace(/\b(?:a |con )fecha del?\s+(?:d[ií]a\s+)?$/iu, "");
  return { day, factQuestion: beforeDate + " " + draft.slice(index + raw.length) };
}
