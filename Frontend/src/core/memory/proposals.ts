export type Episode = { id: string; intention: string; kind: string; memoryType: string; memoryStatus: string;
  accessibilityStatus?: string; suppressionStatus?: string; archiveStatus?: string; deletionStatus?: string };
export const eligible = (r: Episode) => r.kind === "Conversación" && r.memoryType === "episodic"
  && r.memoryStatus === "confirmed" && r.accessibilityStatus !== "dormant"
  && !r.suppressionStatus && !r.archiveStatus && !r.deletionStatus && Boolean(r.intention?.trim());
export const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort());
const skip = new Set("sobre entre desde hasta cuando donde porque tiene tienen puede puedo quiero para como esta este estos estas pero tambien caso hacer otros otra otro mismo misma nuevo nueva cada todos todas despues antes informacion registro datos pregunta respuesta experiencia aprender explicar".split(" "));

// Bound both the posting lists and vocabulary per episode. Never generate a graph edge.
export function discover(records: Episode[], excluded: Set<string>) {
  const postings = new Map<string, Episode[]>();
  const limit = Math.min(10, Math.max(2, Math.floor(records.length / 100)));
  for (const r of records.filter(eligible)) {
    const words = r.intention.slice(0, 400).toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];
    for (const word of [...new Set(words)].slice(0, 32)) {
      if (word.length < 4 || word.length > 40 || skip.has(word) || !/\p{L}/u.test(word)) continue;
      const list = postings.get(word) ?? [];
      if (list.length <= limit) list.push(r);
      postings.set(word, list);
    }
  }
  const pairs = new Map<string, { a: Episode; b: Episode; terms: string[]; score: number }>();
  for (const [word, list] of postings) {
    if (list.length > limit) continue;
    for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) {
      const key = pairKey(a.id, b.id);
      if (a.id === b.id || excluded.has(key) || a.intention === b.intention) continue;
      const pair = pairs.get(key) ?? { a, b, terms: [] as string[], score: 0 };
      pair.terms.push(word);
      pair.score += 1 / list.length;
      pairs.set(key, pair);
    }
  }
  return [...pairs.values()].sort((a,b) => b.score - a.score).slice(0, 6);
}

// Two candidate links support a question, never a new claim about their endpoints.
export function missingBridge(pairs: ReturnType<typeof discover>, excluded: Set<string>) {
  for (const [i,left] of pairs.entries()) for (const right of pairs.slice(i+1)) {
    const via = [left.a,left.b].find(r => r.id === right.a.id || r.id === right.b.id);
    if (!via || left.terms.some(t => right.terms.includes(t))) continue;
    const a = via.id === left.a.id ? left.b : left.a;
    const b = via.id === right.a.id ? right.b : right.a;
    if (excluded.has(pairKey(a.id,b.id)) || pairs.some(p => pairKey(p.a.id,p.b.id) === pairKey(a.id,b.id))) continue;
    return { a, via, b, question: "¿Qué evidencia conecta «" + left.terms[0] + "» con «" + right.terms[0] + "» fuera de la ficha común?" };
  }
  return null;
}

export function parseProposal(line: string) {
  const link = String.raw`\[\[Memoria sincronizada/Recuerdos registrados/([a-f0-9]{64})(?:\|[^\[\]\r\n]{1,160})?\]\]`;
  const match = new RegExp("^" + link + " *(?:→|->) *" + link + "$").exec(line.trim());
  return match && match[1] !== match[2] ? match.slice(1) : null;
}
