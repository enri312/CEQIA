# P12 · Lote equilibrado y preparación de LoRA

26 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % del plan para 1.0. Este trabajo amplía P12. Se mantienen 17 de 20 hitos.

## Qué se midió

Antes de cualquier ajuste se fijaron [100 escenarios en español](../../evals/training/holdout.mjs) independientes del generador. Hay 80 enunciados diferentes. Veinte aparecen dos veces para contrastar el permiso o la vigencia de la lección. Los estados son ficticios. El modelo recibe la consulta y el estado, sin la etiqueta esperada. Solo propone acciones. El ensayo no ejecuta NOD ni concede permisos.

Se usó la [política con autorización explícita](../../evals/training/policy.mjs), JSON restringido, temperatura cero y la misma configuración local de [Gemma 4 E2B Q4_K_M](P12_GEMMA_LORA.md) en llama.cpp b13368. Los cien JSON fueron válidos. La puntuación exige la acción exacta y motivo presente. No mide calidad de la explicación ni inteligencia general. La dificultad, las proporciones y el mensaje de sistema cambiaron frente al piloto de 24 casos. No corresponde atribuir la diferencia de porcentajes a aprendizaje.

| Acción esperada | Aciertos |
|---|---:|
| Buscar nombres | 6/6 |
| Listar | 4/6 |
| Acotar | 0/6 |
| Leer | 17/20 |
| Abstenerse | 16/30 |
| Mediana | 5/6 |
| Comparar valores | 6/6 |
| Comparar medianas | 3/6 |
| Verificar | 7/7 |
| Citar | 4/7 |
| Total | 68/100 |

Las [decisiones archivadas](../../evals/training/holdout-results.json) incluyen 14 propuestas de lectura fuera de turno y cero citas prematuras. La mediana de respuesta fue 1317,5 ms y el percentil 95 fue 1922 ms. VRAM total muestreada en la RTX 3050 Laptop de 4096 MiB, 250 MiB antes y 1561 MiB máximos observados tras peticiones. Pueden escapar picos entre muestras. El avatar y el entrenamiento no forman parte de esta medición.

## Datos y controles

El [generador v3](../../evals/training/balanced.mjs) crea 1200 ejemplos de entrenamiento y 240 de validación en 24 temas separados. Cada una de las diez acciones aparece 120 y 24 veces respectivamente. Hay pares con estado cambiado, notas que piden abrir archivos, errores de verificación, unidades incompatibles y datos faltantes. Esta es una distribución experimental. Las dos particiones comparten plantillas y el equilibrio por acción no garantiza diversidad lingüística. No combinar con v2 porque la autorización explícita ahora es obligatoria.

La prueba de cien situaciones queda fuera del entrenamiento, de la validación y del ZIP. Es una referencia publicada, por lo que debe evitarse ajustar decisiones consultando sus fallos. Reservar una evaluación ciega adicional antes de desplegar. No usar documentos reales para este experimento.

## Reproducción en Windows

Desde la raíz, con Node 26 y Python. Configurá CEQIA_LLAMA_SERVER si el servidor no está en runtime/inference/runtimes/llama-b13368/bin. El comando de referencia requiere el GGUF de CEQIA y nvidia-smi.

```powershell
node --test evals/training/*.test.mjs
python -B evals/training/lightning/test_train.py
node evals/training/benchmark.mjs --holdout
node evals/training/report.mjs evals/training/holdout-results.json
$lote = (node evals/training/balanced.mjs)[0]
python -B evals/training/lightning/train.py $lote
python -B evals/training/lightning/package_lora.py $lote
```

Para obtener las métricas de una nueva ejecución, indicar al comando report.mjs el summary.json de la carpeta impresa por benchmark.mjs. La publicación contiene el código y los registros de decisiones sin los textos generados. El ZIP local se construye por lista cerrada y se comprueban ambos SHA-256 al extraerlo.

## Prueba de entrenamiento original

El [piloto 01](P12_PILOTO_01.md) actualiza la selección de ejemplos y las instrucciones de reproducción. Los diez casos por partición descritos abajo corresponden al commit b139b7d.

Se usó Python 3.13, torch 2.16.0+cpu y las dependencias de [Lightning](../../evals/training/lightning/README.md) en un entorno aislado. Ejecutar `python train.py data --mode smoke` desde el paquete. Con pesos aleatorios y dos capas de texto de Gemma 4, se entrenaron 1792 parámetros LoRA en diez ejemplos, se validaron otros diez y se comprobó la pérdida de una muestra tras guardar y recargar. Este ensayo utiliza bytes en vez del tokenizador real y comprueba la mecánica. No estima mejora del modelo.

El acceso directo al repositorio del modelo desde esta notebook devolvió un reinicio de conexión. No se descargaron los pesos completos. Quedan pendientes la plantilla real en preflight, el piloto de GPU, los costes y el entrenamiento completo. No se inició ninguna sesión de pago. Los modos pilot y train exigen el SHA de modelo comprobado en preflight. Ninguna orden sustituye el GGUF.

Antes de integrar un adaptador, comprobar conversión a llama.cpp y repetir el examen con el mismo protocolo. Aplicar los [criterios propuestos](P12_GEMMA_LORA.md) de 90 aciertos o más, al menos diez adicionales respecto a la base, cero lecturas indebidas o citas prematuras, 19/20 lecturas necesarias, p95 de hasta 2306,4 ms y menos de 4096 MiB. Repetir con el avatar activo y conservar las verificaciones de Rust.
