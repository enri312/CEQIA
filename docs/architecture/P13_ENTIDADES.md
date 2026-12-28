# P13 · Identidades y rechazos persistentes

28 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % del plan. Esta ampliación de P13 mantiene 17 de 20 hitos.

## Uso

1. Abrí **Flujo cognitivo → Relaciones entre recuerdos → Sugerencias locales**. Cada cita puede mostrar indicios de persona, lugar u objeto.
2. Elegí **Rechazar sugerencia → Confirmar rechazo** para ocultar ese par en ambos sentidos. Cancelar deja todo como estaba. La decisión se aplica al par de identificadores y persiste si se edita el texto de una ficha. No se extiende a fichas nuevas con contenido parecido.
3. En **Pares rechazados**, elegí **Volver a permitir → Confirmar restitución**. El par vuelve a competir con los demás por los seis lugares disponibles si cumple las reglas. Solo revisar y confirmar una relación puede crear un vínculo. Para quitar un vínculo ya aprobado se usa el retiro de relaciones.
4. **Volumen Cognitivo** muestra cantidades de fichas episódicas confirmadas con indicios y pares rechazados. Una ficha puede aportar a varias categorías. Los números son recuentos de fichas, no de individuos únicos.
5. En **Obsidian**, después de sincronizar, abrí **Memoria sincronizada → Recuerdos sincronizados → Propuestas para revisar**. En cada nota aplicable aparece **Contexto estimado**. Los rechazos se cuentan sin enlazar a la otra ficha. El índice muestra el total guardado, mientras que cada nota cuenta solo pares con ambas fichas visibles. Las decisiones se cambian en CEQIA.

## Alcance y conservación

La clasificación usa las primeras 400 unidades UTF-16 de la intención, señales como «visitar», «llamar a» y vocabulario de objetos. Compara nombres compuestos y posibles dueños. Ante indicios incompatibles, descarta la sugerencia automática y la pregunta indirecta entre esos extremos. No cambia hechos ni relaciones confirmadas. La persona conserva la opción de revisar dos fuentes manualmente. No entrena a Gemma ni requiere un modelo adicional.

Rust guarda una revisión, hasta 1.000 pares de identificadores locales y, si se indica un motivo, su categoría y las huellas de las dos citas en `memory/association-preferences-v1.json`, sin las citas. Es información privada. Para rechazar exige confirmación, revisión vigente, dos episodios distintos y citas verificables. Para deshacer permite retirar la preferencia aunque una fuente ya no exista. La escritura reemplaza el archivo de forma atómica. El panel suspende sus sugerencias si no puede consultar la lista. El sincronizador comprueba la lista antes de publicar.

## Evaluación sintética de la versión anterior

Ejecutar `node evals/memory/proposals.mjs` en la raíz con Node 26. Comparación con el motor de 6dc638f sobre los mismos pares. Los primeros cuatro grupos se usaron o revisaron durante el desarrollo. El último se agregó después de ajustar apellidos con partículas.

| Grupo | Aciertos entre relacionados antes y ahora | Falsos positivos antes | Falsos positivos ahora |
|---|---:|---:|---:|
| Desarrollo | 23/24 | 0/24 | 0/24 |
| Transferencia | 11/16 | 3/16 | 0/16 |
| Identidades | 8/8 | 5/8 | 0/8 |
| Nombres adicionales | 4/4 | 6/6 | 0/6 |
| Comprobación final | 4/4 | 4/6 | 1/6 |

El último grupo es pequeño. La precisión fue 4/5 entre propuestas y la tasa de falsos positivos 1/6 entre pares ajenos. «Contacto Luis Fernández» y «Contacto Luis Campos» se asociaron por compartir Luis sin que el clasificador reconociera el encabezado como señal de persona. Persisten seis omisiones en los dos primeros grupos. Estos resultados no estiman el rendimiento con datos personales.

## Comprobaciones en Windows

- `npm run build` y `node scripts/testing/desktop/p13-native.mjs --indirect`. Diez turnos entre Conversación y avatar con 5.000 episodios sintéticos, rechazo desde la ventana, lectura de la preferencia tras reiniciar, permisos, retiro, restauración y revisión de fuentes. Se realizó antes del ajuste final de apellidos.
- `node scripts/testing/desktop/p13-native.mjs --entities` sobre la compilación final. Con 5.000 episodios se verificaron una ficha con indicios de persona, una de lugar, cuatro de objeto y un par rechazado. Se revirtió el rechazo desde el panel sin crear una relación ni modificar las fichas.
- `node scripts/obsidian/sync.mjs --data-root <carpeta-del-ensayo>/approved` sobre la copia aprobada del primer ensayo. Se verificaron 5.000 notas y ambas fichas rechazadas sin enlaces cruzados. Se inspeccionó el Markdown generado, sin abrir el cliente de Obsidian.
- `cargo test --locked --no-default-features --lib knowledge_graph` en Backend/src-tauri dio 15 correctas y una omitida. Vitest dio 1.071 correctas y dos omitidas. `npm run test:obsidian` dio 29 correctas.

## Motivos y contexto entre conversaciones

### Qué guarda CEQIA

En **Flujo cognitivo → Sugerencias locales → Rechazar sugerencia** aparece un selector antes de confirmar. **Solo este par** conserva el comportamiento de los rechazos anteriores. Las opciones **Personas distintas**, **Lugares distintos** y **Objetos distintos** permiten reutilizar esa separación. Por ejemplo, si confirmás que Luis Fernández y Luis Campos son personas distintas, otra ficha sobre una entrega de Luis Campos puede coincidir con su contacto. Se omite el cruce con Luis Fernández. Otro Luis continúa siendo evaluado por separado.

En **Pares rechazados** se indica qué motivos están activos y cuántos pares se omitieron en la evaluación actual. **Volver a permitir** elimina también el motivo y sus huellas. El archivo privado sigue siendo el mismo. Esta versión lee el formato anterior. Antes de volver a un ejecutable anterior hay que respaldar las preferencias, ya que los lectores estrictos antiguos no admiten el campo adicional de motivos.

### Cómo se toma la decisión

1. La fuente son episodios de conversación confirmados y disponibles. Se examina la intención, sin enviar datos a un servicio externo. No se entrena al modelo ni se incorporan respuestas del modelo como hechos.
2. El reconocimiento busca una única mención compuesta, con mayúsculas y hasta tres componentes principales. Señales como «Contacto», «Lugar» u «Objeto» ayudan a identificar el tipo en otra ficha con el mismo nombre. El análisis se limita a los primeros 400 caracteres UTF-16. Una ficha ambigua o de nombre simple puede quedar solo con el rechazo específico.
3. Para reutilizar un motivo, ambas citas deben seguir disponibles y conservar sus huellas. Los nombres deben ser distintos y compatibles con la categoría. Una contradicción de tipo para el mismo nombre suspende la transferencia de esa regla. El rechazo por identificadores permanece hasta que lo deshagas.
4. El filtro compara las dos identidades sin importar el orden. Solo omite candidatos que coinciden con esa separación. Los números de omisiones corresponden a la proyección actual, no a un historial acumulado de aprendizaje.
5. El motor limita las coincidencias contextuales a seis pares y descarta los grupos con más de diez menciones. Las líneas ámbar discontinuas del **Volumen Cognitivo** tienen señal cero. Los vínculos confirmados y las rutas de actividad se contabilizan por separado. Las sugerencias no autorizan al avatar ni a Conversación a citarlas como hechos.
6. En **Obsidian → Memoria sincronizada → Recuerdos sincronizados** se proyectan los motivos activos, pares omitidos y candidatos pendientes. Las fichas muestran las coincidencias como texto sin crear enlaces wiki adicionales. La aprobación y la reversión se hacen en CEQIA.

### Evidencia local del 28 de diciembre de 2026

- **Seis casos sintéticos** distribuidos en dos casos por categoría, con 4.996 distractores y cuatro fichas relevantes en cada corrida. Se comparó el rechazo exacto con el mismo rechazo motivado. Los cruces entre identidades bajaron de 18 a 0 y se conservaron 12 coincidencias correctas para revisar. Se comprobó también que editar la cita original suspende el motivo. Este banco controlado no estima la tasa de error en datos personales.
- **Escritorio Windows** con 5.000 episodios aislados en Tauri. Tras confirmar el motivo y cerrar el primer proceso, se sustituyeron dos distractores por episodios nuevos. El segundo proceso mostró cuatro fichas con indicios de persona, un motivo activo, tres cruces omitidos, dos líneas contextuales y cero asociaciones aprobadas. Una prueba adicional confirmó la reversión del rechazo simple. Se comprobó la reversión de un motivo en Rust.
- **Bóveda de prueba** con 5.000 notas. El índice Markdown coincidió con el escritorio. No se abrió el cliente gráfico de Obsidian. Las pruebas se hicieron en el árbol local, que conserva cambios previos de NOD y otras áreas fuera de este cambio.
- **Verificación** con compilación, 1.074 pruebas de Vitest aprobadas y dos omitidas, 30 de Obsidian aprobadas y 15 del grafo Rust aprobadas con una omitida.

### Reproducción con Node 26 y Windows

Desde la raíz del proyecto, ejecutar los comandos siguientes con un directorio temporal de pruebas. En el último comando, usar la carpeta que imprime la prueba de motivos.

```powershell
npm run build
node evals/memory/context-rejections.mjs
node scripts/testing/desktop/p13-native.mjs --entities
node scripts/testing/desktop/p13-native.mjs --motives
npm run test:obsidian
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib knowledge_graph
node scripts/obsidian/sync.mjs --data-root "<carpeta del ensayo de motivos>/data"
```

Quedan por medir alias, nombres completos compartidos por distintas personas, abreviaturas y frases con varias identidades. Las coincidencias siempre requieren revisión.
