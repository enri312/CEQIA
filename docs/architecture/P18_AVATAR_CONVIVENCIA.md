# P18 · Latencia y convivencia del avatar con los modelos y Fish Audio

20 de diciembre de 2026 · CEQIA 0.2 Alfa · notebook Windows, Intel Core i5-12450H, 24 GB nominales de RAM, RTX 3050 Laptop de 4096 MiB.

## Cambios del planificador

1. Gemma conserva su perfil de texto con 24 capas en GPU, contexto de 4096 y suspensión tras cinco segundos de inactividad. El controlador comprueba que esté suspendido antes de asignar la GPU a otro modelo. La sesión y la memoria de conversación permanecen bajo el control de Rust.
2. LFM3-1.7B prueba 24 capas en CUDA cuando el presupuesto lo admite. Se conservan sus parámetros de razonamiento y la posibilidad de ejecución en CPU. Qwen 3.5 4B prueba 24 de sus 32 capas en CUDA después de que haya terminado LFM3. Si la reserva gráfica no cabe, cada auxiliar puede utilizar el perfil CPU.
3. Los auxiliares de revisión de identificadores usan 2048 tokens de contexto, lotes de 128 y caché RAM desactivada. La entrada está limitada a 1800 bytes. LFM3 tiene un presupuesto de razonamiento de 512 tokens y Qwen conserva la respuesta compacta de hasta 60 tokens. En ningún caso se admiten acciones ni herramientas del auxiliar.
4. Las reservas gráficas estimadas son 1450 MiB para LFM3 y 2700 MiB para Qwen. La admisión continúa respetando 3500 MiB de VRAM total y 3072 MiB disponibles de RAM. Qwen conserva la reserva física del archivo GGUF más 768 MiB. La medición en Windows mostró que mover capas a CUDA no reduce proporcionalmente las páginas del modelo residentes en RAM. Para Gemma se usa hasta 1 GiB de crédito cuando hay 24 capas en GPU, según el perfil previamente medido.
5. Si queda menos de 7 GiB de RAM disponible cuando Gemma está suspendido, CEQIA puede solicitar a Windows que reduzca la memoria física residual de ese proceso propio. Antes de usar el identificador del proceso comprueba la generación del motor y que continúa activo. Es una operación de mejor esfuerzo. Su resultado no reemplaza la comprobación de memoria disponible. [API de Windows SetProcessWorkingSetSize](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-setprocessworkingsetsize). La suspensión y recarga están soportadas por [llama.cpp b13368](https://github.com/ggml-org/llama.cpp/blob/b13368/tools/server/README.md#sleeping-on-idle).

Los interruptores opcionales `CEQIA_LFM3_CPU_ONLY` y `CEQIA_QWEN_CPU_ONLY` desactivan la descarga gráfica de cada especialista para diagnósticos. El planificador no necesita instalar Ollama ni otro motor para estos tres modelos.

## Prueba de escritorio

El [probador nativo](../../scripts/testing/desktop/p18-native.mjs) abre una instancia Tauri y WebView2 aislada, usa el VRM privado de la instalación y genera fichas ficticias. El [monitor](../../evals/inference/p18-native-monitor.py) mide RAM disponible, VRAM total de NVIDIA, temperatura, procesos propios, capas en GPU y estado de suspensión de Gemma cada 500 ms. Se consulta ese estado mediante `/props`, sin despertar el modelo. El probador verifica que haya recibido una respuesta y una grabación válida de Fish Audio, que se haya reproducido mediante su elemento de audio y que el visor continúe activo. Las capturas y los informes completos quedan en `runtime/artifacts`.

Se programan doce consultas de identificadores en 1800 segundos, separadas por intervalos de 150 segundos. Cada pregunta tiene un dato autorizado y una ficha distractora. Durante el primer y segundo intervalos se prueba sentarse y levantarse mediante los controles existentes. Se registran las latencias del turno textual, la obtención del audio, la duración del audio, el recuento de respuestas correctas y los intervalos de animación del navegador mediante `requestAnimationFrame`. Esta última cifra aproxima la fluidez del visor y no mide directamente los fotogramas presentados en pantalla.

El archivo actual tiene 50,5 MiB, 55 huesos humanoides, 26 expresiones y 12/12 clips corporales reconocidos. El visor reportó ANGLE con Intel UHD Graphics, que comparte RAM del sistema. La RTX 3050 se utiliza para los modelos de lenguaje. El ensayo utiliza el avatar y los controles de voz que están en el árbol de trabajo local del propietario. Las modificaciones artísticas y sus archivos privados quedan fuera de esta entrega.

Se hereda exclusivamente la clave de Fish Audio configurada y se copia el perfil de voz válido al almacén sintético. Se envían a Fish las respuestas de las consultas ficticias. El probador nunca imprime el valor de la clave, la referencia de voz ni los datos canónicos. La reproducción se verifica en el elemento de audio real. No se abre el micrófono ni se le aplican cambios al personaje.

## Pruebas preliminares

| Prueba | Resultado | VRAM máxima | RAM mínima disponible |
|---|---|---:|---:|
| LFM3 en GPU, Qwen en CPU, avatar y Fish | Qwen diferido por margen, abstención correcta ante falta de verificación. Fish reprodujo la respuesta | 1767 MiB | 4038 MiB |
| Qwen con 16 capas en GPU | Se cargaron los tres, pero la reserva física cayó transitoriamente por debajo de 3072 MiB. La revisión fue interrumpida | 2255 MiB | 3034 MiB |
| Qwen con 24 capas y contexto reducido | Nueva interrupción por margen físico | 2727 MiB | 3048 MiB |
| Prueba corta tras incorporar ajuste de memoria residual | Consulta, cita y Fish correctos. Los tres modelos alternaron. Latencia textual 20,48 s, síntesis 3,938 s. | 2762 MiB | 4873 MiB |

El último piloto duró 90 segundos. En él, el sistema disponía de más RAM que en las ejecuciones previas y el recorte del conjunto de trabajo de Gemma era condicional. La mejora de capacidad se atribuye a las mediciones del sistema y a la política verificada, sin atribuir todo el cambio de RAM a una sola intervención. A continuación se recuperó la reserva física completa de Qwen para reflejar las páginas residentes observadas.

## Repetición local

Requiere Windows, NVIDIA, los tres GGUF ya instalados, b13368, el avatar privado con los controles de voz, perfil de Fish Audio y clave configurada, Node.js, Rust, Python y psutil. El puerto 5173 y el motor de CEQIA deben estar libres. Desde la raíz del repositorio:

```powershell
npm run build
cargo build --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features
python -X utf8 evals/inference/p18-native-monitor.py --seconds 1800
```

Una sonda breve puede usar `--seconds 90`. La aceptación de P18 requiere la duración completa. El informe conserva el resultado de la sesión, los límites observados, las muestras de telemetría y los resultados de cada consulta.

## Resultado de la aceptación de 30 minutos

La primera sesión larga se interrumpió tras detectar que el automatizador había dejado plegado el panel del avatar después de cambiar la postura. Los dos primeros turnos y las transiciones habían pasado. El tercer mensaje no llegó a la revisión por ese problema de automatización. Se corrigió el probador para abrir el panel y verificar el texto introducido antes de cada envío. Después se inició una sesión nueva con el período completo.

La ejecución final `runtime/artifacts/p18-native-iphgbmxo` concluyó en **1800,343 segundos** medidos desde el comienzo de la sesión del visor. El monitor registró 3574 muestras totales, de las cuales 3553 corresponden al período activo. Los 12 turnos procesaron recuerdos autorizados y produjeron la respuesta correcta con cita. Se reprodujeron 12 clips de Fish Audio, con 75,13 s de audio generado en total.

| Métrica | Resultado |
|---|---:|
| Ciclos con Gemma, LFM3 y Qwen | 12/12 |
| Respuestas correctas con cita | 12/12 |
| Síntesis y reproducción Fish Audio | 12/12 |
| Sentarse en silla y levantarse | 2/2 |
| VRAM máxima total | 2798 / 4096 MiB |
| RAM disponible mínima | 4027 MiB |
| Temperatura máxima GPU | 71,47 °C |
| Latencia de respuesta p50 / p95 | 20,983 / 23,799 s |
| Latencia Fish p50 / p95 | 3,015 / 3,739 s |
| LFM3 residencia por instancia p50 / p95 | 5,322 / 6,092 s |
| Qwen residencia por instancia p50 / p95 | 4,043 / 4,545 s |
| VRAM máxima durante LFM3 / Qwen | 1732 / 2798 MiB |
| Intervalo rAF p50 / p95 | 6,9 / 7,1 ms |
| Llamadas rAF visibles | 258715 |
| Pérdidas de contexto WebGL | 0 |
| Cierres, errores de memoria o solapamiento de los auxiliares | 0 |

La consulta no despertó Gemma mientras había un auxiliar con capas en GPU. Todas las instancias auxiliares solicitaron 24 capas en CUDA y terminaron antes de la siguiente carga. Se observó un conjunto de trabajo de Gemma suspendido de hasta solo 1 MiB tras el ajuste de memoria física, frente a aproximadamente 729 MiB durante una suspensión sin ese ajuste. Se conservó el mismo PID de Gemma durante la sesión y se verificó su salida al finalizar, sin procesos llama.cpp de prueba restantes. La telemetría mide memoria total de la RTX y RAM disponible del sistema, incluyendo la actividad de otras aplicaciones y la GPU integrada. El muestreo no permite garantizar ausencia de picos entre lecturas.

El VRM privado y sus controles de postura se conservaron. Se verificaron visualmente capturas de pie y sentado. No se cambió el color de piel, los materiales, la geometría ni las acciones del autor. El ensayo incluye interacción textual en el visor y voz sintetizada efectiva. La entrada por micrófono, el proyector de Gemma y la aceptación artística completa del avatar tienen ensayos independientes.

### Regresión y comparación de latencia

En una copia aislada del índice de Git pasaron 524 pruebas de Rust, con 47 omitidas por la suite habitual. Se repitió además el mismo ensayo `live_three_model_budget` de la etapa anterior, sobre las fichas sintéticas de Yvoty y con Gemma solo texto. La prueba aprobó con 22,96 s frente a los 55,62 s medidos para los dos auxiliares en CPU, una reducción del 58,7 %. LFM3 tardó 5,53 s y Qwen 4,03 s, incluyendo la carga y la respuesta. Se observaron 2720 MiB de VRAM máxima y 4934 MiB de RAM mínima disponible. El registro está en `runtime/artifacts/three-model-resources-t7v6fp5q/result.json`. Ambas pruebas se realizaron en la notebook con el mismo motor y ejercicio, con perfiles de ejecución distintos, una corrida por perfil y disponibilidad variable de RAM.

La compilación de producción de Dioxus y TypeScript en el árbol de trabajo del propietario pasó. Las dos pruebas de privacidad del índice pasaron. El material privado, los resultados individuales de voz y las modificaciones locales de otras tareas quedan fuera del commit.

**P18 aprobado para el perfil de uso de voz Fish Audio, visor y tres modelos de lenguaje definidos.** Se aplica el criterio de 30 minutos, sin problemas de memoria en la ejecución final, con medición de latencia y fluidez. Los bancos inéditos de P12 y la aceptación visual de P19 continúan abiertos. El progreso global es 16/20 hitos, 80 %.
