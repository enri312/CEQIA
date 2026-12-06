# Evaluaciones de Nyxia

La primera herramienta de [tools](../Backend/src-tauri/src/tools/) es aritmética local. Conserva fracciones exactas y pide aclaración cuando la consulta de varianza no indica el tipo.

Las pruebas del backend usan los [casos de varianza poblacional](fixtures/variance-types.json) y las preguntas de [varianza sin especificar](fixtures/unspecified-variance.json). Ejecutalas desde la raíz del repositorio.

    cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib variance

La [prueba de recuperación de lecciones](memory/study-retrieval-baseline.mjs) mide qué contexto se selecciona. Una evaluación de respuestas debe puntuar exactitud, atribución y abstención por separado. Para comparar con OpenJarvis, fijá corpus, modelo, semillas y puntuación en ambas ejecuciones.

La [prueba de cambios en los recuerdos](memory/memory-sensitivity.mjs) repite seis preguntas con una ficha original, una ficha con un solo dato cambiado y una ficha retirada. Usa [casos ficticios](fixtures/memory-sensitivity.json), sin historial. El informe cuenta cuántos pares cambian correctamente y si aparece un dato retirado. Distingue entre decir «no consta» y respetar el formato de responder únicamente «No consta». Una respuesta que añade texto requiere revisión.

    node --experimental-specifier-resolution=node evals/memory/memory-sensitivity.mjs
    node --experimental-specifier-resolution=node evals/memory/memory-sensitivity.mjs --port 18089 --seed 42

Sin puerto se comprueba el contexto. Con puerto se evalúa Gemma local. Repetí con las semillas 43 y 44 para comprobar la estabilidad y conservá el JSONL para poder revisar las respuestas.

Para comparar un cambio de instrucciones, agregá `--prompt-root <checkout-anterior>` a una ejecución. Así se usa el prompt anterior con las mismas fichas, el mismo mensaje y el mismo recuperador.

El caso Fósforo también marca el nombre del interlocutor si la respuesta lo introduce sin que figure en la ficha. Una respuesta puede acertar el dato y fallar por añadir ese nombre. Con `--replay <respuestas.jsonl>` podés reevaluar respuestas guardadas sin iniciar el motor.

El ensayo llama al modelo directamente. Para probar también la comprobación que aplica Conversación antes de guardar o mostrar una respuesta, ejecutá las pruebas Rust de atribución.

    cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib conversation::attribution

- [Memoria](memory/) contiene la recuperación de lecciones y las pruebas de atribución. [R8](memory/r8/) reúne los informes, el procesador Python y sus pruebas.
- [Inferencia](inference/) contiene las comparaciones de Gemma y llama.cpp. [Support](inference/support/) contiene los auxiliares del motor de evaluación.

Los scripts se ejecutan desde la raíz del repositorio. Los resultados generados se guardan en `runtime/artifacts/`.
