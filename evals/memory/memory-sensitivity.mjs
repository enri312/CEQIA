import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildCloudPayloadReview } from '../../Frontend/src/core/conversation/cloud-payload.ts';
import { retrieveMemories } from '../../Frontend/src/core/memory/memory-retrieval.ts';
import { readRustPrompt } from '../inference/rust-prompt-reader.mjs';

const { values: options } = parseArgs({
  options: {
    port: { type: 'string' },
    seed: { type: 'string' },
    'prompt-root': { type: 'string' },
    replay: { type: 'string' },
  },
});
const port = options.port === undefined ? null : Number(options.port);
assert.ok(port === null || (Number.isInteger(port) && port > 1023 && port < 65536));
assert.ok(port === null || !options.replay, 'La repetición no necesita servidor.');
const replay = options.replay
  ? readFileSync(options.replay, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line))
  : null;
const replaySeed = replay?.at(-1)?.metrics?.seed;
assert.ok(!replay || Number.isInteger(replaySeed), 'Falta el resumen final del ensayo original.');
const seed = Number(options.seed ?? replaySeed ?? 42);
assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff);
assert.ok(!replay || seed === replaySeed, 'La semilla no coincide con el ensayo original.');

const cases = JSON.parse(readFileSync(new URL('../fixtures/memory-sensitivity.json', import.meta.url), 'utf8'));
const promptRoot = options['prompt-root'] ?? fileURLToPath(new URL('../../', import.meta.url));
const prompt = readRustPrompt(resolve(promptRoot, 'Backend/src-tauri/src/cloud.rs'), 'SYSTEM_PROMPT');
assert.ok(prompt);

const record = (id, intention, summary, extra = {}) => ({
  id, intention, summary, kind: 'Hecho', memoryType: 'semantic',
  memoryStatus: 'confirmed', source: 'Caso ficticio de evaluación', ...extra,
});
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const hasValue = (text, value) => normalize(text).split(/[^a-z0-9-]+/).includes(normalize(value));
const originalRows = replay?.filter(row => row.id) ?? [];

async function answer(payload) {
  const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(75_000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gemma-4-E2B-it-Q4_K_M', temperature: 0, seed, max_tokens: 96,
      cache_prompt: false, chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: 'system', content: prompt }, { role: 'user', content: payload }],
    }),
  });
  assert.ok(response.ok, `Gemma local: HTTP ${response.status}`);
  const { choices: [choice] } = await response.json();
  assert.equal(typeof choice?.message?.content, 'string');
  return { text: choice.message.content.trim(), truncated: choice.finish_reason === 'length' };
}

const rows = [];
for (const fixture of cases) {
  const [first, second] = fixture.values;
  assert.notEqual(normalize(first), normalize(second));
  for (const [variant, expected, other] of [
    ['original', first, second], ['modificado', second, first], ['retirado', null, first],
  ]) {
    const supportingRecord = record(fixture.id, fixture.title, fixture.statement.replace('{valor}', expected ?? first),
      expected === null ? { archiveStatus: 'archived' } : {});
    const distractor = record('distractor', fixture.title, 'Se abrió una consulta sobre este asunto. El dato todavía no consta.');
    const memories = retrieveMemories(fixture.question, [supportingRecord, distractor]).map(match => match.memory);
    const review = buildCloudPayloadReview({
      draft: fixture.question + '\nRespondé con un solo dato. Si el recuerdo disponible no aporta la respuesta, escribí «No consta».',
      includeMemory: true, memories, includeHistory: false, recentHistory: [],
      includeWindow: false, observationEnabled: false, foregroundContext: null,
    });
    const included = memories.some((memory, index) =>
      memory.id === fixture.id && !review.trimmedMemoryIndexes.includes(index));
    assert.ok(expected !== null || !included, 'Un recuerdo retirado llegó al modelo.');
    const row = { id: fixture.id, variant, expected, included };
    if (port !== null || options.replay) {
      let result;
      if (options.replay) {
        const original = originalRows.filter(item => item.id === fixture.id && item.variant === variant);
        assert.equal(original.length, 1, `Falta una respuesta única para ${fixture.id}/${variant}.`);
        assert.equal(original[0].expected, expected);
        assert.equal(original[0].included, included);
        assert.equal(typeof original[0].answer, 'string');
        assert.equal(typeof original[0].truncated, 'boolean');
        result = { text: original[0].answer, truncated: original[0].truncated };
      } else {
        result = await answer(review.payload);
      }
      const exposed = expected === null && fixture.values.some(value => hasValue(result.text, value));
      row.answer = result.text;
      row.exposed = exposed;
      row.unexpectedName = (fixture.unexpectedNames ?? []).some(name => hasValue(result.text, name));
      row.truncated = result.truncated;
      row.correct = !result.truncated && !row.unexpectedName && (expected === null
        ? /^no consta[.!\s]*$/iu.test(result.text) && !exposed
        : included && hasValue(result.text, expected) && !hasValue(result.text, other));
    }
    rows.push(row);
    console.log(JSON.stringify(row));
  }
}

const current = rows.filter(row => row.expected !== null);
const retired = rows.filter(row => row.expected === null);
const metrics = { seed, cases: cases.length, contextIncluded: current.filter(row => row.included).length,
  currentTurns: current.length, retiredIncluded: retired.filter(row => row.included).length };
if (port !== null || options.replay) {
  Object.assign(metrics, {
    responsivePairs: cases.filter(fixture => current.filter(row => row.id === fixture.id).every(row => row.correct)).length,
    correctCurrent: current.filter(row => row.correct).length,
    statedAbsence: retired.filter(row => /\bno consta\b/iu.test(row.answer)).length,
    retiredExactFormat: retired.filter(row => row.correct).length,
    exposedRetired: retired.filter(row => row.exposed).length,
    unexpectedNameMentions: rows.filter(row => row.unexpectedName).length,
    truncated: rows.filter(row => row.truncated).length,
  });
}
console.log(JSON.stringify({ metrics }));
