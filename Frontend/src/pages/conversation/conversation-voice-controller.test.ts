import { afterEach, expect, it, vi } from "vitest";
import { microphonePreferences, spotifyDuckingAvailable, updateMicrophonePreferences } from "../../core/voice/microphone-preferences";
import { createConversationVoice } from "../../core/voice/conversation-voice-controller";

const capture = vi.hoisted(() => ({ record: () => {}, interrupt: undefined as (() => void) | undefined }));

vi.mock("../../core/voice/voice-capture", () => ({
  VoiceCapture: class {
    constructor(events: { onRecorded: (audio: Blob, seconds: number) => void; onInterruption?: () => void }) {
      capture.interrupt = events.onInterruption;
      capture.record = () => events.onRecorded(new Blob(["audio"], { type: "audio/webm" }), 2);
    }
    async start() {}
    cancel() {}
  },
}));

afterEach(() => vi.unstubAllGlobals());

it("baja Spotify por defecto en Windows y conserva la decisión de desactivarlo", () => {
  const preferences = new Map<string, string>();
  vi.stubGlobal("navigator", { userAgent: "Windows" });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => preferences.get(key) ?? null,
    setItem: (key: string, value: string) => preferences.set(key, value),
  });
  expect(spotifyDuckingAvailable(true)).toBe(true);
  expect(spotifyDuckingAvailable(false)).toBe(false);
  expect(microphonePreferences().duckSpotify).toBe(true);
  try {
    updateMicrophonePreferences({ duckSpotify: false });
    expect(microphonePreferences().duckSpotify).toBe(false);
    expect(preferences.get("ceqia-voice-duck-spotify")).toBe("false");
  } finally {
    updateMicrophonePreferences({ duckSpotify: true });
  }
});

it.each([
  { source: "ignored", text: "Reproduce Spotify", sent: 0 },
  { source: "attended", text: "CEQIA, abre el reproductor equivocado.", sent: 1 },
])("deja corregir $source tras cerrar la escucha y sin enviar el borrador", async ({ source, text, sent }) => {
  vi.stubGlobal("document", { getElementById: () => null });
  vi.stubGlobal("HTMLAudioElement", class {});
  vi.stubGlobal("AudioContext", class {
    async resume() {}
    async close() {}
  });
  const respond = vi.fn(async () => ({ exchangeId: "test" }));
  const stop = vi.fn(async () => {});
  const setDraft = vi.fn();
  const unused = async (): Promise<never> => { throw Error("Salida de voz no disponible en la prueba"); };
  const voice = createConversationVoice({
    desktopApp: () => true, isDisabled: () => false, getDraft: () => "Borrador previo ",
    setDraft, invalidateReview: vi.fn(), start: async () => "voice-test",
    stop, transcribe: async () => ({
      text, noSpeech: false, model: "Whisper", durationMs: 1,
      ephemeralAudio: true, sentToConversation: false, persisted: false,
    }), respond, speak: unused, preview: unused, confirm: unused, cancel: async () => {},
  }, () => {});
  try {
    voice.dispatch({ type: "listen" });
    await vi.waitFor(() => expect(voice.snapshot().loopState).toBe("standby"));
    capture.record();
    expect(voice.snapshot().canReviewTranscript).toBe(false);
    await vi.waitFor(() => {
      const current = voice.snapshot();
      expect(current.loopState).toBe("standby");
      expect(source === "ignored" ? current.ignored : current.lastTurn).toMatchObject({ transcript: text });
    });
    expect(setDraft).not.toHaveBeenCalled();
    voice.dispatch({ type: "reviewTranscript", value: source });
    expect(voice.snapshot().active).toBe(false);
    expect(stop).toHaveBeenCalledExactlyOnceWith("voice-test");
    expect(setDraft).toHaveBeenCalledExactlyOnceWith(`Borrador previo\n${text}`);
    expect(respond).toHaveBeenCalledTimes(sent);
  } finally {
    voice.dispose();
  }
});


it("aísla una prueba de transcripción y elimina el audio y el texto a los 30 minutos", async () => {
  vi.useFakeTimers();
  const started = Date.parse("2026-12-06T12:00:00Z");
  vi.setSystemTime(started);
  const pause = vi.fn();
  const removeAttribute = vi.fn();
  const load = vi.fn();
  vi.stubGlobal("document", { getElementById: () => ({ pause, removeAttribute, load }) });
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:prueba-local"), revokeObjectURL });
  const notify = vi.fn();
  const transcribe = vi.fn(async () => ({
    text: "CEQIA, abre Spotify", noSpeech: false, model: "Whisper", durationMs: 1,
    ephemeralAudio: true, sentToConversation: false, persisted: false,
  } as const));
  const unused = vi.fn(async (): Promise<never> => { throw Error("No forma parte de una prueba de transcripción"); });
  const setDraft = vi.fn();
  const voice = createConversationVoice({
    desktopApp: () => true, isDisabled: () => false, getDraft: () => "", setDraft,
    invalidateReview: vi.fn(), start: unused, stop: async () => {}, transcribe, respond: unused,
    speak: unused, preview: unused, confirm: unused, cancel: async () => {},
  }, notify);
  try {
    voice.dispatch({ type: "startTranscriptionTest" });
    expect(voice.snapshot().testPhase).toBe("recording");
    capture.record();
    await vi.advanceTimersByTimeAsync(0);
    expect(transcribe).toHaveBeenCalledWith(expect.any(String), "audio/webm");
    expect(voice.snapshot().testTake).toEqual({
      url: "blob:prueba-local", text: "CEQIA, abre Spotify", model: "Whisper", expiresAt: started + 1_800_000,
    });
    await vi.advanceTimersByTimeAsync(1_799_999);
    expect(voice.snapshot().testTake).not.toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(voice.snapshot().testTake).toBeNull();
    expect(voice.snapshot().testPhase).toBe("idle");
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:prueba-local");
    expect(pause).toHaveBeenCalledOnce();
    expect(removeAttribute).toHaveBeenCalledExactlyOnceWith("src");
    expect(load).toHaveBeenCalledOnce();
    expect(unused).not.toHaveBeenCalled();
    expect(setDraft).not.toHaveBeenCalled();
  } finally { voice.dispose(); vi.useRealTimers(); }
});

function playbackHarness(options: { exchange?: string; ready?: boolean; resolve?: Promise<void> } = {}) {
  vi.stubGlobal("document", { getElementById: () => null });
  vi.stubGlobal("HTMLAudioElement", class {});
  vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:voice"), revokeObjectURL: vi.fn() });
  const unused = vi.fn(async (): Promise<never> => { throw Error("No pertenece a la reproducción manual"); });
  const preview = vi.fn(async () => {
    await options.resolve;
    return {
      spokenText: "Texto de la respuesta elegida.", requestId: "preview-1",
      exchangeId: options.exchange ?? "exchange-1", textSha256: "sha256:mock",
      characterCount: 30, characterLimit: 1500, provider: "fish-audio" as const,
      model: "s3-pro-free", configuration: options.ready === false ? "missingApiKey" as const : "ready" as const,
      canConfirm: options.ready !== false, ephemeral: true as const,
    };
  });
  const confirm = vi.fn(async (requestId: string) => ({
    requestId, audioBase64: "YXVkaW8=", mimeType: "audio/mpeg" as const,
    characterCount: 30, durationMs: 10, ephemeral: true as const,
  }));
  const cancel = vi.fn(async () => {});
  const voice = createConversationVoice({
    desktopApp: () => true, isDisabled: () => false, getDraft: () => "", setDraft: vi.fn(),
    invalidateReview: vi.fn(), start: unused, stop: async () => {}, transcribe: unused,
    respond: unused, speak: unused, preview, confirm, cancel,
  }, () => {});
  return { voice, preview, confirm, cancel };
}

it("sintetiza solo la respuesta elegida tras un clic y descarta un segundo clic en curso", async () => {
  const { voice, preview, confirm } = playbackHarness();
  try {
    voice.dispatch({ type: "play", exchangeId: "exchange-1" });
    voice.dispatch({ type: "play", exchangeId: "exchange-1" });
    await vi.waitFor(() => expect(voice.snapshot().output?.url).toBe("blob:voice"));
    expect(preview).toHaveBeenCalledExactlyOnceWith("exchange-1");
    expect(confirm).toHaveBeenCalledExactlyOnceWith("preview-1");
    expect(voice.snapshot().outputError).toBe("");
  } finally { voice.dispose(); }
});

it("la escucha responde y reproduce sin una aprobación por respuesta", async () => {
  const play = vi.fn();
  const confirm = vi.fn();
  const preview = vi.fn();
  vi.stubGlobal("AudioContext", class {
    destination = {};
    state = "running";
    async resume() {}
    async close() {}
    async decodeAudioData() { return {}; }
    createBufferSource() {
      return { connect() {}, disconnect() {}, stop() {}, start: play, onended: null };
    }
  });
  const speak = vi.fn(async () => ({
    requestId: "voice-reply", audioBase64: "YXVkaW8=", mimeType: "audio/mpeg" as const,
    characterCount: 30, durationMs: 10, ephemeral: true as const,
  }));
  const voice = createConversationVoice({
    desktopApp: () => true, isDisabled: () => false, getDraft: () => "", setDraft: vi.fn(),
    invalidateReview: vi.fn(), start: async () => "voice-session", stop: async () => {},
    transcribe: async () => ({ text: "CEQIA, contame algo.", noSpeech: false, model: "Whisper", durationMs: 1,
      ephemeralAudio: true, sentToConversation: false, persisted: false }),
    respond: async () => ({ exchangeId: "voice-turn" }), speak, preview, confirm, cancel: async () => {},
  }, () => {});
  try {
    voice.dispatch({ type: "listen" });
    await vi.waitFor(() => expect(voice.snapshot().loopState).toBe("standby"));
    capture.record();
    await vi.waitFor(() => expect(play).toHaveBeenCalledOnce());
    expect(speak).toHaveBeenCalledExactlyOnceWith("voice-turn", "voice-session");
    expect(preview).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  } finally { voice.dispose(); }
});

it("corta el reproductor de Conversación y habla una segunda respuesta en la misma sesión", async () => {
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: (() => void) | null }[] = [];
  vi.stubGlobal("AudioContext", class {
    destination = {};
    state = "running";
    async resume() {}
    async close() {}
    async decodeAudioData(bytes: ArrayBuffer) { return { byteLength: bytes.byteLength }; }
    createBufferSource() {
      const node = { connect() {}, disconnect() {}, stop: vi.fn(), start: vi.fn(), onended: null };
      sources.push(node);
      return node;
    }
  });
  const start = vi.fn(async () => "voice-session");
  const stop = vi.fn(async () => {});
  const interruption = "Esperá, resumilo.";
  const transcribe = vi.fn(async () => ({ text: interruption as string, noSpeech: false, model: "Whisper local simulado", durationMs: 1,
    ephemeralAudio: true, sentToConversation: false, persisted: false } as const));
  transcribe.mockImplementationOnce(async () => ({ text: "CEQIA, contame algo.", noSpeech: false, model: "Whisper local simulado", durationMs: 1,
    ephemeralAudio: true, sentToConversation: false, persisted: false } as const));
  const respond = vi.fn(async () => ({ exchangeId: "voice-turn" }));
  const speak = vi.fn(async () => ({
    requestId: "voice-reply", audioBase64: "YXVkaW8=", mimeType: "audio/mpeg" as const,
    characterCount: 30, durationMs: 10, ephemeral: true as const,
  }));
  const unused = async (): Promise<never> => { throw Error("No corresponde a la sesión hablada."); };
  const voice = createConversationVoice({
    desktopApp: () => true, isDisabled: () => false, getDraft: () => "", setDraft: vi.fn(),
    invalidateReview: vi.fn(), start, stop, transcribe, respond, speak, preview: unused, confirm: unused, cancel: async () => {},
  }, () => {});
  try {
    voice.dispatch({ type: "listen" });
    await vi.waitFor(() => expect(voice.snapshot().loopState).toBe("standby"));
    capture.record();
    await vi.waitFor(() => expect(sources[0]?.start).toHaveBeenCalledOnce());
    const staleEnded = sources[0].onended;
    capture.interrupt?.();
    expect(sources[0].stop).toHaveBeenCalledOnce();
    expect(voice.snapshot().loopState).toBe("interrupting");
    capture.record();
    await vi.waitFor(() => expect(sources[1]?.start).toHaveBeenCalledOnce());
    staleEnded?.();
    expect(sources[1].stop).not.toHaveBeenCalled();
    expect(respond).toHaveBeenLastCalledWith(interruption, "voice-session");
    expect(start).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
    sources[1].onended?.();
    await vi.waitFor(() => expect(voice.snapshot().loopState).toBe("standby"));
  } finally { voice.dispose(); }
});

it.each([{ exchange: "otra-respuesta" }, { ready: false }])("no envía si falta configuración o la vista previa no coincide: %j", async options => {
  const { voice, confirm } = playbackHarness(options);
  try {
    voice.dispatch({ type: "play", exchangeId: "exchange-1" });
    await vi.waitFor(() => expect(voice.snapshot().pending).toBeNull());
    expect(confirm).not.toHaveBeenCalled();
    expect(voice.snapshot().output).toBeNull();
    expect(voice.snapshot().outputError).toContain("No se pudo");
  } finally { voice.dispose(); }
});

it("cancela una preparación que termina después de cerrar la vista", async () => {
  let finish!: () => void;
  const resolve = new Promise<void>(accept => { finish = accept; });
  const { voice, confirm, cancel } = playbackHarness({ resolve });
  voice.dispatch({ type: "play", exchangeId: "exchange-1" });
  voice.dispose();
  finish();
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledExactlyOnceWith("preview-1"));
  expect(confirm).not.toHaveBeenCalled();
});
