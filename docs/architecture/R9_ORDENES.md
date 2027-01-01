# R9 · Órdenes personales de apertura en Windows

1 de enero de 2027 · CEQIA 0.2 Alfa · 85 % del plan · R9 abierta

## Uso

Con el [perfil de voz](R9_VOZ_PERSONAL.md) y los patrones de órdenes instalados, iniciá **Conversación continua** en Conversación o en el visor. Decí de corrido «CEQIA, abre Discord», «CEQIA, abre Spotify» o «CEQIA, abre Google Chrome». La llamada con el nombre aislado sigue reservada a preguntas.

Revisá qué aplicación aparece. Con [confirmación de voz calibrada](R9_CONFIRMACION.md), esperá la indicación y decí «Confirmo la apertura» en una toma nueva. Sin esta calibración, usá **Abrir**. El diálogo conserva los botones en ambos casos. El foco inicial está en **Cancelar**. Escape, cancelar, detener la sesión o dejar pasar 12 segundos descartan la propuesta. Para Spotify se solicita solo abrir, sin ordenar reproducción. Para Chrome se abre el navegador sin enviar búsquedas. La respuesta de apertura se muestra en texto. Se conserva Fish Audio para la conversación.

## Cómo se decide

1. El adaptador de voz en CPU recorta bordes de baja energía. Compara las 32 bandas de frecuencia de la frase con dos referencias por aplicación mediante alineamiento temporal dinámico. El cálculo por filas usa sumas acumuladas. Si hay dos segmentos de voz largos, no intenta unirlos.
2. Se comprueban duración, distancia media y peor distancia a ambas referencias. Con menos de 0,012 de margen se descarta el atajo. Si el margen es inferior a 0,03 o la distancia media supera el límite habitual, se exige además que el final de la frase distinga la aplicación. La voz tiene que pasar el mismo umbral personal de 0,48 sobre el segmento de la orden.
3. Rust devuelve una propuesta cerrada con texto vacío. La orden personal evita la transcripción completa. Si no hay coincidencia se mantiene la verificación previa de voz y la ruta habitual de transcripción. Con voz verificada, algunas transcripciones completas como «sé que abre Spotify» también pueden mostrar la confirmación. «Disco» solo no se convierte en Discord.
4. La interfaz no admite propuestas de interrupciones durante la reproducción. Al aprobar, forma una petición fija para el destino elegido. Rust revisa la sesión antes de ejecutar. Discord se resuelve en la ruta local fija de Windows y se mantienen los destinos existentes de Spotify y Chrome. Esta ruta no necesita preparar Gemma. La confirmación se aplica a estas propuestas de voz. El texto escrito y los controles multimedia existentes conservan sus reglas.

La similitud acústica puede confundir negaciones y admitir una grabación reproducida. No es autenticación. Nunca se debe interpretar una puntuación como permiso para abrir una aplicación.

## Mediciones de la notebook antes de añadir la confirmación hablada

El propietario grabó 16 frases mediante pulsaciones individuales. Las primeras seis fueron referencias y las otras diez se usaron para ajustar y evaluar el método durante la misma sesión. No es una prueba ciega. Se reprodujeron las mismas diez tomas como WebM/Opus en el comando de escritorio de Tauri, con datos aislados y 5.000 recuerdos sintéticos. Los tiempos son medianas de `durationMs` del backend, sin el tiempo de hablar, la confirmación humana ni el arranque del programa.

| Grupo | Versión anterior | Primera prueba | Versión final |
| --- | ---: | ---: | ---: |
| Seis órdenes | 6,24 s | 1,67 s | 2,47 s |
| Cuatro controles | 5,95 s | 6,96 s | 9,26 s |
| Diez tomas | 6,13 s | 2,02 s | 3,05 s |

En la versión anterior hubo una toma de Chrome con voz incierta y transcripciones como «sé que abre disco». Ese rechazo rápido está incluido en la mediana anterior. En la versión final hubo 2/2 propuestas correctas por aplicación y 0/4 propuestas para «abre el disco D», dos negaciones y una mención de Discord en pasado. Los controles siguieron por Whisper y tardaron más. Las pasadas fueron secuenciales y la carga del equipo pudo variar. Falta repetir alternando versiones y midiendo por fase.

En WebView2 se conectó el resultado de cada toma al analizador, el ciclo de voz y el diálogo reales con captura y envío sustituidos por controles de prueba. Se verificaron tres confirmaciones con el destino exacto, tres cancelaciones, un vencimiento y la reanudación de la escucha. El historial quedó vacío y los recuerdos intactos. No se lanzó ninguna aplicación ni se usó saldo de Fish Audio. Se verificó también el perfil instalado con las diez tomas PCM. Se eliminaron los audios y los archivos temporales de transcripción. Falta validar con nuevas frases espontáneas, ruido, otras voces autorizadas, y comprobar en ambas pantallas la apertura real tras el clic.

## Calibración local opcional

Para un perfil existente y una instalación nueva de órdenes, desde la raíz del proyecto en Windows, con el entorno descrito en la guía del perfil, elegí una carpeta de captura privada nueva en D. La orden de instalación falla si el destino ya existe.

```powershell
$motor = 'D:/CEQIA-model-evaluation/runtimes/owner-voice'
$python = Join-Path $motor '.venv/Scripts/python.exe'
$captura = 'D:/CEQIA-Lab/Ordenes-nuevas'
& $python -I -B scripts/testing/voice/owner-capture.py $captura --commands
& $python -I -B Backend/adapters/owner_voice.py commands $motor data/owner-voice-v1.dpapi $captura data/voice-commands-v1.dpapi
& $python -I -B scripts/testing/voice/check-personal-commands.py
```

El grabador escribe WAV temporales al pulsar Guardar. Eliminar las tomas de esa carpeta tras la evaluación. El segundo archivo DPAPI contiene patrones personales y una referencia al perfil cifrado original. Ambos se excluyen de Git. Cambiar de perfil invalida estos patrones. Para desactivar solo el atajo acústico, cerrá la sesión y retiralo de la carpeta de datos. Conservá `owner-voice-v1.dpapi` y la configuración de Fish Audio.

## Regresión local

Pasaron 1.158 pruebas de frontend, 593 de Rust, 30 de Obsidian, 2 de privacidad y 4 del adaptador con señales sintéticas. Las suites generales omitieron 2 del frontend y 54 de Rust. Se ejecutó aparte una de estas últimas, `installed_voice_apps_resolve_without_launching`, que comprobó las tres rutas instaladas sin lanzar procesos. La compilación del frontend conserva el aviso sobre paquetes de más de 500 kB.
