import { describe, expect, it } from "vitest";
import { isAddressedToCeqia, isMicrophoneOffCommand, isVoiceStopCommand, normalizeSpokenSpotifyRequest } from "./voice-commands";

describe("orden directa para detener la sesión", () => {
  it.each([
    "detén la conversación CEQIA", "¡DETÉN LA CONVERSACIÓN, CEQIA!",
    "CEQIA, detén la conversación.", "Por favor, CEQIA, detén esta conversación",
    "CEQIA, termina la conversación por favor", "Para la conversación",
    "Detén por favor la conversación, CEQIA", "Finaliza la conversación",
    "Detend la conversación, CEQIA.", "CEQIA, detend la conversación por favor",
  ])("reconoce %s", text => expect(isVoiceStopCommand(text)).toBe(true));

  it.each([
    "Detén la conversación, Nyxia", "Alice, detén la conversación", "No detengas la conversación CEQIA", "No quiero que pares la conversación",
    'Dije "detén la conversación CEQIA" como ejemplo', '"detén la conversación CEQIA"',
    "Mi hermana le dijo a CEQIA que detenga la conversación", "Detén la música CEQIA",
    "¿Qué pasa si digo detén la conversación CEQIA?", "Cuando diga detén la conversación CEQIA quiero que pares",
    "Quiero continuar la conversación CEQIA", "", "CEQIA, explica cómo detener la conversación",
    "No detend la conversación CEQIA", "Si digo detend la conversación CEQIA", '"Detend la conversación CEQIA"',
  ])("conserva como conversación: %s", text => expect(isVoiceStopCommand(text)).toBe(false));
});

describe("dirección explícita con otras voces de fondo", () => {
  it.each(["CEQIA, pausa Spotify", "CEQIA, reanuda Spotify", "Reanuda Spotify, CEQIA"])("admite el nombre en %s", text => expect(isAddressedToCeqia(text)).toBe(true));
  it.each(["Hablamos sobre Nyxia", '"Nyxia, pausa Spotify"', "Nyxia puede pausar Spotify", "Nixiana pausa Spotify"])("mantiene fuera de la escucha %s", text => expect(isAddressedToCeqia(text)).toBe(false));
  it.each(["CEQIA, abre Spotify", "¡Hola, CEQIA! ¿Me escuchas?", "Oye CEQIA, baja el ruido", "Por favor, CEQIA, explícame esto", "¿Me escuchas, CEQIA?", "Reproduce mi música, CEQIA", "Dime, CEQIA", '¿Qué significa "hola", CEQIA?', "CEQIA, ¿qué dijo Marta?", "CEQIA, ¿estás ahí?", "¿Dónde estás, CEQIA?"])("admite %s", text => expect(isAddressedToCeqia(text)).toBe(true));
  it.each(["Esta canción habla de CEQIA", '"CEQIA, abre Spotify"', "Cuando diga CEQIA responde", "Alicia es mi amiga", "", "Hola a todos", "CEQIA es una asistente", "CEQIA me dijo hola", "Quiero hablar con CEQIA", "¿Puedes preguntarle a CEQIA?", "Me gusta CEQIA", 'Marta dijo: "abre Spotify, CEQIA"', "Me preguntó si me escuchas, CEQIA", "CEQIA está funcionando", "CEQIA no es una persona", "CEQIA puede hablar", "¿Dónde está CEQIA?", "¿Qué dijo CEQIA?"])("ignora %s", text => expect(isAddressedToCeqia(text)).toBe(false));
});

describe("apagado explícito del micrófono", () => {
  it("no acepta el nombre anterior al apagar el micrófono", () => expect(isMicrophoneOffCommand("Apaga el micrófono, Ník-sia")).toBe(false));
  it.each(["Apaga el micrófono, CEQIA", "CEQIA, desactiva el micro", "Por favor, CEQIA, cierra mi micrófono", "Deja de escuchar, CEQIA", "Apaga por favor el micrófono"])("apaga con %s", text => expect(isMicrophoneOffCommand(text)).toBe(true));
  it.each(["No apagues el micrófono", 'Dije "apaga el micrófono CEQIA"', "¿Qué pasa si apaga el micrófono CEQIA?", "Detén la conversación CEQIA", "Apaga Spotify CEQIA", "CEQIA, explica cómo apagar el micrófono"])("no apaga con %s", text => expect(isMicrophoneOffCommand(text)).toBe(false));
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
    ["Asistente, escucha mi voz. Pone la música en pausa", "CEQIA, pausa Spotify."],
    ["Asistente, escucha mi voz. Poned la música en pausa", "CEQIA, pausa Spotify."],
    ["Asistente, escucha mi voz. Continúa la música", "CEQIA, reanuda Spotify."],
    ["Asistente, escucha mi voz. Continúe la música", "CEQIA, reanuda Spotify."],
    ["CEQIA, continúe la música", "CEQIA, reanuda Spotify."],
    ["CEQIA, poné la música en pausa", "CEQIA, pausa Spotify."],
    ["Asistente, escucha mi voz. Abre Spotify", "CEQIA, abre Spotify."],
    ["Asistente, escucha mi voz. Reproduce mi playlist Mis Favoritos", "CEQIA, reproduce la playlist Mis Favoritos en Spotify."],
    ['Asistente, escucha mi voz. Reproduce mi playlist "Mis Favoritos".', "CEQIA, reproduce la playlist Mis Favoritos en Spotify."],
    ["Asistente, escucha mi voz. Reproduce la playlist «Mis Favoritos» en Spotify.", "CEQIA, reproduce la playlist Mis Favoritos en Spotify."],
  ])("traduce %s en una orden explícita", (spoken, command) => {
    expect(normalizeSpokenSpotifyRequest(spoken)).toBe(command);
    expect(isAddressedToCeqia(command)).toBe(true);
  });
  it.each([
    "Asistente, escucha mi voz",
    "Asistente, escucha la música. Poné la música en pausa",
    "Alicia, continúa la música",
    "Asistente, escucha mi voz. No pauses Spotify",
    "Asistente, escucha mi voz. Pausa Spotify y abre Chrome",
    "Nictia continúa la música",
    "Alicia, abre Spotify",
    "Asistente, escucha la música. Abre Spotify",
    "Asistente, escucha mi voz. No abras Spotify",
    "Asistente, escucha mi voz. Abre Spotify y Chrome",
    "¿Asistente, escucha mi voz. Abre Spotify?",
    "Asistente, escucha mi voz. Reproduce mi playlist Mis Favoritos en YouTube",
    "Asistente, escucha mi voz. Reproduce mi playlist Fiesta",
    '«Asistente, escucha mi voz. Reproduce mi playlist Mis Favoritos»',
    'Asistente, escucha mi voz. Reproduce mi playlist "Mis Favoritos',
    "¿Asistente, escucha mi voz. Pausa Spotify?",
    '«Asistente, escucha mi voz. Pausa Spotify»',
  ])("ignora el control %s", spoken => {
    expect(normalizeSpokenSpotifyRequest(spoken)).toBe(spoken);
    expect(isAddressedToCeqia(spoken)).toBe(false);
  });
});

it("acepta CEQIA como único nombre de activación", () => {
  expect(isAddressedToCeqia("CEQIA, abre Chrome")).toBe(true);
  expect(isMicrophoneOffCommand("Apagá el micrófono, CEQIA")).toBe(true);
  expect(isAddressedToCeqia("CEQIA se llama así")).toBe(false);
  expect(isAddressedToCeqia("Ceqiadora, abre Chrome")).toBe(false);
  for (const formerName of ["Alice", "Nyxia", "Nixia", "Niksia", "Nik sia", "Nik-sia", "A list", "Alista", "Mix", "Mixia"]) {
    const spoken = formerName + ", pausa Spotify";
    expect(normalizeSpokenSpotifyRequest(spoken)).toBe(spoken);
    expect(isAddressedToCeqia(spoken)).toBe(false);
    expect(isMicrophoneOffCommand("Apagá el micrófono, " + formerName)).toBe(false);
  }
});
