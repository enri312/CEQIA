import aliasPattern from "./alias-query.json";
import aliasForms from "../memory/alias-forms.json";
import autobiographyPattern from "./autobiography-query.json";
export const aliasQuestion = new RegExp(aliasPattern.replace("@role@",aliasForms.role)+"|"+autobiographyPattern,"iu");

const temporal = new RegExp(autobiographyPattern,"iu");
const prefix = /^(?:(?:hola|oye|ey|hey|disculpa|por favor)[,\s]+)?(?:ceqia|asistente[,\s]+escucha mi voz)[,.:;!?\s]+/iu;
const followup = /^(?:esper[aá][,\s]+)?(¿?(?:y|qu[eé] (?:pas[oó]|hicimos|hice)) (?:antes|despu[eé]s)[?.!]?)$/iu;

export function spokenRecall(text: string, duringPlayback: boolean, timeline: boolean) {
  const phrase = text.trim();
  if (timeline) {
    const next = followup.exec(phrase)?.[1];
    if (next) return next;
  }
  if (duringPlayback || !prefix.test(phrase)) return;
  const query = phrase.replace(prefix, "");
  return aliasQuestion.test(query) ? query : undefined;
}

export function canContinueTimeline(text: string, responseId: string) {
  return temporal.test(text.trim()) && responseId.startsWith("event-resolved:");
}
