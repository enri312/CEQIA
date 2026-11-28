import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Exercise the real project configuration against disposable files, never actual memories.
describe("frontera HTTP del servidor de desarrollo", () => {
  let root: string;
  let workspace: string;
  let server: ViteDevServer;
  let origin: string;
  // Keep fixtures on the project's drive: Vite's Windows /@fs middleware resolves
  // its raw static root on that drive. A cross-drive URL can fall back to HTML.
  const fixtureParent = fileURLToPath(new URL("../../../node_modules/.cache/", import.meta.url));
  const marker = "ALICE_SYNTHETIC_PRIVATE_FIXTURE";
  const privateFiles = ["data/records.json", "runtime/assets/avatar.vrm", ".cargo-target/cache.txt", ".env", "credentials.key", ".npmrc"];

  beforeAll(async () => {
    await mkdir(fixtureParent, {recursive:true});
    workspace = await mkdtemp(path.join(fixtureParent, "alice-dev-boundary-"));
    root = path.join(workspace, "Frontend");
    for (const file of privateFiles) {
      await mkdir(path.dirname(path.join(root, file)), { recursive:true });
      await writeFile(path.join(root, file), marker);
      await mkdir(path.dirname(path.join(workspace, file)), { recursive:true });
      await writeFile(path.join(workspace, file), marker);
    }
    await mkdir(path.join(root, "icons"));
    await writeFile(path.join(root, "icons/app.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await writeFile(path.join(root, "index.html"), "<!doctype html><title>Alice fixture</title>");
    server = await createServer({
      configFile: fileURLToPath(new URL("../../../Frontend/vite.config.ts", import.meta.url)),
      root, logLevel:"silent", server:{host:"127.0.0.1",port:0,watch:null,fs:{allow:[workspace]}},
    });
    await server.listen();
    const address = server.httpServer!.address();
    if (!address || typeof address === "string") throw Error("Missing ephemeral port");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await server?.close();
    if (workspace && path.dirname(path.resolve(workspace)) === path.resolve(fixtureParent)
        && path.basename(workspace).startsWith("alice-dev-boundary-")) {
      await rm(workspace, {recursive:true,force:true});
    }
  });
  it.each(privateFiles)("bloquea también el recurso hermano de Frontend: %s", async file => {
    const route = `/@fs/${path.join(workspace, file).replaceAll("\\", "/")}`;
    const response = await fetch(`${origin}${route}`);
    expect(response.status, route).toBe(403);
    expect(await response.text()).not.toContain(marker);
  });

  it.each(privateFiles)("bloquea %s con y sin consulta o ruta absoluta", async file => {
    for (const route of [`/${file}`, `/${file}?raw`, `/@fs/${path.join(root, file).replaceAll("\\", "/")}`]) {
      const response = await fetch(`${origin}${route}`);
      expect(response.status, route).toBe(403);
      expect(await response.text()).not.toContain(marker);
    }
  });
  it("bloquea el nombre codificado y no filtra por cambios de mayúsculas", async () => {
    expect((await fetch(`${origin}/%64ata/records.json`)).status).toBe(403);
    const response = await fetch(`${origin}/DATA/records.json`);
    const content = await response.text();
    expect(content).not.toContain(marker);
    // Case-sensitive filesystems have no DATA directory and may return the SPA
    // fallback (200). That must be the public fixture HTML, never private bytes.
    if (response.status === 200) expect(content).toContain("<title>Alice fixture</title>");
    else expect([403,404]).toContain(response.status);
  });
  it("mantiene disponibles la interfaz y los iconos públicos del proyecto", async () => {
    for (const route of ["/", "/icons/app.svg"]) {
      expect((await fetch(`${origin}${route}`)).status).toBe(200);
    }
  });
});
