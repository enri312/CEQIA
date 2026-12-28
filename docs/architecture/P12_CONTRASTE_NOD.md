# P12 · Contraste de fichas y documentos con Rust

## Cómo utilizarlo

En Conversación local con llama.cpp, incluí los recuerdos en el mensaje y revisá las fichas autorizadas antes de enviarlo. El [verificador](../../Backend/src-tauri/src/cloud/nod_evidence/contrast.rs) opera en Rust sin solicitar una respuesta de Gemma ni de un especialista.

**Entre fichas.** Para «¿Se contradicen mis fichas sobre el estado de Proyecto Delta?» se necesitan dos enseñanzas semánticas confirmadas con el título «Proyecto Delta». Por ejemplo, «El estado es activo.» y «El estado es inactivo.». Se citan ambas y se indica qué dato falta para decidir. No se consulta el espacio de trabajo.

**Con un documento.** Para «Contrastá el código del pedido de Proyecto Mirlo con ensayo.md», la ficha «Proyecto Mirlo» puede decir «El código del pedido es JADE-39.». En el archivo de texto del espacio de trabajo de NOD debe existir una única línea como la siguiente.

```text
Código del pedido de Proyecto Mirlo: RUBI-21
```

La respuesta incluye la referencia de ficha, el título, ambas citas, la ruta relativa, la línea y, en el registro técnico, la huella SHA-256. La huella comprueba que el texto se mantuvo estable durante la lectura. No acredita autoría ni vigencia. Ninguna de las dos fuentes se corrige automáticamente.

## Aprobar una corrección

1. En Conversación local por texto, habilitá las fichas y pedí el contraste con el documento. Revisá las citas. Si discrepan, CEQIA ofrece una línea por cada valor distinto.
2. Copiá **una sola línea completa** de la respuesta, desde «Apruebo guardar» hasta el nombre del archivo. Revisá y enviá ese mensaje. La línea incluye el valor elegido y una referencia entre corchetes. Un «sí» aislado no registra ninguna decisión.
3. Repetí el contraste incluso después de reiniciar. Con las mismas fuentes autorizadas, CEQIA indica cuál es tu elección y conserva las citas de las versiones en desacuerdo.
4. Para rectificar, enviá la línea de otra opción. Para volver a dejar el asunto abierto, enviá la línea «Retiro mi corrección…». Usá la propuesta más reciente. El Volumen Cognitivo distingue **Corrección guardada**, **Corrección recordada** y **Corrección retirada**.

La elección expresa tu criterio para ese contraste. No certifica la verdad o la vigencia del dato. Solo se elige entre valores presentes en la evidencia. Para crear, sustituir o retirar la decisión se mantiene la orden explícita. Una pregunta normal solo puede consultar.

## Preguntar sin indicar el documento

En Conversación local por texto, con los recuerdos habilitados, probá «¿Cuál es el código del pedido del Proyecto Mirlo?» o «Recordame el código del pedido de Proyecto Mirlo». En la prueba, la respuesta seleccionó **RUBI-21** por la corrección aprobada, citó la ficha F1 que decía JADE-39 y el documento ensayo.md, línea 2, que decía RUBI-21. La huella del documento se conserva internamente. El Volumen indica **Corrección verificada en Conversación**.

La [consulta en Rust](../../Backend/src-tauri/src/cloud/nod_evidence/contrast/recall.rs) reconoce preguntas por los campos de la tabla y fórmulas como «decime», «recordame» o «cuál era». «Mi proyecto» y «nuestro proyecto» requieren un único proyecto y campo compatibles en las fichas revisadas de ese turno. Para «el código de nuestro proyecto» también se admite un código del pedido si es la única interpretación y se especifica ese campo en la respuesta. Si hay varios, hay que precisar el asunto. «Era» recupera la elección actual, sin reconstruir una fecha pasada. Las paráfrasis fuera de estos patrones siguen el flujo habitual. La lectura también funciona en el chat de texto del avatar. Quedan fuera la voz, la visión y los proveedores remotos.

1. Rust busca decisiones por la huella del asunto y el campo. Los registros anteriores carecen de esa huella adicional y se cotejan por la huella de la ruta completa, sin migrar ni reescribir los originales.
2. Comprueba las fichas autorizadas y pide a NOD el catálogo de metadatos. Solo abre el archivo de texto cuya ruta concuerda con la decisión activa. Si el catálogo está incompleto, falta el archivo, hay varias coincidencias o se supera el límite de 10 000 registros, pide un contraste explícito. Con registros antiguos que no se pueden vincular puede abstenerse también en otras consultas.
3. Relee el documento y revisa otra vez las fichas. Si la evidencia cambió y continúa el desacuerdo, cita las versiones actuales y deja de aplicar la selección anterior. Si las fuentes ahora coinciden, informa la coincidencia sin atribuirla a la corrección. Sin autorización o con una decisión retirada, no devuelve los valores por esta vía.
4. La verificación acredita que las fuentes observadas siguen respaldando el uso de la elección. Una modificación externa que nadie documentó queda fuera de esta comprobación. No hay entrenamiento ni llamadas a un modelo adicional.

## Recordar una corrección desde el avatar

1. Aprobá la elección en Conversación y mantené los recuerdos habilitados. El visor solo consulta.
2. En el chat del avatar escribí «Recordame lo que corregimos» o «Recordame el código que corregimos». Revisá las fichas y autorizá la consulta de recuerdos y NOD. La decisión persiste al cerrar y abrir CEQIA.
3. Rust identifica una única elección activa entre las fichas revisadas y coteja otra vez las fuentes antes de responder. Si hay varias candidatas, indicá el proyecto y el campo. Con más de cuatro fichas estructuradas elegibles Rust filtra primero las decisiones aprobadas. Si aún quedan más de cuatro candidatas, pedí un campo y un proyecto concretos. Podés usar la pregunta explícita por proyecto.

Las referencias «hoy» y «ayer» usan el día local en que se aprobó la selección. Es la fecha de aprobación, independiente de la fecha del documento. Una aprobación sin fecha no responde a esos filtros. Para registros antiguos sin huella de asunto usá el asunto y campo explícitos. Solo se conserva la decisión actual por contraste. Esta función no reconstruye versiones retiradas ni busca libremente en todo el historial.

La recuperación usa Rust y NOD sin inferencia. Gemma 4 E2B sigue como modelo principal. La revisión especializada de identificadores puede ejecutar LFM3 1.7B y Qwen 3.5 4B de forma secuencial si están disponibles y hay recursos. La instalación de los modelos no implica que estén cargados.

## Recuperación entre cientos de fichas

Para «Recordame lo que corregimos», el frontend excluye fichas inactivas, automáticas y de Autoestudio. Cuando hay más de cuatro candidatas envía al backend local los pares de título y campo. Rust recorre los registros de decisiones y forma un conjunto de huellas activas en memoria. Devuelve las posiciones compatibles con la fecha solicitada. Solo esas candidatas entran en la revisión. Después de autorizar, se vuelven a comprobar el registro, las fichas y el documento. El filtro acepta hasta 10 000 pares, pero la medición de escritorio cubre 1.000. No hay una base vectorial ni se entrena el modelo.

En Windows se añadieron 996 enseñanzas de cantidad a las cuatro fichas del ensayo. Los 27 turnos de Conversación y visor, con reinicio, terminaron con cero solicitudes de generación en ambos procesos. La prueba adicional de Rust colocó la ficha correcta en la posición 368 entre 501 títulos para el mismo campo.

### Medición de los modelos

El Volumen Cognitivo muestra intentos de generación HTTP de la sesión de CEQIA, separados del intervalo de actividad de cinco minutos. Cuenta las solicitudes en primer plano y de Autoestudio a Gemma, y las de revisión a LFM3 y Qwen. El primer número se reinicia al cerrar el proceso. El segundo conserva el [total del perfil](P13_VINCULOS_USO.md). No cuenta consultas de estado, tokens, tiempo de GPU ni ejecuciones ajenas al motor integrado. Un intento puede fallar.

En una prueba independiente, desde Backend/src-tauri, ejecutar `cargo test --locked --no-default-features --lib live_three_model_budget -- --ignored --nocapture` con los tres modelos instalados y el motor libre. Se observaron dos solicitudes a Gemma, una a LFM3 y una a Qwen. Los especialistas coincidieron en GIRASOL-39 [F1]. El registro de la prueba indicó GPU para ambos y 7,51 s y 6,60 s respectivamente. La secuencia se solicita expresamente y no estima el reparto cotidiano.

### Citas y Obsidian

La presentación de Conversación, el historial y el chat del avatar omiten líneas técnicas SHA-256 completas. Rust conserva las huellas para verificar la fuente. En las notas administradas, la siguiente sincronización pliega el JSON técnico en la vista de lectura de Obsidian. Se conserva la URL de la lección. El modo fuente aún contiene los datos técnicos. Las pruebas se hicieron con una bóveda aislada, sin sincronizar datos personales ni modificar notas manuales.

### Persistencia y revisión

El [registro local de decisiones](../../Backend/src-tauri/src/memory/contrast_decisions.rs) usa un archivo por asunto, campo y ruta relativa en `memory/nod-decision-<huella>.json` dentro del perfil de datos. Los registros nuevos guardan una revisión aleatoria, la huella del asunto y campo y la huella de la selección, sin duplicar documentos, títulos ni valores en claro. El historial normal de Conversación sí contiene los mensajes y las citas. La elección no modifica `records.json`, el archivo de NOD ni los pesos de Gemma.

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

Desde la raíz, ejecutar `npm run build` y `node scripts/testing/desktop/p13-native.mjs --contrast --thousand`. El ensayo crea un perfil temporal con 1.000 fichas ficticias y un archivo de prueba. Se mantienen independientes las fichas personales y los controles de retención.

| Caso de escritorio | Resultado observado |
| --- | --- |
| JADE-39 frente a RUBI-21 | Contradicción con cita de ambas versiones |
| JADE-39 en ambas fuentes | Coincidencia sin certificar vigencia |
| Dos códigos alternativos en una línea | Sin confirmar |
| 4 de enero de 2027 y 04/01/2027 | Coincidencia de fecha |
| Activo e inactivo en dos fichas | Contradicción con F1 y F2 |
| Recuerdos deshabilitados | Sin confirmar y sin exponer los códigos |

De los 23 turnos originales, siete prueban las preguntas naturales con la elección del documento tras reiniciar, un archivo modificado, un archivo ausente, la memoria desactivada, la elección de la ficha, una pregunta abreviada y una decisión retirada. Los otros 16 incluyen el conflicto inicial, una aprobación con el documento modificado, la aprobación válida, la recuperación tras reiniciar, un cambio posterior del documento, el cambio a la versión de la ficha, el rechazo de una orden repetida, el rechazo de una retirada sin recuerdos, la recuperación de la decisión intacta, la retirada válida, la reapertura del conflicto y los otros cinco casos de la tabla.

La prueba comprobó además que el documento permaneció intacto y que una instrucción ajena al campo no se incorporó a la respuesta. La prueba local ampliada agrega cuatro turnos tras reiniciar. La aprobación de hoy se recuperó, la consulta por ayer se abstuvo y el avatar citó ambas fuentes antes de reabrir la discrepancia al cambiar el archivo. No se simuló un día transcurrido. Windows denegó temporalmente un reemplazo del historial en una ejecución inicial. Se añadieron cuatro reintentos acotados y una prueba con un bloqueo real del archivo. En una copia del índice de Git sin los cambios previos de NOD pasaron 575 pruebas Rust y se omitieron 53. En el árbol local pasaron 1063 pruebas del frontend (2 omitidas), 15 evaluaciones (1 omitida), 25 de Obsidian, 22 de respaldos y 2 de privacidad. La compilación conservó la advertencia de paquetes grandes. El avance global se mantiene en 17 de 20 hitos, 85 %.
