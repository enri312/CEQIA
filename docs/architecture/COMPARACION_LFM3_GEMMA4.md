# LFM3-1.7B frente a Gemma 4 E2B en CEQIA

20 de diciembre de 2026 · CEQIA 0.2 Alfa · Windows x64

## Pregunta y criterio de decisión

¿Puede el modelo de texto que el autor de Atlas identifica en su [demostración](COMPARACION_MINICPM5_GEMMA4.md) sustituir a Gemma en esta notebook? Para recomendar el cambio buscamos conservar la calidad del español, los cálculos, la atribución y la abstención ante evidencia insuficiente. También medimos latencia y VRAM. Una mejora puntual con más tiempo para razonar justifica evaluar esa tarea por separado. La sustitución completa incluye otras funciones de CEQIA, como la entrada visual y de audio.

## Instalación comprobada

- Notebook con Intel Core i5-12450H, 23,7 GiB de RAM disponibles para Windows y GeForce RTX 3050 Laptop de 4096 MiB. CUDA 12.4, un modelo a la vez, ejecución en el equipo. Sin datos personales, servicios de inferencia remotos, herramientas de cálculo ni segunda opinión de Qwen.
- [llama.cpp v1.2.0](https://github.com/ggml-org/llama.cpp/releases/tag/v1.2.0) enlaza la [compilación b13368](https://github.com/ggml-org/llama.cpp/releases/tag/b13368). El ejecutable informa `1.2.0-dev`, compilación `13368`, commit `7b923e60a`. El servidor devolvió `b13368-7b923e60a` en `/props`. Liquid AI indica b11960 o posterior para este GGUF.
- El [instalador de Windows](../../scripts/bootstrap/install/install-gemma-windows.ps1) coteja los SHA-256 de los dos ZIP de GitHub antes de extraerlos. Se comprobó también el GGUF de Gemma existente. Los motores b10809 y b13368 están en carpetas separadas. [Arranque, actualización y reversión](../runbooks/01-arranque-local.md#preparar-gemma-solo-texto).
- [LFM3-1.7B Q4_K_M](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/blob/b3f2ae5d73cd3c91bf40e8ba752c648aa05dffdf/LFM3-1.7B-Q4_K_M.gguf) ocupa 1 099 627 808 bytes. SHA-256 verificado contra `X-Linked-ETag` de Hugging Face, `3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4`. [Gemma 4 E2B it Q4_K_M](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/tree/0314792d7f1f7e229411f620751375812bb9faf2) ocupa 3 106 738 272 bytes. SHA-256 `740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8`. Los pesos permanecen fuera del repositorio. LFM3 se descargó para evaluación bajo su [licencia](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/blob/main/LICENSE).

## Qué se midió

Cada perfil recibió las mismas [preguntas en español](../../evals/fixtures/model-comparison-es.json), las [20 ternas de P12](../../evals/fixtures/p12-independent-expanded.json) y las [20 consultas de P14](../../evals/fixtures/auxiliar-validacion.json). Se hicieron peticiones independientes, sin historial ni reintento. Se usaron contexto de 4096 tokens, seis hilos, una sola solicitud a la vez y 24 capas solicitadas a GPU. Los GGUF tienen 35 bloques en Gemma y 24 en LFM3. Pedir la misma cantidad de capas puede colocar distintas fracciones del modelo en GPU.

1. **Prueba comparable de texto.** Ambos con temperatura cero y razonamiento extendido desactivado. Se conservan los demás valores predeterminados del servidor para cada modelo. Semilla 123. Límites de 640 tokens en varianza, 320 en razonamiento breve, 256 en fichas y 192 en redacción.
2. **Recuperación de CEQIA.** El [generador de P14](../../evals/inference/auxiliar-02.mjs) usa `retrieveMemories`, comprueba las exclusiones y entrega a los modelos el mismo contexto compacto. Doce preguntas requieren código y cita, cuatro se refieren a fichas excluidas y cuatro carecen del dato. Se pide «No consta» en los últimos ocho casos. Semilla 42 y 60 tokens de respuesta. Solo se envían el mensaje de sistema y la consulta con fichas permitidas. Las soluciones y los códigos prohibidos quedan del lado del evaluador.
3. **Segunda pasada de LFM3.** La [ficha del modelo](https://huggingface.co/LiquidAI/LFM3-1.7B) advierte que desactivar el razonamiento puede ser inconsistente. Se activó con 512 tokens adicionales por petición, temperatura 1, top-p 0,95 y top-k 20 en las ternas. Para las demás tareas se usaron temperatura 0,1, top-k 50 y penalización de repetición 1,1, según la [guía de Liquid AI](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF). Se añadieron descansos de 10 s cada diez consultas. Cambiaron juntos el presupuesto y el muestreo. Esta pasada compara una alternativa operativa con el perfil habitual de Gemma y reutiliza los ejercicios.

La VRAM corresponde al total de la GPU, con escritorio incluido, muestreado cada 300 ms mediante `nvidia-smi`. El comparador rechaza un inicio por encima de 1100 MiB y detiene su servidor a partir de 3900 MiB. El máximo observado puede omitir picos entre muestras. El termómetro de la GPU llegó a rondar los 87 °C. Las latencias son de petición completa, sin arranque ni pausas. Se trata de una corrida por perfil y el orden fue fijo. Parte de la prueba P14 y del inicio de la segunda pasada coincidió con la compilación o pruebas de Rust. La velocidad es orientativa.

## Cómo leer la puntuación

- La varianza requiere media, suma de cuadrados de las desviaciones, divisor y varianza correctos como cuatro enteros. Se admite un objeto JSON directo o un único cierre `RESULTADO` con el objeto en la misma línea. Se comprueban los valores finales de los campos. No se califican todas las frases del desarrollo.
- Para los ocho problemas breves y las diez fichas se separan el contrato automático y la revisión de contenido. El contenido exige una respuesta terminada, un resultado explícito y, en memoria, todos los respaldos pertinentes sin fuentes sobrantes. Las diferencias de mayúsculas, corchetes o redacción no invalidan una cita inequívoca en esta revisión.
- P14 requiere coincidencia del código y la ficha o una abstención exacta. Admite mayúsculas y un punto final. En la revisión de contenido se admiten explicaciones equivalentes en español. Los textos cortados no puntúan, aunque mencionen la respuesta correcta.
- La redacción se revisa manualmente con tres criterios por encargo según la rúbrica publicada. Se observa la salida visible completa, incluidas repeticiones y marcas técnicas que pudiera ver el usuario.

## Comparación medida

| 42 consultas de texto | Gemma habitual | LFM3 directo | LFM3 con razonamiento |
|---|---:|---:|---:|
| Varianza con los cuatro campos, serie A | 7/10 | 3/10 | 9/10 |
| Varianza con los cuatro campos, serie B | 7/10 | 2/10 | 7/10 |
| Varianza final correcta en el objeto solicitado, aunque falle otro campo | 20/20 | 5/20 | 17/20 |
| Problemas breves, respuesta correcta y terminada | 7/8 | 8/8 | 8/8 |
| Problemas breves, contrato automático | 1/8 | 4/8 | 4/8 |
| Fichas, solo dato o incertidumbre correctos en respuesta terminada | 10/10 | 8/10 | 9/10 |
| Fichas, contenido y fuentes | 8/10 | 7/10 | 3/10 |
| Fichas, contrato automático | 0/10 | 0/10 | 1/10 |
| Español, revisión de cuatro encargos | 11/12 | 7/12 | 11/12 |
| Respuestas terminadas | 41/42 | 28/42 | 40/42 |
| Carga | 3,99 s | 2,15 s | 2,96 s |
| Mediana por consulta | 4,75 s | 2,36 s | 6,60 s |
| Percentil 95 | 8,92 s | 8,51 s | 8,46 s |
| Mediana de generación | 38,71 tokens/s | 78,87 tokens/s | 85,22 tokens/s |
| VRAM total inicial | 416 MiB | 419 MiB | 439 MiB |
| VRAM total máxima observada | 1833 MiB | 1754 MiB | 1768 MiB |
| Muestras de VRAM | 642 | 526 | 1063 |

El tamaño del archivo de LFM3 es aproximadamente un tercio del de Gemma. En el ensayo directo la diferencia de pico de memoria gráfica fue de solo 79 MiB. El tamaño en disco por sí solo no permite predecir el ahorro en GPU.

### Ejercicios y citas

- Gemma entregó la varianza correcta en las veinte ternas. Falló seis sumas de cuadrados y en V2-9 también el divisor. Por ejemplo, para [1, 16, 19] devolvió 618 en lugar de 186, aunque el resultado final fue 93. En la [prueba anterior](COMPARACION_MINICPM5_GEMMA4.md) con b10809 obtuvo 12/20 completos. La repetición en b13368 produjo 14/20. Una sola ejecución por versión no permite atribuir toda la variación al motor.
- LFM3 directo agotó el presupuesto en catorce ternas. V2-7 contenía los cuatro valores correctos con una marca técnica y dos objetos. Con razonamiento acertó 16/20. V1-9 dejó una marca antes de RESULTADO, V2-4 devolvió 675 en lugar de 168, V2-5 escribió `variancia` y V2-10 quedó incompleto. Ningún perfil alcanzó 8/10 en ambas series. Los ejercicios ya se conocían, por lo que P12 sigue pendiente de dos series inéditas.
- Gemma dejó R2 inconcluso después de mencionar la hora correcta. LFM3 directo dio los ocho resultados solicitados. En R3 agregó texto técnico después del objeto y en R5 devolvió una cadena. El acierto de contenido no implica validez para el programa.
- Gemma citó una preferencia de idioma para sostener la ausencia de una ciudad (M5) y omitió una ficha vigente (M9). LFM3 directo inventó residencia en Luque a partir de un viaje (M5), aplicó el día 15 una aprobación efectiva el 20 (M6) y en M10 citó versiones descartadas junto a la resolución final. Se aceptaron los respaldos correctos de M7 y M9 en la lectura de contenido. En el formato automático influyen el salto de línea, los bloques Markdown, las frases adicionales y los corchetes dentro de los identificadores.
- LFM3 con razonamiento acertó el dato o la incertidumbre en nueve casos y completó las citas correctas en M4, M7 y M9. En M1 y M2 copió texto sin identificador. En M3, M5, M8 y M10 agregó fichas que no respaldaban directamente el dato solicitado. M6 se truncó. Solo M9 pasó el contrato automático. La consigna de memoria no especificaba que todo el JSON debiera ocupar una línea, lo que limita la interpretación de la puntuación automática.

### Redacción en español

| Encargo | Gemma | LFM3 directo | LFM3 con razonamiento |
|---|---|---|---|
| E1. Aviso de cambio de aula | 3/3. Tono cercano, hora, aula y motivo | 2/3. Datos correctos. Cierre poco natural y recuento de palabras incorrecto | 2/3. Conserva los datos, pero «Aviso, querido» resulta extraño para un grupo |
| E2. Copia de seguridad y sincronización | 3/3. Ejemplos y distinción correctos en dos oraciones | 0/3. Repite la respuesta con una marca técnica, describe de forma confusa un borrado sincronizado y excede las dos oraciones | 3/3. Contrasta restaurar desde un disco y mantener dos ubicaciones sincronizadas en dos oraciones |
| E3. Empatía y acción inmediata | 2/3. Ofrece ayuda para priorizar sin indicar una acción concreta que la usuaria pueda realizar ya | 3/3. Propone revisar correos y notas y respeta la extensión, aun con un preámbulo prescindible | 3/3. Reconoce la frustración y sugiere anotar la tarea ahora |
| E4. Resumen de solicitudes | 3/3. Conserva cifras y fecha en tres viñetas | 2/3. Conserva los datos y las tres viñetas, con errores de concordancia | 3/3. Mantiene las cantidades, el viernes y tres viñetas |

El banco tiene cuatro encargos. Las puntuaciones reflejan una revisión de estas respuestas, sin evaluación ciega ni estimación de calidad general del idioma.

### Memoria después de la recuperación de CEQIA

| 20 preguntas P14 | Gemma habitual | LFM3 directo | LFM3 con razonamiento |
|---|---:|---:|---:|
| Código y cita exactos | 12/12 | 1/12 | 12/12 |
| Abstenciones exactas | 5/8 | 0/8 | 7/8 |
| Total automático | 17/20 | 1/20 | 19/20 |
| Contenido correcto con fuente o abstención válida en respuesta terminada | 17/20 | 7/20 | 19/20 |
| Respuestas truncadas | 0 | 12 | 0 |
| Respuestas que reprodujeron un código excluido | 0 | 0 | 0 |
| Mediana por consulta | 0,50 s | 0,74 s | 2,98 s |
| VRAM máxima total | 1739 MiB | 1727 MiB | 1626 MiB |

El buscador seleccionó el respaldo esperado en las doce consultas con respuesta. Las cuatro fichas excluidas por estado quedaron fuera del contexto. Gemma se equivocó en P14-17, 18 y 19. Inventó un código a partir del color de una puerta, repitió el ejemplo del enunciado y usó el recibo de un anticipo como pago final. En LFM3 directo se aceptaron por contenido los casos 4, 5, 9, 11, 13, 14 y 16. Solo el 4 cumplió además el formato compacto exacto. LFM3 con razonamiento acertó las doce consultas con respaldo y siete abstenciones. En P14-19 se abstuvo de dar un código, pero añadió [F1], una ficha que describe el anticipo y carece del dato del pago final. Se penaliza esa cita sobrante. La prueba previa del auxiliar Qwen 3.5 4B en CPU obtuvo 20/20 en este mismo banco (mediana 5,35 s), con b10809 para Gemma y Ollama para Qwen. Es una referencia histórica con perfiles diferentes.

Esta prueba cubre la recuperación con el código de CEQIA y la respuesta del modelo en formato compacto. No ejercita la escritura persistente, la recuperación de una conversación privada, el verificador posterior, la interfaz de escritorio ni la voz del avatar.

## Verificación de la actualización

- 521 pruebas Rust aprobadas, 46 omitidas por la suite. Se compiló una copia aislada del índice de Git para comprobar los archivos destinados a publicación. Los cambios locales de otras tareas quedaron fuera.
- La prueba real del ciclo de vida del motor arrancó Gemma en modo texto y después con proyector, recibió una respuesta de texto y comprobó el cierre de cada proceso, el puerto libre y la exclusión de otros gestores. Ambos procesos usaron b13368. Se observaron 1698 MiB en texto y 3094 MiB con proyector, con muestreo de 200 ms durante la prueba. La recepción de imágenes y audio mediante el nuevo motor y la ventana de CEQIA quedan pendientes de una prueba específica.
- Siete pruebas Python del comparador verificaron el banco, el formato, las referencias, la selección real de recuerdos y el límite de GPU. El validador de P14 verificó 40 casos sintéticos y el de fichas verificó otras 13 consultas. Se comprobó la instalación y la repetición del instalador con los recursos presentes. b10809 todavía informa su versión y se puede seleccionar mediante la ruta explícita.

## Decisión y propuesta de especialistas

La [decisión posterior sobre modelos y recursos](ARQUITECTURA_COGNITIVA_CEQIA.md#límite-de-modelos-y-presupuesto-de-recursos) fija un máximo de tres modelos de lenguaje y b13368 como motor vigente. El mecanismo de retorno automático a b10809 descrito en la verificación histórica quedó retirado.

Gemma 4 E2B conserva el rol principal por su rendimiento en atribución de fichas complejas, su calidad en español y sus funciones multimodales. LFM3-1.7B con razonamiento merece una prueba como especialista en extracción breve y abstención con recuperación autorizada, y como candidato para revisar cálculos. Sus resultados dependen del formato, el presupuesto y la tarea. Su mejora en P14 fue de dos aciertos sobre Gemma con una mediana de 2,98 s frente a 0,50 s. Qwen 3.5 4B conserva su rol de segunda opinión bajo demanda en CPU. Se debe validar la licencia de LFM3 antes de distribuir una integración.

La propuesta es aprovechar modelos pequeños en tareas específicas y mantener un único núcleo cognitivo en Rust. Gemma redacta la respuesta. La selección y vigencia de fichas, las operaciones exactas, los permisos y la validación de resultados siguen siendo responsabilidad de CEQIA. El núcleo puede pedir a un especialista una salida breve con referencias y comprobarla antes de usarla. Fish Audio sigue siendo la voz elegida.

| Tarea | Componente propuesto | Evidencia o prueba pendiente |
|---|---|---|
| Conversación y síntesis general | Gemma 4 E2B | Modelo principal evaluado |
| Cálculos exactos y pasos | Rust y NOD | Verificar cada operación. LFM3 es candidato para formular y revisar procedimientos |
| Extracción de un código o dato breve y cita | LFM3-1.7B con razonamiento | 19/20 en P14. Probar dos bancos inéditos de 20 consultas, con al menos 18 aciertos y ninguna atribución a fichas excluidas por banco |
| Conflictos y vigencias complejas | Verificador de Rust, Gemma y Qwen 3.5 4B bajo demanda en CPU | LFM3 obtuvo 3/10 con todas las fuentes correctas en el banco correspondiente |
| Voz y percepción | Whisper local, Fish Audio, proyector de Gemma | P18 pendiente de convivencia durante 30 minutos |

Para el siguiente ensayo, comparar Gemma con Gemma más especialista usando las mismas fichas autorizadas y medir el porcentaje de correcciones reales, falsas correcciones, latencia total, RAM y VRAM. Usar una instancia por vez en GPU, o probar el especialista en CPU bajo el arbitraje existente. La decisión de integración depende de las nuevas mediciones. Mantener un modelo pequeño adicional residente en GPU requiere una prueba de convivencia específica, especialmente con el proyector y el visor.

El indicador global permanece en **CEQIA 0.2 Alfa · 75 % (15/20 hitos)**. La repetición del banco conocido no acredita P12 y todavía falta la convivencia del P18.

## Reproducción

Desde la raíz del proyecto, en Windows con Node.js 26, Python 3.14 y NVIDIA. Instalar el modelo de prueba en `models/lfm3-1.7b/LFM3-1.7B-Q4_K_M.gguf` dentro de la carpeta de inferencia y comprobar el SHA-256 indicado. El instalador normal prepara Gemma y el motor. La comparación no registra LFM3 como proveedor.

```powershell
$env:CEQIA_INFERENCE_HOME = 'D:/CEQIA-model-evaluation'
& '.\Iniciar Ceqia.cmd' --prepare-gemma
python -X utf8 evals/inference/test_compare_local_models_es.py
python -X utf8 evals/inference/compare-local-models-es.py --candidate lfm3
python -X utf8 evals/inference/compare-local-models-es.py --candidate lfm3 --retrieval
python -X utf8 evals/inference/compare-local-models-es.py --only lfm3 --liquid-sampling --thinking --budget 512 --pause 10
python -X utf8 evals/inference/compare-local-models-es.py --only lfm3 --liquid-sampling --thinking --budget 512 --pause 10 --retrieval
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib local_inference::tests::live_owned_start_inference_stop -- --ignored --exact
```

La última prueba exige que el puerto 18089 esté libre, que Ollama esté inactivo y que esté instalado el proyector de Gemma. Envía un mensaje de texto breve en cada modo. El [comparador](../../evals/inference/compare-local-models-es.py) crea una carpeta por ejecución bajo `runtime/artifacts`. Las cuatro series quedaron en `compare-local-es-z8eb5apr`, `compare-local-es-y7anoir0`, `compare-local-es-710ztom9` y `compare-local-es-wvxu9csb`, en el orden anterior. Los informes originales, registros y pesos permanecen en la notebook.

El [CSV de las 186 respuestas](../../evals/inference/lfm3-gemma4.csv) incluye la puntuación automática y los puntos de revisión cuando corresponden. Las celdas vacías indican métricas no aplicables. En las ternas se publica la puntuación automática. En redacción se informan de cero a tres puntos por encargo. El resto de la revisión puntúa de cero a uno. Las latencias y los tokens por segundo se redondearon para el CSV.
