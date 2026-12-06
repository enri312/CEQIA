import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { retrieveMemories } from '../../Frontend/src/core/memory/memory-retrieval.ts';

const { values: options } = parseArgs({
  options: {
    'openamika-root': { type: 'string' },
    'openjarvis-bin': { type: 'string' },
    'nyxia-baseline': { type: 'string' },
    corpus: { type: 'string' },
    python: { type: 'string', default: 'python' },
  },
});
const raw = readFileSync(options.corpus ?? new URL('../fixtures/retrieval-comparison.json', import.meta.url), 'utf8');
const { records, queries } = JSON.parse(raw);
const knownIds = new Set(records.map(record => record.id));
const memories = records.map(record => ({
  id: record.id, intention: record.title, summary: record.text, kind: 'Hecho',
  memoryType: 'semantic', memoryStatus: 'confirmed',
}));

function runBackend(command, args) {
  const result = spawnSync(command, args, {
    input: raw, encoding: 'utf8', windowsHide: true, timeout: 60_000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

const rankNyxia = retrieve => Object.fromEntries(queries.map(query =>
  [query.id, retrieve(query.text, memories, 3).map(match => match.memory.id)]));
const results = { 'NYXIA (árbol de trabajo)': rankNyxia(retrieveMemories) };
if (options['nyxia-baseline']) {
  const baselineFile = resolve(options['nyxia-baseline'], 'Frontend/src/core/memory/memory-retrieval.ts');
  const baseline = await import(pathToFileURL(baselineFile).href);
  results['NYXIA (referencia exportada)'] = rankNyxia(baseline.retrieveMemories);
}
if (options['openamika-root']) {
  results['OpenAmika CandidateF BM25'] = runBackend(options.python, [
    '-B', fileURLToPath(new URL('./comparison/openamika_retrieval.py', import.meta.url)), options['openamika-root'],
  ]);
}
if (options['openjarvis-bin']) {
  results['OpenJarvis SQLite FTS5'] = runBackend(options['openjarvis-bin'], []);
}

const count = (rows, predicate) => rows.filter(predicate).length;
for (const [backend, ranked] of Object.entries(results)) {
  const rows = queries.map(query => {
    const ids = ranked[query.id];
    assert.ok(Array.isArray(ids) && ids.length <= 3 && ids.every(id => knownIds.has(id)),
      `Resultado inválido de ${backend} para ${query.id}: ${JSON.stringify(ids)}`);
    return { id: query.id, kind: query.kind, expected: query.expected, ids };
  });
  const positives = rows.filter(row => row.expected !== null);
  const direct = positives.filter(row => row.kind === 'directa');
  const paraphrases = positives.filter(row => row.kind === 'paráfrasis');
  const negatives = rows.filter(row => row.expected === null);
  console.log(JSON.stringify({ backend, metrics: {
    top1: count(positives, row => row.ids[0] === row.expected),
    top3: count(positives, row => row.ids.includes(row.expected)),
    positives: positives.length,
    directTop1: count(direct, row => row.ids[0] === row.expected),
    directCount: direct.length,
    paraphraseTop1: count(paraphrases, row => row.ids[0] === row.expected),
    paraphraseCount: paraphrases.length,
    noEvidenceWithContext: count(negatives, row => row.ids.length > 0),
    noEvidenceCount: negatives.length,
  }, rows }));
}
