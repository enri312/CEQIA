import type { MicrophoneSensitivity } from "./noise-types";

type MicrophonePreferences = {
  device: string;
  sensitivity: MicrophoneSensitivity;
  directSignal: boolean;
  duckSpotify: boolean;
};

const spotifyDuckingKey = "nyxia-voice-duck-spotify";
const sensitivityKey = "nyxia-voice-input-sensitivity";
const directSignalKey = "nyxia-voice-input-direct";
const preferences: MicrophonePreferences = {
  device: "", sensitivity: "soft", directSignal: false, duckSpotify: true,
};

try {
  preferences.duckSpotify = localStorage.getItem(spotifyDuckingKey) !== "false";
  preferences.sensitivity = localStorage.getItem(sensitivityKey) === "normal" ? "normal" : "soft";
  preferences.directSignal = localStorage.getItem(directSignalKey) === "true";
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
