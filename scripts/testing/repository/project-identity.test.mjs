import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

describe("Identidad de CEQIA", () => {
  it("separa las fuentes de Frontend y mantiene la coordinación desde la raíz", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const project = JSON.parse(read("package.json"));
    const frontend = JSON.parse(read("Frontend/package.json"));
    const lock = JSON.parse(read("package-lock.json"));
    expect(project.workspaces).toEqual(["Frontend"]);
    expect(frontend.name).toBe("@ceqia/frontend");
    expect(lock.packages.Frontend.name).toBe(frontend.name);
    expect(project.scripts.dev).toContain("--workspace=Frontend");
    expect(project.scripts.build).toContain("--workspace=Frontend");
    for (const file of ["Frontend/src/main.ts", "Frontend/index.html", "Frontend/vite.config.ts", "Frontend/icons/app-ceqia.svg", "Frontend/crates/dioxus-ui/Cargo.toml"]) {
      expect(existsSync(path.join(root, file)), file).toBe(true);
    }
    for (const previous of ["src", "public", "icons", "crates", "index.html", "vite.config.ts"]) expect(existsSync(path.join(root, previous)), previous).toBe(false);
  });
  it("mantiene backend y adaptadores juntos y conserva la ruta del frontend de Tauri", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const native = path.join(root, "Backend", "src-tauri");
    const config = JSON.parse(read("Backend/src-tauri/tauri.conf.json"));
    expect(path.resolve(native, config.build.frontendDist)).toBe(path.join(root, "Frontend/dist"));
    expect(existsSync(path.join(root, "Backend/adapters/document_reader.py"))).toBe(true);
    expect(existsSync(path.join(root, "Backend/adapters/linux_media_bridge.py"))).toBe(true);
    expect(existsSync(path.join(root, "src-tauri"))).toBe(false);
    expect(existsSync(path.join(root, "scripts/adapters"))).toBe(false);
  });
  it("usa CEQIA en los paquetes, el binario nativo y la ventana", () => {
    expect(JSON.parse(read("package.json")).name).toBe("ceqia");
    const lock = JSON.parse(read("package-lock.json"));
    expect(lock.name).toBe("ceqia");
    expect(lock.packages[""].name).toBe("ceqia");
    expect(read("Backend/src-tauri/Cargo.toml")).toContain('name = "ceqia"');
    expect(read("Backend/src-tauri/Cargo.toml")).toContain('name = "ceqia_lib"');
    expect(read("Backend/src-tauri/src/main.rs")).toContain("ceqia_lib::run()");
    expect(read("scripts/testing/desktop/dioxus-native-smoke.mjs")).toContain('title: \'CEQIA — PRUEBA AISLADA DIOXUS\'');
    const config = JSON.parse(read("Backend/src-tauri/tauri.conf.json"));
    expect(config.productName).toBe("CEQIA");
    expect(config.app.windows[0].title).toContain("CEQIA");
  });

  it("preserves persistent identity and storage keys during the rebrand", () => {
    expect(JSON.parse(read("Backend/src-tauri/tauri.conf.json")).identifier).toBe("com.carlosnunez.ceqia");
    const memory = read("Frontend/src/core/memory/memory-session.ts");
    expect(memory).toContain("compatibleStorageKeys.conversations");
    expect(read("Frontend/src/core/conversation/conversation-session.ts")).toContain("compatibleStorageKeys.cloud");
    const compatibility = read("Frontend/src/core/shared/storage-migration.ts");
    expect(compatibility).toContain('"ceqia-sessions-v1"');
    expect(compatibility).toContain('"ceqia-cloud-selection-v1"');
    expect(compatibility).toContain('"proyecto-p-sessions-v1"');
  });

  it("uses one emblem source in the browser and the dashboard", () => {
    expect(read("Frontend/crates/dioxus-ui/src/navigation_ui.rs")).toContain("CEQIA · MEMORIA, COGNICIÓN Y PRESENCIA");
    expect(read("Frontend/index.html")).toContain("<title>CEQIA</title>");
    expect(read("README.md")).toMatch(/^# CEQIA$/m);
    expect(read("README.md")).toContain('alt="Emblema de CEQIA"');
    expect(read("docs/Proyecto_Ceqia.html")).toContain("<title>CEQIA — Documento maestro</title>");
    const emblem = read("Frontend/icons/app-ceqia.svg");
    expect(emblem).toContain('aria-label="Emblema de CEQIA"');
    expect(read("Frontend/index.html")).toContain('href="/icons/app-ceqia.svg"');
    expect(existsSync(new URL("../../../Frontend/public/favicon.svg", import.meta.url))).toBe(false);
  });

  it("recognizes both executable names for launch and self-observation safety", () => {
    const launcher = read("Iniciar Ceqia.cmd");
    expect(launcher).toContain("%~dp0scripts\\bootstrap\\launch-windows.ps1");
    expect(launcher).toContain("[CEQIA]");
    expect([...new Set(launcher.match(/\[[A-Z]{4,8}\]/g))]).toEqual(["[CEQIA]"]);

    expect(launcher).not.toMatch(/nyxia/i);
    expect(read("Iniciar Ceqia.sh")).toContain("flock -n");
    expect(read("Iniciar Ceqia.sh")).toContain("NYXIA_DATA_DIR");
    const windowsLauncher = read("scripts/bootstrap/launch-windows.ps1");
    expect(windowsLauncher).toContain("'alice-continuum','alice-cognitive-core'");
    expect(windowsLauncher).toContain("[CEQIA]");
    expect([...new Set(windowsLauncher.match(/\[[A-Z]{4,8}\]/g))]).toEqual(["[CEQIA]"]);

    expect(windowsLauncher).toContain("NYXIA_DATA_DIR");
    const observer = read("Backend/src-tauri/src/observation.rs");
    expect(observer).toContain('eq_ignore_ascii_case("ceqia.exe")');
    expect(observer).toContain('eq_ignore_ascii_case("nyxia.exe")');
    expect(observer).toContain('eq_ignore_ascii_case("alice-continuum.exe")');
    expect(observer).toContain('eq_ignore_ascii_case("alice-cognitive-core.exe")');
  });
});
