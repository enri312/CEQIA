import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCloudPayload } from '../../../Frontend/src/core/conversation/cloud-payload.ts';
import { retrieveMemories } from '../../../Frontend/src/core/memory/memory-retrieval.ts';
import { selfStudyForConversation } from '../../../Frontend/src/core/memory/self-study.ts';

// Public curriculum with fictitious approvals. This probe never opens data/.
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const curriculum = JSON.parse(read('../../../Backend/src-tauri/resources/self-study-curriculum.json'));
const records = curriculum.lessons.filter(lesson => lesson.level === 1).map(lesson => ({
  ...lesson, id: `study:${lesson.id}`, lessonId: lesson.id, active: true, lastPassed: true,
  passes: 1, studiedAt: '2026-01-01T00:00:00Z', lessonSha256: 'sha256:' + '0'.repeat(64),
}));
const cases = [
  ['geometry-1', 22, '¿Cuál es el perímetro de un rectángulo de largo 8 y ancho 3?',
    'Un terreno de ocho metros por tres necesita una cerca. ¿Cuántos metros de alambre compro?'],
  ['algebra-1', 4, '¿Cómo despejo una incógnita en 4x+3=19?',
    'Tengo cuatro cajas idénticas y tres fichas sueltas. Entre todo hay diecinueve fichas. ¿Cuántas contiene cada caja?'],
  ['statistics-1', 6, '¿Cómo se calcula la media aritmética de 3, 5 y 10?',
    'Si reparto por igual 3, 5 y 10 canicas entre tres personas, ¿cuántas tocan a cada una?'],
];
const withGemma = process.argv.includes('--gemma');
const systemPrompt = read('../../../Backend/src-tauri/src/prompts/conversation.txt');
const results = [];

function context(question, studyRecords) {
  const memories = retrieveMemories(question, selfStudyForConversation({ records: studyRecords }))
    .map(match => match.memory);
  return { ids: memories.map(memory => memory.id), payload: payloadFor(question, memories) };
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

for (const [lesson, expected, direct, paraphrase] of cases) {
  const target = `study:${lesson}`;
  for (const [wording, question] of [['directa', direct], ['paráfrasis', paraphrase]]) {
    const original = context(question, records);
    const included = original.ids.includes(target);
    if (included) {
      const sourceUrl = records.find(record => record.id === target).sourceUrl;
      assert.ok(original.payload.includes(sourceUrl), `Falta la fuente de ${lesson}`);
    }
    for (const change of [{ active: false }, { lastPassed: false }]) {
      const blocked = records.map(record => record.id === target ? { ...record, ...change } : record);
      assert.ok(!context(question, blocked).ids.includes(target), `Lección no disponible: ${lesson}`);
    }
    const row = { lesson, wording, included, selected: original.ids };
    if (withGemma) {
      row.expected = expected;
      row.answer = await answer(original.payload);
      if (!included) {
        // Control de diagnóstico: fuerza sólo la fuente esperada sin cambiar la recuperación normal.
        const lesson = selfStudyForConversation({ records }).filter(memory => memory.id === target);
        assert.equal(lesson.length, 1);
        row.answerWithExpectedLesson = await answer(payloadFor(question, lesson));
      }
    }
    results.push(row);
  }
}
console.log(JSON.stringify(results, null, 2));
