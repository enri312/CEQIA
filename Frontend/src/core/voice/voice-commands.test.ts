import { describe, expect, it } from "vitest";
import { isAddressedToAlice, isMicrophoneOffCommand, isVoiceStopCommand, normalizeSpokenSpotifyRequest } from "./voice-commands";

describe("orden directa para detener la sesión", () => {
  it.each([
    "detén la conversación Alice", "¡DETÉN LA CONVERSACIÓN, ALICE!",
    "Alice, detén la conversación.", "Por favor, Alice, detén esta conversación",
    "Alice, termina la conversación por favor", "Para la conversación",
    "Detén por favor la conversación, Alice", "Finaliza la conversación",
    "Detend la conversación, Alice.", "Alice, detend la conversación por favor",
    "Nyxia, detén la conversación.", "Detén la conversación, Ník-sia.",
  ])("reconoce %s", text => expect(isVoiceStopCommand(text)).toBe(true));

  it.each([
    "No detengas la conversación Alice", "No quiero que pares la conversación",
    'Dije "detén la conversación Alice" como ejemplo', '"detén la conversación Alice"',
    "Mi hermana le dijo a Alice que detenga la conversación", "Detén la música Alice",
    "¿Qué pasa si digo detén la conversación Alice?", "Cuando diga detén la conversación Alice quiero que pares",
    "Quiero continuar la conversación Alice", "", "Alice, explica cómo detener la conversación",
    "No detend la conversación Alice", "Si digo detend la conversación Alice", '"Detend la conversación Alice"',
  ])("conserva como conversación: %s", text => expect(isVoiceStopCommand(text)).toBe(false));
});

describe("dirección explícita con otras voces de fondo", () => {
  it.each(["Nyxia, pausa Spotify", "Nixia, pausa Spotify", "Niksia pausa Spotify", "Ník-sia, pausa Spotify", "Pausa Spotify, Nik sia", "Nyxia, reanuda Spotify", "Reanuda Spotify, Nyxia"])("admite el nombre nuevo en %s", text => expect(isAddressedToAlice(text)).toBe(true));
  it.each(["Hablamos sobre Nyxia", '"Nyxia, pausa Spotify"', "Nyxia puede pausar Spotify", "Nixiana pausa Spotify"])("mantiene fuera de la escucha %s", text => expect(isAddressedToAlice(text)).toBe(false));
  it.each(["Alice, abre Spotify", "¡Hola, Alice! ¿Me escuchas?", "Oye Alice, baja el ruido", "Por favor, Alice, explícame esto", "¿Me escuchas, Alice?", "Reproduce mi música, Alice", "Dime, Alice", '¿Qué significa "hola", Alice?', "Alice, ¿qué dijo Marta?", "Alice, ¿estás ahí?", "¿Dónde estás, Alice?"])("admite %s", text => expect(isAddressedToAlice(text)).toBe(true));
  it.each(["Esta canción habla de Alice", '"Alice, abre Spotify"', "Cuando diga Alice responde", "Alicia es mi amiga", "", "Hola a todos", "Alice es una asistente", "Alice me dijo hola", "Quiero hablar con Alice", "¿Puedes preguntarle a Alice?", "Me gusta Alice", 'Marta dijo: "abre Spotify, Alice"', "Me preguntó si me escuchas, Alice", "Alice está funcionando", "Alice no es una persona", "Alice puede hablar", "¿Dónde está Alice?", "¿Qué dijo Alice?"])("ignora %s", text => expect(isAddressedToAlice(text)).toBe(false));
});

describe("apagado explícito del micrófono", () => {
  it("reconoce a Nyxia al apagar el micrófono", () => expect(isMicrophoneOffCommand("Apaga el micrófono, Ník-sia")).toBe(true));
  it.each(["Apaga el micrófono, Alice", "Alice, desactiva el micro", "Por favor, Alice, cierra mi micrófono", "Deja de escuchar, Alice", "Apaga por favor el micrófono"])("apaga con %s", text => expect(isMicrophoneOffCommand(text)).toBe(true));
  it.each(["No apagues el micrófono", 'Dije "apaga el micrófono Alice"', "¿Qué pasa si apaga el micrófono Alice?", "Detén la conversación Alice", "Apaga Spotify Alice", "Alice, explica cómo apagar el micrófono"])("no apaga con %s", text => expect(isMicrophoneOffCommand(text)).toBe(false));
});

describe("corrección acotada de la reanudación de Spotify por voz", () => {
  it.each([
    '«Nixia, reanud de Spotify.»', "Nixia, no reanud de Spotify.", "Nixia, reanud de YouTube.",
    "Nixia, reanud de Spotify y abre el navegador.", "Reanud de Spotify.",
    "Nixia, Spotify.", "Nixia Reynu Spotify.", "Mixia Rando Spotify.",
  ])("conserva la transcripción %s", text => expect(normalizeSpokenSpotifyRequest(text)).toBe(text));
});

describe("activación de Spotify con la frase probada en R9", () => {
  it.each([
    ["Asistente, escucha mi voz. Pone la música en pausa", "Nyxia, pausa Spotify."],
    ["Asistente, escucha mi voz. Poned la música en pausa", "Nyxia, pausa Spotify."],
    ["Asistente, escucha mi voz. Continúa la música", "Nyxia, reanuda Spotify."],
    ["Asistente, escucha mi voz. Continúe la música", "Nyxia, reanuda Spotify."],
    ["Nyxia, continúe la música", "Nyxia, reanuda Spotify."],
    ["Nixia, poné la música en pausa", "Nyxia, pausa Spotify."],
  ])("traduce %s en una orden explícita", (spoken, command) => {
    expect(normalizeSpokenSpotifyRequest(spoken)).toBe(command);
    expect(isAddressedToAlice(command)).toBe(true);
  });
  it.each([
    "Asistente, escucha mi voz",
    "Asistente, escucha la música. Poné la música en pausa",
    "Alicia, continúa la música",
    "Asistente, escucha mi voz. No pauses Spotify",
    "Asistente, escucha mi voz. Pausa Spotify y abre Chrome",
    "¿Asistente, escucha mi voz. Pausa Spotify?",
    '«Asistente, escucha mi voz. Pausa Spotify»',
  ])("ignora el control %s", spoken => {
    expect(normalizeSpokenSpotifyRequest(spoken)).toBe(spoken);
    expect(isAddressedToAlice(spoken)).toBe(false);
  });
});
