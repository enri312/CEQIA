# P13 · Memoria asociativa, Obsidian y uso de modelos

## Consultar una asociación

Desde Flujo cognitivo, revisá las citas de dos episodios y confirmá la relación. En Conversación o en el chat del avatar, con los recuerdos activos, probá «¿Qué recuerdos están relacionados con Aurora?». Revisá las dos fichas antes de enviar.

La búsqueda admite una palabra de 2 a 60 letras o cifras. El título de un extremo basta para encontrar el otro a través de una relación directa aprobada y vigente. La revisión se limita a cuatro fichas. Cuando hay más, CEQIA pide precisar el tema. Rust vuelve a comprobar las dos referencias, sus versiones y las citas al responder. Un vínculo expresa asociación, sin certificar la veracidad del episodio ni implicar causalidad. La búsqueda puede continuar hasta una segunda relación aprobada.

## Conexiones indirectas

1. En Conversación o en el visor escribí «¿Qué recuerdos están relacionados con notebook?». El [vocabulario común](../../Frontend/src/core/memory/association-terms.json) contiene ocho grupos explícitos de equivalencias y variantes. Se buscan palabras completas en títulos. Por ejemplo, «portátil» puede iniciar la búsqueda de «notebook». Una coincidencia léxica por sí sola nunca crea una asociación.
2. El frontend expande las relaciones activas hasta dos pasos y muestra como máximo cuatro fichas para revisar. Ante demasiadas opciones, pide precisar el tema. Rust vuelve a validar ambas citas de cada vínculo, sus versiones y la autorización del turno.
3. Si A y B están relacionados y B y C también, la respuesta identifica B como intermediario. Cita A–B y B–C. Esa ruta no prueba causalidad ni permite afirmar una relación directa entre A y C. Al retirar B–C desaparece la explicación indirecta y se conserva A–B.
4. Abrí la nota inicial en la carpeta «Memoria sincronizada» de Obsidian. «Conexiones indirectas» muestra hasta doce rutas por nota con un enlace al intermediario. El último título aparece en texto plano para evitar que el grafo dibuje una conexión directa sin aprobar. Seguí los enlaces directos desde la nota intermedia. «Términos de búsqueda relacionados» permite encontrar notas vinculadas por las variantes del vocabulario.

Para sincronizar una vez usá `npm run obsidian:sync`. En modo `npm run obsidian:watch` se revisan los metadatos de las fuentes cada dos segundos. Si no cambian, el proceso espera un minuto desde la última sincronización para repetir el recorrido completo. Así se detectan también cambios internos en subcarpetas. El intervalo no garantiza entrega en dos segundos. El costo de generar y comprobar la bóveda se suma a la espera.

### Prueba de 5.000 episodios

En la notebook Windows, después de `npm run build`, se ejecutó `node scripts/testing/desktop/p13-native.mjs --indirect`. La prueba usa el backend de aprobación por IPC, dos relaciones y 4.997 distractores. Tres procesos de escritorio completaron diez turnos con memoria activa, desactivada, vínculo retirado, vínculo restaurado y fuente modificada. El visor y Conversación encontraron «Equipo portátil Aurora» y llegaron a la revisión del ventilador por «Aurora y el registro Cedro». La prueba de regresión de Rust comprueba que se excluya un tercer salto.

En el perfil aislado de aprobación se generaron 5.000 notas Markdown. La actualización tras cambiar el intermediario retiró la ruta en 6,414 s. Restaurar los datos originales la recuperó en 5,913 s. Una repetición sin cambios tardó 3,932 s y no reescribió las notas. Son observaciones individuales del sincronizador. No se midió el tiempo de renderizado de Obsidian. La bóveda personal quedó intacta.

El tamaño del ensayo mide recuperación entre episodios, no 5.000 asociaciones aprobadas. El diario admite 1.000 revisiones. No se evaluó comprensión semántica abierta. Las equivalencias son reglas editables y los vínculos necesitan aprobación humana.

## Enlaces de Obsidian

Rust prepara una copia derivada en `memory/obsidian-links-v1.json` al arrancar, guardar recuerdos o cambiar relaciones. Contiene las huellas de los identificadores aprobados y el estado de las fuentes. El sincronizador comprueba la huella de los registros, la cadena de revisiones y las relaciones activas antes de añadir enlaces recíprocos bajo «Vínculos aprobados en CEQIA». Si el archivo de registros cambia antes de actualizar la copia, se omiten los enlaces hasta regenerarla y sincronizar nuevamente. La sincronización sigue siendo de CEQIA hacia Obsidian. Los enlaces manuales no confirman relaciones en CEQIA.

## Contadores de generación

El Volumen Cognitivo muestra sesión/total para Gemma, LFM3 y Qwen. El total comienza con el primer uso de esta versión y se guarda por perfil en `model-requests-v1.json`, un arreglo de tres enteros en ese orden. No se guardan preguntas ni respuestas en ese archivo. El escritor usa un bloqueo de archivo y reemplazo atómico. Una lectura corrupta conserva el archivo y hace que el total figure como no disponible. Un error de escritura no interrumpe el modelo y puede dejar intentos sin contabilizar.

Se cuentan intentos de generación del motor integrado. El contador de sesión vuelve a cero al reiniciar. Los totales no miden tokens, duración, aciertos ni actividad anterior a la instalación.

## Pruebas en Windows

- Desde Backend/src-tauri, `cargo test --locked --no-default-features --lib live_three_model_budget -- --ignored --nocapture` registró 2 solicitudes de Gemma, 1 de LFM3 y 1 de Qwen en un perfil temporal. Ambos especialistas devolvieron GIRASOL-39 con F1. La prueba dirigida no estima el uso cotidiano.
- Desde la raíz, ejecutar `npm run build`. Para reproducir la comprobación de persistencia, asignar a `CEQIA_TEST_USAGE_FILE` la ruta del archivo de contadores de ese ensayo. El arnés copia únicamente los contadores a un perfil de prueba. Sin esa variable espera ceros.
- `node scripts/testing/desktop/p13-native.mjs --thousand` completó 10 turnos en tres procesos Tauri con 1.000 episodios sintéticos. Solo el primero de los dos asociados mencionaba Aurora. Conversación y avatar recuperaron la pareja, respetaron la memoria desactivada, la retirada, la restauración y el cambio de una fuente.
- `node scripts/testing/desktop/p13-native.mjs --contrast --thousand` completó 27 turnos con otras 1.000 fichas sintéticas en dos procesos. Cada arranque mostró 0/0/0 para la sesión y 2/1/1 acumulados. Los dos procesos de correcciones terminaron sin solicitudes nuevas.
- El sincronizador generó una bóveda aislada con 1.000 fichas y dos notas enlazadas. Al incorporar la revisión de retirada, la siguiente sincronización dejó cero enlaces de esa pareja. Se verificaron los archivos Markdown, sin abrir la interfaz de Obsidian ni escribir en la bóveda personal.
- Pasaron 576 pruebas Rust en una copia del índice de Git, 1.063 de frontend, 15 de entrenamiento, 26 de Obsidian, 22 de respaldos y 2 de privacidad. Se omitieron 56 en las suites habituales. La prueba real de modelos se ejecutó por separado. Vite advierte sobre el tamaño de algunos paquetes.
