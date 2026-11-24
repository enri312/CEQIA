// This worklet contains only buffering and metering; WASM runs in noise-worker.
import type { AudioSignalCounters, NoiseFailureReason } from "./noise-types";
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

class AliceNoiseBridge extends AudioWorkletProcessor {
  private worker: MessagePort | null = null;
  private input = new Float32Array(480);
  private inputAt = 0;
  // Bound scheduling jitter to half a second; a brief busy worker must not
  // abort a take. Startup latency remains two frames, independent of capacity.
  private ring = new Float32Array(480 * 50);
  private writeAt = 0;
  private readAt = 0;
  private available = 0;
  private pending = 0;
  private alive = true;
  private primed = false;
  private frames = 0;
  private energy = 0;
  private probability = 0;
  private voicedMs = 0;
  private signal: AudioSignalCounters = {
    inputSamples: 0, inputSquareSum: 0, inputPeak: 0, inputClippedSamples: 0,
    outputSamples: 0, outputSquareSum: 0, outputPeak: 0,
  };
  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<{ type: string; port?: MessagePort }>) => {
      if (event.data.type === "close") { this.alive = false; this.worker?.close(); return; }
      if (!this.alive || this.worker || event.data.type !== "connect" || !event.data.port) return;
      this.worker = event.data.port;
      this.worker.onmessage = (message: MessageEvent<{ frame: Float32Array; probability: number; rms: number }>) => {
        if (!this.alive) return;
        const { frame, probability, rms } = message.data;
        this.pending--;
        if (this.available + frame.length > this.ring.length) { this.fail("output_overflow"); return; }
        // Use probability for speech detection. Record the samples RNNoise
        // returned so low-probability consonants are not attenuated again.
        for (let i = 0; i < frame.length; i++) {
          this.ring[this.writeAt] = frame[i];
          this.writeAt = (this.writeAt + 1) % this.ring.length;
        }
        this.available += frame.length;
        this.energy += rms * rms;
        this.probability = Math.max(this.probability, probability);
        if (probability >= 0.65) this.voicedMs += 10;
        if (++this.frames === 5) {
          this.port.postMessage({ type: "metrics", rms: Math.sqrt(this.energy / this.frames), probability: this.probability, voicedMs: this.voicedMs, frames: this.frames, signal: { ...this.signal } });
          this.frames = this.energy = this.probability = this.voicedMs = 0;
        }
      };
      this.worker.start();
      this.port.postMessage({ type: "ready" });
    };
  }
  private fail(reason: NoiseFailureReason) {
    if (!this.alive) return;
    this.alive = false;
    this.worker?.close();
    const message = reason === "input_backlog"
      ? "El procesador de ruido no respondió a tiempo. La toma se descartó."
      : reason === "output_overflow"
        ? "La salida del filtro de audio se acumuló demasiado. La toma se descartó."
        : "El filtro de audio requiere una captura a 48 kHz. La toma se descartó.";
    this.port.postMessage({ type: "error", reason, message });
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const output = outputs[0]?.[0];
    if (!output) return this.alive;
    output.fill(0);
    if (!this.alive || !this.worker) return this.alive;
    if (sampleRate !== 48000) { this.fail("unsupported_rate"); return false; }
    const input = inputs[0]?.[0];
    for (let i = 0; i < output.length; i++) {
      const sample = input?.[i] ?? 0;
      this.signal.inputSamples++;
      this.signal.inputSquareSum += sample * sample;
      this.signal.inputPeak = Math.max(this.signal.inputPeak, Math.abs(sample));
      if (Math.abs(sample) > 1) this.signal.inputClippedSamples++;
      this.input[this.inputAt++] = Math.max(-1, Math.min(1, sample)) * 32768;
      if (this.inputAt === 480) {
        if (++this.pending > 50) { this.fail("input_backlog"); return false; }
        this.worker.postMessage(this.input, [this.input.buffer]);
        this.input = new Float32Array(480);
        this.inputAt = 0;
      }
      if (!this.primed && this.available >= 960) this.primed = true;
      if (this.primed && this.available > 0) {
        output[i] = this.ring[this.readAt];
        this.readAt = (this.readAt + 1) % this.ring.length;
        this.available--;
      }
      // Count the samples actually delivered, including priming/underrun zeros;
      // a worker response is not yet proof that its whole frame was recorded.
      this.signal.outputSamples++;
      this.signal.outputSquareSum += output[i] * output[i];
      this.signal.outputPeak = Math.max(this.signal.outputPeak, Math.abs(output[i]));
    }
    return this.alive;
  }
}
registerProcessor("alice-noise-bridge", AliceNoiseBridge);
export {};
