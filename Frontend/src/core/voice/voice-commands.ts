function directCommand(text: string): string | null {
  if (/["'«»“”‘’]/u.test(text)) return null;
  return normalize(text);
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[.,;:!?¡¿]/gu, " ").replace(/\s+/gu, " ").trim();
}

// Match the entire request before inference/TTS. "Detend" is the observed ASR
// spelling; it is accepted only inside this bounded conversation-control grammar.
export function isVoiceStopCommand(text: string): boolean {
  const command = directCommand(text);
  return command !== null && /^(?:ceqia )?(?:por favor )?(?:ceqia )?(?:deten|detend|detener|para|termina|finaliza|cancela) (?:por favor )?(?:la|esta) conversacion(?: ceqia)?(?: por favor)?$/.test(command);
}

export function isMicrophoneOffCommand(text: string): boolean {
  const command = directCommand(text);
  return command !== null && /^(?:ceqia )?(?:por favor )?(?:ceqia )?(?:(?:apaga|apagar|desactiva|desactivar|cierra|cerrar) (?:por favor )?(?:el|mi|este) (?:microfono|micro)|deja de escuchar)(?: ceqia)?(?: por favor)?$/.test(command);
}

// The generic fallback is limited to complete, recognized Spotify commands.
export function normalizeSpokenSpotifyRequest(text: string): string {
  const trimmed = text.trim();
  // Keep the alternative wake phrase tied to whole, named Spotify requests.
  // A recognizer may quote the playlist title; only the title may be quoted.
  if (/^[\p{L} ,.!"«»“”]+$/u.test(trimmed)) {
    const words = normalize(trimmed);
    if (/^asistente escucha mi voz abre spotify$/u.test(words)) {
      return "CEQIA, abre Spotify.";
    }
    if (/^asistente escucha mi voz reproduce (?:(?:mi|la) )?playlist (?:mis favoritos|"mis favoritos"|«mis favoritos»|“mis favoritos”)(?: en spotify)?$/u.test(words)) {
      return "CEQIA, reproduce la playlist Mis Favoritos en Spotify.";
    }
  }
  if (/^[\p{L}\s,.!¡]+$/u.test(trimmed)) {
    const words = normalize(trimmed);
    if (/^(?:asistente escucha mi voz|ceqia) (?:paus(?:a|e|en|ad) spotify|(?:pon|pone|ponga|pongan|poned) la musica en pausa)$/u.test(words)) {
      return "CEQIA, pausa Spotify.";
    }
    if (/^(?:asistente escucha mi voz|ceqia) (?:reanud(?:a|e|en|ad) spotify|continu(?:a|e|en|ad) la musica)$/u.test(words)) {
      return "CEQIA, reanuda Spotify.";
    }
  }
  return text;
}

// Explicit address only. This operates on ASR text; it is not acoustic wake-word
// detection, speaker identification or a general conversational-attention model.
export function isAddressedToCeqia(text: string): boolean {
  if (/^[\s¡¿.,:;!?]*["'«“‘]/u.test(text)) return false;
  const words = normalize(text);
  if (/^ceqia (?:no )?(?:es|era|fue|tiene|tenia|dijo|dice|pregunto|me dijo|se llama|aparece|esta|puede|quiere|sabe)(?: |$)/u.test(words)) return false;
  if (/^(?:(?:hola|oye|ey|hey|disculpa|por favor) )?ceqia(?: |$)/u.test(words)) return true;
  // A trailing vocative is admitted for a question or imperative, not "hablo con CEQIA".
  if (/(?:^| )(?:con|a|sobre|de|llamada|llamado) ceqia$/u.test(words)) return false;
  if (/(?:^| )(?:es|era|fue|esta|dijo|dice|quiere|puede|sabe) ceqia$/u.test(words)) return false;
  return /^(?:que|como|cual|cuando|donde|quien|por que|puedes|podrias|estas|me (?:escuchas|oyes|ves|ayudas)|quiero que|abre|reproduce|pausa|reanuda|continua|busca|muestra|cierra|explica|dime|ayudame|escucha|responde|espera|deten|detend)\b.* ceqia$/u.test(words);
}

// Only a self-contained conversational correction can omit the name during
// barge-in. No free-form command inherits permission from speech detection.
export function isInterruptionFollowup(text: string): boolean {
  const phrase = directCommand(text);
  return phrase !== null && /^(?:(?:espera|un momento|para|alto)(?: por favor)? )?(?:resumilo|resumelo|resume (?:eso|lo anterior)|mas corto|mas breve)(?: por favor)?$/.test(phrase);
}
