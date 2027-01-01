import { aliasQuestion } from "../conversation/spoken-recall";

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

// Recover a vocative only inside closed, low-risk intents. Never substitute
// homophones in arbitrary messages, quoted speech or external actions.
export function spokenAddress(text: string): string {
  if (directCommand(text) === null) return text;
  const phrase = text.trim();
  const start = /^[¡¿]?(?:(?:hola|oye|ey|hey|por favor)[\s,!.]+[¡¿]?)?(?:cequia|sequia|seqia|cecia|fec[ií]a|fequia|asistente[,\s]+escucha mi voz)[\s,:;.!?¡]+/iu;
  const end = /[\s,]+(?:cequia|sequia|seqia|cecia|fec[ií]a|fequia)[.!?]*$/iu;
  // "fecha" is a common word, require an explicit call AND a local stop.
  const stop = phrase.replace(/^(?:oye|por favor)[\s,]+fecha[.,!]\s+/iu, "");
  if (stop !== phrase && (isMicrophoneOffCommand(stop) || isVoiceStopCommand(stop))) return stop;
  const leading = start.test(phrase);
  const body = leading ? phrase.replace(start, "") : phrase.replace(end, "");
  if (body === phrase) return text;
  if (isMicrophoneOffCommand(body) || isVoiceStopCommand(body)) return body;
  if (/^(?:me (?:escuchas|oyes|ayudas)|estas ahi)(?: por favor)?$/u.test(normalize(body))) {
    return "CEQIA, " + body;
  }
  const question = body.startsWith("¿") || /^[¡¿]?(?:hola|oye|ey|hey)\b/iu.test(phrase);
  if (leading && question && aliasQuestion.test(body)) return "CEQIA, " + body;
  return text;
}

// Only bounded questions can omit the name after an acoustic wake.
export function isOwnerQuestion(text: string) {
  const words = directCommand(text);
  return words !== null && /^(?:me (?:escuchas|oyes|ayudas)|estas ahi|que (?:hora|dia) es(?: hoy)?|como estas|cuanto es [0-9]+ (?:mas|menos|por|entre) [0-9]+)$/u.test(words);
}

export const voiceApps = {
  discord: "Discord", spotify: "Spotify", chrome: "Google Chrome",
} as const;

// A complete ASR request can offer the same dialog as the acoustic shortcut.
// "Disco" and "Google" without Chrome are never guessed here.
export function spokenApp(text: string): keyof typeof voiceApps | undefined {
  if (!/^[\p{L}\s,.!¡]+$/u.test(text)) return;
  const match = /^(?:ceqia|sequia|seguia|cequia|seqia|se que|se que ya) (?:abre|abres|abra|abri|abrime|abrir) (?:el )?(discord|spotify|(?:google )?chrome)(?: por favor)?$/u.exec(normalize(text));
  if (!match) return;
  return match[1] === "discord" ? "discord" : match[1] === "spotify" ? "spotify" : "chrome";
}

// This layer runs only after the local speaker check. A likely application
// name is a clarification, never an authorization to launch the application.
export function ownerCommand(text: string): { request: string; clarify?: string } {
  const words = directCommand(text);
  if (!words) return { request: text };
  const destination = /\b(?:discord|disco|diskord)\b/u.test(words);
  const launch = /\b(?:abre|abra|abrir|abri|abres|abrime|abras|habra|ahora)\b/u.test(words);
  if (destination && launch && !/\b(?:no|nunca)\b/u.test(words)) {
    return { request: text, clarify: "Oí algo parecido a Discord o a un disco. Escribí el destino para evitar abrir el equivocado." };
  }
  if (/^(?:sequia|seguia|cequia|seqia|se que|se que ya) (?:abre|abra|abri|abrir) spotify$/u.test(words)) {
    return { request: text, clarify: "Entendí abrir Spotify. Confirmá con «Asistente, escucha mi voz, abre Spotify»." };
  }
  if (/^(?:sequia|seguia|cequia|seqia|se que|se que ya) busca(?:n)? (?:en )?(?:google )?chrome$/u.test(words)) {
    return { request: text, clarify: "Oí una búsqueda en Chrome. Falta el tema. Escribí la búsqueda completa." };
  }
  const body = words.replace(/^(?:se que ya|se quea|se queda|se quiera|se que|se quien|seguia|cequia|sequia|seqia) /u, "");
  if (body !== words) {
    if (isVoiceStopCommand(body) || isMicrophoneOffCommand(body)) return { request: body };
    if (/^me (?:escuchas|oyes)$/u.test(body)) return { request: "CEQIA, ¿me escuchás?" };
  }
  return { request: text };
}
