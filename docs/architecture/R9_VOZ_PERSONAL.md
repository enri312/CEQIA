# R9 · Activación personalizada en Windows

31 de diciembre de 2026 · CEQIA 0.2 Alfa · R9 abierta

## Cómo usarla

1. Abrí Conversación o el chat del avatar. Iniciá **Conversación continua** y revisá el aviso sobre Fish Audio. No hay escucha fuera de la sesión.
2. Decí «CEQIA» como durante la calibración y hacé una pausa. Esperá el mensaje **Te escucho**.
3. Terminá la pregunta dentro de los siguientes 12 segundos. Por ejemplo, «¿Qué hicimos ayer?». La ventana sirve para una toma. Se verifica de nuevo la voz y solo se admite una pregunta contemplada por la gramática, una consulta de recuerdos o una reformulación breve. No habilita órdenes externas sin nombre.
4. «Detén la conversación» vuelve a la espera. «Apaga el micrófono» termina la sesión. Si falla el reconocimiento, usá el botón de apagado. El dictado revisable y el texto siguen disponibles.

## Procesamiento y privacidad

- `owner-capture.py` requiere pulsar Grabar en cada frase. El botón Guardar confirma la calibración. La aplicación de prueba escribe las tomas en la carpeta privada elegida para evaluarlas localmente. Cancelar antes de guardar descarta la captura.
- `Backend/adapters/owner_voice.py` usa [CAMPPlus de 3D-Speaker distribuido por sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models) en CPU. Compara vectores normalizados de la voz. Para el nombre corto compara además la evolución de energía en 32 bandas mediante alineamiento temporal dinámico. Retira ruido grave y aparta referencias de longitud atípica. Los umbrales son experimentales y se ajustaron durante esta prueba.
- El perfil `data/owner-voice-v1.dpapi` contiene vectores y patrones acústicos protegidos mediante DPAPI de la cuenta de Windows. Es información personal. No se sube a Git. No sustituye a una contraseña ni impide que una grabación de la misma voz active el sistema. La comprobación es un filtro de atención y no modifica Gobernanza.
- Rust fija la ruta al iniciar la sesión. Si falta un perfil desde el inicio se conserva la ruta anterior. Una vez activado el perfil, un error de lectura o del proceso local descarta la toma. El proceso recibe audio en memoria, comprueba el modelo local y devuelve únicamente coincidencia, llamada por nombre o duda. Los dos últimos evitan transcribir y sintetizar. Las tomas dudosas no se convierten en mensajes.
- Con perfil y reconocimiento local, la sesión puede esperar el nombre y detenerse sin iniciar Gemma. La primera solicitud que requiere respuesta prepara el modelo con sus límites de recursos habituales. Si la preparación falla, se indica el error y se mantiene la escucha local. Una revocación impide enviar el turno pendiente.
- Fish Audio conserva la voz de salida y la autorización por sesión. El audio del micrófono y el perfil personal no se envían a Fish. Cuando se autoriza la conversación, el servicio recibe el texto destinado a la síntesis.

## Evidencia de la notebook

Se grabaron 13 frases y cinco tomas adicionales con el micrófono físico. Tres órdenes sirvieron de referencias del hablante. De las primeras tres llamadas se usaron dos de duración similar y se excluyó una de aproximadamente 1,5 s que contenía palabras adicionales. Las últimas dos llamadas se reservaron como comprobación. Los resultados son de desarrollo con el mismo micrófono y hablante, no un banco ciego.

En una aplicación Tauri aislada se enviaron tomas del propietario en WebM/Opus al comando real de transcripción. Se verificaron los resultados con el bucle del frontend y salidas de prueba, sin ejecutar acciones externas. Se bloquearon los envíos a Fish. La carpeta de memoria ficticia mantuvo su contenido.

| Medida | Resultado |
|---|---|
| Llamadas aisladas aparte de las referencias | 2 de 2 en el comando nativo, 1,68 y 1,31 s tras recibir el audio |
| Otras frases que coincidieron con la voz | 13 de 13, incluidas 3 referencias y 10 frases diferentes |
| Tiempo medio de comprobación y transcripción de las 13 frases | 8,63 s, entre 7,49 y 9,58 s |
| Pregunta tras el nombre y comprobación de escucha | Ambas llegaron al punto de respuesta |
| Detener el tema y apagar el micrófono | Se distinguieron las dos intenciones |
| Mención de sequía y negación | Ninguna activó una orden |
| Dos órdenes de Spotify | Ambas pidieron confirmar la acción |
| Tres órdenes de Discord | Se confundieron con una unidad de disco. Se pidió aclaración y no se abrió ninguna carpeta |
| Abrir Google y buscar en Chrome | La primera quedó sin reconocer. La segunda pidió el tema de búsqueda |

La prueba de voz previa al visor tuvo salida simulada. No se midió la respuesta hablada en esta ronda. En particular, reconocer al hablante no implica entender la orden. Sin una prueba con otras personas que acepten participar, no hay tasa de falsas aceptaciones de hablantes.

## Verificación en el visor

Se usó el micrófono físico de la notebook para grabar las frases. Luego un micrófono virtual inyectó esas grabaciones en una ventana Tauri con el avatar, 5.000 fichas ficticias, señal directa en el perfil de prueba y síntesis bloqueada. No se usaron voces artificiales en esta evaluación. El ensayo inicial se detuvo al preparar el motor. Tras aplazar la carga de Gemma, el visor inició la escucha. En la primera serie reconoció una de las dos llamadas. Se detectó que una toma de 0,56 s quedaba rodeada de ruido y llegaba a 1,84 s tras la captura. Se ajustó el recorte de bordes débiles y se ampliaron las variantes de detención con voz verificada.

En la repetición final el visor indicó «Te escucho» en las dos llamadas, en 2,89 y 2,81 s de procesamiento local según la auditoría. El tiempo excluye la captura y el final de frase. Detener la conversación devolvió el visor a la espera sin apagar el micrófono. La frase sobre la sequía se ignoró. La última orden apagó el micrófono, cerró todas las pistas virtuales y terminó la sesión. Los tres turnos con transcripción tardaron 12,29, 12,21 y 15,68 s de procesamiento local. No se agregó ningún intercambio al historial. Se eliminaron las 18 tomas y la copia de evaluación del perfil.

Son repeticiones de muestras conocidas. Quedan pendientes cinco turnos espontáneos con el micrófono físico directamente en el visor, comparación del filtro habitual con la señal directa, otras voces con permiso, eco, ruido y acciones confirmadas. R9 sigue abierta y el avance global permanece en 17/20 hitos.

## Reproducir o retirar el perfil

Para la instalación probada se usaron Python 3.14, NumPy 2.6.0, sherpa-onnx 2.0.4, pywin32 312 y sounddevice 0.5.6 dentro de `runtimes/owner-voice/.venv` bajo la raíz de inferencia. No hace falta descargar un modelo de conversación adicional. El archivo de CAMPPlus es `3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx`. Debe quedar junto a la carpeta `.venv`. El adaptador verifica su SHA-256 antes de cargarlo.

Ejemplo para otra instalación Windows desde la raíz del proyecto. Usar una carpeta privada nueva fuera del repositorio. La aplicación de captura no sustituye un perfil existente. Si se interrumpe antes de guardar, las tomas se descartan. Usar el perfil de la misma cuenta de Windows que lo generó.

```powershell
$motor = 'D:/CEQIA-model-evaluation/runtimes/owner-voice'
$python = Join-Path $motor '.venv/Scripts/python.exe'
$captura = 'D:/CEQIA-Lab/registro-nuevo'
& $python -I -B scripts/testing/voice/owner-capture.py $captura
& $python -I -B Backend/adapters/owner_voice.py enroll $motor data/owner-voice-v1.dpapi $captura
```

La segunda orden genera el perfil solo si existe la aprobación del grabador. Para repetir el nombre se puede ejecutar el grabador con otra carpeta nueva y `--name-only`, y pasar esa carpeta al final de la orden de registro. Solo las tres primeras frases y las tres primeras candidatas al nombre participan en el cálculo. Las demás se reservan para probarlo. Tras validar el perfil, eliminar las tomas temporales de la carpeta de prueba. Para volver a la ruta sin identificación, cerrar la sesión y retirar exclusivamente `owner-voice-v1.dpapi` de la raíz de datos. `voice-profile.json` corresponde a Fish Audio y debe conservarse.

## Verificación sin micrófono ni consumo de saldo

```powershell
npm run build
node node_modules/vitest/vitest.mjs run --config Frontend/vite.config.ts --root . --maxWorkers=2
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib
npm run test:privacy
npm run test:obsidian
npm run avance
```

Resultados locales de esta ronda. Pasaron 1.146 pruebas de frontend, 591 de Rust, 30 de Obsidian y 2 de privacidad. Se omitieron 2 del frontend y 53 de Rust. La compilación del frontend mantuvo el aviso de tamaño de algunos paquetes. Las pruebas del perfil con voz real se hicieron por separado en Windows.
