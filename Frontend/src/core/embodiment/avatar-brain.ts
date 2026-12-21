import { invoke } from "@tauri-apps/api/core";
import { looks, type Look } from "./avatar-reaction";

export const avatarEmotions = ["neutral","alegria","tristeza","ira","sorpresa","calma","desagrado","miedo","aburrimiento","verguenza","concentracion","ansiedad","envidia","nostalgia"] as const;
export type AvatarEmotion = typeof avatarEmotions[number];
export type AvatarAction = "floor" | "chair" | "stand" | "visorOn" | "visorOff" | "visorProject" | "breathe" | "think" | "walk" | "walkBack" | "run" | "stepLeft" | "stepRight" | "turnLeft" | "turnRight" | "jump";
export type AvatarPresentation = { responseId: string; look: Look; source: "neutral" | "uncertainty" | "responseCue" | "userCue" };

export async function planAvatarAction(message: string): Promise<AvatarAction | null> {
  const action = await invoke<AvatarAction | null>("avatar_plan_action", { message });
  return action;
}

export function validateAvatarPresentation(value: AvatarPresentation, responseId: string): AvatarPresentation {
  if (value.responseId !== responseId || !looks.includes(value.look)
      || !["neutral", "uncertainty", "responseCue", "userCue"].includes(value.source)) {
    return { responseId, look: "neutral", source: "neutral" };
  }
  return value;
}

export async function planAvatarPresentation(exchangeId: string, responseId: string): Promise<AvatarPresentation> {
  try {
    const plan = await invoke<AvatarPresentation>("avatar_plan_presentation", { exchangeId });
    return validateAvatarPresentation(plan, responseId);
  } catch {
    return { responseId, look: "neutral", source: "neutral" };
  }
}
