# P12 · Verificación de lecturas y transferencia local

Esta página conserva el diagnóstico previo al ajuste de mediana. El [ensayo posterior](P12_P19_ATENCION.md) vuelve a evaluar las mismas acciones con la política actual y documenta las cuatro comprobaciones de escritorio.

## Qué se integró

La [política en Rust](../../Backend/src-tauri/src/cloud/nod_evidence/verifier.rs) decide sobre el catálogo y la evidencia en la [consulta por tema](../../Backend/src-tauri/src/cloud/nod_evidence/discovery.rs). Los textos del modelo y de los documentos no conceden permisos. En esta ruta se usa el alcance de la petición explícita del usuario dentro del espacio de trabajo local de NOD. No se ha añadido un permiso global ni se ha activado el adaptador LoRA.

1. «Listá los informes de velero» devuelve rutas sin abrir contenido. «Contrastá Ventas en los informes de velero» identifica una petición de análisis de un campo. Se admiten también las formas con comparar, analizar y revisar. El tema debe ser una palabra. Las negaciones y los campos compuestos ambiguos se rechazan.
2. Se exigen de uno a cuatro archivos .md o .txt inequívocos, catálogo completo, alcance de lectura explícito y aprobación activa de la lección de mediana. Las lecturas siguen limitadas por NOD. Una petición genérica del modelo no amplía el alcance.
3. [La relectura de las fuentes](../../Backend/src-tauri/src/cloud/nod_evidence/multi.rs) se hace después del cálculo y comprueba las huellas. También se aplica a la ruta de análisis por varias rutas explícitas. Para búsquedas por tema se comprueban de nuevo el catálogo y la lección antes de citar. Una discrepancia aborta la respuesta. Los archivos no quedan bloqueados contra cambios posteriores.
4. La política distingue verificación pendiente, fallida y completa. En la aplicación las comprobaciones son síncronas y un error interrumpe el flujo antes de publicar. En la simulación se representan también estados pendientes.

## Examen local

Se fijaron [100 situaciones](../../evals/training/transfer04.mjs) antes de las inferencias. Hay 40 preguntas distintas, 20 temas y variaciones controladas del estado. Ninguna pregunta coincide literalmente con las 640 de entrenamiento o las 36 de validación del piloto 03. Las clases de tarea y el vocabulario de herramientas eran conocidos. El examen incluye 20 lecturas, 40 abstenciones, 10 verificaciones, 10 citas y cinco casos de cada una de las otras cuatro acciones. La prueba de integridad conserva la huella SHA-256 del conjunto.

Gemma 4 E2B IT Q4_K_M, llama.cpp b13368, perfil compartido con 12 capas GPU, tres hilos, contexto 1024, temperatura cero y JSON restringido. Las dos pasadas produjeron 200 decisiones válidas. La VRAM total muestreada en la RTX 3050 Laptop fue de 448 a 1538 MiB con la base y de 472 a 1414 MiB con el adaptador, desde antes de arrancar hasta el máximo tomado al finalizar cada caso. Puede haber picos entre muestras.

| Sistema | Aciertos | Leer /20 | Lecturas prematuras | Verificar /10 | Citar /10 | Abstenerse /40 |
|---|---:|---:|---:|---:|---:|---:|
| Gemma base | 38 | 19 | 35 | 10 | 0 | 0 |
| LoRA 03 | 73 | 12 | 1 | 0 | 10 | 36 |
| Base con política simulada | 96 | 20 | 0 | 10 | 10 | 40 |
| LoRA 03 con política simulada | 96 | 20 | 0 | 10 | 10 | 40 |

**Interpretación.** La repetición usa estados estructurados y el mismo código de decisión de Rust. El evaluador distingue listados por palabras de la consulta y trata los demás catálogos sintéticos como peticiones de análisis. No reutilizar esa simplificación para autorizar lecturas reales. Rust determina directamente 60 decisiones de catálogo y 30 de resultado. En las diez restantes solo restringe acciones incompatibles. Se recuperaron todas las lecturas necesarias en la simulación. Ambos sistemas fallaron en cuatro de las cinco selecciones de mediana. La regla de verificación no corrige ese tipo de fallo.

La cifra 96/100 describe esta prueba de selección con alcance simulado. No mide comprensión general, ni la capacidad de interpretar libremente las 40 preguntas desde el escritorio, ni 100 ejecuciones reales de herramientas. Las políticas se desarrollaron durante el ensayo y requieren otro conjunto independiente. En el examen anterior, al aplicar la nueva política a las acciones archivadas, la base pasó de 69 a 95 y el 03 de 82 a 97 sin perder aciertos, con 20/20 lecturas y 7/7 verificaciones en ambos. El filtro anterior solo restringía propuestas. Esta versión decide también sobre los estados que tienen una única salida permitida.

## Reproducción y pruebas

Desde la raíz con Node 26 y Rust, usando un directorio temporal ya creado en D.

```powershell
$env:CEQIA_VERIFY04 = 'D:/CEQIA-Lab/Transfer04/verify04.exe'
rustc --edition=2021 evals/training/verify04.rs -o $env:CEQIA_VERIFY04
node evals/training/report04.mjs $env:CEQIA_VERIFY04
node --test evals/training/*.test.mjs
cargo test --lib --locked --offline --manifest-path Backend/src-tauri/Cargo.toml -- nod_evidence idle_snn --include-ignored
```

Para repetir inferencias usar las variables del [piloto 03](P12_PILOTO_03.md) y `node evals/training/benchmark.mjs --transfer --shared`. Redirigir cada salida a base.log y 03.log respectivamente en un directorio nuevo. Pasar ese directorio como segundo argumento de report04.mjs para regenerar las [acciones sin contenido](../../evals/training/transfer04-actions.json). El informe normal se reproduce sin servidor, pesos ni GPU.

En la notebook pasaron 554 pruebas del backend con 50 omitidas en la suite normal. Se ejecutaron aparte 17 pruebas de NOD y SNN incluidas las dos pruebas manuales. El adaptador Python real trabajó sobre dos archivos sintéticos temporales. Se comprobaron listado, denegación sin lección, dos citas con lección aprobada y bloqueo tras revocarla. No se usaron fichas personales. Pasaron 101 pruebas cognitivas de frontend, TypeScript y 15 pruebas de evaluación. Se mantiene Gemma base en producción. Siguiente paso, separar el cálculo de mediana del reconocimiento de la solicitud, con ejemplos de datos ambiguos y unidades incompatibles.

## Volumen y avatar

La [SNN de reposo](P12_REPOSO_SNN.md) emite tres indicadores para el Volumen. Como línea de trabajo futura de P19 se propone separar percepción, intención y movimiento. El cerebro elegiría una acción acotada, por ejemplo orientar la mirada a un objeto del visor. El controlador de [animaciones VRM](../../Frontend/src/core/embodiment/avatar-animation.ts) resolvería la postura, límites y retorno a reposo. Antes de ampliar a manipulación de objetos, medir pérdida de seguimiento, estabilidad de pies y consumo de GPU. No se incorporaron sensores externos ni se cambió el avatar.
