# P12 · Contraste de fichas y documentos con Rust

## Cómo utilizarlo

En Conversación local con llama.cpp, incluí los recuerdos en el mensaje y revisá las fichas autorizadas antes de enviarlo. El [verificador](../../Backend/src-tauri/src/cloud/nod_evidence/contrast.rs) opera en Rust sin solicitar una respuesta de Gemma ni de un especialista.

**Entre fichas.** Para «¿Se contradicen mis fichas sobre el estado de Proyecto Delta?» se necesitan dos enseñanzas semánticas confirmadas con el título «Proyecto Delta». Por ejemplo, «El estado es activo.» y «El estado es inactivo.». Se citan ambas y se indica qué dato falta para decidir. No se consulta el espacio de trabajo.

**Con un documento.** Para «Contrastá el código del pedido de Proyecto Mirlo con ensayo.md», la ficha «Proyecto Mirlo» puede decir «El código del pedido es JADE-39.». En el archivo de texto del espacio de trabajo de NOD debe existir una única línea como la siguiente.

```text
Código del pedido de Proyecto Mirlo: RUBI-21
```

La respuesta incluye la referencia de ficha, el título, ambas citas, la ruta relativa, la línea y la huella SHA-256. La huella comprueba que el texto se mantuvo estable durante la lectura. No acredita autoría ni vigencia. Ninguna de las dos fuentes se corrige automáticamente.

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

La prueba comprobó además que el documento permaneció intacto y que una instrucción ajena al campo no se incorporó a la respuesta. Se probó la ventana con el árbol local. En una copia del índice de Git sin los cambios previos de NOD pasaron 568 pruebas Rust y se omitieron 53. En el árbol local pasaron 1060 pruebas del frontend (2 omitidas), 15 evaluaciones (1 omitida), 23 de Obsidian, 22 de respaldos y 2 de privacidad. La compilación conservó la advertencia de paquetes grandes. El avance global se mantiene en 17 de 20 hitos, 85 %.
