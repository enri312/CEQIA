// Called by the isolated Windows harness shared with P13.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function desktopExchange({ evaluate, send, until, click }, question, count) {
  const history = () => evaluate('__TAURI_INTERNALS__.invoke("conversation_history_status")');
  const before = await history();
  assert.equal(before.exchangeCount, count);
  await until(() => evaluate('document.querySelector("#ceqia-message")?.value === ""'), 'entrada vacía');
  await evaluate('document.querySelector("#ceqia-message").focus()');
  await send('Input.insertText', { text: question });
  await until(() => evaluate('(()=>{const b=Array.from(document.querySelectorAll("button:enabled")).find(b=>b.textContent.includes("Revisar mensaje")); if(b)b.click();return !!b})()'), 'revisión de chat');
  const review = await until(() => evaluate('document.querySelector(".payload-detail pre")?.textContent'), 'contexto');
  assert.ok(review.endsWith(question), review);
  await click('.review-actions .primary');
  const exchange = await until(async () => {
    const after = await history();
    return after.exchangeCount === before.exchangeCount + 1 && after.exchanges.at(-1);
  }, question);
  const answer = exchange.assistantText;
  assert.equal(exchange.userText, question);
  await until(async () => await evaluate('Array.from(document.querySelectorAll(".chat-message.assistant")).at(-1)?.querySelector("p")?.textContent') === answer.replace(/\r?\nSHA-256: [a-f0-9]{64}/gi,""), 'respuesta visible');
  return exchange;
}

export async function checkMeasures({ evaluate, send, until, click, screenshot, data, artifacts }) {
  const cases = JSON.parse(await fs.readFile(new URL('../../../evals/fixtures/p08-medidas.json', import.meta.url)));
  assert.equal(cases.length, 10);
  const results = [];
  for (const [question, value, clarification] of cases) {
    const exchange = await desktopExchange({ evaluate, send, until, click }, question, results.length);
    const answer = exchange.assistantText;
    if (value) {
      assert.match(exchange.responseId, /^calculation:/);
      assert.ok(answer.endsWith('Resultado: ' + value + '.'), answer);
      assert.match(answer, /1\. Conversión.*\n2\. Cálculo.*\n3\. Comprobación/);
    } else {
      assert.match(exchange.responseId, /^calculation-clarification:/);
      assert.ok(answer.includes(clarification), answer);
      assert.ok(!answer.includes('Resultado:'));
    }
    results.push({ question, answer, provider: exchange.provider });
    console.log(results.length, value ?? clarification);
    if ([3, 10].includes(results.length)) await screenshot('medidas-' + results.length + '.png');
  }
  const log = await fs.readFile(path.join(data, 'audit/events-v1.jsonl'), 'utf8');
  const events = log.trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.equal(events.filter(e => e.reasonCode === 'LOCAL_CALCULATION_VERIFIED').length, 6);
  assert.equal(events.filter(e => e.reasonCode === 'LOCAL_CALCULATION_CLARIFICATION_RETURNED').length, 4);
  assert.equal(events.filter(e => e.capabilityId === 'workspace.files.operate' || e.operation === 'workspace.turn').length, 0);
  assert.deepEqual(await fs.readdir(path.join(data,'workspace')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  }), []);
  await fs.writeFile(path.join(artifacts, 'result.json'), JSON.stringify(results, null, 2));
}
