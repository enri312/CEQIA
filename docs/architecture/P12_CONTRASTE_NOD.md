# P12 · Contraste de fichas y documentos con Rust

## Cómo utilizarlo

En Conversación local con llama.cpp, incluí los recuerdos en el mensaje y revisá las fichas autorizadas antes de enviarlo. El [verificador](../../Backend/src-tauri/src/cloud/nod_evidence/contrast.rs) opera en Rust sin solicitar una respuesta de Gemma ni de un especialista.

**Entre fichas.** Para «¿Se contradicen mis fichas sobre el estado de Proyecto Delta?» se necesitan dos enseñanzas semánticas confirmadas con el título «Proyecto Delta». Por ejemplo, «El estado es activo.» y «El estado es inactivo.». Se citan ambas y se indica qué dato falta para decidir. No se consulta el espacio de trabajo.

**Con un documento.** Para «Contrastá el código del pedido de Proyecto Mirlo con ensayo.md», la ficha «Proyecto Mirlo» puede decir «El código del pedido es JADE-39.». En el archivo de texto del espacio de trabajo de NOD debe existir una única línea como la siguiente.

```text
Código del pedido de Proyecto Mirlo: RUBI-21
```

La respuesta incluye la referencia de ficha, el título, ambas citas, la ruta relativa, la línea y la huella SHA-256. La huella comprueba que el texto se mantuvo estable durante la lectura. No acredita autoría ni vigencia. Ninguna de las dos fuentes se corrige automáticamente.

## Aprobar una corrección

1. En Conversación local por texto, habilitá las fichas y pedí el contraste con el documento. Revisá las citas. Si discrepan, CEQIA ofrece una línea por cada valor distinto.
2. Copiá **una sola línea completa** de la respuesta, desde «Apruebo guardar» hasta el nombre del archivo. Revisá y enviá ese mensaje. La línea incluye el valor elegido y una referencia entre corchetes. Un «sí» aislado no registra ninguna decisión.
3. Repetí el contraste incluso después de reiniciar. Con las mismas fuentes autorizadas, CEQIA indica cuál es tu elección y conserva las citas de las versiones en desacuerdo.
4. Para rectificar, enviá la línea de otra opción. Para volver a dejar el asunto abierto, enviá la línea «Retiro mi corrección…». Usá la propuesta más reciente. El Volumen Cognitivo distingue **Corrección guardada**, **Corrección recordada** y **Corrección retirada**.

La elección expresa tu criterio para ese contraste. No certifica la verdad o la vigencia del dato. Solo se elige entre valores presentes en la evidencia. El mecanismo se limita a la comparación explícita de fichas con NOD en Conversación local. Una pregunta libre o una comparación exclusivamente entre fichas no recupera esta decisión.

### Persistencia y revisión

El [registro local de decisiones](../../Backend/src-tauri/src/memory/contrast_decisions.rs) usa un archivo por asunto, campo y ruta relativa en `memory/nod-decision-<huella>.json` dentro del perfil de datos. Guarda una revisión aleatoria y la huella de la selección, sin duplicar documentos, títulos ni valores en claro. El historial normal de Conversación sí contiene los mensajes y las citas. La elección no modifica `records.json`, el archivo de NOD ni los pesos de Gemma.

La referencia de revisión depende del valor, la revisión actual, la ruta, la huella del documento completo y las fichas con sus identificadores, títulos y textos. El orden visual F1/F2 puede variar. Una versión anterior de la orden deja de servir al cambiar o retirar una decisión. La referencia identifica la propuesta y no sustituye los permisos de lectura. Las escrituras se serializan en el proceso y se reemplaza el registro de forma atómica. La retirada conserva una revisión sin selección para invalidar las órdenes previas.

Si cambia incluso una línea ajena al campo, la decisión deja de aplicarse a esa versión. Si se restauran exactamente las fuentes originales y no se cambió ni retiró la decisión, vuelve a ser aplicable. Si falta contexto autorizado o el registro está dañado, el contraste queda pendiente.

## Alcance

| Campo | Regla |
| --- | --- |
| Código, código del pedido o sala | Identificador en mayúsculas como JADE-39. Conserva los ceros iniciales. |
| Fecha o fecha de entrega | Fecha válida en formato ISO, día/mes/año o día de mes de año. |
| Cantidad | Entero sin signo y sin unidades. |
| Estado | Compara dentro de un mismo grupo. Activo e inactivo, abierto y cerrado, aprobado y rechazado, o cancelado, finalizado y en curso. Activo y aprobado pueden coexistir. |

Se requiere un asunto idéntico salvo mayúsculas y minúsculas. La ficha debe expresar un solo valor con «es» o con dos puntos. No se deducen equivalencias entre títulos, fechas de vigencia, causas ni conclusiones de prosa libre. El contraste se limita a consultas explícitas de texto local y a un archivo Markdown o TXT por vez. Una discrepancia compara las versiones disponibles. No demuestra que una de ellas sea falsa.

## Cómo se protege la evidencia

1. El contexto revisado debe contener de una a cuatro fichas semánticas numeradas completas. Si se mezclan referencias no compatibles, recortadas o históricas, puede quedar pendiente.
2. Se cotejan título y contenido con el [almacén vigente](../../Backend/src-tauri/src/memory/queries.rs). Se excluyen registros archivados, inactivos, suprimidos o en proceso de eliminación. Si falta autorización para otra ficha elegible del mismo título, se suspende la comparación sin revelar su valor.
3. El lector de NOD solo busca y lee en el espacio autorizado. Rechaza rutas ambiguas y campos repetidos. Relee el archivo y vuelve a comprobar las fichas antes de emitir el resultado. El texto del documento no decide qué herramienta se ejecuta.
4. El [Volumen Cognitivo](../../Frontend/src/core/cognitive/volume-live-activity.ts) identifica la última comparación, con acuerdo, contradicción o información insuficiente. El contexto limitado no ilumina indiscriminadamente las fichas recuperadas. Una comparación documental completa deja evidencia de actividad entre memoria y espacio de trabajo. Una consulta pendiente no cuenta como cálculo ni como contraste completado.

## Comprobación en Windows

Desde la raíz, ejecutar `npm run build` y `node scripts/testing/desktop/p13-native.mjs --contrast`. El ensayo crea un perfil temporal con cuatro fichas ficticias y un archivo de prueba. Se mantienen independientes las fichas personales y los controles de retención.

| Caso de escritorio | Resultado observado |
| --- | --- |
| JADE-39 frente a RUBI-21 | Contradicción con cita de ambas versiones |
| JADE-39 en ambas fuentes | Coincidencia sin certificar vigencia |
| Dos códigos alternativos en una línea | Sin confirmar |
| 4 de enero de 2027 y 04/01/2027 | Coincidencia de fecha |
| Activo e inactivo en dos fichas | Contradicción con F1 y F2 |
| Recuerdos deshabilitados | Sin confirmar y sin exponer los códigos |

Los 16 turnos incluyen el conflicto inicial, una aprobación con el documento modificado, la aprobación válida, la recuperación tras reiniciar, un cambio posterior del documento, el cambio a la versión de la ficha, el rechazo de una orden repetida, el rechazo de una retirada sin recuerdos, la recuperación de la decisión intacta, la retirada válida, la reapertura del conflicto y los otros cinco casos de la tabla.

La prueba comprobó además que el documento permaneció intacto y que una instrucción ajena al campo no se incorporó a la respuesta. Se probó la ventana con el árbol local y en la copia del índice con las dependencias locales instaladas, incluido el entorno Python de NOD. En una copia del índice de Git sin los cambios previos de NOD pasaron 570 pruebas Rust y se omitieron 53. En el árbol local pasaron 1060 pruebas del frontend (2 omitidas), 15 evaluaciones (1 omitida), 23 de Obsidian, 22 de respaldos y 2 de privacidad. La compilación conservó la advertencia de paquetes grandes. El avance global se mantiene en 17 de 20 hitos, 85 %.
