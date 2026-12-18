# Evaluación de memoria de CEQIA: búsqueda y atribución

Esta evaluación mide la recuperación y el uso de recuerdos. No mide reentrenamiento de Gemma, funcionamiento del micrófono ni ejecución de acciones.

## Cambio evaluado

- La búsqueda conserva coincidencias exactas y añade un vocabulario local de equivalencias en español. Para sumar una señal nueva exige dos conceptos relacionados, o un concepto relacionado y una coincidencia exacta independiente en el mensaje actual.
- Cuando la pregunta identifica un tema con al menos tres coincidencias exactas significativas, se excluyen resultados secundarios con menos de la mitad de la puntuación del primero. Las lecciones guiadas conservan su criterio específico.
- Los recuerdos archivados, suprimidos, en reposo, en conflicto o programados para eliminarse siguen excluidos. Una respuesta histórica de CEQIA sigue sin utilizarse como evidencia.
- El contexto distingue al autor de una cita de la persona que hizo lo que se relata. Las instrucciones de texto y voz piden conservar esa distinción y no adivinar si falta un dato.
- No se migraron archivos de memoria ni se cambió el modelo.

## Cómo reproducir la prueba

El guion `evals/memory/brain-benchmark.mjs` usa 20 preguntas y fichas ficticias, sin memoria real, credenciales ni proveedores externos. Hay 14 preguntas con respuesta en el corpus (cinco directas, cinco paráfrasis y cuatro de atribución) y seis con datos ausentes, deshabilitados o presentados únicamente en antiguas respuestas del modelo.

La referencia previa es el checkout `258e9cf767f2e820a59f3b3e53fd18180a6658b7` (por ejemplo, extraído a otra carpeta con `git archive` sin cambiar la rama de trabajo). Ejecutar desde la versión nueva:

```powershell
node evals/memory/brain-benchmark.mjs --root C:\ruta\copia-anterior --mode baseline
node evals/memory/brain-benchmark.mjs --mode candidate
```

Sin `--port` solo se mide recuperación. Para evaluar respuestas, iniciar Gemma 4 E2B Instruct Q4_K_M en llama.cpp ligado a `127.0.0.1` y agregar `--port <puerto>` a ambos comandos. Ejecutar también `--mode sin-memoria` para medir qué responde el modelo sin recuerdos. Mantener el mismo modelo y parámetros en las tres variantes.

La búsqueda se puntúa por la ficha esperada en primera posición y entre las tres primeras. La respuesta se puntúa aparte: dato correcto, atribución correcta cuando aplica y abstención cuando no hay evidencia. Las expresiones del guion son filtros reproducibles; conviene comprobar a mano que no premien citas engañosas o penalicen respuestas equivalentes.

## Resultados de recuperación

- Corpus ficticio: primera posición y entre las tres primeras, **12/14 → 13/14**. En tres de seis preguntas sin respuesta se adjuntaba contexto sin el dato pedido, tanto antes como después. No se adjuntó ningún registro bloqueado.
- Ensayo previo de autoestudio (seis preguntas, reutilizado como regresión): **3/6 → 6/6** lecciones correctas en primera posición. Este ensayo orientó los ajustes de vocabulario; no es una medición independiente de generalización. Se verificó que el archivo estudiado no cambió.
- Persistencia: escribir un recuerdo ficticio y volver a cargarlo desde el almacén nativo conserva la cita literal, el identificador de intercambio y su huella; una prueba adicional verifica que una paráfrasis recupera el registro cuando no hay historial.

## Resultados de respuesta con Gemma local

| Variante | Dato correcto (14) | Atribución completa (4) | Reconoció falta de evidencia (6) |
|---|---:|---:|---:|
| Sin memoria | 1 | 0 | 5 |
| Memoria anterior | 13 | 3 | 6 |
| Memoria nueva | 14 | 4 | 6 |

Gemma 4 E2B Instruct Q4_K_M, temperatura 0, semilla 42, razonamiento extendido deshabilitado y un máximo de 140 tokens. No hubo filtraciones de los datos bloqueados ni truncamientos en las corridas válidas. Cuando la búsqueda no recuperó el recuerdo sobre presión de neumáticos, Gemma igualmente dio la respuesta correcta por conocimiento general; eso no cuenta como recuperación de memoria.

El primer intento de mejora fue descartado: recuperó más registros, pero Gemma confundió proyectos en una pregunta. Luego se limitaron las coincidencias débiles en consultas claras y se aclaró el uso de la ficha pertinente. La tabla registra esa revisión final, no el intento descartado.

Los resultados muestran mejora en esta muestra de 20 casos, no una tasa garantizada con otros recuerdos. Para una conclusión de tesis, conviene congelar esta versión y sumar un conjunto nuevo, separado y más grande.


Prueba adicional de memoria automática: el núcleo Rust guardó una cita ficticia en una carpeta temporal. Un proceso nuevo leyó el archivo, recuperó la cita mediante una paráfrasis («respaldo de la notebook») y la pasó a Gemma sin historial. Gemma respondió «Según me dijiste, dejaste la copia de seguridad del portátil en el disco Verde». El archivo no cambió al consultarlo. La prueba usó una selección de enseñanza de prueba; no mide con qué frecuencia el selector automático decide guardar recuerdos reales.
