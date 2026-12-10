import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "vitest";

const run = promisify(execFile);
const downloader = fileURLToPath(new URL("../../bootstrap/install/resume-download.mjs", import.meta.url));

test("continúa una descarga parcial y conserva sus bytes cuando el rango no coincide", async () => {
  const content = Buffer.from("abcdefghij");
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.headers.range);
    const start = request.url === "/wrong" ? 3 : 4;
    response.writeHead(206, { "Content-Range": `bytes ${start}-9/10` });
    response.end(content.subarray(start));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const work = await mkdtemp(path.join(tmpdir(), "nyxia-gemma-range-"));
  const partial = path.join(work, "model.gguf.part");
  async function download(route) {
    await run(process.execPath, [downloader, partial, `http://127.0.0.1:${server.address().port}${route}`, "10"],
      { timeout: 10_000, windowsHide: true });
  }

  try {
    await writeFile(partial, content.subarray(0, 4));
    await assert.rejects(download("/wrong"), /rango distinto/);
    assert.deepEqual(await readFile(partial), content.subarray(0, 4));
    await download("/valid");
    assert.deepEqual(await readFile(partial), content);
    await download("/already-complete");
    assert.deepEqual(requests, ["bytes=4-", "bytes=4-"]);
  } finally {
    server.close();
    await rm(work, { recursive: true, force: true });
  }
});
