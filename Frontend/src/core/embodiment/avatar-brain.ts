export const avatarEmotions = ["neutral","alegria","tristeza","ira","sorpresa","calma","desagrado","miedo","aburrimiento","verguenza","concentracion","ansiedad","envidia","nostalgia"] as const;
export type AvatarEmotion = typeof avatarEmotions[number];
export type AvatarPosture = "floor" | "chair" | "stand";

export function requestedAvatarPosture(text:string): AvatarPosture | null {
  const simple = text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim()
    .replace(/^[¿¡]+/,"").replace(/^(?:ceqia[,:]?\s+)?(?:por favor[,:]?\s+)?(?:pod(?:es|rias)\s+)?/,"")
    .replace(/(?:,?\s+por favor)?[.!?]*$/,"").trim();
  if (/^(?:(?:sentate|sientate|sentar(?:te)?|senta a ceqia) (?:en el (?:piso|suelo)|(?:al|en) suelo))$/.test(simple)) return "floor";
  if (/^(?:sentate|sientate|sentar(?:te)?|senta a ceqia) en (?:la|una) silla$/.test(simple)) return "chair";
  if (/^(?:levantate|levantarte|ponte de pie|ponete de pie|ponerte de pie)(?: (?:del piso|del suelo|de la silla))?$/.test(simple)) return "stand";
  return null;
}
