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

## Ejecución pendiente en Lightning AI

Seguí la [guía del paquete](../../evals/training/lightning/README.md) en un [Studio privado](https://lightning.ai/docs/platform/build/ai-studio). Antes de activar una GPU, comprobá su coste y los límites de la cuenta. El modo preflight resuelve la revisión del [modelo de Google](https://huggingface.co/google/gemma-4-E2B-it), carga el modelo y valida la plantilla sobre las 1440 secuencias. El piloto exige el SHA validado. La notebook local recibió una desconexión al consultar Hugging Face y no dispone de los pesos completos de entrenamiento. No se subieron archivos ni se inició una máquina remota.

Conservá run.json y el adaptador para reproducir la prueba. El informe registra la revisión, la versión de torch, los índices seleccionados, las huellas, la duración y la memoria máxima asignada por PyTorch. Comprobá que se completen cinco pasos, que la pérdida sea finita y que la recarga la reproduzca. Una variación de pérdida con esta muestra pequeña no basta para adoptar un adaptador. Verificá por separado la conversión a llama.cpp y el banco de decisiones bajo las mismas condiciones de la referencia. Rust conserva la autorización final de herramientas.
