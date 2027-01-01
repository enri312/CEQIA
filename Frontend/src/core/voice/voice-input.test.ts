import { describe, expect, it } from "vitest";
import { bytesToBase64, parseVoiceTurnTranscript } from "./voice-input";

describe("voice turn input", () => {
  it("accepts only an ephemeral unsubmitted transcript", () => {
    const result = parseVoiceTurnTranscript({ text: "Hola CEQIA", noSpeech: false, model: "gemma", durationMs: 1200, ephemeralAudio: true, sentToConversation: false, persisted: false });
    expect(result.text).toBe("Hola CEQIA");
    expect(() => parseVoiceTurnTranscript({ ...result, persisted: true })).toThrow(/privacidad/);
  });

  it("distinguishes silence and encodes bytes without files", () => {
    expect(parseVoiceTurnTranscript({ text: "", noSpeech: true, model: "gemma", durationMs: 30, ephemeralAudio: true, sentToConversation: false, persisted: false }).noSpeech).toBe(true);
    expect(bytesToBase64(new Uint8Array([1, 2, 3]))).toBe("AQID");
  });
});

it("only accepts known owner verdicts and never accepts text on wake or rejection", () => {
  const result = { text: "", noSpeech: true, model: "local", durationMs: 1, ephemeralAudio: true,
    sentToConversation: false, persisted: false };
  expect(parseVoiceTurnTranscript({ ...result, ownerVoice: "wake" }).ownerVoice).toBe("wake");
  expect(() => parseVoiceTurnTranscript({ ...result, ownerVoice: true })).toThrow();
  const proposal = { ...result, ownerVoice: "match", appProposal: "chrome" };
  expect(parseVoiceTurnTranscript(proposal)).toEqual(proposal);
  for (const patch of [{ ownerVoice: "wake" }, { ownerVoice: "uncertain" }, { ownerVoice: undefined },
    { text: "abre Discord", noSpeech: false }, { appProposal: "chrome --flag" }]) {
    expect(() => parseVoiceTurnTranscript({ ...proposal, ...patch })).toThrow();
  }
  expect(parseVoiceTurnTranscript({ ...proposal, voiceConfirmation: true }).voiceConfirmation).toBe(true);
  expect(() => parseVoiceTurnTranscript({ ...result, voiceConfirmation: true })).toThrow();
  expect(() => parseVoiceTurnTranscript({ ...proposal, ownerVoice: "confirm" })).toThrow();
  for (const ownerVoice of ["wake", "uncertain", "confirm"]) {
    expect(() => parseVoiceTurnTranscript({ ...result, ownerVoice, noSpeech: false, text:"abre Spotify" })).toThrow();
  }
});
