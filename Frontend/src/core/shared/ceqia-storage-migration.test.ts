import { describe, expect, it } from "vitest";
import { compatibleStorageKeys as keys, loadCompatibleArray, readCompatibleStorage } from "./storage-migration";

function memory(initial: Record<string, string>, writable = true) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => {
    if (!writable) throw new Error("blocked");
    map.set(k, v);
  }};
}
const textValue = (value: string) => value || undefined;

describe("migración de preferencias CEQIA", () => {
  it("copia la selección anterior sin borrar su original", () => {
    const k = keys.cloud;
    const storage = memory({ [k.previous[0]]: "configuración previa" });
    expect(readCompatibleStorage(storage, k, textValue)).toBe("configuración previa");
    expect(storage.getItem(k.current)).toBe("configuración previa");
    expect(storage.getItem(k.previous[0])).toBe("configuración previa");
  });
  it("prefiere el valor vigente, incluso si representa falso", () => {
    const k = keys.directInput;
    const storage = memory({ [k.previous[0]]: "true", [k.current]: "false" });
    expect(readCompatibleStorage(storage, k, textValue)).toBe("false");
  });
  it("recupera el valor aunque la escritura esté bloqueada", () => {
    const k = keys.duckSpotify;
    expect(readCompatibleStorage(memory({ [k.previous[0]]: "false" }, false), k, textValue)).toBe("false");
  });
  it("un array vigente vacío no resucita registros antiguos", () => {
    const k = keys.conversations;
    const storage = memory({ [k.current]: "[]", [k.previous[0]]: "[1]" });
    expect(loadCompatibleArray(storage, k.current, k.previous)).toEqual([]);
  });
});
