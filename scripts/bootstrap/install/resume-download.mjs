import { createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Transform, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const [destination, url, sizeArgument] = process.argv.slice(2);
const size = Number(sizeArgument);
if (!Number.isSafeInteger(size) || size <= 0) throw new Error("Tamaño de descarga inválido.");

const partial = await stat(destination).catch(error => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
const offset = partial?.size ?? 0;
if (offset === size) process.exit(0);
if (offset > size) throw new Error("El archivo parcial supera el tamaño esperado.");

const response = await fetch(url, {
  headers: offset ? { Range: `bytes=${offset}-` } : {},
  signal: AbortSignal.timeout(30 * 60_000),
});
const resumed = offset > 0 && response.status === 206;
if (!response.body || (response.status !== 200 && !resumed)) {
  throw new Error(`HTTP ${response.status} al descargar.`);
}
if (resumed && response.headers.get("content-range") !== `bytes ${offset}-${size - 1}/${size}`) {
  await response.body.cancel();
  throw new Error("El servidor devolvió un rango distinto al solicitado.");
}

let received = resumed ? offset : 0;
let lastPercent = Math.floor(received * 10 / size) * 10;
const countBytes = new Transform({
  transform(chunk, _encoding, callback) {
    received += chunk.length;
    if (received > size) callback(new Error("La descarga supera el tamaño esperado."));
    else {
      const percent = Math.floor(received * 10 / size) * 10;
      if (percent > lastPercent) {
        lastPercent = percent;
        console.log(`[NYXIA] ${percent}% descargado.`);
      }
      callback(null, chunk);
    }
  },
});
if (resumed) console.log(`[NYXIA] Reanudando desde ${offset} de ${size} bytes.`);
await pipeline(Readable.fromWeb(response.body), countBytes, createWriteStream(destination, { flags: resumed ? "a" : "w" }));
if (received !== size) throw new Error("Descarga incompleta. Repetí --prepare-gemma para continuar.");
