import { spokenRecall } from "../conversation/spoken-recall";
import type { VoiceTurnTranscript } from "./voice-input";
import type { SessionAudio } from "./live-audio";
import { spokenApp, voiceApps, ownerCommand, isOwnerQuestion, spokenAddress, isAddressedToCeqia, isInterruptionFollowup, isMicrophoneOffCommand, isVoiceStopCommand, normalizeSpokenSpotifyRequest } from "./voice-commands";
import { isRecoverableNoiseFailure, type NoiseFailureReason } from "./noise-types";

export type VoiceLoopState = "idle" | "preparing" | "arming" | "standby" | "transcribing" | "thinking" | "synthesizing" | "speaking" | "interrupting" | "error";
type Turn = { exchangeId: string; timeline?: boolean };
export type VoiceTurnObservation = {
  transcript: string;
  transcriptionModel: string;
  captureMs: number | null;
  transcriptionMs: number;
  responseMs: number | null;
  synthesisMs: number | null;
  untilPlaybackMs: number | null;
  totalMs: number | null;
  outcome: "processing" | "completed" | "textOnly" | "interrupted" | "error";
};
export type VoiceIgnoredTakeObservation =
  | { reason: "insufficientSpeech" }
  | { reason: "noSpeech" | "notAddressed"; transcript: string; transcriptionModel: string; captureMs: number | null; transcriptionMs: number };
type Capture = { start: () => Promise<void>; cancel: () => void; finish: () => void };
type Recorded = (take: Blob, metadata?: { recordedSeconds?: number }) => void;
type CaptureError = (error: string, reason?: NoiseFailureReason) => void;
export type VoiceLoopPorts = {
  authorize: () => Promise<string>;
  revoke: (id: string) => Promise<void>;
  capture: (onRecorded: Recorded, onQuiet: () => void, onError: CaptureError) => Capture;
  captureInterruption?: (onRecorded: Recorded, onSpeech: () => void, onError: CaptureError) => Capture;
  transcribe: (take: Blob, id: string, confirmation?: boolean) => Promise<VoiceTurnTranscript>;
  confirmApp?: (name: string, signal: AbortSignal, listen?: (ready: () => void) => Promise<boolean>) => Promise<boolean>;
  prepareReply?: (id: string) => Promise<void>;
  respond: (text: string, id: string) => Promise<Turn>;
  synthesize: (turn: Turn, id: string) => Promise<SessionAudio>;
  play: (audio: SessionAudio, onStarted?: () => void, signal?: AbortSignal) => Promise<void>;
  stopPlayback: () => void;
  acceptTranscript?: (text: string) => boolean;
  now?: () => number;
  onTurnObserved?: (turn: VoiceTurnObservation) => void;
  onIgnoredTakeObserved?: (take: VoiceIgnoredTakeObservation | null) => void;
  onNotice?: (message: string) => void;
  onState: (state: VoiceLoopState, error?: string) => void;
};

export class VoiceLoop {
  private confirmation: AbortController | null = null;
  private generation = 0;
  private timeline = false;
  private wakeUntil = 0;
  private wakeTimer: ReturnType<typeof setTimeout> | undefined;

  private session: string | null = null;
  private capture: ReturnType<VoiceLoopPorts["capture"]> | null = null;
  private submittedCapture: ReturnType<VoiceLoopPorts["capture"]> | null = null;
  private active = false;
  private playback: AbortController | null = null;
  private captureRecoveryUsed = false;
  private ignoredTake: VoiceIgnoredTakeObservation | null = null;
  private expiry: ReturnType<typeof setTimeout> | null = null;
  constructor(private ports: VoiceLoopPorts) {}

  private resetWake() {
    this.wakeUntil = 0;
    clearTimeout(this.wakeTimer);
    this.wakeTimer = undefined;
  }

  async start() {
    if (this.active) return;
    this.active = true;
    this.captureRecoveryUsed = false;
    this.observeIgnoredTake(null);
    const generation = ++this.generation;
    this.ports.onState("preparing");
    try {
      const id = await this.ports.authorize();
      if (!this.current(generation)) { await this.ports.revoke(id); return; }
      this.session = id;
      this.expiry = setTimeout(() => this.stop(), 2 * 60 * 60 * 1000);
      await this.listen(generation);
    } catch (error) { if (this.current(generation)) this.fail(error); }
  }

  stop(message?: string) {
    this.active = false;
    this.confirmation?.abort();
    this.confirmation = null;
    this.resetWake();
    this.timeline = false;
    if (this.expiry !== null) clearTimeout(this.expiry);
    this.expiry = null;
    this.generation += 1;
    this.observeIgnoredTake(null);
    this.capture?.cancel();
    this.capture = null;
    this.submittedCapture = null;
    this.playback?.abort();
    this.playback = null;
    this.ports.stopPlayback();
    const id = this.session;
    this.session = null;
    if (id) void this.ports.revoke(id).catch(() => undefined);
    this.ports.onState("idle", message);
  }

  finishTurn(submit = false) {
    if (!this.capture) return;
    if (submit) this.submittedCapture = this.capture;
    this.capture.finish();
  }

  private current(generation: number) { return this.active && generation === this.generation; }

  private observeIgnoredTake(take: VoiceIgnoredTakeObservation | null) {
    // Keep one ephemeral result. Silent takes must not hide text the person
    // can inspect and correct while the microphone is still listening.
    if (take === null && this.ignoredTake === null) return;
    if (take?.reason === "insufficientSpeech" && this.ignoredTake !== null) return;
    if (take?.reason === "noSpeech" && !take.transcript && this.ignoredTake?.reason === "notAddressed") return;
    this.ignoredTake = take;
    this.ports.onIgnoredTakeObserved?.(take);
  }

  private async listen(generation: number) {
    if (!this.current(generation)) return;
    const capture = this.ports.capture(
      (take, metadata) => {
        if (this.current(generation) && this.capture === capture) {
          void this.turn(take, generation, this.submittedCapture === capture, metadata);
        }
      },
      () => {
        if (!this.current(generation) || this.capture !== capture) return;
        this.observeIgnoredTake({ reason: "insufficientSpeech" });
        void this.listen(generation).catch(error => { if (this.current(generation)) this.fail(error); });
      },
      (error, reason) => {
        if (!this.current(generation) || this.capture !== capture) return;
        if (!isRecoverableNoiseFailure(reason) || this.captureRecoveryUsed) { this.fail(error); return; }
        // The failed take must never reach ASR or execute a partial command.
        // Budget belongs to this session, not to each take or completed turn.
        this.captureRecoveryUsed = true;
        this.capture = null;
        try { capture.cancel(); } catch (cause) { this.fail(cause); return; }
        this.ports.onNotice?.("Se descartó la toma por una interrupción del filtro. Preparando de nuevo el micrófono; repite la frase cuando aparezca «Escuchando».");
        void this.listen(generation).catch(cause => { if (this.current(generation)) this.fail(cause); });
      },
    );
    this.submittedCapture = null;
    this.capture = capture;
    this.ports.onState("arming");
    await capture.start();
    if (this.current(generation) && this.capture === capture) this.ports.onState("standby");
  }

  // This one-shot capture cannot reenter the normal conversation or select a different app.
  private approvalTake(id: string, signal: AbortSignal, ready: () => void): Promise<boolean> {
    return new Promise(resolve => {
      let consumed = false;
      const cancel = () => resolve(false);
      const capture = this.ports.capture(recording => {
        if (consumed || signal.aborted) return;
        consumed = true;
        void this.ports.transcribe(recording, id, true).then(result => {
          resolve(!signal.aborted && result.ownerVoice === "confirm" && result.noSpeech && !result.text);
        }, cancel);
      }, cancel, cancel);
      signal.addEventListener("abort", () => { capture.cancel(); cancel(); }, { once: true });
      void capture.start().then(() => { if (!signal.aborted) ready(); }, cancel);
    });
  }

  private async turn(take: Blob, generation: number, submitted: boolean, metadata?: { recordedSeconds?: number }, interrupted = false) {
    const id = this.session;
    if (!id || !this.current(generation)) return;
    this.capture = null;
    this.submittedCapture = null;
    const now = this.ports.now ?? (() => performance.now());
    const started = now();
    const afterName = !interrupted && this.wakeUntil > started;
    this.resetWake();
    let observation: VoiceTurnObservation | undefined;
    const observed = (patch: Partial<VoiceTurnObservation>) => {
      if (!observation || !this.current(generation)) return;
      observation = { ...observation, ...patch };
      this.ports.onTurnObserved?.(observation);
    };
    try {
      this.ports.onNotice?.("");
      this.ports.onState("transcribing");
      const transcript = await this.ports.transcribe(take, id);
      if (!this.current(generation)) return;
      const transcribed = now();
      const seconds = metadata?.recordedSeconds;
      const captureMs = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
      const ignoredTranscript = { transcript: transcript.text, transcriptionModel: transcript.model, captureMs, transcriptionMs: transcribed - started };
      if (transcript.ownerVoice === "wake" || transcript.ownerVoice === "uncertain") {
        this.observeIgnoredTake(null);
        this.timeline = false;
        const wake = transcript.ownerVoice === "wake";
        this.ports.onNotice?.(wake ? "Te escucho. Decí tu pregunta en los próximos 12 segundos."
          : "No pude confirmar tu voz. Repetí la frase o apagá el micrófono con el botón.");
        if (wake) {
          this.wakeUntil = now() + 12000;
          this.wakeTimer = setTimeout(() => {
            this.resetWake();
            if (this.current(generation)) this.ports.onNotice?.("");
          }, 12000);
        }
        await this.listen(generation);
        return;
      }
      const app = !interrupted && transcript.ownerVoice === "match"
        ? transcript.appProposal ?? spokenApp(transcript.text) : undefined;
      if (app) {
        this.timeline = false;
        this.observeIgnoredTake(null);
        const approval = new AbortController();
        this.confirmation = approval;
        const listen = transcript.voiceConfirmation && transcript.appProposal
          ? (ready: () => void) => this.approvalTake(id, approval.signal, ready) : undefined;
        let approved;
        try {
          approved = listen ? await this.ports.confirmApp?.(voiceApps[app], approval.signal, listen)
            : await this.ports.confirmApp?.(voiceApps[app], approval.signal);
        } finally {
          approval.abort();
        }
        if (!this.current(generation)) return;
        this.confirmation = null;
        if (!approved || now() - transcribed >= 12000) {
          this.ports.onNotice?.(voiceApps[app] + " · Apertura cancelada.");
          await this.listen(generation);
          return;
        }
      } else if (transcript.noSpeech || !transcript.text.trim()) {
        this.observeIgnoredTake({ reason: "noSpeech", ...ignoredTranscript });
        await this.listen(generation); return;
      }
      const owner = !app && transcript.ownerVoice === "match" ? ownerCommand(transcript.text) : undefined;
      if (owner?.clarify) {
        this.timeline = false;
        this.observeIgnoredTake({ reason: "notAddressed", ...ignoredTranscript });
        this.ports.onNotice?.(owner.clarify);
        await this.listen(generation);
        return;
      }
      const spoken = app ? "CEQIA, abre " + voiceApps[app] + (app === "spotify" ? " sin reproducir." : ".")
        : spokenAddress(owner?.request ?? transcript.text);
      if (isMicrophoneOffCommand(spoken)) {
        this.stop("Micrófono apagado por voz. La sesión terminó.");
        return;
      }
      if (isVoiceStopCommand(spoken)) {
        this.timeline = false;
        this.observeIgnoredTake(null);
        this.ports.onNotice?.("Conversación detenida. Sigo escuchando: dirigite a CEQIA para hablar otra vez. Para cerrar la escucha, decí «Apaga el micrófono, CEQIA».");
        await this.listen(generation);
        return;
      }
      // The name alone opens one conversational turn, never permission to
      // perform external actions. Recheck the speaker on the next recording.
      const personal = afterName && transcript.ownerVoice === "match";
      const recall = spokenRecall(spoken, interrupted, this.timeline)
        ?? (personal ? spokenRecall("CEQIA, " + spoken, false, false) : undefined);
      const request = recall ?? normalizeSpokenSpotifyRequest(spoken);
      // The capture overlapped our own playback. Do not route a possible echo
      // into external actions, even if the transcript includes our name.
      const addressed = recall !== undefined || (interrupted ? isInterruptionFollowup(request)
        : submitted || (personal && (isInterruptionFollowup(request) || isOwnerQuestion(request)))
          || (this.ports.acceptTranscript ?? isAddressedToCeqia)(request));
      this.timeline = false;
      if (!addressed) {
        this.observeIgnoredTake({ reason: "notAddressed", ...ignoredTranscript });
        await this.listen(generation); return;
      }
      this.observeIgnoredTake(null);
      observation = { transcript: app && !transcript.text ? "Apertura confirmada · " + voiceApps[app] : transcript.text,
        transcriptionModel: transcript.model,
        captureMs,
        transcriptionMs: transcribed - started, responseMs: null,
        synthesisMs: null, untilPlaybackMs: null, totalMs: null, outcome: "processing" };
      observed({});
      this.ports.onState("thinking");
      const replyStarted = app ? now() : transcribed;
      if (!app && this.ports.prepareReply) {
        try {
          await this.ports.prepareReply(id);
        } catch (error) {
          if (!this.current(generation)) return;
          observed({ outcome: "error", totalMs: now() - started });
          this.ports.onNotice?.("No pude preparar Gemma. Sigo escuchando. " + String(error));
          await this.listen(generation);
          return;
        }
        if (!this.current(generation)) return;
      }
      const response = await this.ports.respond(request, id);
      if (!this.current(generation)) return;
      this.timeline = response.timeline === true;
      const responded = now();
      observed({ responseMs: responded - replyStarted });
      if (app) {
        observed({ outcome: "textOnly", totalMs: responded - started });
        await this.listen(generation);
        return;
      }
      try {
        this.ports.onState("synthesizing");
        const audio = await this.ports.synthesize(response, id);
        if (!this.current(generation)) {
          if (audio instanceof ReadableStream) void audio.cancel().catch(() => undefined);
          return;
        }
        observed({ synthesisMs: now() - responded });
        const finished = await this.playTurn(audio, generation, () => observed({ untilPlaybackMs: now() - started }), () => {
          observed({ outcome: "interrupted", totalMs: now() - started });
        });
        if (!this.current(generation) || !finished) return;
        observed({ outcome: "completed", totalMs: now() - started });
      } catch (error) {
        if (!this.current(generation)) return;
        this.ports.stopPlayback();
        observed({ outcome: "textOnly", totalMs: now() - started });
        this.ports.onNotice?.(`La respuesta está en el chat, pero no pude reproducir su voz. Sigo escuchando. ${String(error)}`);
      }
      if (this.current(generation)) await this.listen(generation);
    } catch (error) {
      if (this.current(generation)) { observed({ outcome: "error", totalMs: now() - started }); this.fail(error); }
    }
  }

  private async playTurn(audio: SessionAudio, generation: number, started: () => void, cut: () => void) {
    const playback = new AbortController();
    this.playback = playback;
    let interrupted = false;
    let capture: Capture | undefined;
    const ownsCapture = () => this.current(generation) && this.capture === capture;
    try {
      if (this.ports.captureInterruption) {
        capture = this.ports.captureInterruption(
          (take, metadata) => {
            if (ownsCapture() && interrupted) void this.turn(take, generation, false, metadata, true);
          },
          () => {
            if (!ownsCapture() || interrupted) return;
            interrupted = true;
            playback.abort();
            this.ports.stopPlayback();
            cut();
            this.ports.onState("interrupting");
          },
          () => {
            if (!ownsCapture()) return;
            this.capture = null;
            capture?.cancel();
            if (interrupted) {
              this.ports.onNotice?.("Interrumpí la respuesta, pero perdí tu frase. Repetila cuando aparezca «Escuchando».");
              void this.listen(generation).catch(cause => { if (this.current(generation)) this.fail(cause); });
            } else this.ports.onNotice?.("No se pudo preparar la interrupción por voz. La escucha se reanudará al terminar.");
          },
        );
        this.capture = capture;
        this.ports.onState("arming");
        await capture.start();
      }
      if (this.current(generation) && !interrupted) {
        this.ports.onState("speaking");
        await this.ports.play(audio, () => {
          if (this.current(generation) && !interrupted) started();
        }, playback.signal);
      }
      return !interrupted;
    } catch (error) {
      if (!interrupted) throw error;
      return false;
    } finally {
      if (audio instanceof ReadableStream && !audio.locked) void audio.cancel().catch(() => undefined);
      if (this.playback === playback) this.playback = null;
      if (capture && !interrupted && ownsCapture()) {
        this.capture = null;
        capture.cancel();
      }
    }
  }

  private fail(error: unknown) {
    this.stop();
    this.ports.onState("error", String(error));
  }
}
