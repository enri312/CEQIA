import { describe, expect, it, vi } from "vitest";
import { playPcm, receiveVoice } from "./live-audio";

const meta = { mimeType: "audio/pcm" };
const block = btoa(String.fromCharCode(0, 128, 255, 127));

describe("canal de voz de sesión", () => {
  it("entrega antes del cierre y conserva el último bloque aunque la respuesta se adelante", async () => {
    let send!: (chunk: string) => void;
    let complete!: (value: unknown) => void;
    const stream = await receiveVoice(packet => {
      send = packet;
      packet(block);
      return new Promise(resolve => { complete = resolve; });
    }) as ReadableStream;
    const reader = stream.getReader();
    expect((await reader.read()).value).toEqual(new Uint8Array([0,128,255,127]));
    complete(meta);
    await Promise.resolve();
    send(block);
    send("");
    expect((await reader.read()).done).toBe(false);
    expect((await reader.read()).done).toBe(true);
  });

  it("descarta audio vacío, truncado o demasiado grande", async () => {
    for (const invalid of ["", "AA==", "A".repeat(10244)]) {
      await expect(receiveVoice(async send => { send(invalid); return meta; })).rejects.toThrow();
    }
  });

  it("propaga fallos después del primer paquete y no reintenta", async () => {
    let disconnect!: (error: Error) => void;
    const invoke = vi.fn((send: (chunk: string) => void) => {
      send(block);
      return new Promise<unknown>((_, reject) => { disconnect = reject; });
    });
    const voice = await receiveVoice(invoke) as ReadableStream;
    const reader = voice.getReader();
    expect((await reader.read()).value).toEqual(new Uint8Array([0,128,255,127]));
    const pending = reader.read();
    disconnect(Error("sin conexión"));
    await expect(pending).rejects.toThrow("sin conexión");
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("respeta el MP3 de una frase local", async () => {
    const cached = { mimeType:"audio/mpeg", requestId:"423491ab-814c-4688-9d69-39a40c7e8baf",
      characterCount:4, durationMs:1, audioBase64:"AAAA", ephemeral:true, localClip:"reused" };
    expect(await receiveVoice(async () => cached)).toEqual(cached);
  });

  it("programa PCM sin solaparlo y cancela todos los nodos al interrumpir", async () => {
    const stop = vi.fn(), start = vi.fn(), first = vi.fn();
    const samples = new Float32Array(2);
    const output = {
      currentTime: 2,
      createBuffer: (channels: number, count: number, rate: number) => {
        expect([channels,count,rate]).toEqual([1,2,24000]);
        return { duration: count/rate, getChannelData: () => samples };
      },
      createBufferSource: () => ({ start, stop, connect: vi.fn(), disconnect: vi.fn() }),
    } as unknown as AudioContext;
    let late!: (chunk: string) => void;
    const stream = await receiveVoice(async send => {
      late = send; send(block); send(block);
      return meta;
    }) as ReadableStream;
    const signal = new AbortController();
    const played = playPcm(stream, output, {} as AudioNode, first, signal.signal);
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    expect(start.mock.calls).toEqual([[2],[2+2/24000]]);
    expect(Array.from(samples)).toEqual([-1,32767/32768]);
    signal.abort();
    late(block); late("");
    await played;
    expect(first).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledTimes(2);
  });
});
