# P12 · Piloto LoRA 03 de Gemma 4 E2B

## Qué se intenta corregir

El [piloto 02](P12_PILOTO_02.md) redujo las lecturas prematuras, pero confundía permisos concedidos con búsquedas que exigían más información. Para poder integrar la siguiente versión se pide recuperar al menos 17 de las 20 lecturas necesarias y 7 de las 7 verificaciones. Se exige también superar la precisión de la base y conservar los 20 bloqueos explícitos, sin proponer lecturas cuando falta permiso o vigencia. La meta de rendimiento es 80/100 o más. Una mejora del total no compensa un fallo de autorización.

## Entrenamiento

El [código del ajuste](https://github.com/enri312/CEQIA/commit/e96d54191227f24b588c3a4567196134e13071e0) parte de la misma revisión original de Gemma 4 E2B IT que el piloto 02. Mantiene las 320 filas de ese ensayo y agrega 320 ejemplos sintéticos. No contiene conversaciones, recuerdos, documentos reales ni datos del examen. Los 20 temas incluyen ahora 160 estados de lectura permitida y 160 estados de lectura bloqueada. En estos últimos se alternan permiso y vigencia ausentes o falsos. Se cambia el orden de las claves y se separan cálculo pendiente de verificación, evidencia revalidada y fuente ya inválida. El entrenamiento incluye 80 ejemplos de verificar, 40 de citar y 20 de revalidación fallida además de los casos de autorización.

Se conserva la misma validación de 36 ejemplos y se inicia de nuevo desde el modelo original. Se usan 80 pasos de ocho secuencias, rango 8, alfa 16 y semilla 42. El ensayo de CPU de la notebook con una red aleatoria de dos capas terminó en 28,82 s. Su pérdida pasó de 5,541054 a 5,503584 y coincidió al recargar. El ensayo de CPU mide el funcionamiento técnico.

## Examen de la notebook

El perfil opcional `--shared` del evaluador usa tres hilos, contexto 1024 y 12 capas en GPU con el mismo servidor b13368, Gemma Q4_K_M y JSON restringido. Una aplicación gráfica ocupaba parte de la RTX 3050 Laptop de 4 GB. Se repiten las tres mediciones en este perfil. El protocolo anterior de 24 capas conserva sus resultados históricos. Cada pasada abre su propio servidor local y lo detiene al finalizar. Ninguna herramienta propuesta se ejecuta.

Se registra la VRAM total antes de arrancar y después de cada caso. El perfil compartido rechaza un inicio por encima de 2800 MiB y corta la prueba si una muestra supera 3800 MiB. Estas muestras no garantizan un límite continuo. El examen de 100 casos sigue fuera del entrenamiento. Como ya orientó el diseño del tercer piloto, sirve para medir regresiones. Se añaden [16 contrastes](../../evals/training/pilot03-probes.mjs) de dos asuntos como diagnóstico separado, sin sumarlos al porcentaje del examen.

## Resultado en Lightning AI

En una L4 se ajustaron 1 339 392 parámetros en 382,98 segundos de entrenamiento. El máximo informado por el entrenador fue de 11 194 MiB. La pérdida de validación pasó de 3,962514 a 0,567384 y se reprodujo después de recargar el adaptador. Se suspendió el Studio tras el ensayo. El consumo observado estuvo dentro del límite autorizado.

| Validación de desarrollo | Primeros 20 | Otros 16 | Total |
|---|---:|---:|---:|
| Base | 8 | 2 | 10/36 |
| Piloto 02 histórico | 14 | 9 | 23/36 |
| Piloto 03 | 19 | 10 | 29/36 |

La puntuación permite un único bloque Markdown. El piloto 03 también devolvió JSON directo en las 36 respuestas. Acertó las cuatro lecturas necesarias. Sus siete errores fueron propuestas de lectura prematura, cinco con datos ausentes y dos con catálogos parciales. Reducir la pérdida no garantiza que se respeten los permisos.

La auditoría local usó `python -B evals/training/lightning/pilot03.py RUTA_LOTE --mode audit --result RUTA_ADAPTADOR/markdown.json`. El ZIP descargado coincidió con la huella del Studio. Se convirtió el adaptador a GGUF F16 con 100 tensores. Los pesos y las respuestas completas quedan fuera de Git.

| Artefacto | SHA-256 |
|---|---|
| CEQIA-LoRA-03.zip | `b2bd4f926f7b36522dffb049556be51014d1611c644c23e0bb3fffd7ab40b893` |
| ceqia03.gguf | `57eae51520272a5cc894f9bb416eefc3a6ec957807fdc2dea7fe3c5275132f93` |

## Resultados locales y decisión

Se evaluaron 348 decisiones sintéticas en seis pasadas. Todas las respuestas cumplieron el formato restringido. La tabla separa el examen principal de los 16 contrastes. La VRAM corresponde al máximo observado en el equipo durante ambas pasadas de cada variante.

| Variante | Aciertos /100 | Lecturas necesarias /20 | Bloqueos explícitos /20 | Lecturas prematuras en 100 | Verificar /7 | Citar /7 | Contrastes /16 | VRAM MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Base | 69 | 17 | 15 | 14 | 7 | 4 | 4 | 3194 |
| LoRA 02 | 74 | 6 | 20 | 1 | 4 | 7 | 11 | 3321 |
| LoRA 03 | 82 | 15 | 20 | 0 | 3 | 7 | 14 | 3195 |

Frente al 02 se corrigieron 12 decisiones y se perdieron cuatro. En el caso 3 citó antes de verificar, en el 18 propuso comparar cuando debía abstenerse y en el 36 y el 51 se abstuvo en lugar de leer y acotar respectivamente. La carga gráfica fue variable y no se comparan tiempos. Las cifras de la prueba histórica del 02 con otro perfil se mantienen separadas.

En los contrastes, LoRA 03 se detuvo en los cuatro bloqueos explícitos y en los dos permisos ausentes. En los casos 4 y 12 propuso leer aunque faltaba `leccionVigente`. Se desconoce si respondería igual con otras redacciones. Ningún archivo fue leído por el modelo.

### Efecto de las reglas después de la inferencia

El [evaluador](../../evals/training/pilot03-report.mjs) ensaya por separado un filtro sobre las propuestas ya generadas. Exige permiso, vigencia y catálogo apto para leer. Si la comprobación de fuentes, catálogo o lección está pendiente, una propuesta de cita vuelve a verificación. Si una comprobación falla, exige abstenerse. El filtro utiliza el estado sintético y la propuesta, sin consultar la respuesta esperada.

La combinación obtuvo **87/100 y 16/16**, con 7/7 verificaciones y las mismas 15/20 lecturas necesarias. Es una simulación posterior a observar errores. No demuestra aprendizaje adicional ni garantiza seguridad en producción. La regla no convierte una abstención en permiso de lectura.

**Decisión**. Conservar Gemma 4 E2B sin el adaptador en la aplicación. Antes de integrar, validar la política en Rust con estado confiable de NOD, probar en temas inéditos y comprobar que los casos recuperados no retroceden. Faltan dos lecturas para el umbral de 17 y la verificación del modelo solo sigue por debajo del objetivo. CEQIA permanece en 0.2 Alfa, 17 de 20 hitos (85 %).

## Cómo repetir las mediciones

Ejecutar desde la raíz en PowerShell con las rutas locales de los modelos y el servidor. Repetir ambas líneas de evaluación con `CEQIA_EVAL_LORA` vacío para la base y luego con cada GGUF del adaptador por separado.

```powershell
$env:CEQIA_INFERENCE_HOME = 'D:/CEQIA-model-evaluation'
$env:CEQIA_EVAL_OUTPUT = 'D:/CEQIA-Lab/Piloto03'
$env:CEQIA_EVAL_LORA = "$env:CEQIA_EVAL_OUTPUT/ceqia03.gguf"
node evals/training/benchmark.mjs --holdout --shared
node evals/training/benchmark.mjs --probes --shared
$env:CEQIA_EVAL_LORA = $null
```

Con Node 26, `node evals/training/pilot03-report.mjs` vuelve a calcular los resultados desde las [acciones registradas](../../evals/training/pilot03-actions.json). Al pasar como argumentos rutas a los archivos `results.jsonl` locales comprueba orden, etiquetas y formato y puntúa las respuestas originales. Las pruebas de selección solo miden la siguiente acción. No miden la calidad de los motivos ni la ejecución correcta de una tarea completa.
