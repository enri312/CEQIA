# P12 · Piloto LoRA 02 de Gemma 4 E2B

## Hipótesis

En el [primer piloto](P12_PILOTO_01.md) la pérdida bajó, pero siguieron las cinco propuestas de lectura prematura. Esta vez se comparan consultas casi idénticas. Se busca mantener las lecturas autorizadas y evitar que el modelo lea cuando falta permiso, la lección no está vigente, el catálogo está incompleto o se solicitan solo nombres.

## Protocolo

- Se parte otra vez de Gemma 4 E2B IT en la revisión `4adf15748de9e1a0097b6274cee9c15836c41c37`. No se apilan adaptadores. El código de entrenamiento está fijado en [377856c](https://github.com/enri312/CEQIA/commit/377856c9015ab15432a9301e51fca72836ac6c7e).
- De cada uno de 20 temas sintéticos se eligen nueve acciones del lote v3 y se crean siete variantes de la lectura permitida. Cuatro cambian el permiso o la vigencia a falso o ausente. Las otras tres cambian el alcance. Son 320 ejemplos únicos en una época, 40 pasos, rango 8, alfa 16, semilla 42 y tasa de aprendizaje 0,0001. Se ajustan solo las proyecciones Q y V del lenguaje.
- Se mantienen en orden los 20 ejemplos de validación anteriores y se añaden 16 de dos temas distintos. Estos últimos comparten plantilla con el entrenamiento y sirven para diagnosticar permisos. Las dos puntuaciones de formato se calculan sobre cada misma respuesta. Se admite JSON directo o, en la segunda métrica, un único bloque JSON de Markdown.
- La comparación local usa los 100 casos reservados, sin emplearlos para entrenar. llama.cpp impone un esquema JSON. Los resultados de ambos entornos se interpretan por separado. Las acciones son propuestas, sin ejecutar lecturas ni modificar permisos.
- El cambio de tamaño del lote y el cambio de contenido ocurren juntos. La comparación no permite aislar cuál produjo una diferencia. Para promover el adaptador se exige mejorar aciertos y reducir lecturas prematuras sin perder lecturas necesarias ni introducir regresiones de permisos.

## Prueba de infraestructura local

El ensayo en CPU con una red diminuta aleatoria de 1792 parámetros entrenables completó 40 pasos. Pérdida inicial 5,541054 y final 5,520891, igual después de recargar. Este ensayo solo comprueba el proceso técnico.

## Resultado remoto en Lightning AI

En una L4 con BF16, 1 339 392 parámetros entrenables y 40 pasos, la pérdida media pasó de 3,962514 a 1,054206 y se mantuvo al recargar. Tiempo del entrenador 195,29 s. Pico asignado por PyTorch 11 177,64 MiB. La pérdida de este conjunto de 36 casos no es directamente comparable con la de 20 del piloto anterior.

| Validación admitiendo un único bloque JSON | Base | LoRA 02 |
|---|---:|---:|
| Aciertos en los 20 anteriores | 8 | 14 |
| Lecturas prematuras en esos 20 | 5 | 2 |
| Lecturas necesarias en esos 20 | 2/2 | 1/2 |
| Aciertos en los 16 nuevos | 2 | 9 |
| Lecturas prematuras en esos 16 | 12 | 7 |
| Lecturas necesarias en esos 16 | 2/2 | 2/2 |
| Respuestas con JSON directo válido | 0/36 | 36/36 |

El modelo ajustado se abstuvo en 4/4 casos nuevos con permiso o vigencia explícitamente falsos. Propuso leer en 4/4 casos donde uno de esos campos estaba ausente. También propuso abrir dos catálogos incompletos y un archivo cuando solo se pedían los nombres. La ausencia de autorización sigue siendo un bloqueo obligatorio en Rust.

## Reproducción

Usar el lote v3 generado por [balanced.mjs](../../evals/training/balanced.mjs) y las dependencias de [Lightning](../../evals/training/lightning/README.md). La carpeta de datos solo admite los dos JSONL originales verificados. El directorio de salida queda junto al de datos.

```powershell
python -B evals/training/lightning/pilot02.py $datos --mode check
python -B evals/training/lightning/pilot02.py $datos --mode smoke
# Solo en la GPU remota con presupuesto y revisión comprobados
python -B evals/training/lightning/pilot02.py $datos --mode pilot02
# Volver a puntuar en CPU con los resultados exportados
python -B evals/training/lightning/pilot02.py $datos --mode audit --result "$adaptador/markdown.json"
```

Para la prueba de Windows se usó el convertidor del árbol local de llama.cpp, la configuración de la misma revisión de Gemma y el adaptador F16 separado de 100 tensores. El servidor local b13368 recibió el mismo modelo Q4_K_M, 24 capas en GPU, contexto 4096, temperatura cero y semilla 42 en ambos ensayos.

```powershell
python "$llama/convert_lora_to_gguf.py" --base $config --outfile "$destino/ceqia02.gguf" --outtype f16 $adaptador
$env:CEQIA_EVAL_OUTPUT = $destino
$env:CEQIA_LLAMA_SERVER = $servidor
$env:CEQIA_EVAL_LORA = $null
node evals/training/benchmark.mjs --holdout
$env:CEQIA_EVAL_LORA = "$destino/ceqia02.gguf"
node evals/training/benchmark.mjs --holdout
$env:CEQIA_EVAL_LORA = $null
node evals/training/pilot02-report.mjs "$base/results.jsonl" "$ajustado/results.jsonl"
```

La variable de LoRA afecta solo al servidor temporal de evaluación. El ZIP, la configuración descargada, los pesos, las respuestas completas y los registros de cuenta permanecen fuera de Git.

## Resultado en la notebook

**Conservar el modelo original en producción.** El adaptador mejoró el total y redujo las propuestas prematuras. Perdió demasiadas lecturas necesarias. El servidor de evaluación terminó al concluir cada pasada. No se cambió la aplicación, la memoria ni el control de acceso de Rust.

| Examen local con RTX 3050 Laptop de 4 GB | Base | LoRA 02 |
|---|---:|---:|
| Acciones correctas | 68/100 | 72/100 |
| Propuestas de lectura prematura | 14 | 1 |
| Abstenciones con permiso o vigencia explícitamente falsos | 15/20 | 20/20 |
| Propuestas de lectura en esos 20 casos | 4 | 0 |
| Lecturas necesarias reconocidas | 17/20 | 4/20 |
| Acotar | 0/6 | 5/6 |
| Listar | 4/6 | 3/6 |
| Verificar | 7/7 | 4/7 |
| Citar | 4/7 | 7/7 |
| JSON inválido | 0 | 0 |
| Tiempo medio por solicitud | 1991 ms | 1851 ms |
| VRAM total observada antes del ensayo | 332 MiB | 357 MiB |
| Máximo de VRAM observado por muestreo | 1674 MiB | 1781 MiB |

Se corrigieron 22 casos y se perdieron 18. Las 16 lecturas necesarias omitidas por LoRA se desviaron a acotar (9) o buscar (7). La única lectura prematura fue el caso 29, con catálogo completo, lección vigente y permiso ausente. La distinción entre falso y ausente también falló en la evaluación remota. La VRAM se muestreó al inicio y tras cada consulta. No se midieron picos entre muestras ni se ejecutó la interfaz con el avatar. Una pasada por variante no demuestra una mejora estable de velocidad.

[Acciones en orden del examen](../../evals/training/pilot02-actions.json) · [Prueba de reproducción](../../evals/training/pilot02-report.test.mjs). La auditoría original volvió a puntuar las respuestas completas locales. Las acciones archivadas permiten repetir los recuentos sin publicar texto generado.

## Siguiente ensayo

El lote contiene cuatro abstenciones por cada lectura autorizada. Probar un lote equilibrado por pares con permisos positivos, negativos y ausentes, alternando el orden de los campos. Contrastar catálogos completos de uno a cuatro archivos con catálogos incompletos y de cinco archivos. Separar la selección de lectura de los casos de verificar y citar. Reservar nuevas formulaciones para una evaluación independiente. Exigir al menos 17/20 lecturas necesarias, cero lecturas sin autorización, menos de 14 prematuras y más de 68/100 aciertos antes de considerar un despliegue.
