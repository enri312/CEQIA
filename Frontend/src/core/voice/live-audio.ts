import type { VoiceOutputResult } from "./voice-output";
import { parseVoiceOutputResult } from "./voice-output";

export type SessionAudio = VoiceOutputResult | ReadableStream<Uint8Array>;

// Resolve at the first packet. The IPC response can arrive before the final
// channel message, so require both success and the ordered end marker.
export function receiveVoice(send: (packet: (value: string) => void) => Promise<unknown>): Promise<SessionAudio> {
  return new Promise((resolve, reject) => {
    let controller: ReadableStreamDefaultController<Uint8Array>;
    let stopped = false, ended = false, complete = false, size = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(value) { controller = value; },
      cancel() { stopped = true; clearTimeout(timer); },
    });
    function fail(error: unknown) {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      controller.error(error);
      reject(error);
    }
    function finish() {
      if (!complete || !ended) return;
      if (!size) return fail(Error("Voz vacía."));
      clearTimeout(timer);
      stopped = true;
      controller.close();
    }
    send(value => {
      if (stopped) return;
      try {
        if (ended || typeof value !== "string" || value.length > 10240) throw Error("Bloque de voz inválido.");
        if (!value) { ended = true; finish(); return; }
        const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
        size += bytes.length;
        if (!bytes.length || bytes.length % 2 || size > 12 * 1024 * 1024) throw Error("PCM inválido.");
        controller.enqueue(bytes);
        if (size === bytes.length) resolve(stream);
      } catch (error) { fail(error); }
    }).then(result => {
      if (stopped) return;
      if ((result as { mimeType?: unknown })?.mimeType !== "audio/pcm") {
        if (size || ended) throw Error("Formato inesperado de voz.");
        const clip = parseVoiceOutputResult(result);
        stopped = true;
        controller.close();
        resolve(clip);
        return;
      }
      complete = true;
      timer = setTimeout(() => fail(Error("Entrega de voz incompleta.")), 5000);
      finish();
    }).catch(fail);
  });
}

export async function playPcm(
  stream: ReadableStream<Uint8Array>, output: AudioContext, destination: AudioNode,
  started?: () => void, signal?: AbortSignal,
) {
  const reader = stream.getReader();
  const active = new Set<AudioBufferSourceNode>();
  let next = 0, first = true;
  let drained: (() => void) | undefined;
  function stop() {
    void reader.cancel().catch(() => undefined);
    for (const node of active) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    active.clear();
    drained?.();
  }
  signal?.addEventListener("abort", stop, { once: true });
  try {
    while (!signal?.aborted) {
      const { done, value } = await reader.read();
      if (done || signal?.aborted) break;
      const pcm = new DataView(value.buffer, value.byteOffset, value.byteLength);
      const buffer = output.createBuffer(1, value.length / 2, 24000);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768;
      const node = output.createBufferSource();
      node.buffer = buffer;
      node.connect(destination);
      node.onended = () => {
        node.disconnect();
        active.delete(node);
        if (!active.size) drained?.();
      };
      next = Math.max(output.currentTime, next);
      node.start(next);
      active.add(node);
      next += buffer.duration;
      if (first) { first = false; started?.(); }
    }
    if (active.size) await new Promise<void>(resolve => { drained = resolve; });
  } finally {
    signal?.removeEventListener("abort", stop);
    stop();
    reader.releaseLock();
  }
}
