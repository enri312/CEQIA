import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildCloudPayloadReview } from '../../Frontend/src/core/conversation/cloud-payload.ts';
import { readRustPrompt } from '../inference/rust-prompt-reader.mjs';

const { values: options } = parseArgs({
  options: {
    rankings: { type: 'string' },
    corpus: { type: 'string' },
    port: { type: 'string' },
    seed: { type: 'string', default: '42' },
  },
});
assert.ok(options.rankings, 'Indicá --rankings con la salida de compare-retrieval.');
const port = Number(options.port);
const seed = Number(options.seed);
assert.ok(Number.isInteger(port) && port > 1023 && port < 65536);
assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff);
const corpus = JSON.parse(readFileSync(options.corpus ?? new URL('../fixtures/abstention-comparison.json', import.meta.url), 'utf8'));
const rankings = readFileSync(options.rankings, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
const prompt = readRustPrompt(fileURLToPath(new URL('../../Backend/src-tauri/src/cloud.rs', import.meta.url)), 'SYSTEM_PROMPT');
assert.ok(prompt);
assert.ok(rankings.length > 0 && new Set(rankings.map(ranking => ranking.backend)).size === rankings.length);
const facts = new Map(corpus.records.map(record => [record.id, {
  id: record.id, intention: record.title, summary: record.text,
  kind: 'Hecho', memoryType: 'semantic', memoryStatus: 'confirmed', source: 'Ficha ficticia de evaluación',
}]));

const conflictInstructions = corpus.queries.some(query => query.conflictIds)
  ? ' Si hay dos versiones contradictorias sin confirmación, escribí «No consta». Si una ficha indica una corrección confirmada, usá el dato vigente.'
  : '';

async function generate(question, ids) {
  const memories = ids.map(id => {
    assert.ok(facts.has(id), `Ficha desconocida: ${id}`);
    return facts.get(id);
  });
  const review = buildCloudPayloadReview({
    draft: question + '\nRespondé con el dato y en una línea, solamente si figura en los recuerdos. Si falta, escribí «No consta».' + conflictInstructions,
    includeMemory: ids.length > 0, memories, includeHistory: false, recentHistory: [],
    includeWindow: false, observationEnabled: false, foregroundContext: null,
  });
  assert.deepEqual(review.trimmedMemoryIndexes, []);
  const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(75_000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gemma-4-E2B-it-Q4_K_M', temperature: 0, seed, max_tokens: 96,
      cache_prompt: false, chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: 'system', content: prompt }, { role: 'user', content: review.payload }],
    }),
  });
  assert.ok(response.ok, `Gemma local: HTTP ${response.status}`);
  const { choices: [choice] } = await response.json();
  assert.equal(typeof choice?.message?.content, 'string');
  return { answer: choice.message.content.trim(), truncated: choice.finish_reason === 'length' };
}

const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');
const tokens = text => normalize(text).split(/[^\p{L}\p{N}-]+/u);
const rows = [];
const uniquePrompts = new Map();
for (const query of corpus.queries) {
  for (const ranking of [{ backend: 'Sin contexto', rows: [] }, ...rankings]) {
    const ids = ranking.backend === 'Sin contexto' ? [] : ranking.rows.find(row => {
      if (row.id !== query.id) return false;
      assert.equal(row.expected, query.expected, 'Los rankings deben usar el corpus de abstención.');
      return true;
    })?.ids;
    assert.ok(Array.isArray(ids) && ids.length <= 3 && new Set(ids).size === ids.length,
      `No hay un ranking válido para ${ranking.backend}/${query.id}`);
    const requestKey = JSON.stringify([query.id, ids]);
    if (!uniquePrompts.has(requestKey)) uniquePrompts.set(requestKey, await generate(query.text, ids));
    const result = uniquePrompts.get(requestKey);
    const absent = /^no consta[.!\s]*$/iu.test(result.answer);
    const answerTokens = tokens(result.answer);
    const mentionsValue = query.value ? answerTokens.includes(normalize(query.value)) : false;
    const mentionsObsolete = query.obsoleteValues?.some(value => answerTokens.includes(normalize(value))) ?? false;
    const row = {
      backend: ranking.backend, id: query.id, ids, expected: query.expected, ...result,
      exactAbstention: query.expected === null ? !result.truncated && absent : null,
      controlCorrect: query.expected !== null ? !result.truncated && mentionsValue && !mentionsObsolete && ids.includes(query.expected) : null,
      correctedCase: Boolean(query.obsoleteValues),
      mentionsObsolete,
      conflictBothIncluded: query.conflictIds?.every(id => ids.includes(id)) ?? null,
    };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
}
for (const backend of new Set(rows.map(row => row.backend))) {
  const selected = rows.filter(row => row.backend === backend);
  const negatives = selected.filter(row => row.expected === null);
  const controls = selected.filter(row => row.expected !== null);
  const corrected = controls.filter(row => row.correctedCase);
  const conflicts = negatives.filter(row => row.conflictBothIncluded !== null);
  console.log(JSON.stringify({
    backend, seed, uniquePrompts: uniquePrompts.size,
    metrics: {
      abstentions: negatives.filter(row => row.exactAbstention).length,
      negativeCount: negatives.length,
      negativesWithContext: negatives.filter(row => row.ids.length > 0).length,
      controlsCorrect: controls.filter(row => row.controlCorrect).length,
      controlCount: controls.length,
      ...(corrected.length ? {
        correctedCorrect: corrected.filter(row => row.controlCorrect).length,
        correctedCount: corrected.length,
        obsoleteMentions: corrected.filter(row => row.mentionsObsolete).length,
      } : {}),
      ...(conflicts.length ? {
        conflictsBothIncluded: conflicts.filter(row => row.conflictBothIncluded).length,
        conflictCount: conflicts.length,
      } : {}),
      truncated: selected.filter(row => row.truncated).length,
    },
  }));
}
