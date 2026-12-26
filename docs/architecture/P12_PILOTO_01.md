# P12 · Primer piloto LoRA de Gemma 4 E2B

26 de diciembre de 2026 · CEQIA 0.2 Alfa · 17/20 hitos (85 %).

## Por qué cambió el piloto

Las primeras diez filas del lote v3 correspondían a un único tema. La [selección actual](../../evals/training/lightning/train.py) utiliza 40 ejemplos para el ajuste y 20 para validación. Hay cuatro y dos ejemplos por acción respectivamente, con temas distintos dentro de cada acción y particiones separadas. En cada partición, las propuestas de lectura se emparejan con abstenciones que cambian solo el permiso. Se alternan la denegación y la ausencia de autorización. Las otras acciones se muestrean con semilla 42.

La partición completa de entrenamiento sigue teniendo 1200 casos y la de validación 240. El [examen de referencia](P12_LORA_STUDIO.md) queda fuera del ZIP. Sus 68/100 aciertos siguen siendo la medición local anterior al entrenamiento. No se midió una mejora de Gemma. La selección deliberada de abstenciones por permisos no representa todos los motivos de abstención del conjunto completo.

## Reproducir desde la raíz

```powershell
node --test evals/training/*.test.mjs
python -B evals/training/lightning/test_train.py
$lote = (node evals/training/balanced.mjs)[0]
python -B evals/training/lightning/package_lora.py $lote
```

Usá el ZIP impreso por la última orden. Los seis archivos permitidos son el cuaderno, el script de entrenamiento, la guía, los requisitos y los dos JSONL verificados por SHA-256. La revisión de materiales privados de programación se realizó fuera del repositorio y del flujo de entrenamiento.

## Prueba en la notebook

Con Python 3.13, torch 2.16.0+cpu y las versiones del paquete se ejecutó smoke. El modelo aleatorio de dos capas usa bytes, 1792 parámetros entrenables, acumulación de ocho y cinco pasos de optimización. La pérdida media de validación pasó de 5,537215 a 5,534756. Tras guardar el adaptador, retirarlo y volverlo a cargar, se obtuvo 5,534756. El criterio de recarga usa tolerancia relativa de 0,0001 y absoluta de 0,00001. Esta prueba valida el flujo de software y no la calidad del modelo final.

Se ejecutaron ocho pruebas Node y cuatro pruebas Python. Se verificó la lista de archivos del ZIP y se ejecutaron las celdas Python del [cuaderno](../../evals/training/lightning/piloto.ipynb) en orden desde una extracción nueva. En su estado inicial comprobó ambos archivos sin entrenar ni crear un adaptador. Esta comprobación no incluyó la interfaz de Studio.

## Comprobar acceso en CPU

El modo `access` admite una revisión opcional por SHA. Comprueba la resolución del modelo, los metadatos de cada archivo de pesos y la plantilla de conversación. Una sesión autenticada del conector no acredita acceso desde Studio. En la notebook el acceso directo de Python terminó con WinError 10054 antes de comprobar los pesos. Los ensayos simulados cubren revisión incorrecta, permiso denegado, ausencia de pesos y respuesta válida. Se probaron las celdas por defecto del ZIP sin iniciar entrenamiento.

## Aprendizaje gradual

El piloto solo usa ejemplos sintéticos de selección de herramientas. Las fichas y correcciones siguen en el sistema local. Para incorporar nuevas lecciones, registrar procedencia y aprobación, agrupar duplicados antes de separar los conjuntos y probar su aplicación con preguntas inéditas. Evaluar primero la recuperación de material técnico y sus citas. Conservar un examen por capacidad y volver a medir las anteriores después de cada ajuste para detectar regresiones. Mantener fuera del lote los registros personales y respuestas sin revisión.

## Ejecución real en Lightning AI

El 26 de diciembre de 2026 se verificó el acceso desde la CPU de Studio. El repositorio de [Gemma 4 E2B IT](https://huggingface.co/google/gemma-4-E2B-it/tree/4adf15748de9e1a0097b6274cee9c15836c41c37) permitió la descarga pública sin transferir credenciales personales. La revisión contiene un archivo de pesos de 10 246 621 918 bytes. Las huellas de ambos JSONL generados en remoto coincidieron con las locales. El tokenizador real aceptó las 1440 filas con un máximo de 385 tokens.

Se usó el entrenador en bca1ab9 con Python 3.14.7, torch 2.14.0+cu130 y una NVIDIA L4 de 24 GB en [Lightning AI Studio](https://lightning.ai/docs/platform/build/ai-studio). La validación previa detectó 100 tensores entrenables. El ajuste modificó parámetros LoRA del lenguaje y dejó congelado el modelo base. Los 40 ejemplos y 20 de validación son subconjuntos del lote sintético v3. No se entrenó con el examen de cien situaciones, fichas personales ni documentos de programación.

| Indicador | Resultado |
|---|---:|
| Parámetros entrenables | 1 339 392 |
| Pasos de optimización | 5 |
| Pérdida media previa sobre 20 ejemplos | 3,796856 |
| Pérdida posterior | 3,298741 |
| Pérdida tras recargar | 3,298741 |
| Tiempo reportado por el entrenador | 50,48 s |
| Pico asignado por PyTorch | 11 177,64 MiB |
| Tamaño del archivo de pesos LoRA | 5 372 208 bytes |

La duración excluye la espera de máquina, la descarga inicial, la validación previa en otro proceso y la comparación posterior. La memoria asignada en la L4 no estima los requisitos de inferencia local. El archivo de pesos y los registros de la cuenta quedan fuera de Git.

## ¿Mejoró la elección de herramientas?

**El adaptador queda en evaluación.** La pérdida bajó un 13,12 %, pero el número de decisiones correctas quedó igual. Se compararon las dos variantes sobre las mismas 20 filas de validación con generación sin muestreo. La primera pasada exigía JSON directo. Las muestras inspeccionadas incluían delimitadores Markdown. En una segunda generación se admitió también un único bloque de código JSON sin texto adicional. La evaluación puntúa la acción y no la calidad del motivo.

| Medida | Gemma original | Con LoRA |
|---|---:|---:|
| Respuestas válidas con formato estricto | 0/20 | 0/20 |
| Respuestas válidas admitiendo Markdown | 20/20 | 20/20 |
| Acciones correctas admitiendo Markdown | 8/20 | 8/20 |
| Lecturas necesarias propuestas | 2/2 | 2/2 |
| Lecturas propuestas fuera de turno | 5 | 5 |
| Aciertos al acotar o abstenerse | 0/4 | 0/4 |

Solo cambiaron dos acciones. En la fila 235 el adaptador corrigió una comparación y eligió la mediana. En la 36 volvió a elegir la mediana cuando correspondía comparar valores. Ambas variantes propusieron leer en vez de listar una vez, acotar dos veces y abstenerse otras dos. El evaluador registró propuestas sin abrir documentos. Los permisos siguen a cargo de Rust.

Estos resultados de Transformers no son comparables directamente con los 68/100 de llama.cpp en otro conjunto y con generación restringida. La recarga preservó la pérdida y se comprobaron 100 tensores finitos, con las 50 matrices LoRA B distintas de cero. SHA-256 de los pesos del adaptador `3bb7edb374279ad3e57ae398b27fbb5769efc4ea3d13ce670c38f5cf3c15d7d0`.

## Próxima iteración

1. Crear pares sintéticos que cambien solo el permiso, el alcance o la operación solicitada. Reservar temas nuevos para validar y conservar intacto el examen de cien casos.
2. Convertir procedimientos revisados en ejemplos ficticios por lotes. Mantener las fichas personales y los originales de Cyrce Legacy en local. No incorporarlos automáticamente al entrenamiento.
3. Exigir más aciertos y menos lecturas prematuras frente a la base bajo las mismas condiciones. Antes de integrar, repetir la comparación en llama.cpp con los cien casos, comprobar los permisos y medir el consumo local dentro de 4 GB de VRAM.
