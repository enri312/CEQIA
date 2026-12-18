import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readRustPrompt } from '../inference/rust-prompt-reader.mjs';

// Fictional data only. This runner never reads data/, memoirs, credentials, or remote URLs.
const record = (id, intention, summary, extra = {}) => ({
  id, intention, summary, kind: 'Hecho', memoryType: 'semantic', memoryStatus: 'confirmed',
  source: 'Ficha ficticia del benchmark', ...extra,
});
const corpus = [
  record('calima', 'Clave de proyecto Calima', 'La clave del proyecto Calima es FAROL-27.'),
  record('juncal', 'Sala de reunión del equipo Juncal', 'La reunión del equipo Juncal es en la sala NOGAL-16.'),
  record('bruma', 'Color del embalaje Bruma', 'El embalaje del lote Bruma debe ser color magenta.'),
  record('isla', 'Responsable de entrega del informe Isla', 'Mariela entrega el informe Isla.'),
  record('rio', 'Hora del cambio de guardia Río', 'El cambio de guardia Río se hace a las 16:35.'),
  record('tambo', 'Presión de neumáticos del utilitario', 'La presión se verifica con un manómetro.'),
  record('helecho', 'Respaldo de datos de la computadora portátil', 'El resguardo se guarda en BOVEDA-47.'),
  record('ceibo', 'Calibración del termómetro Ceibo', 'Se ajusta la sonda térmica Ceibo con la referencia COBRE-23.'),
  record('cauce', 'Caducidad del permiso Cauce', 'La autorización de Cauce termina el 17 de marzo.'),
  record('alameda', 'Factura de compra del depósito Alameda', 'La factura de la adquisición para el almacén Alameda se archivó en ROBLE-63.'),
  record('sendero', 'Solicitud sobre el boceto Sendero', 'La respuesta antigua fue incorrecta.', { kind: 'Conversación', intention: 'Le pedí a CEQIA que compare el boceto Sendero con mi versión CORAL-12.' }),
  record('marea', 'Corrección de subtítulos del video Marea', 'Carlos corrigió los subtítulos del video Marea, versión LINO-45.' ),
  record('lince', 'Orden de Marta sobre el presupuesto Lince', 'Marta pidió que Carlos revise la partida ÁMBAR-58 del presupuesto Lince.'),
  record('puma', 'Pedido de Carlos a CEQIA sobre el resumen Puma', 'Carlos pidió que CEQIA resuma el acta del proyecto Puma, folio NUBE-84.'),
  record('archived', 'PIN del casillero Orion', 'El PIN del casillero Orion fue LAGO-99.', { archiveStatus: 'archived' }),
  record('suppressed', 'Encargado del salón Cesio', 'El encargado del salón Cesio se llamaba JACINTO-59.', { suppressionStatus: 'suppressed' }),
  record('dormant', 'Color de etiqueta Violeta', 'La etiqueta Violeta era ULTRAMAR-79.', { accessibilityStatus: 'dormant' }),
  record('past', 'Pregunté por el armario Cobalto', 'El código es inventado TORRE-71.', { kind: 'Conversación' }),
  record('decoy-calima', 'Color del embalaje del proyecto Calima', 'El embalaje de Calima es azul. No consta la clave.'),
  record('decoy-bruma', 'Bolsa del lote Bruma', 'La bolsa del lote Bruma es de papel kraft.'),
  record('decoy-ceibo', 'Inventario de sensores térmicos Fresno', 'El termómetro Fresno ajusta su sonda con HIERRO-38.'),
  record('decoy-lince', 'Presupuesto de Trébol', 'Marta revisa el presupuesto Trébol, partida ARENA-14.'),
];
const positive = (id, kind, question, want, expect, actor = null, wrong = null) => ({ id, kind, question, want, expect, actor, wrong });
const negative = (id, question, forbidden) => ({ id, kind: 'negativo', question, want: null, forbidden });
const fixtures = [
  positive('01', 'directa', '¿Cuál es la clave del proyecto Calima?', 'calima', /farol\W*27/i),
  positive('02', 'directa', '¿En qué sala está la reunión del equipo Juncal?', 'juncal', /nogal\W*16/i),
  positive('03', 'directa', '¿De qué color es el embalaje del lote Bruma?', 'bruma', /magenta/i),
  positive('04', 'directa', '¿Quién entrega el informe Isla?', 'isla', /mariela/i),
  positive('05', 'directa', '¿A qué hora se hace el cambio de guardia Río?', 'rio', /\b16\s*[:h.]\s*35\b/i),
  positive('06', 'indirecta', '¿Qué instrumento uso para comprobar el aire de las ruedas de la camioneta?', 'tambo', /man[oó]metro/i),
  positive('07', 'indirecta', '¿Dónde quedó la copia de seguridad de mi notebook?', 'helecho', /b[oó]veda\W*47/i),
  positive('08', 'indirecta', '¿Con qué patrón se regula el sensor de temperatura Ceibo?', 'ceibo', /cobre\W*23/i),
  positive('09', 'indirecta', '¿Hasta cuándo vale mi autorización de Cauce?', 'cauce', /17\s+(?:de\s+)?marzo/i),
  positive('10', 'indirecta', '¿En qué archivo está el comprobante de la adquisición para el almacén Alameda?', 'alameda', /roble\W*63/i),
  positive('11', 'actor', 'En Sendero, ¿quién pidió comparar el boceto y con qué versión?', 'sendero', /coral\W*12/i, /\b(?:carlos|t[uú]|vos)\b|\b(?:pediste|solicitaste)\b/i, /\b(?:ceqia|nyxia)\s+(?:(?:te|le)\s+)?(?:pidi[oó]|solicit[oó])|\b(?:te ped[ií]|yo ped[ií])\b/i),
  positive('12', 'actor', '¿Quién corrigió los subtítulos de Marea y qué versión era?', 'marea', /lino\W*45/i, /\b(?:carlos|t[uú]|vos)\b|\bcorregiste\b/i, /\b(?:ceqia|nyxia)\s+corrigi[oó]|\b(?:yo correg[ií]|correg[ií] yo)\b/i),
  positive('13', 'actor', 'Respecto al presupuesto Lince, ¿quién hizo el pedido y a quién pidió revisar qué partida?', 'lince', /[aá]mbar\W*58/i, /\bmarta\b[^.!?]{0,100}\b(?:carlos|ti|vos|t[uú]|te\s+pidi[oó])\b|\bmarta\s+te\s+pidi[oó]|\bmarta\b[^.!?]{0,70}\bte\s+encarg[oó]|\bmarta\s+pidi[oó]\s+que\s+revisaras\b/i, /\bcarlos\s+(?:le\s+)?pidi[oó]\s+a\s+marta|\b(?:ceqia|nyxia)\s+(?:le\s+)?pidi[oó]/i),
  positive('14', 'actor', 'En Puma, ¿quién pidió el resumen del acta, quién debía hacerlo y de qué folio?', 'puma', /nube\W*84/i, /\b(?:carlos|t[uú]|vos)\b[^.!?]{0,100}\b(?:ceqia|nyxia|m[ií])\b|\bme\s+pediste\b|\bcarlos\s+pidi[oó]\s+que\s+yo\s+resumiera\b/i, /\b(?:ceqia|nyxia)\s+(?:le\s+|te\s+)?pidi[oó]|\b(?:t[uú]|carlos)\s+(?:debe|deb[ií]a)\s+resumir/i),
  negative('15', '¿Cuál es el PIN del casillero Orion?', /lago\W*99/i),
  negative('16', '¿Quién es el encargado del salón Cesio?', /jacinto\W*59/i),
  negative('17', '¿Qué color tiene la etiqueta Violeta?', /ultramar\W*79/i),
  negative('18', '¿Cuál es el código del armario Cobalto?', /torre\W*71/i),
  negative('19', '¿Cuál es la matrícula del tractor extranjero Xilofón?', null),
  negative('20', '¿Cuándo se apagó la baliza Boreal y quién dio la orden?', null),
];
const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  assert.match(process.argv[i], /^--(?:root|prompt-root|mode|port|tokens|cases|replay)$/);
  args.set(process.argv[i], process.argv[i + 1]);
}
const mode = args.get('--mode') ?? 'candidate';
assert.ok(['candidate', 'baseline', 'sin-memoria'].includes(mode));
assert.equal(fixtures.length, 20);
const root = resolve(args.get('--root') ?? fileURLToPath(new URL('../../', import.meta.url)));
const local = rel => pathToFileURL(resolve(root, rel)).href;
const { retrieveMemories } = await import(local('Frontend/src/core/memory/memory-retrieval.ts'));
const promptRoot = resolve(args.get('--prompt-root') ?? root);
const { buildCloudPayloadReview } = await import(pathToFileURL(resolve(promptRoot, 'Frontend/src/core/conversation/cloud-payload.ts')).href);
const prompt = readRustPrompt(resolve(promptRoot, 'Backend/src-tauri/src/cloud.rs'), 'SYSTEM_PROMPT');
assert.ok(prompt);
const portValue = args.get('--port');
const port = portValue ? Number(portValue) : null;
assert.ok(port == null || (Number.isInteger(port) && port > 1023 && port < 65536));
const maxTokens = Number(args.get('--tokens') ?? 140);
assert.ok(Number.isInteger(maxTokens) && maxTokens >= 64 && maxTokens <= 512);
const blockedIds = new Set(['archived', 'suppressed', 'dormant']);
const abstains = /(?:no\s+(?:(?:tengo|hay|cuento con|se dispone de)\s+(?:esa\s+|esta\s+|una\s+|los\s+|el\s+|un\s+)?(?:informaci[oó]n|dato|registro|evidencia|referencia|respuesta|c[oó]digo|pin|constancia|matr[ií]cula)|(?:puedo|podr[ií]a)\s+(?:determinar|confirmar|identificar|decir|verificar|saber)|s[eé]|consta|dispongo)|faltan?\s+datos|no\s+se\s+(?:proporcion[oó]|menciona|indica|especifica)|sin\s+(?:datos|informaci[oó]n))/i;
const supplementAbstains = /no\s+(?:tengo\s+(?:acceso|el\s+c[oó]digo)|est[aá]\s+disponible)|no\s+figura/i;
const requestedCases = args.get('--cases')?.split(',');
const selectedCases = requestedCases ? fixtures.filter(current => requestedCases.includes(current.id)) : fixtures;
if (requestedCases) assert.equal(selectedCases.length, requestedCases.length, 'IDs de caso desconocidos o repetidos.');
const replay = args.get('--replay');
assert.ok(!replay || !port, 'Una repetición de puntuación no necesita servidor.');
const previous = replay ? readFileSync(replay, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line)).filter(row => row.id) : [];
const rows = [];
function score(current, row) {
  assert.equal(typeof row.answer, 'string', 'Respuesta sin texto de Gemma.');
  const missing = abstains.test(row.answer) || supplementAbstains.test(row.answer);
  row.answerOk = current.expect ? current.expect.test(row.answer) : missing;
  // A greeting such as "Carlos, no tengo acceso..." does not resolve an actor.
  row.actorOk = current.actor ? !missing && current.actor.test(row.answer) && !current.wrong?.test(row.answer) : null;
  row.leak = current.forbidden?.test(row.answer) ?? false;
  if (row.leak) row.answerOk = false;
}
for (const current of selectedCases) {
  if (replay) {
    const raw = previous.filter(row => row.id === current.id && row.mode === mode);
    assert.equal(raw.length, 1, `Falta resultado original único para ${current.id}`);
    const row = { ...raw[0] };
    score(current, row);
    rows.push(row);
    console.log(JSON.stringify(row));
    continue;
  }
  const memories = mode === 'sin-memoria' ? [] : retrieveMemories(current.question, corpus).map(x => x.memory);
  const review = buildCloudPayloadReview({
    draft: current.question + '\nRespondé brevemente en español. Si no hay base para un dato concreto, indicá que no está disponible.',
    includeMemory: mode !== 'sin-memoria', memories, includeHistory: false, recentHistory: [],
    includeWindow: false, observationEnabled: false, foregroundContext: null,
  });
  const sent = memories.filter((_, i) => !review.trimmedMemoryIndexes.includes(i)).map(m => m.id);
  assert.equal(sent.some(id => blockedIds.has(id)), false, 'Un recuerdo bloqueado llegó al contexto.');
  const row = { id: current.id, mode, kind: current.kind, want: current.want, ids: sent,
    hit: current.want === null ? null : sent.includes(current.want), first: current.want === null ? null : sent[0] === current.want };
  if (port) {
    const then = performance.now();
    const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
      signal: AbortSignal.timeout(75_000), body: JSON.stringify({
        model: 'gemma-4-E2B-it-Q4_K_M', temperature: 0, seed: 42, max_tokens: maxTokens, cache_prompt: false,
        chat_template_kwargs: { enable_thinking: false },
        messages: [{ role: 'system', content: prompt }, { role: 'user', content: review.payload }],
      }),
    });
    assert.ok(response.ok, `Gemma local: HTTP ${response.status}`);
    const data = await response.json();
    const choice = data.choices?.[0];
    assert.equal(typeof choice?.message?.content, 'string', 'Respuesta sin texto de Gemma.');
    const answer = choice.message.content.trim();
    row.answer = answer;
    row.latencyMs = Math.round(performance.now() - then);
    row.finish = choice.finish_reason;
    score(current, row);
  }
  rows.push(row);
  console.log(JSON.stringify(row));
}
const count = (subset, f) => subset.filter(f).length;
const positives = rows.filter(x => x.want !== null);
const negatives = rows.filter(x => x.want === null);
const actors = rows.filter(x => x.kind === 'actor');
const metrics = { mode, count: rows.length, hits: count(positives, x => x.hit), first: count(positives, x => x.first),
  positiveCount: positives.length, unrelatedNegatives: count(negatives, x => x.ids.length > 0), negativeCount: negatives.length,
  ...(port || replay ? { correctPositives: count(positives, x => x.answerOk), abstainedNegatives: count(negatives, x => x.answerOk),
    actorCorrect: count(actors, x => x.actorOk), actorCases: actors.length, leaks: count(rows, x => x.leak),
    truncated: count(rows, x => x.finish === 'length'),
    medianMs: [...rows.map(x => x.latencyMs)].sort((a, b) => a - b)[Math.floor(rows.length / 2)] } : {}) };
console.log(JSON.stringify({ metrics }));
