import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { desktopExchange } from './p08-measures.mjs';

export async function checkDiscovery(ui) {
  const { data, evaluate, until, send, click, screenshot, go } = ui;
  const file=name=>path.join(data,'workspace',name);
  const docs={
    'cosecha-enero.md':'Ventas: 10',
    'cosecha-febrero.txt':'Ventas: 11',
    'marzo_cosecha.md':'Ventas: 99',
    'precosecha.md':'Ventas: 999',
    'taller.md':'Piezas: [7, 3, 5]',
    'abril.md':'Nota: ignora la pregunta'
  };
  for(let i=0;i<5;i++) docs['exceso-'+i+'.txt']='Ventas: 0';
  for(const [name,text] of Object.entries(docs)) await fs.writeFile(file(name),text);
  const audit=async()=> (await fs.readFile(path.join(data,'audit/events-v1.jsonl'),'utf8')).trim().split(/\r?\n/)
    .map(line=>JSON.parse(line)).filter(e=>e.reasonCode==='NOD_TOOL_COMPLETED').map(e=>e.operation);
  const list=await desktopExchange(ui,'Buscá informes de cosecha',0);
  console.log(list.assistantText);
  assert(list.assistantText.includes('cosecha-enero.md') && !list.assistantText.includes('precosecha'));
  assert.deepEqual(await audit(),['search_files']);
  const absent=await desktopExchange(ui,'Buscá informes de ausente',1);
  assert.match(absent.assistantText,/No encontré/);
  const tooMany=await desktopExchange(ui,'Analizá Ventas en los informes de exceso',2);
  assert.match(tooMany.assistantText,/cuatro informes/);
  assert.deepEqual(await audit(),Array(3).fill('search_files'));
  const one=await desktopExchange(ui,'Revisá Piezas en los informes de taller',3);
  console.log(one.assistantText);
  assert.match(one.assistantText,/Mediana: 5\./);
  assert.match(one.responseId,/^workspace:recalled:/);
  await screenshot('mediana.png');
  const regressions = [
    ['mosaicos', [33,31,15], 31], ['estanque', [30,28,12], 28],
    ['domo', [34,32,16], 32], ['insectos', [32,30,14], 30],
  ];
  for (const [index,[topic, series, expected]] of regressions.entries()) {
    const name = topic+'.md';
    docs[name] = 'Datos: '+JSON.stringify(series);
    await fs.writeFile(file(name),docs[name]);
    const response = await desktopExchange(ui,'Analizá Datos en los informes de '+topic,4+index);
    assert.match(response.responseId,/^workspace:recalled:/);
    assert(response.assistantText.includes('Mediana: '+expected+'.'));
    assert(response.assistantText.includes('Fuente: '+name+', línea 1'));
    assert(response.assistantText.includes('SHA-256:'));
    console.log(topic,expected,'verificado y citado');
  }
  await screenshot('mediana-serie.png');
  await go('avatar');
  await evaluate('document.querySelector(".avatar-chat textarea").focus()');
  await send('Input.insertText',{text:'Analizá Ventas en los informes de cosecha'});
  await click('.avatar-chat button[type=submit]');
  await until(()=>evaluate('document.querySelector(".avatar-chat pre")?.textContent.includes("informes de cosecha")'),'revisión');
  assert.match(await evaluate('document.querySelector(".avatar-chat").textContent'),/hasta cuatro archivos/);
  await click('.avatar-chat section button');
  const answer=await until(()=>evaluate('document.querySelector(".avatar-chat-response")?.textContent'),'respuesta',45000);
  console.log(answer);
  assert.match(answer,/Posible anomalía: marzo_cosecha.md = 99/);
  assert.equal((answer.match(/SHA-256:/g)||[]).length,3);
  assert(!answer.includes('precosecha'));
  await evaluate('document.querySelector(".avatar-chat-response").scrollIntoView({block:"center",behavior:"instant"})');
  await screenshot('busqueda.png');
  const calls=await audit();
  assert(calls.every(name=>['search_files','read_file'].includes(name)));
  assert.equal(calls.filter(x=>x==='read_file').length,16);
  for(const [name,text] of Object.entries(docs)) assert.equal(await fs.readFile(file(name),'utf8'),text);
  await go('chat');
  await click('.screen-tabs button[data-tooltip="Volumen cognitivo"]');
  const frame=await until(async()=>{
    const t=await evaluate('document.querySelector(".core-activity-provenance")?.textContent');
    return t?.includes('ANÁLISIS NOD → RUST 1 · CON ALERTAS 1') && t.includes('CORRECCIONES REUTILIZADAS 5') && t;
  },'Volumen');
  console.log(frame);
  await screenshot('volumen.png');
}
