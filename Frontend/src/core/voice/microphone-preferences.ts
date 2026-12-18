import { compatibleStorageKeys, readCompatibleStorage } from "../shared/storage-migration";
import type { MicrophoneSensitivity } from "./noise-types";

type MicrophonePreferences = {
  device: string;
  sensitivity: MicrophoneSensitivity;
  directSignal: boolean;
  duckSpotify: boolean;
};

const { duckSpotify, inputSensitivity, directInput } = compatibleStorageKeys;
const spotifyDuckingKey = duckSpotify.current;
const sensitivityKey = inputSensitivity.current;
const directSignalKey = directInput.current;
const preferences: MicrophonePreferences = {
  device: "", sensitivity: "soft", directSignal: false, duckSpotify: true,
};

try {
  preferences.duckSpotify = readCompatibleStorage(localStorage, duckSpotify, value => value === "true" || value === "false" ? value : undefined) !== "false";
  preferences.sensitivity = readCompatibleStorage(localStorage, inputSensitivity, value => value === "normal" || value === "soft" ? value : undefined) === "normal" ? "normal" : "soft";
  preferences.directSignal = readCompatibleStorage(localStorage, directInput, value => value === "true" || value === "false" ? value : undefined) === "true";
}
catch { /* Use the default if storage is unavailable. */ }

export function microphonePreferences() {
  return { ...preferences };
}

export function updateMicrophonePreferences(change: Partial<MicrophonePreferences>) {
  Object.assign(preferences, change);
  try {
    if (change.duckSpotify !== undefined) localStorage.setItem(spotifyDuckingKey, String(change.duckSpotify));
    if (change.sensitivity !== undefined) localStorage.setItem(sensitivityKey, change.sensitivity);
    if (change.directSignal !== undefined) localStorage.setItem(directSignalKey, String(change.directSignal));
  }
  catch { /* The settings still apply for this session. */ }
}

export function spotifyDuckingAvailable(desktopApp: boolean) {
  return desktopApp && /Windows/i.test(navigator.userAgent);
}
