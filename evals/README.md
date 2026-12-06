# Evaluaciones de Nyxia

La primera herramienta de [tools](../Backend/src-tauri/src/tools/) es aritmética local. Conserva fracciones exactas y pide aclaración cuando la consulta de varianza no indica el tipo.

Las pruebas del backend usan los [casos de varianza poblacional](fixtures/variance-types.json) y las preguntas de [varianza sin especificar](fixtures/unspecified-variance.json). Ejecutalas desde la raíz del repositorio.

    cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib variance

La [prueba de recuperación de lecciones](memory/study-retrieval-baseline.mjs) mide qué contexto se selecciona. Una evaluación de respuestas debe puntuar exactitud, atribución y abstención por separado. Para comparar con OpenJarvis, fijá corpus, modelo, semillas y puntuación en ambas ejecuciones.

- [Memoria](memory/) contiene la recuperación de lecciones y las pruebas de atribución. [R8](memory/r8/) reúne los informes, el procesador Python y sus pruebas.
- [Inferencia](inference/) contiene las comparaciones de Gemma y llama.cpp. [Support](inference/support/) contiene los auxiliares del motor de evaluación.

Los scripts se ejecutan desde la raíz del repositorio. Los resultados generados se guardan en `runtime/artifacts/`.
