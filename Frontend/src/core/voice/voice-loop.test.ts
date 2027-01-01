import { describe, expect, it, vi } from "vitest";
import { VoiceLoop, type VoiceLoopPorts } from "./voice-loop";

function fixture(text = "Hola, CEQIA") {
  const captures: {
    quiet: () => void;
    error: Parameters<VoiceLoopPorts["capture"]>[2];
    record: (metadata?: { recordedSeconds?: number }) => void;
    control: ReturnType<VoiceLoopPorts["capture"]>;
  }[] = [];
  let recorded!: Parameters<VoiceLoopPorts["capture"]>[0];
  let quiet!: () => void;
  const ports: VoiceLoopPorts = {
    authorize: vi.fn(async () => "session-1"), revoke: vi.fn(async () => undefined),
    capture: vi.fn((onRecorded, onQuiet, onError) => {
      recorded = onRecorded; quiet = onQuiet;
      const control = { start: vi.fn(async () => undefined), cancel: vi.fn(), finish: vi.fn() };
      captures.push({ quiet: onQuiet, error: onError, record: metadata => onRecorded(new Blob(["fixture"]), metadata), control });
      return control;
    }),
    transcribe: vi.fn(async () => ({ text, noSpeech: false, model: "Gemma", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false } as const)),
    respond: vi.fn(async () => ({ exchangeId: "exchange-1" })),
    synthesize: vi.fn(async () => ({ requestId: "tts", mimeType: "audio/mpeg", audioBase64: "AAAA", characterCount: 4, durationMs: 20, ephemeral: true } as const)),
    play: vi.fn(async (_audio, onStarted) => { onStarted?.(); }), stopPlayback: vi.fn(), onState: vi.fn(), onNotice: vi.fn(),
  };
  return { loop: new VoiceLoop(ports), ports, captures, record: (metadata?: { recordedSeconds?: number }) => recorded(new Blob(["fixture"]), metadata), quiet: () => quiet() };
}
async function flush() { for (let i = 0; i < 16; i++) await Promise.resolve(); }

describe("interrupción de voz", () => {
  function interruptible(text = "Esperá, resumilo.") {
    const f = fixture();
    const interruption: { record: (take: Blob) => void; speech: () => void; error: () => void; cancel: ReturnType<typeof vi.fn> }[] = [];
    f.ports.captureInterruption = (record, speech, error) => {
      const cancel = vi.fn();
      interruption.push({ record, speech, error: () => error("audio no disponible"), cancel });
      return { start: async () => {}, finish: vi.fn(), cancel };
    };
    let end!: () => void;
    vi.mocked(f.ports.play).mockImplementationOnce((_audio, started) => {
      started?.();
      return new Promise<void>(resolve => { end = resolve; });
    });
    vi.mocked(f.ports.transcribe).mockImplementationOnce(async () => ({
      text: "CEQIA, explicame el tema.", noSpeech: false, model: "Whisper", durationMs: 1,
      ephemeralAudio: true, sentToConversation: false, persisted: false,
    })).mockImplementationOnce(async () => ({
      text, noSpeech: false, model: "Whisper", durationMs: 1,
      ephemeralAudio: true, sentToConversation: false, persisted: false,
    }));
    return { ...f, interruption, end: () => end() };
  }

  it.each([["¿Qué pasó después?",2],["CEQIA, abre Spotify",1],["Inés Wez",1]] as const)(
    "limita las interrupciones tras un episodio a una continuación reconocida (%s)",async(text,count)=>{
      const f=interruptible(text);
      vi.mocked(f.ports.respond).mockResolvedValueOnce({exchangeId:"first",timeline:true});
      try {
        await f.loop.start();f.record();await flush();
        f.interruption[0].speech();
        f.interruption[0].record(new Blob([text]));
        await flush();
        expect(f.ports.respond).toHaveBeenCalledTimes(count);
        if(count===2)expect(f.ports.respond).toHaveBeenLastCalledWith(text,"session-1");
      } finally {f.end();f.loop.stop();}
  });

  it("corta solo la respuesta, conserva la toma y descarta el fin tardío del audio anterior", async () => {
    const f = interruptible();
    const take = new Blob(["Esperá, resumilo."]);
    try {
      await f.loop.start();
      f.record();
      await flush();
      const first = f.interruption[0];
      expect(f.ports.onState).toHaveBeenLastCalledWith("speaking");
      first.speech();
      first.speech();
      expect(f.ports.stopPlayback).toHaveBeenCalledOnce();
      expect(vi.mocked(f.ports.play).mock.calls[0][2]?.aborted).toBe(true);
      expect(f.ports.onState).toHaveBeenLastCalledWith("interrupting");
      first.record(take);
      first.record(take);
      await flush();
      f.end();
      await flush();
      expect(f.ports.authorize).toHaveBeenCalledOnce();
      expect(f.ports.revoke).not.toHaveBeenCalled();
      expect(f.ports.transcribe).toHaveBeenCalledTimes(2);
      expect(f.ports.transcribe).toHaveBeenLastCalledWith(take, "session-1");
      expect(f.ports.respond).toHaveBeenLastCalledWith("Esperá, resumilo.", "session-1");
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    } finally { f.loop.stop(); }
  });

  it("avisa si pierde la toma al interrumpir y no reenvía el turno", async () => {
    const f = interruptible();
    try {
      await f.loop.start();
      f.record();
      await flush();
      f.interruption[0].speech();
      f.interruption[0].error();
      f.end();
      await flush();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      expect(f.ports.onNotice).toHaveBeenCalledWith(expect.stringContaining("perdí tu frase"));
      expect(f.ports.synthesize).toHaveBeenCalledOnce();
    } finally { f.loop.stop(); }
  });

  it("termina el audio sin interrupción cuando no se detecta habla", async () => {
    const f = interruptible();
    try {
      await f.loop.start();
      f.record();
      await flush();
      f.end();
      await flush();
      expect(f.interruption[0].cancel).toHaveBeenCalledOnce();
      f.interruption[0].speech();
      f.interruption[0].record(new Blob(["tardío"]));
      expect(f.ports.stopPlayback).not.toHaveBeenCalled();
      expect(f.ports.transcribe).toHaveBeenCalledOnce();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    } finally { f.loop.stop(); }
  });

  it.each(["Esperá, abre Spotify.", "CEQIA, abre Spotify."])("no ejecuta una orden que se solapó con la voz: %s", async text => {
    const f = interruptible(text);
    try {
      await f.loop.start();
      f.record();
      await flush();
      f.interruption[0].speech();
      f.interruption[0].record(new Blob(["una orden no dirigida"]));
      f.end();
      await flush();
      expect(f.ports.respond).toHaveBeenCalledOnce();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    } finally { f.loop.stop(); }
  });

  it("libera el micrófono y rechaza eventos tardíos cuando el usuario termina la sesión", async () => {
    const f = interruptible();
    await f.loop.start();
    f.record();
    await flush();
    f.loop.stop();
    expect(f.interruption[0].cancel).toHaveBeenCalledOnce();
    expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
    f.interruption[0].speech();
    f.interruption[0].record(new Blob(["tardío"]));
    f.end();
    await flush();
    expect(f.ports.transcribe).toHaveBeenCalledOnce();
    expect(f.ports.onState).toHaveBeenLastCalledWith("idle", undefined);
  });
});

describe("sesión de voz automática", () => {
  it("envía una sola toma confirmada aunque la transcripción no incluya el nombre", async () => {
    const f = fixture("¿Me escuchas?");
    try {
      await f.loop.start();
      f.loop.finishTurn(true);
      expect(f.captures[0].control.finish).toHaveBeenCalledOnce();
      f.record(); await flush();
      expect(f.ports.respond).toHaveBeenCalledExactlyOnceWith("¿Me escuchas?", "session-1");
      expect(f.ports.synthesize).toHaveBeenCalledOnce();
      f.record(); await flush();
      expect(f.ports.respond).toHaveBeenCalledTimes(1);
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    } finally { f.loop.stop(); }
  });

  it("mantiene la validación del nombre después de enviar una toma silenciosa", async () => {
    const f = fixture("¿Me escuchas?");
    try {
      await f.loop.start();
      f.loop.finishTurn(true);
      f.quiet(); await flush();
      f.record(); await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it.each(["input_backlog", "output_overflow", "metrics_timeout"] as const)("descarta la toma y prepara un único filtro nuevo ante %s", async reason => {
    const f = fixture();
    try {
      await f.loop.start();
      f.captures[0].error("El filtro de audio no pudo mantener el ritmo de captura.", reason);
      await flush();
      expect(f.captures[0].control.cancel).toHaveBeenCalledOnce();
      expect(vi.mocked(f.captures[0].control.cancel).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(f.captures[1].control.start).mock.invocationCallOrder[0]);
      expect(f.ports.capture).toHaveBeenCalledTimes(2);
      expect(f.ports.authorize).toHaveBeenCalledOnce();
      expect(f.ports.revoke).not.toHaveBeenCalled();
      expect(f.ports.transcribe).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      expect(f.ports.play).not.toHaveBeenCalled();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      expect(vi.mocked(f.ports.onNotice!).mock.calls.at(-1)?.[0]).toMatch(/descart/i);
    } finally { f.loop.stop(); }
  });

  it.each([
    ["input_backlog", "output_overflow"],
    ["metrics_timeout", "metrics_timeout"],
    ["metrics_timeout", "input_backlog"],
    ["input_backlog", "metrics_timeout"],
  ] as const)("revoca la sesión al consumir la recuperación compartida: %s → %s", async (first, second) => {
    const f = fixture();
    try {
      await f.loop.start();
      f.captures[0].error("primera interrupción", first);
      await flush();
      f.captures[1].error("segunda interrupción", second);
      await flush();
      expect(f.ports.capture).toHaveBeenCalledTimes(2);
      expect(f.captures[1].control.cancel).toHaveBeenCalledOnce();
      expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
      expect(f.ports.onState).toHaveBeenLastCalledWith("error", "segunda interrupción");
      expect(f.ports.transcribe).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      expect(f.ports.play).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it.each([undefined, "unsupported_rate"] as const)("detiene sin reintento los fallos sin clasificación recuperable: %s", async reason => {
    const f = fixture();
    try {
      await f.loop.start();
      f.captures[0].error("fallo no recuperable", reason);
      await flush();
      expect(f.ports.capture).toHaveBeenCalledOnce();
      expect(f.captures[0].control.cancel).toHaveBeenCalledOnce();
      expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
      expect(f.ports.onState).toHaveBeenLastCalledWith("error", "fallo no recuperable");
      expect(f.ports.transcribe).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it("ignora mensajes, silencios y errores tardíos del filtro sustituido", async () => {
    const f = fixture();
    try {
      await f.loop.start();
      const stale = f.captures[0];
      stale.error("sobrecarga", "input_backlog");
      await flush();
      stale.record(); stale.quiet(); stale.error("error tardío", "output_overflow"); stale.error("timeout tardío", "metrics_timeout"); stale.error("otro error tardío");
      await flush();
      expect(f.ports.capture).toHaveBeenCalledTimes(2);
      expect(f.ports.revoke).not.toHaveBeenCalled();
      expect(f.ports.transcribe).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      f.captures[1].error("segundo fallo vigente", "input_backlog");
      await flush();
      expect(f.ports.capture).toHaveBeenCalledTimes(2);
      expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
    } finally { f.loop.stop(); }
  });

  it.each(["output_overflow", "metrics_timeout"] as const)("cancelar durante la recuperación por %s impide escucha y mensajes tardíos", async reason => {
    const f = fixture();
    let ready!: () => void;
    const recovery = { start: vi.fn(() => new Promise<void>(resolve => { ready = resolve; })), cancel: vi.fn(), finish: vi.fn() };
    try {
      await f.loop.start();
      vi.mocked(f.ports.capture).mockImplementationOnce((onRecorded, onQuiet, onError) => {
        f.captures.push({ quiet: onQuiet, error: onError, record: () => onRecorded(new Blob(["late"])), control: recovery });
        return recovery;
      });
      f.captures[0].error("interrupción", reason);
      await flush();
      expect(f.ports.onState).toHaveBeenLastCalledWith("arming");
      f.loop.stop();
      expect(recovery.cancel).toHaveBeenCalledOnce();
      ready();
      f.captures[1].record(); f.captures[1].quiet(); f.captures[1].error("fallo después de detener", "input_backlog");
      await flush();
      expect(f.ports.onState).toHaveBeenLastCalledWith("idle", undefined);
      expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
      expect(f.ports.capture).toHaveBeenCalledTimes(2);
      expect(f.ports.transcribe).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it.each([
    ["input_backlog", "output_overflow"],
    ["metrics_timeout", "metrics_timeout"],
    ["metrics_timeout", "input_backlog"],
    ["input_backlog", "metrics_timeout"],
  ] as const)("silencios y un turno no renuevan el presupuesto compartido: %s → %s", async (first, second) => {
    const f = fixture();
    try {
      await f.loop.start();
      f.captures[0].error("interrupción", first);
      await flush();
      f.quiet(); await flush();
      f.quiet(); await flush();
      f.record(); await flush();
      expect(f.ports.respond).toHaveBeenCalledOnce();
      expect(f.ports.synthesize).toHaveBeenCalledOnce();
      const beforeError = f.captures.length;
      f.captures.at(-1)!.error("interrupción tras silencio y turno", second);
      await flush();
      expect(f.captures).toHaveLength(beforeError);
      expect(f.ports.authorize).toHaveBeenCalledOnce();
      expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
      expect(f.ports.onState).toHaveBeenLastCalledWith("error", "interrupción tras silencio y turno");
      expect(f.ports.respond).toHaveBeenCalledOnce();
      expect(f.ports.synthesize).toHaveBeenCalledOnce();
    } finally { f.loop.stop(); }
  });

  it.each([
    ["input_backlog", "output_overflow"],
    ["metrics_timeout", "metrics_timeout"],
  ] as const)("una nueva autorización renueva la recuperación entre %s y %s", async (first, second) => {
    const f = fixture();
    try {
      await f.loop.start();
      f.captures[0].error("interrupción de la primera sesión", first);
      await flush();
      f.loop.stop();
      await f.loop.start();
      f.captures[2].error("interrupción de la segunda sesión", second);
      await flush();
      expect(f.ports.authorize).toHaveBeenCalledTimes(2);
      expect(f.ports.capture).toHaveBeenCalledTimes(4);
      expect(f.ports.revoke).toHaveBeenCalledOnce();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      expect(f.ports.transcribe).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it.each(["input_backlog", "metrics_timeout"] as const)("recuperar el filtro por %s no extiende las dos horas autorizadas", async reason => {
    vi.useFakeTimers();
    const f = fixture();
    try {
      await f.loop.start();
      await vi.advanceTimersByTimeAsync(119 * 60 * 1000);
      f.captures[0].error("interrupción al final de la sesión", reason);
      await flush();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      expect(f.ports.authorize).toHaveBeenCalledOnce();
      expect(f.ports.revoke).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60 * 1000);
      expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
      expect(f.ports.onState).toHaveBeenLastCalledWith("idle", undefined);
      expect(f.ports.capture).toHaveBeenCalledTimes(2);
    } finally { f.loop.stop(); vi.useRealTimers(); }
  });

  it("autoriza una vez, completa el turno y vuelve a escuchar sin otra confirmación", async () => {
    const f = fixture(); await f.loop.start(); f.record(); await flush();
    expect(f.ports.authorize).toHaveBeenCalledTimes(1);
    expect(f.ports.transcribe).toHaveBeenCalledTimes(1);
    expect(f.ports.respond).toHaveBeenCalledWith("Hola, CEQIA", "session-1");
    expect(f.ports.synthesize).toHaveBeenCalledWith({ exchangeId: "exchange-1" }, "session-1");
    expect(f.ports.play).toHaveBeenCalledTimes(1);
    expect(f.ports.capture).toHaveBeenCalledTimes(2);
    f.loop.stop(); expect(f.ports.revoke).toHaveBeenCalledWith("session-1");
  });
  it("rearma el silencio sin enviar audio, mensajes o solicitudes TTS", async () => {
    const f = fixture(); await f.loop.start(); f.quiet(); await flush();
    expect(f.ports.capture).toHaveBeenCalledTimes(2);
    expect(f.ports.transcribe).not.toHaveBeenCalled();
    expect(f.ports.synthesize).not.toHaveBeenCalled(); f.loop.stop();
  });
  it("vuelve a espera al detener la conversación sin generar respuesta, guardar turno ni llamar a Fish", async () => {
    const f = fixture();
    f.ports.transcribe = vi.fn(async () => ({ text: "Detén la conversación, CEQIA.", noSpeech: false, model: "Gemma", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false } as const));
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.revoke).not.toHaveBeenCalled();
    expect(f.ports.respond).not.toHaveBeenCalled();
    expect(f.ports.synthesize).not.toHaveBeenCalled();
    expect(f.ports.play).not.toHaveBeenCalled();
    expect(f.ports.capture).toHaveBeenCalledTimes(2);
    expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    f.loop.stop();
  });
  it("no detiene por una mención explicativa de la orden", async () => {
    const f = fixture();
    f.ports.transcribe = vi.fn(async () => ({ text: "CEQIA, ¿qué pasa si digo detén la conversación?", noSpeech: false, model: "Gemma", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false } as const));
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.respond).toHaveBeenCalledOnce();
    expect(f.ports.revoke).not.toHaveBeenCalled();
    f.loop.stop();
  });
  it("revoca una sesión que termina de prepararse después de detener", async () => {
    const f = fixture(); let grant!: (id: string) => void;
    f.ports.authorize = () => new Promise(resolve => { grant = resolve; });
    const pending = f.loop.start(); f.loop.stop(); grant("late-session"); await pending;
    expect(f.ports.revoke).toHaveBeenCalledWith("late-session");
    expect(f.ports.capture).not.toHaveBeenCalled();
  });
  it.each(["transcribe", "respond", "synthesize"] as const)("descarta el resultado tardío de %s sin continuar el turno", async stage => {
    const f = fixture(); let complete!: (value: never) => void;
    f.ports[stage] = vi.fn(() => new Promise(resolve => { complete = resolve; })) as never;
    await f.loop.start(); f.record(); await flush(); f.loop.stop();
    complete((stage === "transcribe" ? { text: "Tarde", noSpeech: false } : stage === "respond" ? { exchangeId: "late" } : { audioBase64: "late" }) as never);
    await flush();
    expect(f.ports.play).not.toHaveBeenCalled();
    expect(f.ports.capture).toHaveBeenCalledTimes(1);
  });
  it("conserva la respuesta en texto y continúa escuchando ante un fallo de voz sin reintentar Fish", async () => {
    const f = fixture(); f.ports.synthesize = vi.fn(async () => { throw Error("Fish no disponible"); });
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    expect(f.ports.revoke).not.toHaveBeenCalled();
    expect(f.ports.synthesize).toHaveBeenCalledTimes(1);
    expect(f.ports.capture).toHaveBeenCalledTimes(2); f.loop.stop();
  });
  it("no envía a conversación ni Fish una transcripción descartada por el modo de otras voces", async () => {
    const f = fixture();
    f.ports.acceptTranscript = vi.fn(() => false);
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.respond).not.toHaveBeenCalled();
    expect(f.ports.synthesize).not.toHaveBeenCalled();
    expect(f.ports.capture).toHaveBeenCalledTimes(2);
    expect(f.ports.revoke).not.toHaveBeenCalled(); f.loop.stop();
  });
  it("mantiene la parada de voz aun con el filtro de dirección activado", async () => {
    const f = fixture();
    f.ports.acceptTranscript = () => false;
    f.ports.transcribe = vi.fn(async () => ({ text: "Detén la conversación, CEQIA", noSpeech: false } as never));
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.revoke).not.toHaveBeenCalled();
    expect(f.ports.respond).not.toHaveBeenCalled();
    expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    f.loop.stop();
  });
  it("espera al micrófono filtrado antes de anunciar escucha y no la anuncia tras cancelar", async () => {
    const f = fixture(); let ready!: () => void;
    const capture = { start: () => new Promise<void>(resolve => { ready = resolve; }), cancel: vi.fn(), finish: vi.fn() };
    f.ports.capture = () => capture;
    const pending = f.loop.start(); await flush();
    expect(f.ports.onState).toHaveBeenLastCalledWith("arming");
    f.loop.stop(); ready(); await pending;
    expect(f.ports.onState).not.toHaveBeenCalledWith("standby");
    expect(capture.cancel).toHaveBeenCalledOnce();
  });
  it("ignora eventos duplicados o tardíos de una captura que ya entregó su turno", async () => {
    const f = fixture();
    await f.loop.start(); const stale = f.captures[0]; f.record(); f.record(); await flush();
    expect(f.ports.transcribe).toHaveBeenCalledOnce();
    expect(f.ports.respond).toHaveBeenCalledOnce();
    stale.quiet(); stale.error("fallo tardío"); await flush();
    expect(f.ports.capture).toHaveBeenCalledTimes(2);
    expect(f.ports.revoke).not.toHaveBeenCalled(); f.loop.stop();
  });
  it("mide etapas reales y cuenta el inicio de voz después de preparar el reproductor", async () => {
    const f = fixture(); let clock = 0;
    f.ports.now = () => clock;
    f.ports.onTurnObserved = vi.fn();
    const transcribe = f.ports.transcribe, respond = f.ports.respond, synthesize = f.ports.synthesize;
    f.ports.transcribe = async (...args) => { const value = await transcribe(...args); clock = 250; return value; };
    f.ports.respond = async (...args) => { const value = await respond(...args); clock = 1000; return value; };
    f.ports.synthesize = async (...args) => { const value = await synthesize(...args); clock = 1400; return value; };
    f.ports.play = async (_audio, onStarted) => { clock = 1500; onStarted?.(); clock = 3000; };
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.onTurnObserved).toHaveBeenLastCalledWith({ transcript:"Hola, CEQIA", transcriptionModel:"Gemma", captureMs:null, transcriptionMs:250, responseMs:750,
      synthesisMs:400, untilPlaybackMs:1500, totalMs:3000, outcome:"completed" });
    f.loop.stop();
  });
  it("conserva el modelo ASR devuelto y los segundos reales de la captura sin sumarlos al procesamiento", async () => {
    const f = fixture();
    f.ports.onTurnObserved = vi.fn();
    f.ports.transcribe = vi.fn(async () => ({ text: "CEQIA, hola", noSpeech: false, model: "Whisper small · local CPU" } as never));
    f.ports.now = () => 100;
    await f.loop.start(); f.record({ recordedSeconds: 4.375 }); await flush();
    expect(f.ports.onTurnObserved).toHaveBeenLastCalledWith(expect.objectContaining({
      transcriptionModel: "Whisper small · local CPU", captureMs: 4375, transcriptionMs: 0, untilPlaybackMs: 0,
    }));
    f.loop.stop();
  });
  it.each([undefined, {}, { recordedSeconds: NaN }, { recordedSeconds: Infinity }, { recordedSeconds: -1 }])("no inventa duración de captura si falta o es inválida: %j", async metadata => {
    const f = fixture(); f.ports.onTurnObserved = vi.fn();
    await f.loop.start(); f.record(metadata); await flush();
    expect(f.ports.onTurnObserved).toHaveBeenLastCalledWith(expect.objectContaining({ captureMs: null }));
    f.loop.stop();
  });
  it("no mezcla metadatos del turno anterior ni publica los de una captura revocada", async () => {
    const f = fixture(); f.ports.onTurnObserved = vi.fn();
    await f.loop.start(); f.record({ recordedSeconds: 2 }); await flush();
    f.ports.transcribe = vi.fn(async () => ({ text: "Hola, CEQIA", noSpeech: false, model: "Whisper base · local CPU" } as never));
    f.record(); await flush();
    expect(f.ports.onTurnObserved).toHaveBeenLastCalledWith(expect.objectContaining({ captureMs: null, transcriptionModel: "Whisper base · local CPU" }));
    const stale = f.captures.at(-1)!;
    f.loop.stop(); vi.mocked(f.ports.onTurnObserved).mockClear();
    stale.record({ recordedSeconds: 9 }); await flush();
    expect(f.ports.onTurnObserved).not.toHaveBeenCalled();
  });
  it("no publica transcripciones ignoradas en la observación ni en el chat", async () => {
    const f = fixture(); f.ports.acceptTranscript = () => false; f.ports.onTurnObserved = vi.fn();
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.onTurnObserved).not.toHaveBeenCalled();
    expect(f.ports.respond).not.toHaveBeenCalled(); f.loop.stop();
  });

  it.each([
    ["CEQIA, pausa Spotify", "CEQIA, pausa Spotify."],
    ["CEQIA, continúa la música", "CEQIA, reanuda Spotify."],
    ["Asistente, escucha mi voz. Abre Spotify", "CEQIA, abre Spotify."],
    ['Asistente, escucha mi voz. Reproduce mi playlist "Mis Favoritos".', "CEQIA, reproduce la playlist Mis Favoritos en Spotify."],
  ])("recupera una orden completa de Spotify y conserva la transcripción: %s", async (text, command) => {
    const f = fixture(text);
    f.ports.onTurnObserved = vi.fn();
    try {
      await f.loop.start();
      f.record(); await flush();
      expect(f.ports.respond).toHaveBeenCalledExactlyOnceWith(command, "session-1");
      expect(f.ports.onTurnObserved).toHaveBeenLastCalledWith(expect.objectContaining({ transcript: text }));
    } finally { f.loop.stop(); }
  });

  it.each([
    "Asistente, abre Spotify", "Otro nombre, abre Spotify", "Nixia, reanud de Spotify.",
    "A list reproduce Spotify.", "Alista pausa Spotify", "Mixier anuda Spotify.",
    "A list", "A list no reproduce Spotify", "Alista Spotify", "Reproduce Spotify",
    "A list reproduce YouTube", "A list reproduce Spotify y abre otra aplicación",
    "A list reproduce\nSpotify", '«A list reproduce Spotify»', "Dijo A list reproduce Spotify",
    "¡Alicias! ¡Pauza Spotfield!", "Alista pausa Spotfield",
    "Mix Spotify", "Mix no reanuda Spotify", "Mix reanuda YouTube",
    "Mixia pausa Spotify y abre el navegador", "Mixia, ¿cómo estás?",
    "«Mix reanuda Spotify»",
    "Mixier anuda", "Mixier anuda YouTube", "Mixier no anuda Spotify",
    "Dijo Mixier anuda Spotify", "Mixier anuda Spotify y abre el navegador",
  ])("no aplica el alias fuera de la orden exacta: %s", async text => {
    const f = fixture(text);
    f.ports.onIgnoredTakeObserved = vi.fn();
    try {
      await f.loop.start();
      f.record(); await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "notAddressed", transcript: text }));
    } finally { f.loop.stop(); }
  });

  it.each([
    { text: "", noSpeech: true, reason: "noSpeech" },
    { text: "Reclosa Spotify", noSpeech: false, reason: "notAddressed" },
  ] as const)("explica el descarte $reason sin atenderlo ni reemplazar el último mensaje atendido", async ({ text, noSpeech, reason }) => {
    const f = fixture();
    f.ports.onTurnObserved = vi.fn();
    f.ports.onIgnoredTakeObserved = vi.fn();
    let clock = 0;
    f.ports.now = () => clock;
    try {
      await f.loop.start();
      f.record(); await flush();
      const lastAttended = vi.mocked(f.ports.onTurnObserved).mock.calls.at(-1)?.[0];
      const attendedObservations = vi.mocked(f.ports.onTurnObserved).mock.calls.length;
      f.ports.transcribe = vi.fn(async () => {
        clock += 450;
        return { text, noSpeech, model: "Whisper small · local CPU", durationMs: 450, ephemeralAudio: true, sentToConversation: false, persisted: false } as const;
      });
      f.record({ recordedSeconds: 3.25 }); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith({
        reason, transcript: text, transcriptionModel: "Whisper small · local CPU", captureMs: 3250, transcriptionMs: 450,
      });
      expect(f.ports.onTurnObserved).toHaveBeenCalledTimes(attendedObservations);
      expect(f.ports.onTurnObserved).toHaveBeenLastCalledWith(lastAttended);
      expect(f.ports.respond).toHaveBeenCalledOnce();
      expect(f.ports.synthesize).toHaveBeenCalledOnce();
      expect(f.ports.play).toHaveBeenCalledOnce();
      expect(f.ports.capture).toHaveBeenCalledTimes(3);
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      expect(f.ports.revoke).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it("distingue detección insuficiente previa a ASR y no repite el aviso en ventanas quiet consecutivas", async () => {
    const f = fixture();
    f.ports.onIgnoredTakeObserved = vi.fn();
    f.ports.onTurnObserved = vi.fn();
    try {
      await f.loop.start();
      const first = f.captures[0];
      first.quiet(); await flush();
      f.quiet(); await flush();
      first.quiet(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledExactlyOnceWith({ reason: "insufficientSpeech" });
      expect(f.ports.onTurnObserved).not.toHaveBeenCalled();
      expect(f.ports.transcribe).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      expect(f.ports.play).not.toHaveBeenCalled();
      expect(f.ports.capture).toHaveBeenCalledTimes(3);
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
    } finally { f.loop.stop(); }
  });

  it("reemplaza el único descarte visible y lo borra cuando una frase nueva es atendida", async () => {
    const f = fixture();
    f.ports.onIgnoredTakeObserved = vi.fn();
    try {
      await f.loop.start();
      f.quiet(); await flush();
      vi.mocked(f.ports.transcribe).mockResolvedValueOnce({ text: "Abre Spotify", noSpeech: false, model: "Whisper small", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false });
      f.record(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "notAddressed", transcript: "Abre Spotify", captureMs: null }));
      f.record(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(null);
      expect(f.ports.respond).toHaveBeenCalledExactlyOnceWith("Hola, CEQIA", "session-1");
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledTimes(3);
    } finally { f.loop.stop(); }
  });

  it("conserva el descarte transcrito durante tomas sin palabras y lo reemplaza con el siguiente texto", async () => {
    const f = fixture();
    f.ports.onIgnoredTakeObserved = vi.fn();
    try {
      await f.loop.start();
      vi.mocked(f.ports.transcribe).mockResolvedValueOnce({ text: "Reclosa Spotify", noSpeech: false, model: "Whisper small", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false });
      f.record(); await flush();
      const transcribedDiscard = vi.mocked(f.ports.onIgnoredTakeObserved).mock.calls.at(-1)?.[0];
      f.quiet(); await flush();
      f.quiet(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledOnce();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(transcribedDiscard);
      vi.mocked(f.ports.transcribe).mockResolvedValueOnce({ text: "", noSpeech: true, model: "Whisper small", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false });
      f.record(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledOnce();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(transcribedDiscard);
      vi.mocked(f.ports.transcribe).mockResolvedValueOnce({ text: "Pausa Spotify", noSpeech: false, model: "Whisper small", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false });
      f.record(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledTimes(2);
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "notAddressed", transcript: "Pausa Spotify" }));
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it("borra el descarte al apagar y no acepta eventos de la captura anterior al reiniciar", async () => {
    const f = fixture();
    f.ports.onIgnoredTakeObserved = vi.fn();
    try {
      await f.loop.start();
      f.quiet(); await flush();
      const stale = f.captures.at(-1)!;
      f.loop.stop();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(null);
      vi.mocked(f.ports.onIgnoredTakeObserved).mockClear();
      await f.loop.start();
      stale.quiet(); stale.record(); await flush();
      expect(f.ports.onIgnoredTakeObserved).not.toHaveBeenCalled();
      expect(f.ports.transcribe).not.toHaveBeenCalled();
      f.quiet(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledExactlyOnceWith({ reason: "insufficientSpeech" });
    } finally { f.loop.stop(); }
  });

  it.each([true, false])("no publica un descarte ASR tardío después de apagar: noSpeech=%s", async noSpeech => {
    const f = fixture();
    f.ports.onIgnoredTakeObserved = vi.fn();
    let complete!: (value: Awaited<ReturnType<VoiceLoopPorts["transcribe"]>>) => void;
    f.ports.transcribe = vi.fn(() => new Promise<Awaited<ReturnType<VoiceLoopPorts["transcribe"]>>>(resolve => { complete = resolve; }));
    await f.loop.start(); f.record(); await flush();
    f.loop.stop();
    complete({ text: noSpeech ? "" : "Reclosa Spotify", noSpeech, model: "Whisper small", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false });
    await flush();
    expect(f.ports.onIgnoredTakeObserved).not.toHaveBeenCalled();
    expect(f.ports.respond).not.toHaveBeenCalled();
    expect(f.ports.synthesize).not.toHaveBeenCalled();
    expect(f.ports.capture).toHaveBeenCalledOnce();
    expect(f.ports.onState).toHaveBeenLastCalledWith("idle", undefined);
  });

  it("borra el descarte si una captura posterior falla y termina la sesión", async () => {
    const f = fixture();
    f.ports.onIgnoredTakeObserved = vi.fn();
    await f.loop.start(); f.quiet(); await flush();
    f.captures.at(-1)!.error("Micrófono desconectado");
    expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(null);
    expect(f.ports.onState).toHaveBeenLastCalledWith("error", "Micrófono desconectado");
    expect(f.ports.respond).not.toHaveBeenCalled();
    expect(f.ports.synthesize).not.toHaveBeenCalled();
  });

  it("reemplaza el diagnóstico anterior al reconocer la parada de conversación sin enviarla al chat", async () => {
    const f = fixture();
    f.ports.onIgnoredTakeObserved = vi.fn();
    try {
      await f.loop.start(); f.quiet(); await flush();
      vi.mocked(f.ports.transcribe).mockResolvedValueOnce({ text: "Detén la conversación, CEQIA", noSpeech: false, model: "Whisper small", durationMs: 10, ephemeralAudio: true, sentToConversation: false, persisted: false });
      f.record(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenLastCalledWith(null);
      expect(f.ports.onNotice).toHaveBeenLastCalledWith(expect.stringContaining("Conversación detenida"));
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });
  it("completa diez turnos seguidos y detiene el siguiente por voz con una sola autorización", async () => {
    const f = fixture(); let turn = 0;
    f.ports.transcribe = vi.fn(async()=>({text:++turn<=10?`CEQIA, mensaje ${turn}`:"Apaga el micrófono CEQIA",noSpeech:false} as never));
    await f.loop.start();
    for(let i=0;i<11;i++){f.record();await flush();}
    expect(f.ports.authorize).toHaveBeenCalledOnce();
    expect(f.ports.respond).toHaveBeenCalledTimes(10);
    expect(f.ports.synthesize).toHaveBeenCalledTimes(10);
    expect(f.ports.revoke).toHaveBeenCalledWith("session-1");
    expect(f.ports.onState).toHaveBeenLastCalledWith("idle",expect.stringContaining("apagado por voz"));
  });

  it("ignora ambiente, atiende llamadas directas y reanuda después de Detend con una sola autorización", async () => {
    const f = fixture();
    const phrases = ["Voy a preparar café", "CEQIA es una asistente", "Marta le dijo a CEQIA que abra Spotify", "Hola, CEQIA, ¿me escuchas?", "Detend la conversación, CEQIA.", "Ahora pon música", "¿Me ayudas, CEQIA?", "Apaga el micrófono, CEQIA"];
    let index = 0;
    f.ports.transcribe = vi.fn(async () => ({text:phrases[index++],noSpeech:false} as never));
    f.ports.onTurnObserved = vi.fn();
    await f.loop.start();
    for (let i=0;i<phrases.length;i++) { f.record(); await flush(); }
    expect(f.ports.authorize).toHaveBeenCalledOnce();
    expect(f.ports.respond).toHaveBeenCalledTimes(2);
    expect(f.ports.respond).toHaveBeenNthCalledWith(1, phrases[3], "session-1");
    expect(f.ports.respond).toHaveBeenNthCalledWith(2, phrases[6], "session-1");
    expect(f.ports.synthesize).toHaveBeenCalledTimes(2);
    expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
    const observed = vi.mocked(f.ports.onTurnObserved).mock.calls.map(([turn]) => turn.transcript);
    expect(new Set(observed)).toEqual(new Set([phrases[3],phrases[6]]));
    expect(f.ports.onState).toHaveBeenLastCalledWith("idle", expect.stringContaining("apagado por voz"));
  });

  it("la espera y las pausas no extienden el límite de dos horas", async () => {
    vi.useFakeTimers();
    const f = fixture();
    try {
      f.ports.transcribe = vi.fn(async()=>({text:"Detend la conversación CEQIA",noSpeech:false} as never));
      await f.loop.start();
      await vi.advanceTimersByTimeAsync(119*60*1000);
      f.record(); await flush();
      expect(f.ports.revoke).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60*1000);
      expect(f.ports.revoke).toHaveBeenCalledExactlyOnceWith("session-1");
      expect(f.ports.onState).toHaveBeenLastCalledWith("idle", undefined);
    } finally { f.loop.stop(); vi.useRealTimers(); }
  });
});

describe("continuidad de recuerdos por voz",()=>{
  it("retira la llamada solo de preguntas sobre recuerdos",async()=>{
    for(const prefix of ["CEQIA, ", "Asistente, escucha mi voz. "]){
      const f=fixture(prefix+"¿Qué hicimos en mayo de 2025?");
      await f.loop.start();f.record();await flush();
      expect(f.ports.respond).toHaveBeenCalledWith("¿Qué hicimos en mayo de 2025?","session-1");
      f.loop.stop();
    }
  });
  it("no habilita órdenes o referencias sin un turno de cronología",async()=>{
    for (const text of ["¿Qué pasó después?","Asistente escucha mi voz borra mi memoria","Hablé de CEQIA, ¿qué hice ayer?"]){
      const f=fixture(text);
      await f.loop.start();f.record();await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
      f.loop.stop();
    }
  });
});

describe("R9 · transcripciones de voz sintética en español", () => {
  it.each([
    ["Oye, sequia, ¿qué hicimos ayer?", "¿qué hicimos ayer?"],
    ["Hola, Fequia. Me escuchas.", "CEQIA, Me escuchas."],
    ["Hola, Sequia, ¿Qué hicimos ayer?", "¿Qué hicimos ayer?"],
    ["CEQUIA, ¿Quién es mi hermana?", "¿Quién es mi hermana?"],
  ])("conserva lo oído y dirige la pregunta %s", async (text, request) => {
    const f = fixture(text);
    f.ports.onTurnObserved = vi.fn();
    await f.loop.start(); f.record(); await flush();
    expect(f.ports.respond).toHaveBeenCalledWith(request, "session-1");
    expect(f.ports.onTurnObserved).toHaveBeenCalledWith(expect.objectContaining({ transcript: text }));
    f.loop.stop();
  });

  it.each(["¡Fecía! Apaga el micrófono.", "Apaga el micrófono, sequia.",
    "Oye, fecha. Apaga el micrófono.", "Asistente escucha mi voz, apaga el micrófono."])(
    "cierra sin enviar nada con %s", async text => {
      const f = fixture(text);
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.revoke).toHaveBeenCalledWith("session-1");
      expect(f.ports.respond).not.toHaveBeenCalled();
    });

  it.each(["Por favor, fecha, termina la conversación.", "Sequia, detén esta conversación."])(
    "detiene el tema y sigue escuchando con %s", async text => {
      const f = fixture(text);
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.onNotice).toHaveBeenCalledWith(expect.stringContaining("Conversación detenida"));
      expect(f.ports.revoke).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
      f.loop.stop();
    });

  it.each(["La sequía está ayando las plantas.", "Mata de hijo a fecha, que ahora es potifí.",
    "No apague el micrófono.", "La sequía termina el martes.", "sé que ya apaga el micrófono",
    "Sequia, pausa es por TV.", "Sequia, pausa Spotify.", "¡Fecia! ¡Ares por TV!",
    "¡Fecía! ¡Le ven la conversación!", "Se que hicimos juntos en mayo de 2025.",
    "Se que ya me escuchas.", "Oye, feria, ¿qué hicimos juntos en mayo de 2025?",
    "Oye, se que ya me escuchas.", "«Cequia, apaga el micrófono»", "Fecha, apaga el micrófono.",
    "Oye, fecha. ¿Quién es mi hermana?", "Fequia, no apagues el micrófono.",
    "Mi hermana dijo a Sequia, apaga el micrófono.", "Fequia, apaga el micrófono y abre Spotify."])(
    "no infiere una orden de %s", async text => {
      const f = fixture(text);
      f.ports.onIgnoredTakeObserved = vi.fn();
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledWith(expect.objectContaining({ reason: "notAddressed" }));
      expect(f.ports.revoke).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      f.loop.stop();
    });
});

describe("R9 · perfil local y llamada por nombre", () => {
  const take = (ownerVoice: "match" | "wake" | "uncertain", text = "") =>
    ({ ownerVoice, text, noSpeech: !text, model:"local", durationMs:10,
      ephemeralAudio:true, sentToConversation:false, persisted:false } as const);

  it.each([
    ["discord", "Discord", "CEQIA, abre Discord."],
    ["spotify", "Spotify", "CEQIA, abre Spotify sin reproducir."],
    ["chrome", "Google Chrome", "CEQIA, abre Google Chrome."],
  ] as const)("solo envía la apertura confirmada de %s", async (appProposal, name, request) => {
    const f = fixture();
    f.ports.prepareReply = vi.fn();
    f.ports.confirmApp = vi.fn(async () => true);
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce({ ...take("match"), appProposal });
    try {
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.confirmApp).toHaveBeenCalledWith(name, expect.anything());
      expect(f.ports.respond).toHaveBeenCalledExactlyOnceWith(request, "session-1");
      expect(f.ports.prepareReply).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      expect(f.captures).toHaveLength(2);
    } finally { f.loop.stop(); }
  });

  it.each(["confirm", "uncertain", "match", "wake", "quiet", "error", "stop"] as const)(
    "solo acepta una toma nueva de confirmación personal (%s)", async verdict => {
      const f = fixture();
      const proposal = { ...take("match"), appProposal: "spotify", voiceConfirmation: true } as const;
      const transcribe = vi.mocked(f.ports.transcribe);
      transcribe.mockResolvedValueOnce(proposal);
      if (verdict === "error") transcribe.mockRejectedValueOnce(Error("sin perfil"));
      else transcribe.mockResolvedValueOnce({ ...take("match"), ownerVoice:
        verdict === "quiet" || verdict === "stop" ? "confirm" : verdict });
      f.ports.confirmApp = async (_name, _signal, listen) => listen!(() => {});
      try {
        await f.loop.start(); f.record(); await flush();
        expect(f.ports.respond).not.toHaveBeenCalled();
        const pending = f.captures[1];
        if (verdict === "stop") f.loop.stop();
        if (verdict === "quiet") pending.quiet();
        else { pending.record(); pending.record(); }
        await flush();
        expect(f.ports.respond).toHaveBeenCalledTimes(verdict === "confirm" ? 1 : 0);
        expect(pending.control.cancel).toHaveBeenCalledOnce();
        if (verdict !== "stop" && verdict !== "quiet") {
          expect(transcribe).toHaveBeenCalledTimes(2);
          expect(transcribe).toHaveBeenLastCalledWith(expect.any(Blob), "session-1", true);
        }
        expect(f.ports.synthesize).not.toHaveBeenCalled();
      } finally { f.loop.stop(); }
    });

  it.each(["cancel", "stop", "timeout"])("descarta la propuesta al recibir %s", async mode => {
    const f = fixture();
    let now = 1;
    f.ports.now = () => now;
    let accept!: (ok: boolean) => void;
    let pending!: AbortSignal;
    f.ports.confirmApp = (_, signal) => new Promise(resolve => { accept = resolve; pending = signal; });
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce(take("match", "Sé que abre el Discord."));
    try {
      await f.loop.start(); f.record(); await flush();
      expect(f.captures).toHaveLength(1);
      if (mode === "stop") { f.loop.stop(); expect(pending.aborted).toBe(true); }
      if (mode === "timeout") now += 12000;
      accept(mode !== "cancel"); await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it.each(["Sé que no abras Google Chrome.", "Hablamos de Discord ayer.", "Sequia abre el disco de...",
    "Sé que abre disco", "Dijo «abre Spotify»", "Si te digo abre Discord"])("no propone abrir con %s", async text => {
    const f = fixture();
    f.ports.confirmApp = vi.fn(async () => true);
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce(take("match", text));
    try {
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.confirmApp).not.toHaveBeenCalled();
      expect(f.ports.respond).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it("espera sin sintetizar, consulta una sola vez y conserva el texto original", async () => {
    const f = fixture();
    vi.mocked(f.ports.transcribe)
      .mockResolvedValueOnce(take("wake"))
      .mockResolvedValueOnce(take("match", "¿Qué hicimos ayer?"))
      .mockResolvedValueOnce(take("match", "¿Qué hicimos ayer?"));
    try {
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      expect(f.ports.onNotice).toHaveBeenCalledWith(expect.stringContaining("Te escucho"));
      f.record(); await flush(); f.record(); await flush();
      expect(f.ports.respond).toHaveBeenCalledExactlyOnceWith("¿Qué hicimos ayer?", "session-1");
    } finally { f.loop.stop(); }
  });

  it.each([
    [15000, take("match", "¿Qué hicimos ayer?")],
    [300, take("uncertain")],
    [500, take("match", "Abre Spotify")],
    [200, take("match", "Dijo que apague el micrófono")],
  ] as const)("no hereda una autorización del nombre tras %s ms", async (elapsed, second) => {
    const f = fixture();
    let now = 100;
    f.ports.now = () => now;
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce(take("wake")).mockResolvedValueOnce(second);
    try {
      await f.loop.start(); f.record(); await flush();
      now += elapsed;
      f.record(); await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.revoke).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it.each([
    ["¿Sé quién me escuchás?", "reply"],
    ["Sé que detén la conversación.", "standby"],
    ["Se queda apagar el micrófono.", "off"],
    ["Se queda, apaga el micrófono.", "off"],
    ["Se quea, deten la conversación.", "standby"],
    ["Se quiera apagar el micrófono.", "off"],
    ["No pagues el micrófono.", "ignore"],
    ["La sequía afecta a las plantas.", "ignore"],
    ["No sé quién me escucha.", "ignore"],
    ["Sé que no apagues el micrófono.", "ignore"],
    ["Se que habré gul.", "ignore"],
  ])("dirige el turno verificado sin cambiar la transcripción de %s", async (text, intent) => {
    const f = fixture();
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce(take("match", text));
    f.ports.onTurnObserved = vi.fn();
    f.ports.onIgnoredTakeObserved = vi.fn();
    try {
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.respond).toHaveBeenCalledTimes(intent === "reply" ? 1 : 0);
      expect(f.ports.revoke).toHaveBeenCalledTimes(intent === "off" ? 1 : 0);
      if (intent === "standby") expect(f.ports.onNotice).toHaveBeenCalledWith(expect.stringContaining("Conversación detenida"));
      if (intent === "reply") expect(f.ports.onTurnObserved).toHaveBeenCalledWith(expect.objectContaining({transcript:text}));
      if (intent === "ignore") expect(f.ports.onIgnoredTakeObserved).toHaveBeenCalledWith(expect.objectContaining({transcript:text}));
    } finally { f.loop.stop(); }
  });

  it("no arranca Gemma para verificar el nombre o detener el micrófono", async () => {
    const f = fixture();
    f.ports.prepareReply = vi.fn(async () => {});
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce(take("wake"))
      .mockResolvedValueOnce(take("match", "Apaga el micrófono"));
    try {
      await f.loop.start(); f.record(); await flush(); f.record(); await flush();
      expect(f.ports.prepareReply).not.toHaveBeenCalled();
      expect(f.ports.revoke).toHaveBeenCalledOnce();
    } finally { f.loop.stop(); }
  });

  it("si Gemma no carga conserva la escucha sin enviar el turno", async () => {
    const f = fixture();
    f.ports.prepareReply = vi.fn(async () => { throw Error("sin recursos"); });
    try {
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.prepareReply).toHaveBeenCalledWith("session-1");
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.onState).toHaveBeenLastCalledWith("standby");
      expect(f.ports.onNotice).toHaveBeenCalledWith(expect.stringContaining("sin recursos"));
    } finally { f.loop.stop(); }
  });

  it("si se revoca la sesión durante la carga no responde", async () => {
    const f = fixture();
    let ready!: () => void;
    f.ports.prepareReply = () => new Promise<void>(resolve => { ready = resolve; });
    await f.loop.start(); f.record(); await flush();
    f.loop.stop(); ready(); await flush();
    expect(f.ports.respond).not.toHaveBeenCalled();
  });

  it("una nueva sesión no conserva la llamada anterior", async () => {
    const f = fixture();
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce(take("wake"))
      .mockResolvedValueOnce(take("match", "¿Qué hicimos ayer?"));
    try {
      await f.loop.start(); f.record(); await flush(); f.loop.stop();
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
    } finally { f.loop.stop(); }
  });

  it.each([
    ["CEQIA, abre el disco D.", "Discord"],
    ["Seguía, abra Spotify.", "Spotify"],
    ["Sequia, habrá el disco de...", "Discord"],
    ["¡Seguía! ¡Busca en Google Chrome!", "Chrome"],
    ["Seguía, buscan Google Chrome.", "Chrome"],
  ])("pide aclaración sin ejecutar %s", async (text, label) => {
    const f = fixture();
    vi.mocked(f.ports.transcribe).mockResolvedValueOnce(take("match", text));
    try {
      await f.loop.start(); f.record(); await flush();
      expect(f.ports.respond).not.toHaveBeenCalled();
      expect(f.ports.synthesize).not.toHaveBeenCalled();
      expect(f.ports.onNotice).toHaveBeenCalledWith(expect.stringContaining(label));
    } finally { f.loop.stop(); }
  });
});
