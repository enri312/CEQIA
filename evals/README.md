# Evaluaciones de Nyxia

La primera herramienta de [tools](../Backend/src-tauri/src/tools/) es aritmética local. Conserva fracciones exactas y pide aclaración cuando la consulta de varianza no indica el tipo.

La prueba del backend usa las preguntas de [varianza sin especificar](fixtures/unspecified-variance.json). Ejecutala desde la raíz del repositorio.

    cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib variance

La [prueba de recuperación de lecciones](../scripts/testing/memory/study-retrieval-baseline.mjs) mide qué contexto se selecciona. Una evaluación de respuestas debe puntuar exactitud, atribución y abstención por separado. Para comparar con OpenJarvis, fijá corpus, modelo, semillas y puntuación en ambas ejecuciones.
