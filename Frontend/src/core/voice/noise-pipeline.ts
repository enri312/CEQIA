import NoiseWorker from "./noise-worker?worker";
import workletUrl from "./noise-worklet?worker&url";
import { microphoneProfile, noiseFailureReason, NoiseSignalTimeout, type AudioSignalCounters, type MicrophoneOptions, type NoiseFailureReason, type ProcessedMicrophone } from "./noise-types";
import { readAudioSignalCounters, signalCountersAdvance, snapshotAudioSignal } from "./noise-signal";

export async function getMicrophone(options: MicrophoneOptions = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw Error("El micrófono no está disponible en este entorno.");
  const supported = navigator.mediaDevices.getSupportedConstraints?.() as
    (MediaTrackSupportedConstraints & { voiceIsolation?: boolean }) | undefined;
  const audio: MediaTrackConstraints & { voiceIsolation?: boolean } = {
    echoCancellation: true, noiseSuppression: !options.directSignal, autoGainControl: false, channelCount: 1, sampleRate: 48000,
    ...(options.deviceId ? { deviceId: { exact: options.deviceId } } : {}),
    ...(!options.directSignal && supported?.voiceIsolation ? { voiceIsolation: true } : {}),
  };
  // Prefer cancellation of local playback (including music) from the first
  // capture frame. Browsers skip an unsupported advanced set and keep the
  // basic echoCancellation request. That does not prove speaker isolation.
  const allPlayback = { echoCancellation: "all" } as unknown as MediaTrackConstraintSet;
  const acquisition = supported?.echoCancellation ? { ...audio, advanced: [allPlayback] } : audio;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: acquisition, video: false });
  const track = stream.getAudioTracks()[0];
  if (!track) {
    stream.getTracks().forEach(track => track.stop());
    throw Error("El dispositivo no entregó una pista de audio.");
  }
  try {
    // Some WebViews expose the mode only after opening the actual device.
    if ((track.getSettings?.().echoCancellation as unknown) !== "all") {
      const modes = track.getCapabilities?.().echoCancellation as unknown;
      if (Array.isArray(modes) && modes.includes("all")) {
        await track.applyConstraints({ ...audio, echoCancellation: { exact: "all" } } as unknown as MediaTrackConstraints);
      }
    }
  } catch { /* Optional probing/reconfiguration must not discard a usable stream. */ }
  return stream;
}

export async function processMicrophone(raw: MediaStream, onError: (message: string, reason?: NoiseFailureReason) => void, signal?: AbortSignal, options: MicrophoneOptions = {}): Promise<ProcessedMicrophone> {
  const profile = microphoneProfile(options.sensitivity);
  const context = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
  let worker: Worker | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let filter: BiquadFilterNode | undefined;
  let gain: GainNode | undefined;
  let silentMonitor: GainNode | undefined;
  let node: AudioWorkletNode | undefined;
  let destination: MediaStreamAudioDestinationNode | undefined;
  let recordingDelay: DelayNode | undefined;
  let closed = false;
  let rejectInitialization: (() => void) | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", close);
    rejectInitialization?.();
    source?.disconnect(); filter?.disconnect(); gain?.disconnect(); node?.disconnect(); silentMonitor?.disconnect(); recordingDelay?.disconnect();
    node?.port.postMessage({ type: "close" });
    worker?.terminate();
    destination?.stream.getTracks().forEach(track => track.stop());
    node?.port.close();
    void context.close().catch(() => undefined);
  };
  signal?.addEventListener("abort", close, { once: true });
  try {
    if (signal?.aborted) throw Error("La preparación del micrófono se canceló.");
    if (context.sampleRate !== 48000) throw Error("El filtro requiere audio a 48 kHz.");
    await context.resume();
    if (closed) throw Error("La preparación del micrófono se canceló.");
    await context.audioWorklet.addModule(workletUrl);
    if (closed) throw Error("La preparación del micrófono se canceló.");
    node = new AudioWorkletNode(context, "ceqia-noise-bridge", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
      // Mix stereo capture before the worklet reads its single input channel.
      channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers",
    });
    worker = new NoiseWorker();
    const bridge = new MessageChannel();
    let energy = 0, frames = 0, probability = 0, voicedMs = 0, lastMetric = 0;
    let signalCounters: Readonly<AudioSignalCounters> | undefined;
    let signalHighWater: Readonly<AudioSignalCounters> | undefined;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("El filtro de ruido no pudo iniciarse a tiempo.")), 10000);
      const fail = (message: string) => { clearTimeout(timer); reject(Error(message)); };
      rejectInitialization = () => fail("La preparación del filtro se canceló.");
      worker!.onerror = () => fail("Falló el procesador local de ruido.");
      worker!.onmessage = event => {
        if (event.data.type === "ready") node!.port.postMessage({ type: "connect", port: bridge.port2 }, [bridge.port2]);
        else if (event.data.type === "error") fail(event.data.message);
      };
      node!.port.onmessage = event => {
        if (event.data.type === "ready") { clearTimeout(timer); rejectInitialization = undefined; resolve(); }
        else if (event.data.type === "error") fail(event.data.message);
      };
      worker!.postMessage({ type: "initialize", port: bridge.port1 }, [bridge.port1]);
    });
    const failed = (message: string, reason?: NoiseFailureReason) => {
      if (!closed) {
        // Dispose this filter before notifying its owner, which may rearm capture.
        close();
        if (reason) onError(message, reason); else onError(message);
      }
    };
    worker.onmessage = event => { if (event.data.type === "error") failed(event.data.message); };
    worker.onerror = () => failed("El filtro local dejó de funcionar. La toma se descartó.");
    node.onprocessorerror = () => failed("El procesador de audio se detuvo. La toma se descartó.");
    node.port.onmessage = event => {
      if (closed) return;
      if (event.data.type === "error") { failed(event.data.message, noiseFailureReason(event.data.reason)); return; }
      if (event.data.type !== "metrics") return;
      const metric = event.data;
      const measured = readAudioSignalCounters(metric.signal);
      if (!measured) signalCounters = undefined;
      else if (!signalHighWater || signalCountersAdvance(signalHighWater, measured)) {
        signalCounters = signalHighWater = measured;
      }
      energy += metric.rms * metric.rms * metric.frames;
      frames += metric.frames; probability = Math.max(probability, metric.probability); voicedMs += metric.voicedMs;
      lastMetric = performance.now();
    };
    source = context.createMediaStreamSource(raw);
    filter = context.createBiquadFilter(); filter.type = "highpass"; filter.frequency.value = 80; filter.Q.value = 0.707;
    gain = context.createGain(); gain.gain.value = profile.gain;
    destination = context.createMediaStreamDestination();
    source.connect(filter); filter.connect(gain); gain.connect(node);
    const delayMs = Math.max(0, Math.min(500, options.recordingDelayMs ?? 0));
    const record = (input: AudioNode) => {
      if (!delayMs) { input.connect(destination!); return; }
      recordingDelay = context.createDelay(0.5);
      recordingDelay.delayTime.value = delayMs / 1000;
      input.connect(recordingDelay).connect(destination!);
    };
    if (options.directSignal) {
      // Keep the filtered branch for endpoint detection, with zero contribution to the recording.
      silentMonitor = context.createGain();
      silentMonitor.gain.value = 0;
      node.connect(silentMonitor);
      silentMonitor.connect(destination);
      record(source);
    } else {
      record(node);
    }
    // WASM/worklet preparation can take longer than the signal deadline. Only
    // start that deadline when this graph can actually deliver audio metrics.
    lastMetric = performance.now();
    const track = raw.getAudioTracks()[0];
    if (track?.readyState === "ended") throw Error("La captura se canceló mientras se preparaba el filtro.");
    const settings = track?.getSettings();
    const echoMode: unknown = settings?.echoCancellation;
    return {
      stream: destination.stream,
      status: { microphone: track?.label || "Micrófono del sistema", systemEcho: echoMode === "all", browserNoise: settings?.noiseSuppression === true, sensitivity: profile.sensitivity,
        ...(options.directSignal ? { directSignal: true } : {}) },
      getSignalSnapshot: () => !options.directSignal && signalCounters ? snapshotAudioSignal(signalCounters, profile.gain) : undefined,
      read: () => {
        if (performance.now() - lastMetric > 1500) {
          close();
          throw new NoiseSignalTimeout();
        }
        const evidence = { rms: frames ? Math.sqrt(energy / frames) : 0, probability, voicedMs };
        energy = frames = probability = voicedMs = 0;
        return evidence;
      }, close,
    };
  } catch (error) { close(); throw error; }
}
