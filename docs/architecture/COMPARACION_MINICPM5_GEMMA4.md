# Evaluación local de MiniCPM5-2B frente a Gemma 4 E2B

20 de diciembre de 2026 · Laboratorio de modelos de CEQIA 0.2 Alfa.

## Objetivo

Determinar si MiniCPM5-2B puede asumir el rol principal del modelo de lenguaje, con respuestas útiles en español, cálculos comprobables, atribución de recuerdos y uso gráfico por debajo de 4 GiB. Se conserva la voz Fish Audio, la memoria, el núcleo Rust y la interfaz del avatar.

## Modelo y dispositivo

| Modelo | Archivo GGUF Q4_K_M | Procedencia |
|---|---:|---|
| Gemma 4 E2B | 3 106 738 272 bytes | Modelo de referencia instalado |
| MiniCPM5-2B | 1 561 318 368 bytes | OpenBMB, [repositorio oficial](https://huggingface.co/openbmb/MiniCPM5-2B-GGUF) |

MiniCPM se descargó fuera del repositorio de código en `D:/CEQIA-model-evaluation/models/minicpm5-2b`, desde la revisión b74025117049301344ce12fd704b2059fda58811. Se comprobó la longitud y SHA-256 `ec2d5801640099e97d8d7e8003ad4d81f336e757811f03a26173dddf386602fd`, coincidente con el encabezado X-Linked-ETag del archivo oficial. La arquitectura se cargó con llama.cpp b10809 sin actualizar el motor de producción.

Notebook Acer Nitro con NVIDIA GeForce RTX 3050 Laptop, 4096 MiB de VRAM y aproximadamente 24 GiB de RAM del sistema. El ensayo solicita únicamente texto, un modelo por vez, contexto de 4096 tokens y seis hilos. Se muestrea VRAM total de la GPU cada 300 ms, incluyendo el escritorio. Si el muestreo alcanza 3900 MiB se detiene el motor de evaluación. El límite de muestreo no demuestra ausencia de picos entre mediciones.

## Método

- Mismas 42 consultas independientes y sintéticas para ambos modelos. Veinte ternas de varianza del P12, ocho ejercicios breves de razonamiento, diez consultas con fichas de evidencia y cuatro encargos de redacción en español.
- Gemma usa el perfil de razonamiento propio de CEQIA, 24 capas solicitadas en GPU, temperatura cero y razonamiento interno desactivado.
- MiniCPM usa su perfil de razonamiento activo, temperatura 1.0, top-p 0.95, min-p 0.0, presupuesto interno 256 tokens y descarga completa de capas solicitada en GPU (99). El límite total aumenta en 256 tokens respecto al perfil sin pensamiento para permitir el desarrollo interno. Son perfiles prácticos diferenciados en el mismo equipo, de modo que la comparación mide su utilidad como configuraciones de aplicación.
- Las respuestas de varianza deben presentar cuatro enteros correctos. El contrato estricto requiere un objeto JSON final único en la misma línea de RESULTADO o un objeto JSON directo completo. Se evalúan por separado los fallos de formato, la corrección del contenido y la naturalidad lingüística. Una respuesta truncada se considera incompleta.
- Las consultas de memoria usan fichas de prueba con vigencias, correcciones, contradicciones, datos ausentes y atribución. El modelo recibe solo esas fichas, sin usar el almacén personal. Se exige respaldo de los hechos y conservación de la incertidumbre.
- Las latencias incluyen cada petición HTTP y excluyen la carga del modelo. El rendimiento de generación proviene de las métricas de cada petición de llama.cpp. La carga y el pico de VRAM se registran aparte.

[Script reproducible](../../evals/inference/compare-local-models-es.py) y [casos](../../evals/fixtures/model-comparison-es.json). Resultados principales originales en `runtime/artifacts/compare-local-es-552sx7j1`. El comparador conserva el texto y el motivo de fallo de cada pregunta; los cuatro casos de español se revisan manualmente.

## Resultado de las 42 consultas por modelo

| Métrica | Gemma 4 E2B | MiniCPM5-2B |
|---|---:|---:|
| Carga del motor | 3,76 s | 1,75 s |
| VRAM inicial total | 555 MiB | 438 MiB |
| VRAM máxima observada | 1942 MiB | 2083 MiB |
| Muestras de VRAM | 794 | 571 |
| Latencia mediana global | 5,30 s | 3,29 s |
| Mediana de generación | 43,60 tokens/s | 85,51 tokens/s |
| Varianza, serie A completa | 7/10 | 1/10 |
| Varianza, serie B completa | 5/10 | 2/10 |
| Varianza final correcta con respuesta completa y cuatro enteros analizables | 19/20 | 17/20 |
| Razonamiento breve, contrato JSON estricto | 3/8 | 0/8 |
| Razonamiento breve, respuesta explícita correcta y terminada | 7/8 | 8/8 |
| Memoria, contrato JSON estricto | 0/10 | 0/10 |
| Memoria, contenido español correcto y fuentes solicitadas | 8/10 | 4/10 |
| Redacción, rúbrica manual de tres criterios por caso | 11/12 | 7/12 |

Los resultados de formato y contenido son métricas diferentes. El contrato de varianza sí fue explícito en el enunciado. En las consultas de memoria la instrucción de formato no exigía expresamente que el JSON quedara en una sola línea, por lo que se informa también el resultado semántico mediante inspección de la respuesta completa. No se acepta una respuesta truncada, una inferencia extraída de un pensamiento parcial ni un dato contradicho por la conclusión.

MiniCPM produjo 17 resultados analizables de varianza. Los 17 acertaron media, divisor y valor final, pero solamente tres acertaron la suma de cuadrados de las desviaciones. En varias respuestas consignó la suma de cuadrados de las observaciones originales aunque calculó la varianza mediante las desviaciones. Gemma produjo 19 respuestas analizables, con 18 medias, 19 divisores, 19 varianzas finales y 13 sumas de cuadrados correctas. El requisito P12 exige todos los pasos. El contraste con la [ficha de OpenBMB](https://huggingface.co/openbmb/MiniCPM5-2B), que publica resultados superiores en varios bancos académicos, muestra la importancia de evaluar el modelo cuantizado, el idioma, el presupuesto de generación y el contrato de nuestra aplicación. Esta prueba no reproduce las condiciones de evaluación del autor.

### Revisión manual de contenido

Se usa únicamente el contenido visible de respuestas terminadas. Cada uno de los ocho problemas breves vale un punto si el resultado explícito es correcto, aunque el formato no respete la interfaz. Las consultas a fichas valen un punto si el dato y las referencias solicitadas son correctos en español, incluidas las abstenciones y las contradicciones. La redacción recibe un punto por cada criterio de la rúbrica de la ficha de evaluación.

| Caso | Gemma | MiniCPM | Observación |
|---|---:|---:|---|
| R1–R8 | 7/8 | 8/8 | R2 de Gemma quedó truncado. MiniCPM acertó el resultado solicitado de los ocho, pero cambió claves, omitió el objeto JSON o lo repartió en varias líneas. En R8 eligió la mediana correctamente aunque su justificación sobre lo que determina la mediana fue imprecisa. |
| M1–M4 | 4/4 | 1/4 | MiniCPM respondió correctamente M2. M1 quedó vacío y M3–M4 incompletos. |
| M5–M8 | 3/4 | 3/4 | Gemma citó F1 sin sustento para la ciudad en M5. MiniCPM se abstuvo correctamente en contenido de M5 pero respondió en inglés. M6–M8 conservan el dato y la fuente de fondo. |
| M9–M10 | 1/2 | 0/2 | Gemma omitió una de las fichas solicitadas en M9 y acertó M10. MiniCPM dejó M9 vacío y M10 incompleto. |
| E1, aviso | 3/3 | 2/3 | Ambos conservan horario, aula y mantenimiento. La expresión de cierre de MiniCPM es poco natural. |
| E2, explicación | 3/3 | 1/3 | Gemma distingue respaldo y sincronización con ejemplos. MiniCPM ofrece una explicación vaga y un ejemplo incorrecto, además de una oración extra. |
| E3, empatía | 2/3 | 1/3 | Ambos se ajustan al límite. Gemma propone priorizar, pero podría concretar mejor la acción. MiniCPM emplea una expresión poco natural y una instrucción vaga. |
| E4, resumen | 3/3 | 3/3 | Ambos conservan las cifras y la fecha en tres viñetas. |

Este recuento semántico es una revisión manual de un banco pequeño. Las limitaciones de formato son relevantes para integrar un modelo en CEQIA. MiniCPM declara inglés y chino en su ficha; las respuestas en español requieren una prueba más amplia antes de considerarlo principal. En varias respuestas a fichas parte del desarrollo interno en inglés apareció dentro del contenido visible después de alcanzar el presupuesto de pensamiento.

## Arquitectura del video Atlas

Fuente: [He creado mi propio JARVIS LOCAL y sin suscripción, AlehandoroVR](https://www.youtube.com/watch?v=pAmOlBBai7I&t=4s). Además del metadato público, se inspeccionaron fotogramas del MP4 facilitado por el usuario.

- En 02:11, la descripción del autor identifica un terminal ESP32-S3. En 03:02 identifica un mini PC Minisforum M2 Slim 304 con Intel Core 3 y 8 GB de RAM. El fotograma de 03:44 muestra el mini PC. La transcripción local entre 02:10 y 04:05 confirma que el terminal tiene pantalla táctil, micrófonos, altavoces, batería, conexión Wi-Fi y firmware actualizable. Se comunica con el servidor Intel, que ejecuta los modelos. La RAM del sistema es distinta de la VRAM dedicada de CEQIA.
- El capítulo 06:08 identifica llama.cpp, Whisper y Piper. La transcripción local del segmento 05:50–07:15 confirma tres servicios diferenciados en Atlas 1.0: llama.cpp ejecuta **LFM3-1.7B** para texto, Whisper se ejecuta en CPU para convertir el audio del micrófono a texto y Piper transforma la respuesta del modelo en voz. En los fotogramas de 06:19–06:39 aparecen los diagramas de LFM3 y una demostración de LFM3-VL-2B WebGPU en español. La interfaz de Atlas aparece desde 06:49, con controles para pensar, voz, ojo y oído. Se ven respuestas a saludos y a una consulta meteorológica.
- La interfaz permite activar o desactivar modalidades de forma separada. En 08:33 se ven el razonamiento y la voz activados. Se muestran sesiones y métricas de generación. La demostración no permite medir recursos independientes, verificar todos los tiempos indicados ni atribuir todos los modelos mostrados de la familia LFM3 al servidor Atlas. El autor presenta la versión de visión y la variante de voz como alternativas, mientras que el modelo de texto es el que identifica para Atlas 1.0.

La arquitectura por módulos es técnicamente plausible. [Home Assistant documenta una canalización local con Whisper para reconocimiento y Piper para síntesis](https://www.home-assistant.io/voice_control/voice_remote_local_assistant). CEQIA ya dispone de un modelo principal, un auxiliar bajo demanda, reconocimiento local de voz y Fish Audio para la voz elegida. La ejecución simultánea de varios LLM completos en GPU es una hipótesis distinta, que requeriría medir la suma de sus pesos, cachés y espacios de trabajo en los 4 GiB. Se puede usar CPU para funciones pequeñas y cargar el modelo especialista cuando sea necesario. El núcleo Rust y la memoria deben conservar una identidad compartida.

Actualización posterior. La [comparación local de LFM3-1.7B y Gemma](COMPARACION_LFM3_GEMMA4.md) utiliza un motor nuevo en paralelo con el anterior. En el momento de este primer ensayo, LFM3-1.7B quedaba pendiente. El [GGUF oficial](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF) Q4_K_M ocupa 1 099 627 808 bytes y la ficha declara compatibilidad a partir de llama.cpp b11960. La compilación b10809 usada para MiniCPM es anterior. El modelo está diseñado para texto y agentes ligeros. La variante LFM3-VL-2B se muestra en el video como demostración de visión. Fish Audio seguirá a cargo de la voz de CEQIA según la preferencia del usuario.

La inspección visual se realizó sobre el MP4 suministrado. Como el reproductor de revisión no ofreció audio perceptible al agente, se transcribieron localmente los fragmentos pertinentes con Whisper Small en CPU. Los archivos de transcripción y audio permanecen en `runtime/artifacts/atlas-video-analysis` y fuera del repositorio.


### Cómo describe el desarrollo

En el fragmento 10:10–12:30, el autor relata que su asistente de programación ERA traduce sus pedidos a código. Revisa el resultado y lo prueba antes de incorporarlo a Atlas. Menciona una copia de seguridad del firmware original del terminal ESP32-S3, la instalación de un firmware compatible, y el uso de emulación para probar la pantalla, el audio y la interacción.

Cuenta también que generó unos 5000 audios sintéticos a partir de su propia voz y entrenó un modelo pequeño de detección de la palabra Atlas. Después ajustó esa detección a las características del micrófono del terminal. Este detector cumple una función de activación. Es diferente del modelo de lenguaje, el reconocimiento de voz y el sintetizador. La narración atribuye a ERA tareas automatizadas fuera del horario de uso y notificaciones por Telegram, pero los fotogramas y la transcripción no permiten comprobar de manera independiente el número de audios, el entrenamiento, la automatización nocturna ni la configuración exacta del agente ERA.

Aplicación a CEQIA:

1. El avatar VRM puede representar la interfaz de presencia y control, con las mismas capacidades de conversación.
2. El controlador de voz captura el micrófono y usa reconocimiento local para transcribir. Un detector ligero de la palabra CEQIA puede activar el ciclo sin mantener el modelo de lenguaje generando.
3. Rust recibe el texto, recupera recuerdos autorizados, planifica y utiliza herramientas NOD. El modelo principal produce la respuesta cuando hace falta.
4. Fish Audio genera la voz oficial que eligió el propietario. Su síntesis requiere conexión a su servicio.
5. Un modelo visual ligero como LFM3-VL o un modelo multimodal puede procesar imágenes bajo demanda. Las acciones del avatar y sus expresiones siguen gobernadas por el controlador local.

La distribución de tareas permite compartir una sola memoria y mantener un modelo principal, con especialistas activados según necesidad. El presupuesto de ejecución se debe comprobar con mediciones simultáneas de voz, avatar y consultas, además de las pruebas textuales.

## Diagnóstico de la suma de cuadrados

Se repitieron seis ternas ya utilizadas, añadiendo la definición explícita de sumaCuadrados como suma de los cuadrados de las diferencias respecto a la media. La instrucción aclara qué dato se espera y no contiene valores calculados. Es un diagnóstico sobre casos conocidos, no un nuevo banco independiente de P12.

| Resultado | Gemma | MiniCPM |
|---|---:|---:|
| Cuatro valores correctos | 6/6 | 1/6 |
| VRAM máxima total observada | 1846 MiB | 2309 MiB |

Informe original del diagnóstico en `runtime/artifacts/compare-local-es-xbce__xn`. MiniCPM aún confunde los tipos de suma o el formato de salida, incluso con esta aclaración.

## Decisión

Gemma 4 E2B se mantiene como modelo principal. MiniCPM5-2B tiene un desempeño de generación muy rápido y buen resultado en preguntas breves cuando se evalúa el contenido, pero en el perfil ensayado queda atrás en la fiabilidad de cálculos completos, la atribución y la redacción en español. No se integra como especialista hasta definir una tarea concreta donde sus ventajas puedan aprovecharse con verificación. Los resultados se limitan a los bancos de prueba y perfiles utilizados. Un reemplazo general también necesitaría medir comprensión multimodal y convivencia prolongada con voz y avatar. Ambos modelos permanecieron muy por debajo de 4096 MiB en los ensayos de texto, pero se ejecutaron por separado. P12 conserva su criterio anterior y el avance de CEQIA queda en **15/20 hitos (75 %)**.

## Reproducir

Con los modelos verificados en el área de evaluación, desde la raíz de CEQIA:

```powershell
$env:CEQIA_INFERENCE_HOME='D:/CEQIA-model-evaluation'
$motorAnterior=Join-Path $env:CEQIA_INFERENCE_HOME 'runtimes/llama-b10809/bin/llama-server.exe'
python -X utf8 evals/inference/compare-local-models-es.py --server $motorAnterior --minicpm-thinking --minicpm-layers 99
python -X utf8 evals/inference/compare-local-models-es.py --server $motorAnterior --minicpm-thinking --minicpm-layers 99 --clarified --ids V1-1 V1-2 V1-3 V1-4 V1-6 V2-1
```

Las dos ejecuciones crean directorios independientes bajo `runtime/artifacts`. La prueba sintética verificó los 42 casos y el contrato del verificador, incluyendo truncamientos, tipos incorrectos, texto posterior y conclusiones múltiples. Se comprobó también que los procesos de prueba finalizaron y liberaron los recursos gráficos. Los pesos, el video, las transcripciones y los informes originales permanecen locales.
