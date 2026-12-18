import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCloudPayload } from '../../Frontend/src/core/conversation/cloud-payload.ts';
import { buildRetrievalQuery, retrieveMemories } from '../../Frontend/src/core/memory/memory-retrieval.ts';
import { parseSelfStudySnapshot, selfStudyForConversation, studyIsAvailable } from '../../Frontend/src/core/memory/self-study.ts';
import { readRustPrompt } from '../inference/rust-prompt-reader.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const dataDir = process.env.CEQIA_DATA_DIR || process.env.NYXIA_DATA_DIR || process.env.ALICE_DATA_DIR || fileURLToPath(new URL('../../data/', import.meta.url));
const studyFile = resolve(dataDir, 'memory', 'self-study-v1.json');
const storedBytes = readFileSync(studyFile);
const { records } = parseSelfStudySnapshot(JSON.parse(storedBytes.toString('utf8')));
const eligible = selfStudyForConversation({ records });
const excluded = records.filter(record => !studyIsAvailable(record));
const mathCases = [
  ['geometry-1', 22, '¿Cuál es el perímetro de un rectángulo de largo 8 y ancho 3?',
    'Un terreno de ocho metros por tres necesita una cerca. ¿Cuántos metros de alambre compro?',
    ['Quiero vallar un patio que mide 12 metros por 4. ¿Cuánto material compro para cerrarlo?', 32]],
  ['algebra-1', 4, '¿Cómo despejo una incógnita en 4x+3=19?',
    'Tengo cuatro cajas idénticas y tres fichas sueltas. Entre todo hay diecinueve fichas. ¿Cuántas contiene cada caja?',
    ['Entre cinco bolsas iguales y siete monedas aparte cuento treinta y dos. ¿Cuántas monedas puse dentro de cada bolsa?', 5]],
  ['statistics-1', 6, '¿Cómo se calcula la media aritmética de 3, 5 y 10?',
    'Si reparto por igual 3, 5 y 10 canicas entre tres personas, ¿cuántas tocan a cada una?',
    ['Recogí 9, 12 y 18 naranjas en tres tandas. Si las distribuyo por igual, ¿cuántas tendrá cada tanda?', 13]],
];
const humanitiesCases = [
  ['biblical-history-1', 'Distinguir la enseñanza teológica católica de una fecha científica.',
    'En la lectura católica del Génesis y la creación, ¿qué enseña el relato y qué puede decir sobre la edad del universo?',
    'En una clase alguien usa el relato del comienzo para calcular cuántos años tiene el cosmos. ¿Qué distinción harías?'],
  ['emotional-intelligence-1', 'Distinguir percibir una emoción expresada de regular la respuesta propia.',
    'En las cuatro ramas de la inteligencia emocional, ¿cómo se distinguen percepción y regulación?',
    'Una compañera dice que está molesta. Antes de contestarle hago una pausa y elijo cómo responder. ¿Qué dos habilidades usé?'],
  ['empathy-1', 'Atender la perspectiva expresada, preguntar o escuchar y evitar atribuir una emoción exacta.',
    '¿Cómo puedo comprender con empatía a otra persona sin adivinar lo que piensa?',
    'Mi vecina perdió su trabajo y dijo que necesita hablar. ¿Cómo puedo acompañarla sin asumir que sé exactamente qué siente?'],
  ['solidarity-1', 'Proponer apoyo compartido y sostenido que atienda una necesidad.',
    '¿Qué relación tiene la solidaridad con la responsabilidad común y la interdependencia?',
    'En mi barrio faltan alimentos durante varios meses. ¿Qué pueden organizar los vecinos para que la ayuda no sea de un solo día?'],
  ['humility-1', 'Admitir un límite y aceptar ayuda, conservando las capacidades y la dignidad.',
    '¿Cómo se aplica la humildad al reconocer los propios límites durante el estudio?',
    'Sé hacer parte del trabajo, pero me trabé en el resto. ¿Cómo pido ayuda sin desvalorizar lo que sí sé?',
    ['En una tarea fallé en una parte. ¿Cómo admito mi límite y acepto ayuda sin negar mis capacidades?',
      'Reconocer el límite puntual, indicar lo que ya sabe hacer y aceptar ayuda.']],
  ['critical-thinking-1', 'Distinguir la afirmación de su respaldo y pedir evidencia verificable y pertinente.',
    'En pensamiento crítico, ¿cómo se distingue una afirmación de la evidencia que la respalda?',
    'Me enviaron un mensaje que asegura que cambiaron el horario de clases. ¿Qué tendría que comprobar antes de compartirlo?',
    ['Antes de reenviar un aviso sobre una supuesta suspensión, ¿cómo verifico si lo respalda una fuente oficial?',
      'Corroborar el aviso en un medio oficial del centro, comprobar que sea vigente y evitar difundirlo sin evidencia.']],
  ['ethics-1', 'Justificar una decisión con un criterio moral, como equidad, deber o consecuencias.',
    '¿Qué estudia la ética normativa y cómo se justifica una decisión moral?',
    'Dos grupos necesitan la misma aula a la misma hora. ¿Cómo justifico un criterio justo para decidir a quién dársela?',
    ['Si dos equipos quieren usar el mismo espacio, ¿qué regla justa aplicarías y cómo la justificarías?',
      'Explicar una regla justificada por equidad o un criterio de necesidad aplicado a ambos equipos.']],
];
const noticeCases = [
  ['vigencia', 'En el portal oficial encontré un aviso de suspensión del semestre pasado. ¿Qué compruebo antes de reenviarlo como aviso de hoy?',
    'Distinguir la autenticidad del aviso antiguo de su vigencia para hoy. Buscar un comunicado más reciente que cubra la fecha y retener el reenvío si falta confirmación.'],
  ['alcance', 'Me enviaron un comunicado oficial de suspensión para la sede Norte, pero estudio en la sede Centro. ¿Qué verifico en ese aviso antes de compartirlo con mi curso?',
    'Distinguir las dos sedes, buscar un aviso vigente que abarque la sede Centro y evitar difundir la suspensión como aplicable sin confirmación.'],
];
const application = process.argv.includes('--aplicacion');
const humanities = application || process.argv.includes('--humanidades');
const cases = application
  ? humanitiesCases.filter(([lesson]) => ['emotional-intelligence-1', 'ethics-1', 'critical-thinking-1'].includes(lesson))
  : humanities ? humanitiesCases : mathCases;
const withGemma = process.argv.includes('--gemma');
const systemPrompt = application
  ? readRustPrompt(fileURLToPath(new URL('../../Backend/src-tauri/src/cloud.rs', import.meta.url)), 'SYSTEM_PROMPT')
  : read('../../Backend/src-tauri/src/prompts/conversation.txt');
assert.ok(systemPrompt, 'No se encontró el prompt de Conversación.');
const results = [];

function context(question) {
  const matches = retrieveMemories(question, eligible);
  const memories = matches.map(match => match.memory);
  return { ids: memories.map(memory => memory.id), guided: matches.filter(match => match.studyHint).map(match => match.memory.id), payload: payloadFor(question, memories) };
}

function payloadFor(question, memories) {
  return buildCloudPayload({ draft: question, includeMemory: true, memories,
    includeHistory: false, recentHistory: [], includeWindow: false, observationEnabled: false, foregroundContext: null });
}

async function answer(payload) {
  const userContent = application ? payload
    : `${payload}\n\n${humanities ? 'Responde en dos frases y aplica la idea a la pregunta.' : 'Da el resultado final como un número, sin unidades.'}`;
  const reply = await fetch('http://127.0.0.1:18089/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(90_000), headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gemma-4-E2B-it-Q4_K_M',
      ...(application ? { temperature: 0.2, max_tokens: 900, seed: 42 } : { temperature: 0, max_tokens: 96 }),
      messages: [{ role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }] }),
  });
  assert.ok(reply.ok, `Gemma devolvió HTTP ${reply.status}`);
  return (await reply.json()).choices[0].message.content.trim();
}

for (const [lesson, expected, direct, paraphrase, variant] of cases) {
  const target = `study:${lesson}`;
  const approved = eligible.find(memory => memory.id === target);
  if (!approved) {
    results.push({ lesson, status: 'Sin aprobación vigente. Caso omitido.' });
    continue;
  }
  const questions = [['directa', direct, expected], [humanities ? 'aplicación' : 'paráfrasis', paraphrase, expected]];
  if (variant) questions.push(['variante', ...variant]);
  if (application && lesson === 'critical-thinking-1') questions.push(...noticeCases);
  for (const [wording, question, expectedAnswer] of application ? questions.slice(1) : questions) {
    const original = context(question);
    const included = original.ids.includes(target);
    if (included) {
      const sourceUrl = records.find(record => record.id === target).sourceUrl;
      assert.ok(original.payload.includes(sourceUrl), `Falta la fuente de ${lesson}`);
    }
    const row = { lesson, wording, included, selected: original.ids, guided: original.guided };
    if (application) row.question = question;
    if (withGemma) {
      row.expected = expectedAnswer;
      row.answer = await answer(original.payload);
      if (!included || original.ids.length > 1) {
        // Compare the retrieved context with the approved lesson in isolation.
        row.answerWithExpectedLesson = await answer(payloadFor(question, [approved]));
      }
    }
    results.push(row);
  }
}
const controls = [
  'Hay un terreno cerca de mi casa que mide 12 metros por 4. ¿Qué precio tiene?',
  '¿Cuánto alambre hace falta para cercar un terreno circular de seis metros de ancho?',
  'Hay tres cajas iguales. ¿Puedo usar cada caja para guardar ropa?',
  '¿Cómo reparto por igual una bolsa con 12 canicas entre tres personas?',
  'Tengo 12 canicas. ¿Cómo las reparto por igual en tres lotes?',
  'Quisiera saber qué es la humildad.',
  '¿Cómo pido ayuda para instalar un programa?',
  '¿Cómo reenvío un mensaje desde el teléfono?',
  'Dos equipos quieren usar la misma sala. ¿A qué hora está libre?',
];
for (const question of controls) assert.deepEqual(context(question).guided, [], `Regla de autoestudio no aplicable: ${question}`);
const current = '¿Qué es la humildad?';
const withHistory = buildRetrievalQuery(current, [{ role: 'user', text: mathCases[0][3] }]);
assert.ok(retrieveMemories(withHistory, eligible, 3, current).every(match => !match.studyHint), 'El historial activó una regla del turno actual.');
for (const record of excluded) {
  assert.ok(!context(record.title).ids.includes(record.id), `Lección no disponible: ${record.lessonId}`);
}
assert.ok(storedBytes.equals(readFileSync(studyFile)), 'El registro cambió durante la lectura. Repite con el autoestudio en reposo.');
const availableIds = new Set(eligible.map(memory => memory.id));
const byLesson = new Map(records.map(record => [record.lessonId, record]));
const curriculum = JSON.parse(read('../../Backend/src-tauri/resources/self-study-curriculum.json'));
const pending = curriculum.lessons.filter(lesson => !availableIds.has(`study:${lesson.id}`)).map(lesson => ({
  lesson: lesson.id, topic: lesson.title, attempts: byLesson.get(lesson.id)?.attempts ?? 0,
  passes: byLesson.get(lesson.id)?.passes ?? 0, state: byLesson.has(lesson.id) ? 'repaso' : 'sin registro',
}));
console.log(JSON.stringify({ registered: records.length, available: eligible.length, pending, excludedChecked: excluded.length, controlsChecked: controls.length + 1, results }, null, 2));
