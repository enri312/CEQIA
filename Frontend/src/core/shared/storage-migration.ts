type StorageReaderWriter = Pick<Storage, "getItem" | "setItem">;

export const compatibleStorageKeys = {
  conversations: { current: "ceqia-sessions-v1", previous: ["alice-cognitive-core-sessions-v1", "proyecto-p-sessions-v1"] },
  cloud: { current: "ceqia-cloud-selection-v1", previous: ["alice-cognitive-core-cloud-selection-v1"] },
  duckSpotify: { current: "ceqia-voice-duck-spotify", previous: ["nyxia-voice-duck-spotify"] },
  inputSensitivity: { current: "ceqia-voice-input-sensitivity", previous: ["nyxia-voice-input-sensitivity"] },
  directInput: { current: "ceqia-voice-input-direct", previous: ["nyxia-voice-input-direct"] },
} as const;

export function readCompatibleStorage<T>(
  storage: StorageReaderWriter,
  keys: { current: string; previous: readonly string[] },
  parse: (value: string) => T | undefined,
): T | undefined {
  for (const key of [keys.current, ...keys.previous]) {
    try {
      const raw = storage.getItem(key);
      if (raw === null) continue;
      const result = parse(raw);
      if (result === undefined) continue;
      if (key !== keys.current) {
        try { storage.setItem(keys.current, raw); } catch { /* Can still use the recovered setting. */ }
      }
      return result;
    } catch { /* An invalid value does not block recovery from the next key. */ }
  }
  return undefined;
}

export function loadCompatibleArray<T>(storage: StorageReaderWriter, primaryKey: string, legacyKeys: readonly string[]): T[] {
  for (const key of [primaryKey, ...legacyKeys]) {
    try {
      const value = storage.getItem(key);
      if (!value) continue;
      const parsed = JSON.parse(value) as unknown;
      if (!Array.isArray(parsed)) continue;
      if (key !== primaryKey) storage.setItem(primaryKey, value);
      return parsed as T[];
    } catch {
      // Un registro corrupto no impide intentar la siguiente fuente compatible.
    }
  }
  return [];
}
