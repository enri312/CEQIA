import type { MicrophoneSensitivity } from "./noise-types";

type MicrophonePreferences = {
  device: string;
  sensitivity: MicrophoneSensitivity;
  directSignal: boolean;
  duckSpotify: boolean;
};

const spotifyDuckingKey = "nyxia-voice-duck-spotify";
const preferences: MicrophonePreferences = {
  device: "", sensitivity: "soft", directSignal: false, duckSpotify: true,
};

try { preferences.duckSpotify = localStorage.getItem(spotifyDuckingKey) !== "false"; }
catch { /* Use the default if storage is unavailable. */ }

export function microphonePreferences() {
  return { ...preferences };
}

export function updateMicrophonePreferences(change: Partial<MicrophonePreferences>) {
  Object.assign(preferences, change);
  if (change.duckSpotify !== undefined) {
    try { localStorage.setItem(spotifyDuckingKey, String(change.duckSpotify)); }
    catch { /* The setting still applies for this session. */ }
  }
}

export function spotifyDuckingAvailable(desktopApp: boolean) {
  return desktopApp && /Windows/i.test(navigator.userAgent);
}
