import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCloudPayload } from '../../../Frontend/src/core/conversation/cloud-payload.ts';
import { buildRetrievalQuery, retrieveMemories } from '../../../Frontend/src/core/memory/memory-retrieval.ts';
import { parseSelfStudySnapshot, selfStudyForConversation, studyIsAvailable } from '../../../Frontend/src/core/memory/self-study.ts';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const dataDir = process.env.NYXIA_DATA_DIR || process.env.ALICE_DATA_DIR || fileURLToPath(new URL('../../../data/', import.meta.url));
const studyFile = resolve(dataDir, 'memory', 'self-study-v1.json');
const storedBytes = readFileSync(studyFile);
const { records } = parseSelfStudySnapshot(JSON.parse(storedBytes.toString('utf8')));
const eligible = selfStudyForConversation({ records });
const excluded = records.filter(record => !studyIsAvailable(record));
const cases = [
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
const withGemma = process.argv.includes('--gemma');
const systemPrompt = read('../../../Backend/src-tauri/src/prompts/conversation.txt');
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
  const reply = await fetch('http://127.0.0.1:18089/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(90_000), headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gemma-4-E2B-it-Q4_K_M', temperature: 0, max_tokens: 96,
      messages: [{ role: 'system', content: systemPrompt },
        { role: 'user', content: `${payload}\n\nDa el resultado final como un número, sin unidades.` }] }),
  });
  assert.ok(reply.ok, `Gemma devolvió HTTP ${reply.status}`);
  return (await reply.json()).choices[0].message.content.trim();
}

for (const [lesson, expected, direct, paraphrase, [variant, variantAnswer]] of cases) {
  const target = `study:${lesson}`;
  const approved = eligible.find(memory => memory.id === target);
  if (!approved) {
    results.push({ lesson, status: 'Sin aprobación vigente. Caso omitido.' });
    continue;
  }
  for (const [wording, question, expectedAnswer] of [
    ['directa', direct, expected], ['paráfrasis', paraphrase, expected], ['variante', variant, variantAnswer],
  ]) {
    const original = context(question);
    const included = original.ids.includes(target);
    if (included) {
      const sourceUrl = records.find(record => record.id === target).sourceUrl;
      assert.ok(original.payload.includes(sourceUrl), `Falta la fuente de ${lesson}`);
    }
    const row = { lesson, wording, included, selected: original.ids, guided: original.guided };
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
];
for (const question of controls) assert.deepEqual(context(question).guided, [], `Regla de autoestudio no aplicable: ${question}`);
const current = '¿Qué es la humildad?';
const withHistory = buildRetrievalQuery(current, [{ role: 'user', text: cases[0][3] }]);
assert.ok(retrieveMemories(withHistory, eligible, 3, current).every(match => !match.studyHint), 'El historial activó una regla del turno actual.');
for (const record of excluded) {
  assert.ok(!context(record.title).ids.includes(record.id), `Lección no disponible: ${record.lessonId}`);
}
assert.ok(storedBytes.equals(readFileSync(studyFile)), 'El registro cambió durante la lectura. Repite con el autoestudio en reposo.');
console.log(JSON.stringify({ registered: records.length, available: eligible.length, excludedChecked: excluded.length, controlsChecked: controls.length + 1, results }, null, 2));
