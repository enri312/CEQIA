import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

describe("Identidad de Nyxia", () => {
  it("separa las fuentes de Frontend y mantiene la coordinación desde la raíz", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const project = JSON.parse(read("package.json"));
    const frontend = JSON.parse(read("Frontend/package.json"));
    const lock = JSON.parse(read("package-lock.json"));
    expect(project.workspaces).toEqual(["Frontend"]);
    expect(frontend.name).toBe("@nyxia/frontend");
    expect(lock.packages.Frontend.name).toBe(frontend.name);
    expect(project.scripts.dev).toContain("--workspace=Frontend");
    expect(project.scripts.build).toContain("--workspace=Frontend");
    for (const file of ["Frontend/src/main.ts", "Frontend/index.html", "Frontend/vite.config.ts", "Frontend/public/favicon.svg", "Frontend/crates/dioxus-ui/Cargo.toml"]) {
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
  it("usa Nyxia en los paquetes y la ventana de escritorio", () => {
    expect(JSON.parse(read("package.json")).name).toBe("nyxia");
    const lock = JSON.parse(read("package-lock.json"));
    expect(lock.name).toBe("nyxia");
    expect(lock.packages[""].name).toBe("nyxia");
    expect(read("Backend/src-tauri/Cargo.toml")).toContain('name = "nyxia"');
    expect(read("Backend/src-tauri/Cargo.toml")).toContain('name = "nyxia_lib"');
    expect(read("Backend/src-tauri/src/main.rs")).toContain("nyxia_lib::run()");
    expect(read("scripts/testing/desktop/dioxus-native-smoke.mjs")).toContain('title: \'Nyxia — PRUEBA AISLADA DIOXUS\'');
    const config = JSON.parse(read("Backend/src-tauri/tauri.conf.json"));
    expect(config.productName).toBe("Nyxia");
    expect(config.app.windows[0].title).toContain("Nyxia");
  });

  it("preserves persistent identity and storage keys during the rebrand", () => {
    expect(JSON.parse(read("Backend/src-tauri/tauri.conf.json")).identifier).toBe("com.carlosnunez.alicecognitivecore");
    const memory = read("Frontend/src/core/memory/memory-session.ts");
    expect(memory).toContain('const storageKey = "alice-cognitive-core-sessions-v1"');
    expect(read("Frontend/src/core/conversation/conversation-session.ts")).toContain('const cloudSelectionKey = "alice-cognitive-core-cloud-selection-v1"');
    expect(memory).toContain('"proyecto-p-sessions-v1"');
  });

  it("brands the UI and documentation without renaming the character asset", () => {
    expect(read("Frontend/crates/dioxus-ui/src/navigation_ui.rs")).toContain("NYXIA · MEMORIA, COGNICIÓN Y PRESENCIA");
    expect(read("Frontend/index.html")).toContain("<title>Nyxia</title>");
    expect(read("README.md")).toMatch(/^# CEQIA$/m);
    expect(read("README.md")).toContain('alt="Emblema de CEQIA"');
    expect(read("docs/Proyecto_Nyxia.html")).toContain("<title>Nyxia — Documento maestro</title>");
    const emblem = read("Frontend/icons/app-alice.svg");
    expect(emblem).toContain('aria-label="Emblema de Nyxia"');
    expect(read("Frontend/public/favicon.svg")).toBe(emblem);
  });

  it("recognizes both executable names for launch and self-observation safety", () => {
    const launcher = read("Iniciar Nyxia.cmd");
    expect(launcher).toContain("%~dp0scripts\\bootstrap\\launch-windows.ps1");
    expect(launcher).toContain("[NYXIA]");
    expect(launcher).not.toContain("[ALICE]");
    expect(read("Iniciar Nyxia.sh")).toContain("flock -n");
    const windowsLauncher = read("scripts/bootstrap/launch-windows.ps1");
    expect(windowsLauncher).toContain("'alice-continuum','alice-cognitive-core'");
    expect(windowsLauncher).toContain("[NYXIA]");
    expect(windowsLauncher).not.toContain("[ALICE]");
    const observer = read("Backend/src-tauri/src/observation.rs");
    expect(observer).toContain('eq_ignore_ascii_case("nyxia.exe")');
    expect(observer).toContain('eq_ignore_ascii_case("alice-continuum.exe")');
    expect(observer).toContain('eq_ignore_ascii_case("alice-cognitive-core.exe")');
  });
});
