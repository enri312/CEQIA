// Summarize a complete local --generalized run without exposing model output.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const raw = await readFile(process.argv[2]);
const text = raw.toString(raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8');
assert.match(text, /test result: ok\. 1 passed; 0 failed/);
const lessons = ['arithmetic-1','statistics-1','statistics-2','logic-2','logic-3','critical-thinking-2'];
const rows = new Map();
for (const line of text.split(/\r?\n/)) {
  const live = line.match(/^LIVE (\S+) turn=(\d+) guided=(true|false) grade=(\S+)/);
  const proof = line.match(/^RUST (\S+) turn=(\d+) (\w+) (.+)$/);
  if (live) {
    const [,lesson,turn,guided,grade] = live;
    const id = lesson + '/' + turn;
    assert(!rows.has(id));
    rows.set(id, {lesson, guided: guided === 'true', grade, rust:false});
  } else if (proof) {
    const row = rows.get(proof[1] + '/' + proof[2]);
    assert(row && row.grade === 'Ok(false)' && !row.rust);
    row.rust = true;
  }
}
assert.equal(rows.size,30);
const report = lessons.map(lesson => {
  const trials = Array.from({length:5}, (_,i) => rows.get(lesson + '/' + i));
  assert(trials.every(Boolean));
  const count = predicate => trials.filter(predicate).length;
  const gemma = count(r => r.grade === 'Ok(true)');
  const rust = count(r => r.rust);
  return {lesson, gemma, guidedHits:count(r => r.guided && r.grade === 'Ok(true)'),
    rust, unresolved:5-gemma-rust};
});
console.table(report);
