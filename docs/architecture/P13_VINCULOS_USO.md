# P13 · Memoria asociativa, Obsidian y uso de modelos

## Consultar una asociación

Desde Flujo cognitivo, revisá las citas de dos episodios y confirmá la relación. En Conversación o en el chat del avatar, con los recuerdos activos, probá «¿Qué recuerdos están relacionados con Aurora?». Revisá las dos fichas antes de enviar.

La búsqueda admite una palabra de 2 a 60 letras o cifras. El título de un extremo basta para encontrar el otro a través de una relación directa aprobada y vigente. La revisión se limita a cuatro fichas. Cuando hay más, CEQIA pide precisar el tema. Rust vuelve a comprobar las dos referencias, sus versiones y las citas al responder. Un vínculo expresa asociación, sin certificar la veracidad del episodio ni implicar causalidad. No se infieren relaciones indirectas o sinónimos.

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
- Pasaron 575 pruebas Rust en una copia del índice de Git, 1.063 de frontend, 15 de entrenamiento, 25 de Obsidian, 22 de respaldos y 2 de privacidad. Se omitieron 56 en las suites habituales. La prueba real de modelos se ejecutó por separado. Vite advierte sobre el tamaño de algunos paquetes.
