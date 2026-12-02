import assert from 'node:assert/strict';
import { openDashboardDestination } from './dashboard-navigation.mjs';

// Runs inside a fresh page's synthetic IPC fixture. This never requests a device.
function installVoiceFixture() {
  const rawTracks = [];
  const captureRequests = [];
  const previousInvoke = globalThis.__TAURI_INTERNALS__.invoke;
  const exchanges = [];
  const sessions = [];
  globalThis.__dioxusVoiceFixture = { rawTracks, captureRequests, exchanges, sessions };
  globalThis.__TAURI_INTERNALS__.invoke = async (command, args) => {
    switch (command) {
      case 'start_local_runtime': return { running: true };
      case 'start_voice_session':
        sessions.push(args);
        exchanges.push(command);
        return { sessionId: 'synthetic-voice-session' };
      case 'stop_voice_session':
        exchanges.push(command);
        return null;
      case 'transcribe_voice_turn':
        exchanges.push(command);
        if (!args.input.confirmed || !args.input.audioBase64 || !args.input.mimeType.startsWith('audio/webm')) {
          throw new Error('La toma de prueba debe ser una transcripción confirmada de WebM.');
        }
        return { text: 'Toma de prueba.', noSpeech: false, model: 'Whisper sintético', durationMs: 70,
          ephemeralAudio: true, sentToConversation: false, persisted: false };
      default: return previousInvoke(command, args);
    }
  };
  navigator.mediaDevices.enumerateDevices = async () =>
    [{ kind: 'audioinput', deviceId: 'synthetic-input', label: 'Micrófono sintético' }];
  navigator.mediaDevices.getUserMedia = async constraints => {
    captureRequests.push(constraints.audio);
    const context = new AudioContext({ sampleRate: 48000 });
    await context.resume();
    const oscillator = context.createOscillator();
    const destination = context.createMediaStreamDestination();
    const gain = context.createGain();
    gain.gain.value = .15;
    oscillator.frequency.value = 210;
    oscillator.connect(gain).connect(destination);
    oscillator.start();
    const [track] = destination.stream.getTracks();
    const nativeStop = track.stop.bind(track);
    track.stop = () => {
      if (track.readyState === 'ended') return;
      nativeStop();
      oscillator.stop();
      void context.close();
    };
    rawTracks.push(track);
    return destination.stream;
  };
}

export async function assertDioxusVoice({ evaluate, click, until, send }) {
  await evaluate(`(${installVoiceFixture})()`);
  assert.equal(await evaluate('Boolean(document.querySelector(".audio-input-settings, .voice-turn-toggle"))'), false,
    'Conversación queda sin ajustes de micrófono ni dictado manual');
  await openDashboardDestination(evaluate, until, 'puentes');
  await click('.screen-tabs button[data-tooltip="Configuración"]');
  await until(() => evaluate('Boolean(document.querySelector(".settings-page .audio-input-settings"))'), 'Audio de entrada en Configuración');

  const audioOptions = await evaluate(`Array.from(document.querySelectorAll('.audio-input-toggle'), label => {
    const box = label.querySelector('input').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(label.querySelector('span'));
    const caption = range.getBoundingClientRect();
    return box.width === 16 && box.height === 16 && box.right < caption.left
      && box.top < caption.bottom && box.bottom > caption.top;
  })`);
  assert.deepEqual(audioOptions, [true, true], 'Las dos casillas se ven junto a sus etiquetas');
  await evaluate('document.querySelector(".audio-input-devices button").focus()');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.deepEqual(await evaluate(`(() => {
    const box = document.activeElement;
    const styles = getComputedStyle(box);
    return {
      focused: box.matches('.audio-input-toggle > input:focus-visible'),
      outline: styles.outlineStyle === 'solid' && ['2px', '3px'].includes(styles.outlineWidth),
      shadow: styles.boxShadow,
    };
  })()`), { focused: true, outline: true, shadow: 'none' }, 'Tab enfoca la casilla con un contorno compacto');
  await click('.audio-input-devices button');
  await until(() => evaluate('document.querySelector(".audio-input-devices select").options.length === 2'), 'Enumeración del micrófono sintético');
  await evaluate(`const mic = document.querySelector('.audio-input-devices select');
    mic.value = 'synthetic-input';
    mic.dispatchEvent(new Event('change', { bubbles: true }));`);
  await click('.audio-input-toggle:nth-of-type(1)');
  await evaluate(`const duck = document.querySelectorAll('.audio-input-toggle input')[1];
    if (duck.checked) duck.click();`);
  assert.equal(await evaluate('__dioxusVoiceFixture.rawTracks.length'), 0, 'Abrir y cambiar ajustes no prende el micrófono');

  await openDashboardDestination(evaluate, until, 'identificacion');
  await until(() => evaluate('Boolean(document.querySelector(".hands-free-controls button"))'), 'Conversación al regresar de Configuración');
  await click('.hands-free-controls button');
  await until(() => evaluate('document.querySelector(".hands-free-controls strong").textContent.includes("Escuchando")'), 'Escucha automática armada');
  assert.equal(await evaluate('__dioxusVoiceFixture.rawTracks[0].readyState'), 'live');
  assert.equal(await evaluate('__dioxusVoiceFixture.captureRequests[0].deviceId.exact'), 'synthetic-input');
  assert.equal(await evaluate('__dioxusVoiceFixture.captureRequests[0].noiseSuppression'), false, 'La opción de señal directa llega al micrófono');
  assert.equal(await evaluate('__dioxusVoiceFixture.sessions[0].duckSpotify'), false, 'La preferencia de Spotify llega a la sesión');
  await click('.dashboard-entry');
  await until(() => evaluate('__dioxusVoiceFixture.rawTracks[0].readyState === "ended" && __dioxusVoiceFixture.exchanges.includes("stop_voice_session")'), 'Salir libera la captura y la autorización');
}
