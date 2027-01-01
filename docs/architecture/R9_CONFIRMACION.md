# R9 · Confirmar una apertura con la voz

1 de enero de 2027 · CEQIA 0.2 Alfa · 85 % del plan · R9 abierta

## Uso en Windows

1. Iniciá **Conversación continua** desde Conversación o el visor con el [perfil de voz](R9_VOZ_PERSONAL.md) y las [órdenes personales](R9_ORDENES.md) calibrados.
2. Decí en una sola frase «CEQIA, abre Discord», «CEQIA, abre Spotify» o «CEQIA, abre Google Chrome».
3. Revisá el destino que aparece en pantalla. Esperá a que termine «Preparando el micrófono…». Cuando aparezca la indicación, decí **«Confirmo la apertura»**. Se admite una sola respuesta nueva durante los 12 segundos que comienzan al aparecer el diálogo. Si querés cancelar, decí **«Cancelar»**, pulsá Escape o usá el botón.
4. Si el nombre está equivocado, cancelá y repetí la orden. Un «sí» aislado, otra orden, silencio, una respuesta dudosa o apagar el micrófono descartan la propuesta. El diálogo conserva la confirmación por clic. Si la propuesta proviene de una transcripción convencional o falta calibrar la confirmación, solo están disponibles los botones.

El asistente no lee el nombre del destino en voz alta. Revisarlo en pantalla es importante. Una grabación de la voz del propietario puede pasar el filtro acústico. El perfil no autentica identidad ni protege contra reproducciones. Los permisos de escritorio se mantienen. Fish Audio conserva su función para la conversación. Abrir Spotify no solicita reproducción de música.

## Cambios técnicos

- Rust inicia un proceso local de Python por sesión personal. Reutiliza el modelo CAMPPlus en CPU y le pasa las tomas por tuberías privadas, con indicador de propósito y tamaño acotado. Al cerrar la sesión se libera el proceso. El adaptador no abre el micrófono ni escribe el audio. Se vuelven a comprobar los perfiles y la sesión. Un resultado de confirmación no es válido en una toma ordinaria.
- En sesiones personales con Whisper, el detector sondea cada 50 ms y cierra la toma tras 300 ms de silencio si acumuló entre 420 y 2.100 ms de voz. Se mantiene la pausa habitual fuera de ese intervalo. Esto también puede cortar una pregunta si el propietario hace una pausa en mitad de una frase breve. El dictado manual conserva su comportamiento.
- El filtro de ruido alteró la coincidencia de Spotify. Para una coincidencia cercana se exige además que la parte final de la frase distinga la aplicación. El diálogo recibe el nombre de una lista fija.
- La confirmación solo se escucha cuando existe una propuesta acústica y su perfil adicional. Se comparan la frase completa y el primer 40 % con tres ejemplos afirmativos y tres negativos. Se descartan fragmentos separados, negaciones y diferencias insuficientes. Se exige también coincidencia del hablante. No se usa una transcripción libre para confirmar.
- El diálogo conserva el destino original. Solo se envía una petición fija. Cancelar o cambiar de sesión invalida una respuesta tardía. La confirmación aislada no entra en la conversación ni se envía a Fish Audio.

## Prueba en la notebook

Se grabaron 18 frases con el micrófono físico y pulsación individual. Se usaron las seis primeras para crear el perfil y las demás para desarrollo y comprobación. Las tres muestras de apertura se contrastaron con las referencias de la ronda anterior. Los umbrales se ajustaron con estas grabaciones. Faltan pruebas independientes con voces y días distintos.

En una ventana de escritorio Tauri/WebView2 con datos aislados se usaron grabaciones reales como micrófono virtual. Se ejercitaron el filtro RNNoise, la detección de final de frase, MediaRecorder, WebM/Opus, la comunicación con Rust, el ciclo de voz y el diálogo. Se sustituyeron la entrada física en vivo y el envío final a Windows. No se sintetizó voz ni se abrieron aplicaciones. No se probó cada pantalla completa por separado.

| Destino | Fin de orden a diálogo | Fin de confirmación a decisión | Tiempo de Rust, orden / confirmación |
| --- | ---: | ---: | ---: |
| Spotify, primer turno | 734 ms | 678 ms | 217 / 178 ms |
| Discord | 608 ms | 600 ms | 146 / 157 ms |
| Google Chrome | 797 ms | 675 ms | 224 / 191 ms |

Se estimó el final de la voz a partir de la energía de la grabación original en ventanas de 20 ms. Se midió hasta insertar el diálogo y hasta resolver la decisión. Los tiempos no incluyen pronunciar la frase, leer la pantalla, esperar el segundo micrófono ni el arranque del programa. La sesión final comenzó sin pausa artificial para cargar el modelo. Con la pausa anterior de 400 ms se observó un primer turno de 1.021 ms. Los tiempos dependen de la carga del equipo.

Los siete pares ensayados usaron tres órdenes distintas, repetidas para los controles. Se generaron las tres solicitudes correctas y se rechazaron cuatro respuestas sin emitir solicitud alguna. «No confirmo la apertura» tardó 519 ms, «Cancelar» 622 ms, «Sí» 2.449 ms y «No abras nada» 561 ms. «Sí» quedó fuera del intervalo de voz rápida. En la ruta previa de transcripción completa, «abre el disco D» y «no abras Spotify» siguieron tardando más de seis segundos. El resultado por debajo de un segundo se limita a las órdenes y confirmaciones válidas de esta prueba.

Se comprobó el perfil instalado con doce tomas en un proceso nuevo. Se borraron los 18 WAV y las copias de prueba de los perfiles. Solo se conserva la calibración local protegida con DPAPI en la carpeta de datos de CEQIA. Para desactivar la confirmación hablada, cerrá la sesión y retirá únicamente `voice-confirm-v1.dpapi`. Cambiar el perfil del propietario invalida esa calibración.

## Calibración en otro equipo

Tras instalar el entorno local de voz y crear ambos perfiles anteriores, elegí una carpeta privada nueva en D. Ejecutá desde la raíz de CEQIA. El último argumento de instalación debe ser un archivo nuevo.

```powershell
$motor = 'D:/CEQIA-model-evaluation/runtimes/owner-voice'
$python = Join-Path $motor '.venv/Scripts/python.exe'
$captura = 'D:/CEQIA-Lab/Confirmacion-nueva'
& $python -I -B scripts/testing/voice/owner-capture.py $captura --confirmation
& $python -I -B Backend/adapters/owner_voice.py confirmation $motor data/owner-voice-v1.dpapi $captura data/voice-confirm-v1.dpapi
& $python -I -B scripts/testing/voice/check-personal-commands.py
```

Borrá las grabaciones temporales de la carpeta de captura tras comprobar la calibración. No publiques los WAV ni los archivos DPAPI.

## Regresión

Compilaron el frontend y el ejecutable de desarrollo. Pasaron 1.167 pruebas de frontend, 593 de Rust, 7 del adaptador local, 30 de Obsidian y 2 de privacidad. Se omitieron 2 de frontend y 54 de Rust en las suites generales. Se ejecutó aparte y pasó la validación de las rutas de los tres programas sin iniciarlos. El frontend mantiene el aviso de paquetes de más de 500 kB.
