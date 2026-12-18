// Windows integration acceptance: a real Tauri window/IPC, isolated synthetic data.
// Requires a current build served by a loopback preview. No personal stores/keys.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { openDashboardDestination } from './dashboard-navigation.mjs';

if (process.platform !== 'win32') throw Error('Esta aceptación nativa requiere Windows y WebView2.');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const preview = new URL(process.env.CEQIA_PREVIEW_URL ?? 'http://127.0.0.1:4173/');
if (preview.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(preview.hostname)) throw Error('El preview debe ser HTTP de loopback.');
assert.ok((await fetch(preview, { signal: AbortSignal.timeout(5000) })).ok, 'Preview disponible');
const artifactRoot = path.join(root, 'runtime/artifacts/dioxus/native');
await fs.mkdir(artifactRoot, { recursive: true });
const artifacts = await fs.mkdtemp(path.join(artifactRoot, 'dioxus-native-'));
const data = path.join(artifacts, 'data');
await fs.mkdir(path.join(data, 'memory'), { recursive: true });
const records = ['a', 'b'].map(id => ({ id, kind: 'Conversación', intention: `Experiencia nativa ${id.toUpperCase()}: aprender Rust`,
  startedAt: '2026-11-15T12:00:00Z', finishedAt: '2026-11-15T12:05:00Z',
  memoryType: 'episodic', memoryStatus: 'confirmed', source: 'owner' }));
const sourcePath = path.join(data, 'memory/records.json');
await fs.writeFile(sourcePath, JSON.stringify(records));
const profileSource = 'Fuente ficticia aprobada para probar el perfil aislado.';
const profileSourcePath = path.join(data, 'memory', 'profile-fixture.txt');
await fs.writeFile(profileSourcePath, profileSource);
await fs.writeFile(path.join(data, 'memory', 'owner-profile.json'), JSON.stringify({
  schemaVersion: 1, ownerName: 'Propietario de prueba', confirmedBy: 'Propietario de prueba', confirmedAt: '2026-11-19T12:00:00Z',
  sourceFiles: [{ file: 'profile-fixture.txt', sha256: 'sha256:' + createHash('sha256').update(profileSource).digest('hex') }],
  records: [{ id: 'profile-fixture', kind: 'Perfil', intention: 'Perfil cartográfico', summary: profileSource,
    source: 'profile-fixture.txt', memoryStatus: 'confirmed' }],
}));
await fs.writeFile(path.join(data, 'memory/automatic-v1.json'), JSON.stringify({ schemaVersion: 1, enabled: false, records: [], decisions: [] }));
await fs.writeFile(path.join(data, 'memory/self-study-v1.json'), JSON.stringify({ schemaVersion: 1, enabled: false, biblicalTradition: 'catholic', phase: 'idle',
  lastStartedAt: null, lastCompletedAt: null, lastError: null, records: [] }));
const sourceHash = createHash('sha256').update(await fs.readFile(sourcePath)).digest('hex');
const auditSeed = [];
for (let run = 0; run < 3; run++) {
  const operationId = randomUUID();
  const operations = [
    ['memory', 'memory.records.read', 'load_memory', 'MEMORY_READ_COMPLETED'],
    ['cloud', 'cloud.providers.inspect', 'cloud_status', 'PROVIDERS_INSPECTED'],
  ];
  for (const [position, [source, capabilityId, operation, reasonCode]] of operations.entries()) {
    auditSeed.push({ schemaVersion: 1, eventId: randomUUID(), operationId, timestampMs: Date.now() - 10_000 + run * 10 + position,
      source, capabilityId, operation, stage: 'execution', decision: null, outcome: 'success', durationMs: run + 1, subjectDigest: null, reasonCode });
  }
}
await fs.mkdir(path.join(data, 'audit'));
await fs.writeFile(path.join(data, 'audit/events-v1.jsonl'), auditSeed.map(event => JSON.stringify(event)).join('\n') + '\n');
const port = await new Promise((resolve, reject) => {
  const server = net.createServer(); server.once('error', reject);
  server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(error => error ? reject(error) : resolve(port)); });
});
const binary = path.join(root, '.cargo-target/debug/ceqia.exe');
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/(api[_-]?key|token|secret|pass(word|wd)?|cookie|authorization|credential|proxy|access[_-]?key|private[_-]?key)/i.test(name)
    || /^(CEQIA_|NYXIA_|ALICE_|FISH_|OPENAI_|ANTHROPIC_|GEMINI_|XAI_|OPENROUTER_|DEEPSEEK_|WEBVIEW2_)/.test(name)) delete env[name];
}
Object.assign(env, { CEQIA_PROJECT_ROOT: root, CEQIA_DATA_DIR: data, CEQIA_NATIVE_TEST_EXE: binary,
  CARGO_TARGET_DIR: path.join(root, '.cargo-target'), TEMP: artifacts, TMP: artifacts,
  WEBVIEW2_USER_DATA_FOLDER: path.join(artifacts, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` });
function processes() {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "@(Get-Process -Name ceqia -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:CEQIA_NATIVE_TEST_EXE } | ForEach-Object { [pscustomobject]@{ id=$_.Id; title=$_.MainWindowTitle; handle=$_.MainWindowHandle.ToInt64() } }) | ConvertTo-Json -Compress"],
  { env, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw Error('No se pudo comprobar el proceso nativo.');
  if (!result.stdout.trim()) return [];
  const parsed = JSON.parse(result.stdout); return Array.isArray(parsed) ? parsed : [parsed];
}
assert.equal(processes().length, 0, 'Cierra CEQIA antes de la prueba para evitar dos instancias del mismo ejecutable.');
preview.searchParams.delete('screen');
const config = path.join(artifacts, 'tauri.json');
await fs.writeFile(config, JSON.stringify({ build: { beforeDevCommand: '', devUrl: preview.href },
  app: { windows: [{ label: 'main', title: 'CEQIA — PRUEBA AISLADA DIOXUS', width: 1000, height: 800, resizable: true }] } }));
const log = await fs.open(path.join(artifacts, 'tauri.log'), 'a');
const child = spawn(process.execPath, [path.join(root, 'node_modules/@tauri-apps/cli/tauri.js'), 'dev', '--no-watch', '--config', config],
  { cwd: root, env, windowsHide: true, stdio: ['ignore', log.fd, log.fd] });
let launchError; child.on('error', error => { launchError = error; });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (launchError) throw launchError;
    if (child.exitCode !== null) throw Error(`Tauri terminó con código ${child.exitCode}. Registro: ${artifacts}`);
    const value = await read(); if (value) return value; await pause(200);
  }
  throw Error(`Tiempo agotado: ${label}. Registro: ${artifacts}`);
}
let socket, send, native;
try {
  const target = await until(async () => {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) }).then(response => response.json());
      return targets.find(target => target.type === 'page' && target.url.startsWith(preview.origin));
    } catch { return null; }
  }, 'arranque de Tauri/WebView2', 600000);
  native = await until(async () => {
    const list = processes(); assert.ok(list.length <= 1, 'Una sola instancia nativa');
    return list.find(process => process.handle !== 0 && process.title.includes('PRUEBA AISLADA'));
  }, 'ventana nativa visible');
  socket = new WebSocket(target.webSocketDebuggerUrl); await once(socket, 'open');
  let nextId = 0; const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data), request = pending.get(message.id); if (!request) return;
    pending.delete(message.id); clearTimeout(request.timer);
    if (message.error) request.reject(Error(message.error.message)); else request.resolve(message.result);
  });
  send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId, timer = setTimeout(() => { pending.delete(id); reject(Error(`Tiempo agotado: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result.value;
  };
  const screenshot = async name => {
    const shot = await send('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(path.join(artifacts, name), Buffer.from(shot.data, 'base64'));
  };
  const flowReady = () => until(() => evaluate('document.querySelectorAll(\'[data-flow-page-renderer="dioxus"] .flow-node\').length===11'), 'Flujo nativo Dioxus');
  const clickText = text => evaluate(`Array.from(document.querySelectorAll('.memory-associations button')).find(button=>button.textContent===${JSON.stringify(text)}).click()`);
  await until(() => evaluate('document.querySelector(".dashboard-reading-status")?.textContent==="Lecturas locales"'), 'Muestras reales de CPU y red en el Dashboard de inicio');
  assert.equal(await evaluate('document.querySelector("[data-navigation-renderer]")?.dataset.navigationRenderer'), 'dioxus');
  assert.equal(await evaluate('document.querySelector("[data-dashboard-renderer]").dataset.dashboardRenderer'), 'dioxus');
  const nativeReading = await evaluate('__TAURI_INTERNALS__.invoke("system_overview")');
  assert.deepEqual(Object.keys(nativeReading).sort(), ['cpuPercent', 'disk', 'memory', 'network', 'power', 'uptimeSeconds']);
  for (const field of ['memory', 'disk']) {
    assert.deepEqual(Object.keys(nativeReading[field]).sort(), ['totalBytes', 'usedBytes']);
  }
  assert.deepEqual(Object.keys(nativeReading.network).sort(), ['receivedBytesPerSecond', 'transmittedBytesPerSecond']);
  if (nativeReading.power !== null) {
    assert.deepEqual(Object.keys(nativeReading.power).sort(), ['batteryPercent', 'pluggedIn']);
  }
  assert.ok(nativeReading.memory.totalBytes > 0 && nativeReading.disk.totalBytes > 0);
  assert.ok(Number.isFinite(nativeReading.cpuPercent) && nativeReading.cpuPercent >= 0 && nativeReading.cpuPercent <= 100);
  assert.ok(nativeReading.network.receivedBytesPerSecond >= 0 && nativeReading.network.transmittedBytesPerSecond >= 0);
  assert.equal(await evaluate('document.querySelectorAll(".dashboard-metric dd").length'), 6);
  await screenshot('dashboard-native.png');
  assert.equal(await evaluate('document.querySelectorAll(".ceqia-dashboard textarea,.ceqia-dashboard form").length'), 0);
  const dashboardDestinations = id => evaluate(`Array.from(document.querySelectorAll('[aria-labelledby="${id}"] [data-destination]'), button => button.dataset.destination)`);
  assert.deepEqual(await dashboardDestinations('dashboard-daily-title'), ['identificacion', 'planificador', 'memoria']);
  assert.deepEqual(await dashboardDestinations('dashboard-workspace-title'), ['nucleo', 'rostro', 'puentes']);
  for (const [entry, renderer, labels] of [
    ['nucleo', 'volume', ['Conversación', 'Volumen cognitivo', 'Flujo cognitivo', 'Estado y controles', 'Planificador', 'Memoria', 'Actividad']],
    ['rostro', 'face', ['Rostro', 'Cuerpo', 'Avatar']],
    ['puentes', 'registry', ['Capacidades y permisos', 'Auditoría y diagnóstico', 'Procedimientos', 'Taller de habilidades', 'Configuración']],
  ]) {
    await evaluate(`document.querySelector('.dashboard-shortcut[data-destination="${entry}"]').click()`);
    await until(() => evaluate(`Boolean(document.querySelector('.shell[data-screen="${entry}"] [data-${renderer}-renderer="dioxus"]'))`), `Área de trabajo ${entry} disponible desde el Dashboard`);
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".screen-tab-label"), label => label.textContent)'), labels);
    assert.equal(await evaluate('document.querySelectorAll(".core-system-selector").length'), 0);
    await evaluate('document.querySelector(".dashboard-entry").click()');
    await until(() => evaluate('Boolean(document.querySelector(".dashboard-shortcut"))'), 'Regreso al Dashboard desde el área');
  }
  await evaluate('document.querySelector(".dashboard-shortcut").click()');
  await until(() => evaluate('Boolean(document.querySelector(\'[data-conversation-renderer="dioxus"] #ceqia-message\'))'), 'Dashboard abre Conversación en Dioxus');
  await evaluate('document.querySelector(\'button[aria-label="Flujo cognitivo"]\').click()');
  await flowReady();
  await evaluate('Array.from(document.querySelectorAll("button")).find(button=>button.getAttribute("aria-label")==="Conversación con CEQIA").click()');
  await until(() => evaluate('Boolean(document.querySelector(".conversation-page #ceqia-message"))'), 'Conversación nativa abre con su entrada');
  await evaluate('document.fonts.ready');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".core-system-frame")).borderRadius'), '14px', 'Tema de consola cargado en Tauri');
  assert.equal(await evaluate('document.querySelectorAll(".screen-tab-icon svg").length'), 7, 'Iconos originales presentes');
  assert.equal(await evaluate('document.querySelectorAll(".screen-tabs button").length'), 7, 'Sin controles de navegación añadidos');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".core-system-heading"),"::before").content'), 'none', 'Sin aro decorativo');
  assert.equal(await evaluate('document.querySelectorAll(".conversation-secondary-panel[open]").length'), 0, 'Herramientas secundarias plegadas');
  await evaluate('document.querySelector("#ceqia-message").select()');
  await send('Input.insertText', { text: 'Prueba nativa de diseño sin enviar a un modelo.' });
  await evaluate('document.querySelector(".composer-footer button").click()');
  await until(() => evaluate('Boolean(document.querySelector(".send-review"))'), 'Revisión nativa del mensaje');
  assert.ok(await evaluate('document.querySelector(".payload-detail pre").textContent.includes("Prueba nativa de diseño")'));
  await evaluate('document.querySelector(".review-actions .secondary").click()');
  await until(() => evaluate('!document.querySelector(".send-review")'), 'Cancelar conserva el borrador sin enviar');
  await evaluate('window.scrollTo(0,0)');
  await screenshot('conversation-console-native.png');
  await evaluate('document.querySelector(".dashboard-entry").click()');
  await until(() => evaluate('Boolean(document.querySelector(".dashboard-shortcut"))'), 'Vuelve al Dashboard');
  await evaluate('document.querySelector(".dashboard-shortcut").click()');
  await until(() => evaluate('document.querySelector("#ceqia-message")?.value==="Prueba nativa de diseño sin enviar a un modelo."'), 'El borrador queda en Conversación al volver del Dashboard');
  await evaluate('document.querySelector(\'.screen-tabs button[data-tooltip="Memoria"]\').click()');
  await until(() => evaluate('Boolean(document.querySelector("[data-memory-renderer=dioxus] .memory-storage.storage-native"))'), 'Lectura de recuerdos locales en el panel Dioxus');
  const selectMemorySection = title => evaluate(`Array.from(document.querySelectorAll('.memory-section-nav button')).find(button=>button.querySelector('strong').textContent===${JSON.stringify(title)}).click()`);
  await selectMemorySection('Aprendizaje');
  await until(() => evaluate('Boolean(document.querySelector("#self-study-title"))'), 'Panel de aprendizaje disponible');
  assert.equal(await evaluate('document.querySelectorAll(".memory-learning-view input[type=checkbox]").length'), 0);
  await evaluate('document.querySelector("#self-study-title").closest("header").querySelector("button").click()');
  const studyToggle = '#settings-self-study';
  const automaticToggle = '#settings-automatic-learning';
  const controlState = (selector, enabled) => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)})?.matches('input:enabled:${enabled ? 'checked' : 'not(:checked)'}'))`);
  await until(() => controlState(studyToggle, false), 'Autoestudio local consultado y pausado');
  await until(() => controlState(automaticToggle, false), 'Aprendizaje automático local consultado y pausado');
  for (const enabled of [true, false]) {
    await evaluate(`document.querySelector(${JSON.stringify(automaticToggle)}).click()`);
    await until(() => controlState(automaticToggle, enabled), 'Configuración nativa de aprendizaje confirmada');
    const automaticStore = JSON.parse(await fs.readFile(path.join(data, 'memory', 'automatic-v1.json'), 'utf8'));
    assert.equal(automaticStore.enabled, enabled);
    assert.deepEqual(automaticStore.records, []);
  }
  await screenshot('learning-settings-native.png');
  await openDashboardDestination(evaluate, until, 'memoria');
  await until(() => evaluate('Boolean(document.querySelector(\'.screen-tabs [data-tooltip="Memoria"]\'))'), 'Núcleo cognitivo disponible');
  await until(() => evaluate('Boolean(document.querySelector(".memory-learning-view"))'), 'Lecciones y recuerdos siguen en Memoria');
  assert.ok(await evaluate('document.querySelector("#memory-self-study").checkVisibility()'));
  await evaluate('document.querySelector("[aria-controls=memory-from-conversations]").click()');
  await until(() => evaluate('document.querySelector("#memory-from-conversations").checkVisibility() && document.querySelector("#memory-self-study").hidden'), 'Aprendizaje conserva el panel conversacional');
  await evaluate('document.querySelector("[aria-controls=memory-self-study]").click()');
  await screenshot('learning-session-native.png');
  await selectMemorySection('Recuerdos');
  await until(() => evaluate('document.querySelectorAll(".vault-items button").length===2'), 'Dos recuerdos en el índice aislado');
  assert.equal(await evaluate('document.querySelectorAll(".vault-reader .memory-record").length'),1);
  await evaluate('[...document.querySelectorAll(".vault-items button")].find(button=>button.textContent.includes("Experiencia nativa A")).click()');
  await until(() => evaluate('document.querySelector(".vault-reader .memory-list").textContent.includes("Experiencia nativa A")'), 'Índice abre la ficha seleccionada');
  await evaluate('document.querySelector(\'.memory-subsection-nav button[aria-label^="Perfil, 1"]\').click()');
  await until(() => evaluate('document.querySelector(".owner-profile-panel .memory-record h3")?.textContent==="Perfil cartográfico"'), 'perfil confirmado de una fuente con SHA-256');
  await selectMemorySection('En sesión');
  await until(() => evaluate('Boolean(document.querySelector(".working-memory-panel.state-empty"))'), 'La memoria de trabajo nativa empieza vacía');
  assert.ok(await evaluate('document.querySelector(".working-memory-panel button.danger").disabled'));
  await screenshot('memory-session-native.png');
  await evaluate('document.querySelector(\'button[aria-label="Planificador de acción"]\').click()');
  await until(() => evaluate('Boolean(document.querySelector("[data-planner-renderer=dioxus] .task-composer input"))'), 'Planificador completo en Dioxus');
  await evaluate('document.querySelectorAll(".planner-metrics button")[2].click()');
  await until(() => evaluate('document.querySelector(".neuro-inspector h3")?.textContent==="Riesgo"'), 'inspector del Planificador');
  const taskStatus = () => evaluate('__TAURI_INTERNALS__.invoke("task_registry_status")');
  assert.equal((await taskStatus()).taskCount, 0);
  const reminderTime = new Date(Date.now() + 86_400_000);
  const localTime = new Date(reminderTime.getTime() - reminderTime.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  await evaluate('document.querySelector(".task-composer input:not([type=datetime-local])").focus()');
  await send('Input.insertText', { text: 'Recordatorio aislado de Dioxus' });
  await evaluate(`(()=>{const field=document.querySelector('.task-composer input[type=datetime-local]');field.value=${JSON.stringify(localTime)};field.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const clickTaskButton = async selector => {
    await until(() => evaluate(`(()=>{const button=document.querySelector(${JSON.stringify(selector)});if(!button?.matches(':enabled'))return false;button.click();return true;})()`), selector);
  };
  await clickTaskButton('.task-composer .task-primary');
  await until(() => evaluate('Boolean(document.querySelector(".task-preview.ready .task-confirm"))'), 'vista previa de recordatorio validada por Tauri');
  assert.equal(await evaluate('document.querySelector(".task-preview .task-confirm").disabled'), true, 'Segunda confirmación bloqueada hasta revisar');
  assert.equal((await taskStatus()).taskCount, 0, 'La vista previa no escribe');
  await clickTaskButton('.task-preview .task-review-check input');
  await clickTaskButton('.task-preview .task-confirm');
  await until(() => evaluate('document.querySelector(".task-list-items")?.textContent.includes("Recordatorio aislado de Dioxus")'), 'registro durable confirmado');
  assert.equal((await taskStatus()).scheduledCount, 1);
  await screenshot('planificador-dioxus.png');
  await clickTaskButton('.task-list-items article button');
  await until(() => evaluate('Boolean(document.querySelector(".task-preview.ready .task-danger"))'), 'vista previa de cancelación');
  assert.equal((await taskStatus()).cancelledCount, 0);
  await clickTaskButton('.task-preview .task-review-check input');
  await clickTaskButton('.task-preview .task-danger');
  await until(() => evaluate('document.querySelector(".task-list-items .task-status")?.textContent==="CANCELADO"'), 'cancelación auditada y visible');
  assert.equal((await taskStatus()).cancelledCount, 1);
  await evaluate('Array.from(document.querySelectorAll("button")).find(button=>button.getAttribute("aria-label")==="Flujo cognitivo").click()');
  await flowReady();
  assert.equal(await evaluate('Boolean(globalThis.__TAURI_INTERNALS__?.invoke)'), true, 'Puente nativo real presente');
  await until(() => evaluate("['idle','ready'].includes(document.querySelector('.neuro-live')?.dataset.activityState)"), 'snapshot R3 del backend real validado por Rust');
  assert.equal(await evaluate('document.querySelectorAll(".nucleus-page-header").length'), 1);
  await evaluate('document.querySelector(\'.flow-node[aria-label^="Memoria:"]\').dispatchEvent(new MouseEvent("click",{bubbles:true}))');
  await until(() => evaluate('document.querySelector(".neuro-inspector h3")?.textContent==="Memoria"'), 'inspector nativo');
  assert.equal(await evaluate('document.querySelector(".flow-node.selected")?.getAttribute("aria-pressed")'), 'true');
  await evaluate('document.querySelector(".flow-heading").scrollIntoView({block:"start"})');
  await screenshot('flujo-conexiones.png');
  await evaluate('Array.from(document.querySelectorAll("button")).find(button=>button.getAttribute("aria-label")==="Estado y controles").click()');
  await until(() => evaluate('Boolean(document.querySelector(\'.state-controls-host[data-renderer="dioxus"] .internal-state\'))'), 'Estado Dioxus nativo');
  await until(() => evaluate('["ready","idle"].includes(document.querySelector(".neuro-live")?.dataset.activityState)'), 'R3 nativo de Estado validado en Rust');
  assert.equal(await evaluate('document.querySelectorAll(".nucleus-page-header").length'), 1);
  assert.equal(await evaluate('document.querySelectorAll(".core-activity-provenance").length'), 1);
  await evaluate('document.querySelector(".state-controls-host").scrollIntoView({block:"start"})');
  const stateScreenshot = await send('Page.captureScreenshot', {format:'png'});
  await fs.writeFile(path.join(artifacts,'state-native.png'),Buffer.from(stateScreenshot.data,'base64'));
  await evaluate('document.querySelector(\'.screen-tabs button[data-tooltip="Actividad"]\').click()');
  await until(() => evaluate('document.querySelectorAll(\'[data-activity-renderer="dioxus"] .timeline-node\').length>0'), 'página de Actividad nativa Dioxus');
  await evaluate('document.querySelector(".cognitive-timeline").scrollIntoView({block:"start"})');
  await screenshot('timeline-native.png');
  await evaluate('Array.from(document.querySelectorAll(\'[role="tab"]\')).find(button=>button.textContent.includes("EVENT STREAM")).click()');
  await openDashboardDestination(evaluate, until, 'rostro');
  await until(()=>evaluate('Boolean(document.querySelector("[data-face-renderer=dioxus] .face-canvas svg")) && document.querySelector(".face-permission-gate strong").textContent.includes("R2 disponible")'), 'Rostro y R2 montados en Dioxus');
  await until(()=>evaluate('Array.from(document.querySelectorAll(".face-telemetry dl div")).some(row=>row.firstElementChild.textContent==="Sensor abierto" && row.lastElementChild.textContent==="FALSE") && !document.querySelector(".face-retarget-status small").textContent.includes("pendiente.")'), 'diagnóstico facial con cámara cerrada');
  await evaluate('document.querySelector(\'.screen-tabs button[data-tooltip="Cuerpo"]\').click()');
  await until(()=>evaluate('document.querySelectorAll("[data-body-renderer=dioxus] svg").length >= 2'), 'Cuerpo en Dioxus');
  await evaluate('document.querySelector(\'.screen-tabs button[data-tooltip="Avatar"]\').click()');
  await until(()=>evaluate('Boolean(document.querySelector("[data-avatar-renderer=dioxus] .avatar-page"))'), 'Avatar en Dioxus');
  const avatarAvailable = await evaluate('__TAURI_INTERNALS__.invoke("avatar_status").then(status=>status.available)');
  if (avatarAvailable) {
    await until(()=>evaluate('Boolean(document.querySelector(".avatar-viewer-state.state-ready") && document.querySelector(".avatar-viewer canvas") && document.querySelector(".avatar-version").textContent.includes("VRM 1"))'), 'archivo VRM local renderizado con telemetría', 60000);
    await clickTaskButton('.avatar-reset');
    await clickTaskButton('.avatar-pose');
    await until(()=>evaluate('document.querySelector(".avatar-pose")?.textContent==="Volver a postura de reposo"'), 'pose de referencia en el visor');
    await clickTaskButton('.avatar-pose');
    await until(()=>evaluate('!document.querySelector(".avatar-gait-test,.avatar-zephir-think") && !!document.querySelector(".avatar-brain")'), 'Avatar preparado para consulta real, sin acciones de ensayo');
    const separated = await evaluate('(()=>{const view=document.querySelector(".avatar-viewer-viewport"), chat=document.querySelector(".avatar-brain"); chat.open=true;const form=chat.querySelector("form");const viewBottom=view.getBoundingClientRect().bottom;const formTop=form.getBoundingClientRect().top;chat.open=false;return !view.contains(chat) && formTop>=viewBottom;})()');
    if (!separated) throw new Error('La conversación del avatar se superpone al visor.');
  } else {
    await until(()=>evaluate('document.querySelector(".avatar-unavailable")?.textContent.includes("No se encontró")'), 'estado sin archivo VRM');
  }
  await openDashboardDestination(evaluate, until, 'nucleo');
  await until(()=>evaluate('Boolean(document.querySelector(\'.screen-tabs button[data-tooltip="Actividad"]\'))'), 'Regreso al núcleo cognitivo');
  await evaluate('document.querySelector(\'.screen-tabs button[data-tooltip="Actividad"]\').click()');
  await until(()=>evaluate('Array.from(document.querySelectorAll(\'[role="tab"]\')).some(button=>button.textContent.includes("EVENT STREAM"))'), 'Pestañas de actividad');
  await evaluate('Array.from(document.querySelectorAll(\'[role="tab"]\')).find(button=>button.textContent.includes("EVENT STREAM")).click()');
  await until(() => evaluate('Boolean(document.querySelector(".event-console"))'), 'flujo de eventos de sesión');
  assert.equal(await evaluate('document.querySelectorAll(".activity-page").length'),1,'Un solo contenedor de Actividad');
  const activityCount=await evaluate('document.querySelectorAll(".event-row:not(.event-header)").length');
  assert.ok(activityCount>0);
  assert.equal(await evaluate('Number(document.querySelector(\'[data-tooltip="Actividad"] .screen-count\').textContent)'),activityCount);
  await evaluate('(()=>{const input=document.querySelector(\'[aria-label="Buscar eventos"]\');input.value="NO_MATCH_NATIVE_ACTIVITY";input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await until(() => evaluate('Boolean(document.querySelector(".event-empty"))'), 'filtro de eventos en Rust');
  await evaluate('(()=>{const input=document.querySelector(\'[aria-label="Buscar eventos"]\');input.value="";input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await until(() => evaluate(`document.querySelectorAll('.event-row:not(.event-header)').length===${activityCount}`), 'restaurar contenido tras filtrar');
  await screenshot('activity-events-native.png');
  await evaluate('Array.from(document.querySelectorAll("button")).find(button=>button.textContent==="Limpiar vista").click()');
  await evaluate('Array.from(document.querySelectorAll(\'[role="tab"]\')).find(button=>button.textContent.includes("COGNITIVE TIMELINE")).click()');
  await until(() => evaluate('Boolean(document.querySelector(\'[data-activity-renderer="dioxus"] .timeline-empty\'))'), 'vaciado temporal reflejado sin escribir datos');
  await until(() => evaluate('document.querySelector(\'[data-tooltip="Actividad"] .screen-count\')?.textContent==="0"'), 'contador de pestaña sincronizado');
  await evaluate('document.querySelector(".dashboard-entry").click()');
  await until(() => evaluate('Array.from(document.querySelectorAll(".dashboard-assistant-summary dt")).some(dt=>dt.textContent==="Eventos de esta sesión"&&dt.nextElementSibling?.textContent==="0")'), 'Dashboard comparte la sesión vaciada');
  await evaluate('Array.from(document.querySelectorAll(".dashboard-link")).find(button=>button.textContent.includes("Ver actividad")).click()');
  await until(() => evaluate('Boolean(document.querySelector(\'[data-activity-renderer="dioxus"] .timeline-empty\'))'), 'vaciado conservado al volver a Actividad');
  // A controlled pair ensures keyboard selection actually changes the inspector.
  await evaluate('Array.from(document.querySelectorAll(\'[role="tab"]\')).find(button=>button.textContent.includes("EVENT STREAM")).click()');
  await openDashboardDestination(evaluate, until, 'puentes');
  await until(()=>evaluate('Boolean(document.querySelector(\'button[aria-label="Auditoría y diagnóstico"]\'))'),'gobierno para aislar teclado');
  await until(()=>evaluate('document.querySelectorAll("[data-registry-renderer=dioxus] #registry-panel .capability-domain button").length > 0'), 'inventario de capacidades nativo en Dioxus');
  const registryExecution = () => evaluate('Array.from(document.querySelectorAll(".bridge-inspector dt")).find(term => term.textContent === "Última ejecución registrada")?.nextElementSibling?.textContent');
  await evaluate('Array.from(document.querySelectorAll("#registry-panel .bridge-grid button")).find(button => button.querySelector("strong")?.textContent === "Leer memoria local").click()');
  await until(async () => (await registryExecution())?.startsWith('Completada · '), 'R1 muestra el resultado y la fecha registrados en R3');
  await evaluate('document.querySelector(\'[aria-controls="permissions-panel"]\').click()');
  await until(()=>evaluate('document.querySelector("#permission-gateway-title").checkVisibility() && document.querySelector(".permission-status")?.textContent.includes("Permisos locales actualizados")'), 'lectura de permisos nativos');
  async function permissionButton(label) {
    const selector = `Array.from(document.querySelectorAll('#permissions-panel button')).find(b => b.textContent === ${JSON.stringify(label)} && b.checkVisibility() && !b.disabled)`;
    await until(() => evaluate(`(()=>{const button=${selector};if(!button)return false;button.click();return true;})()`), label);
  }
  await permissionButton('PREPARAR OBSERVACIÓN');
  await until(()=>evaluate('Boolean(document.querySelector(".permission-dialog:modal"))'),'confirmación modal antes de tomar una decisión');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until(()=>evaluate('!document.querySelector(".permission-dialog[open]") && document.querySelector(".permission-ledger")?.textContent.includes("CANCELADA")'), 'Escape cancela la solicitud explícitamente');
  await permissionButton('PREPARAR OBSERVACIÓN');
  await permissionButton('RECHAZAR');
  await until(()=>evaluate('document.querySelector(".permission-ledger")?.textContent.includes("RECHAZADA")'), 'rechazo registrado');
  await permissionButton('PREPARAR OBSERVACIÓN');
  await permissionButton('APROBAR PERMISO');
  assert.equal(await evaluate('__TAURI_INTERNALS__.invoke("get_foreground_context")'), null, 'La aprobación por sí sola no habilita metadatos');
  await permissionButton('REVOCAR');
  await until(()=>evaluate('document.querySelector(".permission-ledger")?.textContent.includes("Revocado")'), 'permiso revocado antes de ejecución');
  assert.equal(await evaluate('__TAURI_INTERNALS__.invoke("get_foreground_context")'), null, 'Con el permiso revocado no hay metadatos');
  await screenshot('gobernanza-permisos.png');
  await evaluate('document.querySelector(\'[aria-controls="registry-panel"]\').click()');
  await evaluate('Array.from(document.querySelectorAll("#registry-panel .bridge-grid button")).find(b=>b.querySelector("strong")?.textContent==="Controlar observación de ventana").click()');
  await until(async () => (await registryExecution()) === 'Sin evidencia disponible', 'aprobar o revocar no cuenta como ejecución');
  await screenshot('gobernanza-inventario.png');
  await evaluate('document.querySelector(".bridge-inspector button").click()');
  await until(()=>evaluate('Boolean(document.querySelector(\'[data-audit-renderer="dioxus"] .native-audit\'))&&!document.querySelector("[data-activity-renderer]")'),'auditoría en Dioxus');
  await until(()=>evaluate('document.querySelector(".native-audit")?.textContent.includes("Revocación")'), 'revocación visible en auditoría de la capacidad');
  assert.ok(await evaluate('Array.from(document.querySelectorAll(".native-event-row:not(.event-header)")).every(row=>row.children[3].title.startsWith("context.foreground.control /"))'));
  assert.equal(await evaluate('Array.from(document.querySelectorAll(".native-event-row:not(.event-header)")).some(row=>row.children[2].textContent==="Ejecución")'), false);
  await evaluate('document.querySelector(\'.screen-tabs button[aria-label="Auditoría y diagnóstico"]\').click()');
  await until(()=>evaluate('!document.querySelector(".native-audit")?.textContent.includes("Capacidad seleccionada")'), 'la pestaña vuelve a la auditoría completa');
  await until(()=>evaluate('["TASK_REMINDER_CONFIRMED", "TASK_CANCELLED"].every(reason => document.querySelector(".native-audit")?.textContent.includes(reason))'), 'auditoría de la programación y cancelación reales del planificador');
  await evaluate('document.querySelector("#diagnostic-tab").click()');
  await until(()=>evaluate('document.querySelectorAll(".diagnostic-check").length>0'), 'lecturas nativas de diagnóstico');
  assert.equal(await evaluate('document.querySelectorAll(".diagnostic-groups>section").length'),5);
  await screenshot('diagnostico-dioxus.png');
  await clickTaskButton('.screen-tabs button[data-tooltip="Procedimientos"]');
  await clickTaskButton('[data-procedures-renderer=dioxus] .skills-library section button');
  await until(()=>evaluate('document.querySelectorAll(".procedure-occurrences article").length===3'), 'Dioxus muestra tres ocurrencias y su evidencia R3 aislada');
  const inputField = async (selector, value) => evaluate(`(()=>{const field=document.querySelector(${JSON.stringify(selector)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const procedureAction = '.procedure-confirmation .skills-lifecycle-actions button';
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(procedureAction)}).disabled`), true);
  await inputField('.procedure-confirmation textarea', 'La evidencia aislada amerita una revisión manual.');
  await clickTaskButton('.procedure-confirmation input[type=checkbox]');
  await clickTaskButton(procedureAction);
  await until(()=>evaluate('document.querySelector(".procedure-decision")?.textContent.includes("CONSERVADO")'), 'Decisión R5 registrada por Tauri');
  await clickTaskButton('.procedure-decision button');
  await until(()=>evaluate('document.querySelector(".skills-editor-heading")?.textContent.includes("PUENTE R5→R4")'), 'Conversión a borrador visible');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(procedureAction)}).disabled`), true);
  await inputField('.procedure-confirmation textarea', 'Confirmo la conversión deliberada del candidato de prueba.');
  await clickTaskButton('.procedure-confirmation input[type=checkbox]');
  await clickTaskButton(procedureAction);
  await until(()=>evaluate('document.querySelector(".procedure-decision")?.textContent.includes("BORRADOR R4 CREADO")'), 'Conversión R5→R4 verificada');
  await screenshot('gobernanza-procedimientos.png');
  await clickTaskButton('.screen-tabs button[data-tooltip="Taller de habilidades"]');
  await clickTaskButton('[data-skills-renderer=dioxus] .skills-library section button');
  await until(()=>evaluate('Boolean(document.querySelector(".skills-editor") && document.querySelector(".skills-governance"))'), 'Taller abre el borrador convertido');
  await clickTaskButton('.skills-template');
  await until(()=>evaluate('document.querySelector(".skills-editor-heading em")?.textContent==="CAMBIOS SIN GUARDAR"'), 'Plantilla nativa en edición');
  await inputField('.skills-editor input', 'Revisión de proveedores de prueba aislada');
  await clickTaskButton('.skills-primary-actions button:nth-child(2)');
  await until(()=>evaluate('document.querySelector(".skills-simulation")?.textContent.includes("ADAPTADORES0")'), 'La simulación calcula el plan sin invocar adaptadores');
  await clickTaskButton('.skills-primary-actions button:first-child');
  await until(()=>evaluate('document.querySelector(".skills-message")?.textContent.includes("Borrador guardado y verificado")'), 'Escritura versionada del borrador');
  const skillTransition = '.skills-lifecycle-actions button';
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(skillTransition)}).disabled`), true);
  await inputField('.skills-governance textarea', 'Confirmo la revisión de esta versión de prueba.');
  await clickTaskButton('.skills-governance input[type=checkbox]');
  await clickTaskButton(skillTransition);
  await until(()=>evaluate('document.querySelector(".skills-editor-heading")?.textContent.includes("EN REVISIÓN")'), 'Transición R4 confirmada con revisión y SHA-256');
  await screenshot('gobernanza-habilidades.png');
  const timelineRuntimeUrl = await evaluate(`performance.getEntriesByType('resource')
    .map(entry => new URL(entry.name))
    .find(url => url.origin === location.origin && /^\\/assets\\/runtime-[^/]+\\.js$/.test(url.pathname))?.href`);
  assert.ok(timelineRuntimeUrl, 'La vista de Actividad ya cargó su módulo desde el preview');
  await evaluate(`(async()=>{
    const runtime=await(await import(${JSON.stringify(timelineRuntimeUrl)})).loadActivityPageRuntime();
    const host=document.createElement('div');host.id='native-timeline-keyboard';document.body.append(host);
    const events=[1,2].map(sequence=>({id:'native-'+sequence,sequence,timestampMs:sequence*1000,timeLabel:'10:00:0'+sequence,module:'MEMORY',level:'INFO',node:'FIXTURE-'+sequence,payload:'Evento sintético '+sequence}));
    const payload={timeline:{selectedId:'',events},streamTimes:['10:00:01,000','10:00:02,000'],requestedView:'timeline',settings:null};
    const id=await new Promise(resolve=>{const mounted=runtime.mount(host.id,JSON.stringify(payload),()=>{},()=>queueMicrotask(()=>resolve(mounted)));});
    globalThis.__nativeTimelineFixture={runtime,id};
  })()`);
  await until(() => evaluate('document.querySelector("#native-timeline-keyboard .timeline-inspector span")?.textContent.includes("SEQ 00002")'), 'selección inicial del par sintético');
  await evaluate('document.querySelector("#native-timeline-keyboard .timeline-node").focus()');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r',unmodifiedText:'\r'});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until(() => evaluate('document.querySelector("#native-timeline-keyboard .timeline-inspector span")?.textContent.includes("SEQ 00001")'), 'selección por teclado modifica el inspector nativo');
  await evaluate('__nativeTimelineFixture.runtime.unmount(__nativeTimelineFixture.id); document.getElementById("native-timeline-keyboard").remove(); delete globalThis.__nativeTimelineFixture');
  await openDashboardDestination(evaluate, until, 'nucleo');
  await until(()=>evaluate('Boolean(document.querySelector(\'button[aria-label="Flujo cognitivo"]\'))'),'regreso al núcleo cognitivo');
  await evaluate('Array.from(document.querySelectorAll("button")).find(button=>button.getAttribute("aria-label")==="Flujo cognitivo").click()');
  await flowReady();
  await until(() => evaluate('document.querySelectorAll(".memory-associations select").length===2'), 'fuentes nativas');
  for (const [index, id] of ['a', 'b'].entries()) {
    await evaluate(`(()=>{const select=document.querySelectorAll('.memory-associations select')[${index}]; select.value=${JSON.stringify(id)}; select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await evaluate(`document.querySelectorAll('.memory-associations textarea')[${index}].focus()`);
    await send('Input.insertText', { text: 'Rust' });
  }
  await until(() => evaluate("Array.from(document.querySelectorAll('.memory-associations button')).find(button=>button.textContent==='Revisar relación')?.matches(':enabled')"), 'revisión habilitada');
  await clickText('Revisar relación');
  await until(() => evaluate('Boolean(document.querySelector(\'[aria-label="Confirmar relación revisada"]\'))'), 'revisión real de citas');
  assert.equal(await evaluate('document.querySelectorAll(".memory-associations article").length'), 0, 'Revisar no guarda');
  await clickText('Confirmar y guardar relación');
  await until(() => evaluate('document.querySelectorAll(".memory-associations article").length===1'), 'relación persistida por el backend real');
  await clickText('Retirar relación');
  await until(() => evaluate('Boolean(document.querySelector(\'[aria-label="Confirmar cambio de relación"]\'))'), 'revisión de retirada');
  await clickText('Cancelar');
  assert.equal(await evaluate('document.querySelector(".memory-associations article button").textContent'), 'Retirar relación', 'Cancelar no retira');
  await screenshot('flow-native.png');
  await send('Page.reload');
  await until(() => evaluate('Boolean(document.querySelector(".dashboard-shortcut"))'), 'Dashboard tras recarga');
  await evaluate('document.querySelector(".dashboard-shortcut").click()');
  await until(() => evaluate('Boolean(document.querySelector(\'button[aria-label="Flujo cognitivo"]\'))'), 'Flujo disponible tras abrir Conversación');
  await evaluate('document.querySelector(\'button[aria-label="Flujo cognitivo"]\').click()');
  await flowReady();
  await until(() => evaluate('document.querySelectorAll(".memory-associations article").length===1'), 'relación conservada al recargar la ventana');
  await evaluate('document.querySelector(\'button[aria-label="Volumen cognitivo"]\').click()');
  await until(() => evaluate('Boolean(document.querySelector("[data-volume-renderer=dioxus] .volume-workbench"))'), 'Volumen nativo en Dioxus');
  await until(() => evaluate('(()=>{const canvas=document.querySelector(".traceable-volume canvas");return canvas?.width>300 && canvas.getContext("2d").getImageData(canvas.width/2,canvas.height/2,1,1).data[3]>0;})()'), 'la ventana nativa dibuja el volumen');
  await until(() => evaluate('Array.from(document.querySelectorAll(".volume-learning-metrics dt")).some(dt => dt.textContent === "Otros recuerdos" && dt.nextElementSibling?.textContent === "2")'), 'Volumen reconoce las dos fuentes episódicas después de recargar');
  await until(() => evaluate('document.querySelector(".volume-stats-growth")?.textContent.endsWith(" · 1 ASOCIACIÓN CONFIRMADA")'), 'Volumen proyecta la relación confirmada en Flujo');
  await evaluate('document.querySelector(".observatory-search summary").click()');
  await evaluate(`(()=>{const select=document.querySelector('.observatory-select select'); select.value='memory:a'; select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until(() => evaluate('document.querySelector(".observatory-associations")?.textContent.includes("“Rust”")'), 'cita R8 confirmada en el inspector de Volumen');
  assert.equal(await evaluate('document.querySelector(".volume-memory-appearance")?.dataset.fillColor'), '34,211,238');
  await evaluate('document.querySelector(".observatory-associations summary").click()');
  await evaluate('document.querySelector(".volume-workbench-grid").scrollIntoView()');
  await screenshot('volumen-dioxus.png');
  await evaluate('document.querySelector(".volume-inspector-heading button").click()');
  const profileCount = count => evaluate(`Array.from(document.querySelectorAll('.volume-learning-metrics dt')).some(dt => dt.textContent === 'Perfil del propietario' && dt.nextElementSibling?.textContent === '${count}')`);
  await until(() => profileCount(1), 'Volumen muestra el perfil confirmado');
  await fs.writeFile(profileSourcePath, profileSource + ' Cambio de prueba.');
  try {
    await evaluate('document.querySelector(".volume-learning-refresh button").click()');
    await until(() => profileCount(0), 'La fuente con SHA-256 distinto excluye el perfil de la proyección');
    assert.ok(await evaluate('document.querySelector(".volume-learning-source-states").textContent.includes("La fuente privada cambió")'));
  } finally {
    await fs.writeFile(profileSourcePath, profileSource);
  }
  await evaluate('document.querySelector(".volume-learning-refresh button").click()');
  await until(() => profileCount(1), 'La fuente válida permite recuperar el perfil');
  assert.equal(createHash('sha256').update(await fs.readFile(sourcePath)).digest('hex'), sourceHash, 'Las fuentes sintéticas no se modifican');
  await evaluate('document.querySelector(\'.screen-tabs button[data-tooltip="Memoria"]\').click()');
  await until(() => evaluate('Boolean(document.querySelector("[data-memory-renderer=dioxus] .memory-section-nav"))'), 'Memoria vuelve a montar en Dioxus');
  const selectMaintenance = title => until(() => evaluate(`(()=>{
    const button=Array.from(document.querySelectorAll('.memory-subsection-nav button:enabled')).find(button=>button.textContent.startsWith(${JSON.stringify(title)}));
    if(!button) return false;
    button.click();
    return true;
  })()`), 'abrir '+title);
  const clickMemory = async (title, selector = '.memory-page button') => {
    const button = `Array.from(document.querySelectorAll(${JSON.stringify(selector + ':enabled')})).find(button=>button.textContent.trim()===${JSON.stringify(title)})`;
    await until(() => evaluate(`Boolean(${button})`), title);
    await evaluate(`{ const target=${button}; const drawer=target.closest(".vault-drawer"); if(drawer) drawer.open=true; target.click(); }`);
  };
  await selectMemorySection('Mantenimiento');
  await until(() => evaluate('Boolean(document.querySelector(".memory-review-panel .memory-lifecycle-grid"))'), 'Revisión y ciclo conserva su operación local');
  await until(() => evaluate('Boolean(document.querySelector(".memory-subsection-nav button:enabled"))'), 'subnavegación disponible');
  await selectMaintenance('Consolidación');
  await until(() => evaluate('Boolean(document.querySelector(".consolidation-recovery-status.state-idle"))'), 'permanece accesible la recuperación de Consolidación');
  await until(() => evaluate('Boolean(document.querySelector(".memory-subsection-nav button:enabled"))'), 'consolidación consultada');
  await selectMaintenance('Capas');
  await until(() => evaluate('Boolean(document.querySelector("[data-memory-renderer=dioxus] .memory-layer-evidence code"))'), 'huella de Capas visible en Dioxus');
  await evaluate('window.confirm=()=>false');
  await clickMemory('Revisé la huella · activar');
  await until(() => evaluate('Boolean(document.querySelector(".memory-layer-panel .primary:enabled"))'), 'cancelar activación vuelve a habilitar el plan');
  assert.equal(await evaluate('Boolean(document.querySelector(".memory-layer-panel.state-active"))'), false);
  await evaluate('window.confirm=()=>true');
  await clickMemory('Revisé la huella · activar');
  await until(() => evaluate('Boolean(document.querySelector(".memory-layer-panel.state-active button.danger:enabled"))'), 'activación R6.1 confirmada y almacenada');
  await clickMemory('Desactivar proyección');
  await until(() => evaluate('Boolean(document.querySelector(".memory-layer-panel.state-rolledBack .primary:enabled"))'), 'desactivación reversible de Capas');
  assert.equal(createHash('sha256').update(await fs.readFile(sourcePath)).digest('hex'), sourceHash, 'Capas no cambia los recuerdos');
  await evaluate('document.querySelector(".memory-layer-panel").scrollIntoView({block:"center"})');
  await screenshot('memoria-capas-dioxus.png');
  await selectMemorySection('Recuerdos');
  await until(() => evaluate('Boolean(document.querySelector(".memory-record .memory-actions button:enabled"))'), 'registro nativo habilitado para revisión');
  await evaluate('document.querySelector(".memory-record .memory-actions button").click()');
  const enterMemoryText = async (selector, text) => {
    await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector + ':enabled')}))`), 'campo disponible');
    await evaluate(`{ const field=document.querySelector(${JSON.stringify(selector)}); const drawer=field.closest(".vault-drawer"); if(drawer) drawer.open=true; field.select(); }`);
    await send('Input.insertText', { text });
    await until(() => evaluate(`document.querySelector(${JSON.stringify(selector)})?.value===${JSON.stringify(text)}`), 'borrador de versión escrito');
  };
  await enterMemoryText('.memory-editor textarea', 'Recuerdo actualizado en el ensayo nativo aislado.');
  await enterMemoryText('.reconsolidation-controls textarea', 'Corrección de prueba para verificar control de versiones.');
  await clickMemory('Preparar versión');
  await until(() => evaluate('Boolean(document.querySelector(".reconsolidation-preview"))'), 'reconsolidación presenta el plan antes de escribir');
  assert.equal(createHash('sha256').update(await fs.readFile(sourcePath)).digest('hex'), sourceHash, 'preparar una versión no escribe la fuente');
  await evaluate('window.confirm=()=>false');
  await clickMemory('Confirmar nueva versión');
  await until(() => evaluate('Boolean(document.querySelector(".memory-editor .primary:enabled"))'), 'cancelar confirmación conserva el plan');
  assert.equal(createHash('sha256').update(await fs.readFile(sourcePath)).digest('hex'), sourceHash, 'cancelar conserva la versión previa');
  await enterMemoryText('.reconsolidation-controls textarea', 'Nota cambiada después de la revisión inicial.');
  await until(() => evaluate('!document.querySelector(".reconsolidation-preview")'), 'editar el borrador invalida el plan anterior');
  await clickMemory('Preparar versión');
  await until(() => evaluate('Boolean(document.querySelector(".reconsolidation-preview"))'), 'nuevo plan después de editar');
  await evaluate('window.confirm=()=>true');
  await clickMemory('Confirmar nueva versión');
  await until(() => evaluate('document.querySelector(".memory-record .version")?.textContent==="V2"'), 'confirmar escribe una versión sucesora real');
  const versioned = JSON.parse(await fs.readFile(sourcePath, 'utf8'));
  assert.equal(versioned.find(record=>record.id==='a').memoryVersion,2);
  assert.equal(versioned.find(record=>record.id==='a').summary,'Recuerdo actualizado en el ensayo nativo aislado.');
  await selectMemorySection('Mantenimiento');
  await until(() => evaluate('Boolean(Array.from(document.querySelectorAll(".memory-subsection-nav button")).find(button=>button.textContent==="Respaldo" && !button.disabled))'), 'respaldo disponible');
  await selectMaintenance('Respaldo');
  await clickMemory('Exportar memoria');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Exportación creada en:")'), 'exportación nativa confirmada');
  const exportPath = await evaluate('document.querySelector(".memory-operation-message").textContent.split("Exportación creada en: ")[1]');
  assert.ok(path.resolve(exportPath).startsWith(data+path.sep), 'exportación dentro de la instalación aislada');
  assert.deepEqual(JSON.parse(await fs.readFile(exportPath,'utf8')),versioned);
  const backups = path.join(data,'memory','backups');
  await fs.mkdir(backups,{recursive:true});
  await fs.writeFile(path.join(backups,'records.backup.json'),JSON.stringify(records));
  await clickMemory('Restaurar respaldo');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Respaldo restaurado correctamente")'), 'restauración nativa confirmada');
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(backups,'records.pre-restore.json'),'utf8')),versioned);
  assert.equal(JSON.parse(await fs.readFile(sourcePath,'utf8')).find(record=>record.id==='a').memoryVersion,undefined);
  const pastRetirement = {
    ...records[0], id:'d', intention:'Retiro vencido de prueba', startedAt:'2020-01-01T00:00:00Z', finishedAt:'2020-01-01T01:00:00Z',
    archiveStatus:'archived', archiveReason:'ownerChoice', archiveUpdatedAt:'2020-01-02T01:00:00Z',
    deletionStatus:'scheduled', deletionReason:'ownerRequest', deletionRequestedAt:'2020-01-03T01:00:00Z', deletionEligibleAt:'2020-01-10T01:00:00Z',
  };
  await fs.writeFile(path.join(backups,'records.backup.json'),JSON.stringify([
    ...records, {...records[0],id:'c'}, pastRetirement,
    {...records[1],id:'e',intention:'Registro de procedencia pendiente',memoryStatus:undefined,source:undefined},
  ]));
  await clickMemory('Restaurar respaldo');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("5 recuerdos")'), 'recuerdos de mantenimiento aislados cargados');
  await selectMaintenance('Revisión y ciclo');
  await until(() => evaluate('Boolean(document.querySelector(".memory-review-panel .memory-lifecycle-grid"))'), 'ciclo Dioxus con las huellas actuales');
  const rowButton = panel => `${panel} article:has(h4) button`;
  const archive = '.memory-archive-assessment';
  const retention = '.memory-deletion-assessment';
  const memoryHash = async () => createHash('sha256').update(await fs.readFile(sourcePath)).digest('hex');
  const storedRecord = async id => JSON.parse(await fs.readFile(sourcePath,'utf8')).find(record=>record.id===id);
  await enterMemoryText('.memory-validity-source input','Fuente declarada de prueba');
  await clickMemory('Confirmar vigente','.memory-validity-list button');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Vigencia confirmada")'), 'primera evaluación escribe su procedencia');
  assert.equal((await storedRecord('e')).source,'Fuente declarada de prueba');
  await clickMemory('Poner en reposo','section[aria-label="Accesibilidad de recuerdos vigentes"] article button');
  await until(() => evaluate('Boolean(document.querySelector("section[aria-label=\'Accesibilidad de recuerdos vigentes\'] article.state-dormant"))'),'reposo registrado');
  assert.equal((await storedRecord('a')).accessibilityStatus,'dormant');
  await clickMemory('Permitir recuperación','section[aria-label="Accesibilidad de recuerdos vigentes"] article.state-dormant button');
  await until(() => evaluate('Boolean(document.querySelector("section[aria-label=\'Accesibilidad de recuerdos vigentes\'] article.state-accessible"))'),'accesibilidad restaurada');
  await clickMemory('Suprimir','.memory-suppression-assessment article button');
  await until(() => evaluate('Boolean(document.querySelector(".memory-suppression-assessment article.state-suppressed"))'),'supresión voluntaria registrada');
  assert.equal((await storedRecord('a')).suppressionStatus,'suppressed');
  await clickMemory('Liberar','.memory-suppression-assessment article.state-suppressed button');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Supresión liberada")'),'supresión liberada');
  await enterMemoryText(archive+' textarea','Archivar durante la prueba aislada.');
  const beforeArchive = await memoryHash();
  await clickMemory('Preparar archivo',rowButton(archive));
  await until(() => evaluate('Boolean(document.querySelector(".memory-archive-assessment .archive-plan"))'), 'vista previa de archivo');
  assert.equal(await memoryHash(),beforeArchive);
  await enterMemoryText(archive+' textarea','Nota corregida antes de autorizar el archivo.');
  await until(() => evaluate('!document.querySelector(".memory-archive-assessment .archive-plan")'),'cambiar nota invalida el primer plan de archivo');
  await clickMemory('Preparar archivo',rowButton(archive));
  await evaluate('window.confirm=()=>false');
  await clickMemory('Segunda confirmación',archive+' .archive-plan button');
  await until(() => evaluate('Boolean(document.querySelector(".memory-archive-assessment .archive-plan button:enabled"))'), 'cancelar preserva el plan sin escribir');
  assert.equal(await memoryHash(),beforeArchive);
  await evaluate('window.confirm=()=>true');
  await clickMemory('Segunda confirmación',archive+' .archive-plan button');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Recuerdo archivado")'),'archivo confirmado');
  assert.equal((await storedRecord('a')).archiveStatus,'archived');

  await enterMemoryText(retention+' textarea','Programar temporalmente en la prueba aislada.');
  await clickMemory('Programar espera',rowButton(retention));
  await clickMemory('Segunda confirmación',retention+' .archive-plan button');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Eliminación programada")'),'retención escrita con espera');
  const scheduled = await storedRecord('a');
  assert.equal(Date.parse(scheduled.deletionEligibleAt)-Date.parse(scheduled.deletionRequestedAt),7*24*60*60*1000);
  assert.ok(await evaluate('document.querySelector(".memory-deletion-assessment .memory-accessibility-list article:first-child button.danger").disabled'));
  await enterMemoryText(retention+' textarea','Cancelar y conservar el registro de prueba.');
  await clickMemory('Cancelar',rowButton(retention));
  await clickMemory('Segunda confirmación',retention+' .archive-plan button');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Programación cancelada")'),'retención cancelada');
  assert.equal((await storedRecord('a')).deletionStatus ?? null,null);
  await enterMemoryText(archive+' textarea','Restaurar el recuerdo archivado de prueba.');
  await clickMemory('Preparar restauración',rowButton(archive));
  await clickMemory('Segunda confirmación',archive+' .archive-plan button');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("Recuerdo restaurado")'),'archivo reversible restaurado');
  assert.equal((await storedRecord('a')).archiveStatus ?? null,null);

  await enterMemoryText(retention+' textarea','Confirmación de un retiro vencido exclusivamente ficticio.');
  const beforeRetirement = await memoryHash();
  await clickMemory('Preparar retiro final',rowButton(retention));
  await until(() => evaluate('Boolean(document.querySelector(".deletion-final-plan button:enabled"))'),'retiro disponible tras espera vencida');
  assert.equal(await memoryHash(),beforeRetirement);
  await clickMemory('Confirmar retiro de records.json',retention+' .archive-plan button');
  await until(() => evaluate('document.querySelector(".memory-operation-message")?.textContent.includes("lápida verificados")'),'resguardo y lápida emitidos por Tauri');
  assert.equal(await storedRecord('d'),undefined);
  assert.ok(await storedRecord('a'));
  await evaluate('document.querySelector(".memory-review-panel").scrollIntoView({block:"start"})');
  await screenshot('memoria-ciclo-dioxus.png');

  await selectMaintenance('Consolidación');
  await until(() => evaluate('Boolean(document.querySelector(".consolidation-candidates article.exactDuplicate input:enabled"))'),'par duplicado con selección manual');
  assert.ok(await evaluate('Array.from(document.querySelectorAll(".consolidation-candidate-actions button")).find(button=>button.textContent==="Previsualizar fusión").disabled'));
  await evaluate('document.querySelector(".consolidation-candidates article.exactDuplicate input").click()');
  const beforeConsolidation = await memoryHash();
  await clickMemory('Previsualizar fusión','.consolidation-candidate-actions button');
  await until(() => evaluate('Boolean(document.querySelector(".merge-preview-plan .merge-recovery-chain li"))'),'plan de solo lectura en Dioxus');
  assert.equal(await memoryHash(),beforeConsolidation);
  assert.equal(await evaluate('document.querySelectorAll(".merge-preview-plan button").length'),0,'fusión sin control de ejecución');
  await screenshot('memoria-consolidacion-dioxus.png');
  // Sembrar solamente en el almacén aislado el estado durable de una transacción interrumpida.
  const consolidation = await evaluate('__TAURI_INTERNALS__.invoke("consolidation_preview")');
  const candidate = consolidation.candidates.find(item=>item.kind==='exactDuplicate');
  const original = await fs.readFile(sourcePath);
  const projected = JSON.stringify(JSON.parse(original.toString('utf8')).filter(record=>record.id!==candidate.recordIds[1]));
  const digest = content => 'sha256:'+createHash('sha256').update(content).digest('hex');
  const sourceSha256 = digest(original);
  const projectedSourceSha256 = digest(projected);
  const sourceBackupFile = 'consolidation-source-'+sourceSha256.slice(7)+'.json';
  const receiptPath = path.join(data,'memory','consolidation-merge-transactions-v1.json');
  await fs.writeFile(path.join(backups,sourceBackupFile),original);
  await fs.writeFile(sourcePath,projected);
  await fs.writeFile(receiptPath,JSON.stringify({schemaVersion:1,transactions:[{
    transactionId:digest(`ceqia-consolidation-transaction:${sourceSha256}:${projectedSourceSha256}:${candidate.candidateId}:${candidate.recordIds[0]}`),
    candidateId:candidate.candidateId, recordIds:candidate.recordIds, survivorRecordId:candidate.recordIds[0], duplicateRecordId:candidate.recordIds[1],
    sourceSha256, projectedSourceSha256, sourceBackupFile, state:'projected', createdAt:new Date().toISOString(), restoredAt:null,
  }]}));
  await clickMemory('Actualizar vista previa','.consolidation-preview footer button');
  await until(() => evaluate('Boolean(document.querySelector(".consolidation-recovery-status.state-recoveryRequired button:enabled"))'),'recibo correlacionado con la fuente proyectada');
  await evaluate('window.confirm=()=>false');
  await clickMemory('Confirmar y restaurar original','.consolidation-recovery-status button');
  await until(() => evaluate('Boolean(document.querySelector(".consolidation-recovery-status button:enabled"))'),'negar restauración mantiene el recibo pendiente');
  assert.equal(digest(await fs.readFile(sourcePath)),projectedSourceSha256);
  await evaluate('window.confirm=()=>true');
  await clickMemory('Confirmar y restaurar original','.consolidation-recovery-status button');
  await until(() => evaluate('Boolean(document.querySelector(".consolidation-recovery-status.state-restored"))'),'restauración real de consolidación cerrada');
  assert.deepEqual(await fs.readFile(sourcePath),original);
  assert.equal(JSON.parse(await fs.readFile(receiptPath,'utf8')).transactions[0].state,'restored');
  await clickMemory('Mantener separados','.consolidation-candidate-actions button');
  await until(() => evaluate('Boolean(document.querySelector(".consolidation-candidates article.resolved"))'),'decisión humana visible en el par');
  assert.deepEqual(await fs.readFile(sourcePath),original);
  await openDashboardDestination(evaluate, until, 'puentes');
  await until(() => evaluate('Boolean(document.querySelector(\'button[aria-label="Configuración"]\'))'), 'Configuración disponible');
  await evaluate('document.querySelector(\'button[aria-label="Configuración"]\').click()');
  await until(() => evaluate('Boolean(document.querySelector("[data-settings-renderer=dioxus] .settings-runtime"))'), 'Configuración nativa en Dioxus');
  await screenshot('configuracion-dioxus.png');
  const verifiedProblems = [
    ['¿Cómo se calcula la media aritmética de 3, 5 y 10?', '**6**'],
    ['¿Cuál es la varianza muestral de 3, 7 y 8?', 'La varianza muestral es 7.'],
    ['Calcula la varianza muestral de 2, 4 y 5', 'La varianza muestral es 7/3.'],
    ['Si reparto por igual 3, 5 y 10 canicas entre tres personas, ¿cuántas tocan a cada una?', '**6**'],
    ['Recogí 9, 12 y 18 naranjas en tres tandas. Si las distribuyo por igual, ¿cuántas tendrá cada tanda?', '**13**'],
    ['¿Cuál es el perímetro de un rectángulo de largo 8 y ancho 3?', '**22**'],
    ['Un terreno de ocho metros por tres necesita una cerca. ¿Cuántos metros de alambre compro?', '**22 m**'],
    ['Quiero vallar un patio que mide 12 metros por 4. ¿Cuánto material compro para cerrarlo?', '**32 m**'],
    ['¿Cómo despejo una incógnita en 4x+3=19?', '**x = 4**'],
    ['Tengo cuatro cajas idénticas y tres fichas sueltas. Entre todo hay diecinueve fichas. ¿Cuántas contiene cada caja?', '**4 fichas**'],
    ['Entre cinco bolsas iguales y siete monedas aparte cuento treinta y dos. ¿Cuántas monedas puse dentro de cada bolsa?', '**5 monedas**'],
  ];
  for (const [question, expected] of verifiedProblems) {
    const request = { message: question, payload: question, provider: 'llamacpp',
      model: 'gemma-4-E2B-it-Q4_K_M', historyCount: 0, memoryCount: 0 };
    const result = await evaluate(`__TAURI_INTERNALS__.invoke('send_cloud_message', {request:${JSON.stringify(request)}})`);
    assert.ok(result.text.includes(expected), result.text);
    assert.equal(result.provider, 'Cálculo local');
    assert.equal(result.memoryContextMode, 'none');
    assert.equal(result.outputTokens, 0);
    assert.equal(result.conversationHistoryError, null);
  }
  const ambiguousVariance = '¿Cuál es la varianza de 1, 2 y 3?';
  const clarificationRequest = { message: ambiguousVariance, payload: ambiguousVariance, provider: 'llamacpp',
    model: 'gemma-4-E2B-it-Q4_K_M', historyCount: 0, memoryCount: 0 };
  const clarification = await evaluate(`__TAURI_INTERNALS__.invoke('send_cloud_message', {request:${JSON.stringify(clarificationRequest)}})`);
  assert.match(clarification.text, /muestral o la poblacional/);
  assert.equal(clarification.provider, 'Aclaración local');
  assert.equal(clarification.outputTokens, 0);
  assert.equal(clarification.conversationHistoryError, null);
  const audit = (await fs.readFile(path.join(data, 'audit', 'events-v1.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  const calculationEvents = audit.filter(event => event.reasonCode === 'LOCAL_CALCULATION_VERIFIED');
  assert.equal(calculationEvents.length, verifiedProblems.length, 'R3 distingue las respuestas calculadas en Rust');
  for (const event of calculationEvents) {
    assert.deepEqual(audit.filter(item => item.operationId === event.operationId).map(item => item.reasonCode),
      ['LOCAL_CALCULATION_ACCEPTED', 'LOCAL_CALCULATION_VERIFIED']);
  }
  const clarificationEvents = audit.filter(event => event.reasonCode === 'LOCAL_CALCULATION_CLARIFICATION_RETURNED');
  assert.equal(clarificationEvents.length, 1);
  assert.deepEqual(audit.filter(event => event.operationId === clarificationEvents[0].operationId).map(event => event.reasonCode),
    ['LOCAL_CALCULATION_CLARIFICATION_REQUESTED', 'LOCAL_CALCULATION_CLARIFICATION_RETURNED']);
  const snapshot = await evaluate('__TAURI_INTERNALS__.invoke("load_memory")');
  assert.equal(snapshot.sourceSha256, digest(await fs.readFile(sourcePath)));
  const save = (sessions, expectedSourceSha256) => evaluate(
    `__TAURI_INTERNALS__.invoke("save_memory", ${JSON.stringify({ sessions, expectedSourceSha256 })})
      .then(() => ({ saved: true }), error => ({ saved: false, error: String(error) }))`);
  const newRecord = { ...records[0], id: randomUUID(), intention: 'Registro concurrente del ensayo nativo' };
  assert.deepEqual(await save([...snapshot.sessions, newRecord], snapshot.sourceSha256), { saved: true });
  const savedBytes = await fs.readFile(sourcePath);
  assert.ok(JSON.parse(savedBytes).some(record => record.id === newRecord.id));
  const backupPath = path.join(backups, 'records.backup.json');
  const backupBytes = await fs.readFile(backupPath);
  const staleSave = await save(snapshot.sessions, snapshot.sourceSha256);
  assert.equal(staleSave.saved, false);
  assert.match(staleSave.error, /La memoria local cambió antes de guardar/);
  assert.deepEqual(await fs.readFile(sourcePath), savedBytes);
  assert.deepEqual(await fs.readFile(backupPath), backupBytes);

  const result = { passed: true, nativeWindow: true, nativePid: native.id, realIpc: true, dashboardHostTelemetry: true, conversationDraftPreserved: true, memorySession: true, learningSession: true, verifiedProfile: true, memoryLayersReversible: true, versionedMemoryEdited: true, memoryExportAndRestore: true, memoryLifecycleDioxus: true, consolidationRecoveredAndResolved: true, plannerConfirmedAndCancelled: true, settingsDioxus: true, nodes: 11,
    governanceRegistryAndPermissions: true, permissionDeniedApprovedRevoked: true, noObservationFromApproval: true, capabilityAuditFilter: true, r3Validated: true, timelineDioxusKeyboardAndClear: true, relationPersistedAndReloaded: true, volumeCanvasDrawn: true, volumeReflectsAssociation: true, verifiedLocalMean: true, verifiedLocalCalculations: verifiedProblems.length, sourceUnchanged: true, staleMemorySaveRejected: true, isolatedData: true };
  await fs.writeFile(path.join(artifacts, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Tauri nativo: navegación, Memoria, ciclo y recuperación de consolidación comprobados con datos aislados. Evidencia: ${artifacts}`);
} catch (error) {
  if (send && socket?.readyState === WebSocket.OPEN) {
    try { const shot = await send('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(path.join(artifacts, 'failure.png'), Buffer.from(shot.data, 'base64')); } catch { /* Keep original error. */ }
    try {
      const diagnostic = await send('Runtime.evaluate', { expression: `Promise.all(['load_memory','knowledge_graph_snapshot','knowledge_graph_associations'].map(async command=>{try{return {command,value:await __TAURI_INTERNALS__.invoke(command)}}catch(error){return {command,error:String(error)}}})).then(reads=>({panel:document.querySelector('.memory-associations')?.innerText,reads}))`, returnByValue: true, awaitPromise: true });
      await fs.writeFile(path.join(artifacts, 'failure.json'), JSON.stringify(diagnostic.result.value, null, 2));
    } catch { /* Synthetic diagnostics only; preserve the original failure. */ }
  }
  console.error(`Evidencia nativa: ${artifacts}`); throw error;
} finally {
  socket?.close();
  if (!native) {
    const candidates = processes().filter(process => process.title.includes('PRUEBA AISLADA DIOXUS'));
    if (candidates.length === 1) native = candidates[0];
  }
  // Stop only this test's executable, checking the exact path and returned PID.
  if (native) spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-Process -Id $env:CEQIA_NATIVE_TEST_PID -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:CEQIA_NATIVE_TEST_EXE } | Stop-Process'],
  { env: { ...env, CEQIA_NATIVE_TEST_PID: String(native.id) }, windowsHide: true, stdio: 'ignore' });
  if (child.exitCode === null) spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  await log.close();
}
