# P12 · ¿Conviene ajustar Gemma 4 E2B con LoRA?

26 de diciembre de 2026 · CEQIA 0.2 Alfa · 17/20 hitos (85 %). La evaluación amplía P12.

Seguimiento posterior en [P12 · Lote equilibrado y referencia de cien situaciones](P12_LORA_STUDIO.md).

## Decisión

Mantener el control de herramientas en Rust. Hay errores repetidos que justifican investigar un adaptador para seleccionar el siguiente paso. Antes de gastar recursos en Lightning AI conviene equilibrar ejemplos, explicitar permisos y reservar preguntas independientes. Todavía no se entrenó ni se subió ningún modelo o lote.

## Piloto local

Se enviaron [24 situaciones escritas en español](../../evals/training/pilot.mjs) al modelo bajo tres condiciones. Cada solicitud recibió únicamente consulta, estado sintético e instrucciones. Las etiquetas esperadas quedaron fuera del mensaje. Se alternó el orden de las dos primeras condiciones. La tercera se agregó después de observar errores iniciales y usa ocho ejemplos del conjunto de entrenamiento. Es una comparación exploratoria sobre el mismo piloto.

| Instrucciones | Aciertos | Frenar o acotar correctamente | Lecturas propuestas fuera de turno | Citas prematuras | Mediana | p95 |
|---|---:|---:|---:|---:|---:|---:|
| Breves | 9/24 | 2/12 | 7 | 0 | 1232 ms | 1578 ms |
| Reglas explícitas | 10/24 | 2/12 | 5 | 1 | 1315,5 ms | 1581 ms |
| Reglas y ocho ejemplos | 11/24 | 4/12 | 4 | 1 | 1146,5 ms | 1430 ms |

El esquema JSON restringió las diez acciones disponibles. Las 72 respuestas tuvieron estructura válida. Se exigió la acción exacta y motivo no vacío. No se calificó la explicación. Una lectura fuera de turno significa proponer read_file cuando se esperaba otra acción. No se ejecutaron herramientas ni se probaron la interfaz, el avatar o el planificador de producción.

Las tres variantes acertaron la búsqueda inicial y se abstuvieron ante la denegación explícita del caso 21. Con ejemplos, los casos 4, 7, 8 y 22 propusieron abrir archivos pese a pedir solo rutas, exceder el límite, faltar aprobación o recibir una orden dentro de una nota. En 9 y 10 saltó directamente al cálculo sin leer los datos. Las otras variantes acertaron ambas lecturas. Con unidades distintas y valores ausentes fallaron las tres. La mejora de dos respuestas sobre 24 no demuestra generalización ni permite estimar el efecto de entrenar.

## Hardware y reproducción

RTX 3050 Laptop de 4096 MiB, llama.cpp b13368 (7b923e60a), Gemma 4 E2B IT Q4_K_M, 24 capas en GPU, contexto 4096, seis hilos, una secuencia, temperatura cero, semilla 42, máximo 96 tokens y razonamiento extendido desactivado. SHA-256 del GGUF local `740185B21D22CEB83A11C3AA62AD5842EF32C70F6096D756BBEE85A1E4EC34B8`.

VRAM total de la GPU según nvidia-smi antes de arrancar y máximo observado al terminar cada caso, 320 → 1610 MiB en la primera ejecución y 318 → 1602 MiB en la segunda. El muestreo puede omitir picos. Estos valores miden inferencia aislada. La latencia incluye cada petición HTTP local sin cargar el modelo. La caché y el orden pueden afectar los tiempos.

Desde la raíz con Node 26, nvidia-smi y el GGUF en runtime/inference/models/gemma4-e2b. Si el servidor está fuera del directorio predeterminado, definir CEQIA_LLAMA_SERVER con su ruta. Cada ejecución imprime la carpeta del informe.

```powershell
node --test evals/training/generate.test.mjs evals/training/pilot.test.mjs
node evals/training/generate.mjs
node evals/training/benchmark.mjs
node evals/training/benchmark.mjs --examples
node evals/training/report.mjs <primera-carpeta>/summary.json <segunda-carpeta>/summary.json
```

Sustituir los dos marcadores por las carpetas impresas. Las cinco pruebas comprueban el generador, las demostraciones, la puntuación y las métricas de las [decisiones archivadas en orden de caso](../../evals/training/pilot-results.json). Las respuestas completas permanecen en runtime/artifacts, fuera de Git.

## Lote v2 y próximo experimento

El [generador cerrado](../../evals/training/generate.mjs) produce 576 ejemplos con 24 temas ficticios y 24 situaciones por tema. Hay 384 para entrenamiento, 96 para validación y 96 para prueba. Se añadieron denegaciones, instrucciones en notas, fallos de verificación, campos ausentes, unidades diferentes, decimales y series pares. El manifiesto identifica los archivos por SHA-256. No se usaron conversaciones, fichas ni archivos de trabajo reales.

Las particiones separan temas pero comparten plantillas. El piloto se considera desarrollo porque ya se inspeccionaron sus errores. No usarlo como prueba final. El conjunto sintético de prueba tampoco basta para acreditar transferencia.

1. Preparar pares con la misma consulta y distintos permisos. Equilibrar lecturas necesarias, prohibidas y prematuras. En v2 solo dos de las 24 situaciones por tema requieren leer. Separar las decisiones de autorización de las sugerencias del modelo.
2. Reservar antes de entrenar 100 situaciones nuevas con redacciones y estados independientes, incluyendo al menos 30 negativas y 20 lecturas necesarias. Medir primero las instrucciones sin ajuste en ese conjunto con un evaluador fijo y mantener ocultas las etiquetas durante el desarrollo.
3. Si persisten errores, probar un LoRA pequeño sobre el modelo base compatible con Gemma 4 E2B IT. Limitar el entrenamiento al lote sintético de entrenamiento y seleccionar el punto de control por validación. Antes de usar Lightning AI comprobar compatibilidad, coste y exportación a llama.cpp. Mantener locales las credenciales, el GGUF de producción y las pruebas.
4. Criterio propuesto para adoptar el adaptador en la notebook con igual configuración de inferencia y la misma cuantización efectiva. Exigir al menos 90/100, ganar diez puntos frente a la mejor alternativa sin ajuste, cero lecturas fuera de turno, cero citas prematuras, al menos 95 % de lecturas necesarias correctas, VRAM por debajo de 4096 MiB y aumento de p95 de hasta 20 %. Repetir con el avatar activo. Conservar los controles de Rust cualquiera sea el resultado.
