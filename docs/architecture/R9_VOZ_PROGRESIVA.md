# R9 · Reconocimiento y voz progresiva del avatar

29 de diciembre de 2026 · CEQIA 0.2 Alfa · R9 abierta

## Qué cambia al hablar

1. Conversación y el visor usan el mismo filtro en `voice-loop.ts`. Se conserva la transcripción de Whisper para revisarla. `spokenAddress` en `voice-commands.ts` solo corrige variantes del nombre en preguntas acotadas sobre recuerdos, comprobaciones de escucha y órdenes locales de detención. «Fecha» requiere además «oye» o «por favor», una pausa escrita y una orden de parada completa. Una semejanza con el nombre no habilita acciones externas.
2. «Detén la conversación» vuelve a espera. «Apaga el micrófono» revoca la sesión. Si se pierde la captura de una interrupción, se pide repetir la frase sin reenviar el turno. «Asistente, escucha mi voz» sigue disponible en las frases admitidas.
3. En una sesión autorizada, Rust verifica el intercambio guardado y el perfil antes de pedir voz. Usa el mismo modelo `s3-pro-free`, sin cambiar el plan ni forzar el parámetro de latencia. Solicita PCM a 24 kHz y un tamaño de fragmento de texto de 100 según la [guía del proveedor](https://docs.fish.audio/features/text-to-speech). La lectura manual y las frases fijas locales conservan su ruta MP3.
4. `Backend/src-tauri/src/voice/output.rs` limita la respuesta a 12 MiB, comprueba la sesión antes de enviar cada paquete y usa un canal Tauri por turno. `Frontend/src/core/voice/live-audio.ts` reproduce desde el primer paquete de hasta 160 ms. Programa las muestras en el reloj de Web Audio y verifica el cierre del canal y la respuesta del comando. Una interrupción detiene los nodos y descarta paquetes tardíos. El proveedor puede seguir procesando una solicitud iniciada. No hay reintentos automáticos ni se guarda el audio dinámico.
5. El visor mide la energía y la variación entre muestras de la salida, suaviza la apertura y mezcla las formas de boca `aa`, `oh` y `ee` si están disponibles. Al cortar, vuelve a reposo. Es una aproximación acústica. No identifica fonemas ni certifica la sincronización visual cuadro por cuadro.

## Reconocimiento local en Windows

Se generaron veinte audios sintéticos con meSpeak en español a velocidad 145. Se convirtieron a WAV mono de 16 kHz, con 500 ms iniciales y un segundo final de silencio. Whisper.cpp 1.9.2 small en español usó cuatro hilos de CPU. Se aplicaron las reglas anterior y nueva a las mismas transcripciones, sin enviar órdenes a Spotify.

| Intención | Casos | Antes | Ahora |
|---|---:|---:|---:|
| Comprobar si escucha | 3 | 0 | 1 |
| Recordar hechos | 4 | 0 | 2 |
| Apagar el micrófono | 4 | 0 | 4 |
| Detener conversación | 2 | 0 | 1 |
| Abrir o pausar Spotify | 2 | 0 | 0 |
| Rechazar frases de control negativo | 5 | 5 | 5 |

Son casos de desarrollo elegidos para provocar errores, incluidos en `voice-loop.test.ts`. Los 8 de 15 aciertos positivos describen la recuperación de estas frases difíciles. No estiman el reconocimiento general de la voz del propietario. Las cinco frases negativas incluyen menciones de sequía, discurso referido, negación y una afirmación sobre otra persona. No se activó ninguna.

Se descartó la sugerencia fija «CEQIA, Spotify.» tras probarla en los primeros doce audios. Mejoró algunas grafías, pero «abre Spotify» aún perdió el verbo. Se conserva la decodificación sin texto sugerido. «Se que ya me escuchas» y «Ares por TV» quedan pendientes de corrección manual.

## Ensayo de escritorio

Ventana Tauri y WebView2 en Windows, 5.000 fichas ficticias, micrófono virtual y señal directa solo en el perfil de prueba. Se conservaron el perfil habitual y los ajustes del usuario. En el primer ensayo local de salida simulada se perdió la frase después de interrumpir. La repetición sin limitar temporizadores en segundo plano completó el recorrido. No se aisló la causa del primer fallo. El ensayo real usó las mismas condiciones de ventana y las dos respuestas ficticias de la [medición anterior](P13_CRONOLOGIA_Y_VOZ.md).

| Medida en la misma notebook | Pregunta sobre mayo | Continuación sobre junio |
|---|---:|---:|
| Transcripción local según auditoría | 9,72 s | 10,62 s |
| Desde la solicitud hasta el primer paquete PCM | 39,92 s | 48,87 s |
| Desde la solicitud hasta el estado de reproducción | 40,25 s | 49,21 s |
| Fin del canal desde la solicitud | 45,83 s | 51,73 s |
| Anticipación sobre el fin del **mismo** envío | **5,59 s** | **2,52 s** |
| Desde el inicio de transcripción hasta reproducción | 52,99 s | 61,06 s |
| Mismo intervalo en la ronda MP3 anterior | 60,91 s | 53,00 s |

Se midió el canal de la ventana de prueba con el reloj de WebView2. El inicio de reproducción se estima por el estado del reproductor muestreado cada 40 ms, sin medir el sonido físico de los altavoces. La anticipación mide el trabajo que se solapa con la descarga. La demora hasta el primer bloque incluye el servicio y la red. Dos muestras con variación en sentidos opuestos no demuestran una mejora sostenida de la latencia total.

Se recibieron 75 y 41 bloques. El primer turno se interrumpió intencionalmente. El segundo conservó el hilo y citó la ficha del 3 de junio. El monitor detectó las tres formas de boca y aperturas máximas de 0,779 y 0,785. El primer movimiento registrado superó 0,04 en la primera muestra de reproducción y a los 61 ms en la segunda respuesta. «Apaga el micrófono» cerró todas las pistas virtuales. La boca volvió a cero y las 5.000 fichas de prueba conservaron su contenido. Se usaron dos síntesis reales, sin enviar grabaciones del entorno.

## Comprobaciones y siguiente criterio de aceptación

Desde la raíz del proyecto, estas pruebas locales no requieren gastar saldo en Fish Audio.

```powershell
npm run build
node node_modules/vitest/vitest.mjs run --config Frontend/vite.config.ts --root . --maxWorkers=3
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib
npm run test:obsidian
npm run test:privacy
npm run avance
```

Pasaron 1.120 pruebas del frontend y 589 de Rust. Las suites omitieron 2 y 53 respectivamente. También pasaron 30 de Obsidian y 2 de privacidad. El ensayo nativo de voz fue independiente, con dos textos ficticios permitidos y un límite de dos envíos en una copia instrumental del frontend. Los comandos anteriores no repiten ese ensayo.

Para aceptar voz cotidiana siguen pendientes los [criterios de R9](../plans/R9-presence-voice-body.md). Registrar al menos cinco turnos consecutivos con voz humana y micrófono físico. Comparar auriculares y parlantes, silencio y ruido, señal directa y filtrada. Incluir una mención indirecta y una negación que no deben disparar acciones. Verificar la acción final de cada orden autorizada, el corte sin eco y el apagado. Separar errores de captura, reconocimiento e interpretación. Repetir las mediciones de latencia con los mismos textos antes de atribuir una mejora al proveedor. El avance sigue en 17 de 20 hitos.
