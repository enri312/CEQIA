function directCommand(text: string): string | null {
  if (/["'«»“”‘’]/u.test(text)) return null;
  return normalize(text);
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[.,;:!?¡¿]/gu, " ").replace(/\s+/gu, " ").trim()
    // Use one token for the written name and its phonetic renderings in the grammar.
    .replace(/\b(?:nyxia|nixia|nik[- ]?sia)\b/gu, "alice");
}

// Match the entire request before inference/TTS. "Detend" is the observed ASR
// spelling; it is accepted only inside this bounded conversation-control grammar.
export function isVoiceStopCommand(text: string): boolean {
  const command = directCommand(text);
  return command !== null && /^(?:alice )?(?:por favor )?(?:alice )?(?:deten|detend|detener|para|termina|finaliza|cancela) (?:por favor )?(?:la|esta) conversacion(?: alice)?(?: por favor)?$/.test(command);
}

export function isMicrophoneOffCommand(text: string): boolean {
  const command = directCommand(text);
  return command !== null && /^(?:alice )?(?:por favor )?(?:alice )?(?:(?:apaga|apagar|desactiva|desactivar|cierra|cerrar) (?:por favor )?(?:el|mi|este) (?:microfono|micro)|deja de escuchar)(?: alice)?(?: por favor)?$/.test(command);
}

// Observed renderings of the name are accepted only in complete Spotify commands.
export function normalizeSpokenSpotifyRequest(text: string): string {
  const trimmed = text.trim();
  if (/^[\p{L}\s,.!¡]+$/u.test(trimmed)) {
    const words = normalize(trimmed);
    if (/^(?:asistente escucha mi voz|alice) (?:paus(?:a|e|en|ad) spotify|(?:pon|pone|ponga|pongan|poned) la musica en pausa)$/u.test(words)) {
      return "Nyxia, pausa Spotify.";
    }
    if (/^(?:asistente escucha mi voz|alice) (?:reanud(?:a|e|en|ad) spotify|continu(?:a|e|en|ad) la musica)$/u.test(words)) {
      return "Nyxia, reanuda Spotify.";
    }
  }
  const command = /^(?:a[ \t]+list|alista|mix(?:ia)?)(?:[ \t]*,[ \t]*|[ \t]+)(reproduce|pausa|reanuda)[ \t]+spotify\.?$/iu.exec(trimmed);
  // Parakeet can join the initial consonant of "reanuda" to the spoken name.
  if (/^mixier[ \t]+anuda[ \t]+spotify\.?$/iu.test(trimmed)) return "Nyxia, reanuda Spotify.";
  // Whisper can split the final vowel of "reanuda" into a separate word.
  if (/^(?:nyxia|nixia)(?:[ \t]*,[ \t]*|[ \t]+)reanud[ \t]+de[ \t]+spotify\.?$/iu.test(trimmed)) {
    return "Nyxia, reanuda Spotify.";
  }
  return command ? `Nyxia, ${command[1].toLowerCase()} Spotify.` : text;
}

// Explicit address only. This operates on ASR text; it is not acoustic wake-word
// detection, speaker identification or a general conversational-attention model.
export function isAddressedToAlice(text: string): boolean {
  if (/^[\s¡¿.,:;!?]*["'«“‘]/u.test(text)) return false;
  const words = normalize(text);
  if (/^alice (?:no )?(?:es|era|fue|tiene|tenia|dijo|dice|pregunto|me dijo|se llama|aparece|esta|puede|quiere|sabe)(?: |$)/u.test(words)) return false;
  if (/^(?:(?:hola|oye|ey|hey|disculpa|por favor) )?alice(?: |$)/u.test(words)) return true;
  // A trailing vocative is admitted for a question or imperative, not "hablo con Alice".
  if (/(?:^| )(?:con|a|sobre|de|llamada|llamado) alice$/u.test(words)) return false;
  if (/(?:^| )(?:es|era|fue|esta|dijo|dice|quiere|puede|sabe) alice$/u.test(words)) return false;
  return /^(?:que|como|cual|cuando|donde|quien|por que|puedes|podrias|estas|me (?:escuchas|oyes|ves|ayudas)|quiero que|abre|reproduce|pausa|reanuda|continua|busca|muestra|cierra|explica|dime|ayudame|escucha|responde|espera|deten|detend)\b.* alice$/u.test(words);
}
