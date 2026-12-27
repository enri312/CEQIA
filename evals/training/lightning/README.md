# CEQIA · Piloto LoRA en Lightning AI Studio

Trabajá en un Studio privado, primero en CPU. Descomprimí el paquete en un directorio vacío. Contiene este documento, train.py, requirements.txt, piloto.ipynb y dos JSONL sintéticos en data. No necesitás clonar el proyecto ni subir conversaciones, registros, GGUF, resultados o preguntas del examen.

## Cuaderno o terminal

Abrí piloto.ipynb en la carpeta descomprimida para usarlo por etapas. Con las opciones predeterminadas solo se verifican las huellas. Instalá las dependencias desde la terminal del mismo entorno antes del ensayo de CPU. Las órdenes de abajo son la alternativa por terminal. No hace falta ejecutar las dos rutas.

## Preparación

Usá un entorno aislado de Python 3.13 con PyTorch y CUDA compatibles con la máquina. El ensayo local usó torch 2.16.0+cpu. Conservá la instalación de PyTorch con soporte de GPU del Studio para las fases CUDA. Revisá el coste y el espacio disponible antes de cambiar de máquina.

```bash
python train.py data
python -m pip install -r requirements.txt
python -m pip check
python train.py data --mode smoke
```

La primera orden solo comprueba los archivos y sus huellas. La segunda instala las bibliotecas de entrenamiento. smoke usa un Gemma 4 diminuto aleatorio, codificación por bytes y 40 ejemplos de entrenamiento y 20 de validación. Descarta ese adaptador para uso real.

## Acceso antes de alquilar GPU

En CPU, ejecutá `python train.py data --mode access`. Consulta los metadatos de cada archivo de pesos sin descargar los tensores, descarga el tokenizador y comprueba la plantilla sobre las 1440 filas. Una respuesta correcta no garantiza que se pueda terminar la descarga. Si falla, resolvé primero la conectividad o el permiso. Fijá el SHA que devuelve en la variable REVISION.

## GPU y modelo completo

Elegí una GPU con BF16 y memoria suficiente. Como punto de partida, probá 24 GB o más y verificá el consumo real. Es una estimación. La compatibilidad y la memoria de entrenamiento están pendientes. Si el repositorio de Hugging Face requiere acceso, gestioná los permisos en tu cuenta y usá los secretos privados del entorno. Nunca escribas tokens en el código o el paquete.

```bash
export REVISION=REEMPLAZAR_POR_SHA
python train.py data --mode preflight --revision "$REVISION"
```

Descarga google/gemma-4-E2B-it, resuelve su revisión, valida las capas y comprueba la plantilla y el límite de 1024 tokens en los 1440 ejemplos. Detenete si falla. Si termina, copiá el SHA impreso de 40 caracteres.

```bash
python train.py data --mode pilot --revision "$REVISION"
```

El piloto usa cuatro ejemplos por acción para entrenar y dos por acción para validar. Selecciona temas diferentes dentro de cada acción. Los casos read_file y abstener forman pares con permiso concedido, ausente o denegado. Son cinco pasos del optimizador. El informe run.json conserva índices, semilla, consumo máximo asignado por PyTorch, duración, pérdida previa, posterior y al recargar. La memoria asignada por PyTorch no incluye todo el uso del sistema. La pérdida no mide la precisión de selección de herramientas. Revisá memoria, pérdida finita, artefactos y presupuesto antes de decidir si ejecutar la época completa, que parte otra vez del modelo base.

```bash
python train.py data --mode train --revision "$REVISION"
```

Cada ejecución usa una carpeta nueva adapter-*. Guardá el adaptador, su configuración y run.json. Detené la máquina al terminar. No se publica ningún resultado automáticamente. Las bibliotecas pueden acceder a la red para resolver el modelo.

## Comparación opcional del piloto

El archivo compare.py está versionado en el repositorio aparte del ZIP. Desde la carpeta que contiene train.py, ejecutá `python compare.py data RUTA_DEL_ADAPTADOR` con el modelo en caché. Compara generación sin muestreo en las mismas veinte preguntas de validación, sin proporcionar las respuestas esperadas. Exige JSON con acción exacta y motivo no vacío. La ejecución predeterminada escribe comparison.json. Para medir por separado el efecto del formato, repetí con `--allow-markdown`. Esta segunda ejecución escribe markdown.json y acepta también un único bloque delimitado con la etiqueta json, sin comentarios externos. La comparación es exploratoria, diferente del examen local de cien casos y del formato restringido de llama.cpp.

## Alcance

LoRA de rango 8, alfa 16 y dropout 0,05 en q_proj y v_proj del lenguaje. Una época de 1200 ejemplos en orden barajado, una secuencia por paso, acumulación de ocho, AdamW a 0,0001 y semilla 42. La pérdida se limita a la respuesta del asistente. Los 240 ejemplos de validación miden pérdida media por secuencia. El examen de cien situaciones queda fuera del paquete.

La validación técnica de CPU no certifica que el adaptador sea convertible o compatible con el GGUF en llama.cpp. Verificar exportación, plantilla, revisión y calidad en la notebook antes de cualquier integración. No reemplazar el modelo de producción.

[Guía de Studio](https://lightning.ai/docs/platform/build/ai-studio) · [Modelo oficial](https://huggingface.co/google/gemma-4-E2B-it)

## Auditoría del piloto

Ejecutar `compare.py` primero en modo estricto y después con `--allow-markdown` genera por separado `comparison.json` y `markdown.json`. Con ambos junto a `run.json`, ejecutar desde la raíz `python -B evals/training/lightning/report_pilot.py RUTA_LOTE RUTA_ADAPTADOR`. No requiere GPU. Comprueba las huellas del lote, selección, orden y etiquetas antes de contar aciertos, correcciones y retrocesos. Ver [resultados del piloto](../../../docs/architecture/P12_PILOTO_01.md).

El [piloto 02](../../../docs/architecture/P12_PILOTO_02.md) usa `pilot02.py` con el mismo lote verificado. Para reproducirlo desde un directorio independiente se necesitan también `compare.py` y `train.py` de la misma revisión. El ZIP del piloto 01 no incluye estas herramientas.

El [piloto 03](../../../docs/architecture/P12_PILOTO_03.md) reutiliza el lote y los módulos anteriores. Desde la raíz, ejecutar `python -B evals/training/lightning/pilot03.py RUTA_LOTE --mode check` para verificar los 640 ejemplos y los 36 de validación. Usar `--mode smoke` para la prueba reducida y reservar `--mode pilot03` para el entrenamiento con GPU autorizado. Este último también compara y empaqueta el resultado.
