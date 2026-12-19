# Evaluaciones de CEQIA

[Comparación de auxiliares en CPU para Gemma 4 E2B](../docs/architecture/AUXILIAR_GEMMA_02.md) con preguntas sintéticas y medición de VRAM.

[Protocolo del núcleo cognitivo y límites de la evaluación](../docs/architecture/ARQUITECTURA_COGNITIVA_CEQIA.md#repetición-local). En Node 26, el auxiliar local de resolución permite importar las fuentes TypeScript de la interfaz.

La primera herramienta de [tools](../Backend/src-tauri/src/tools/) es aritmética local. Conserva fracciones exactas y pide aclaración cuando la consulta de varianza no indica el tipo.

Las pruebas del backend usan los [casos de varianza poblacional](fixtures/variance-types.json) y las preguntas de [varianza sin especificar](fixtures/unspecified-variance.json). Ejecutalas desde la raíz del repositorio.

    cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib variance

La [prueba de recuperación de lecciones](memory/study-retrieval-baseline.mjs) mide qué contexto se selecciona. Una evaluación de respuestas debe puntuar exactitud, atribución y abstención por separado. Para comparar con OpenJarvis, fijá corpus, modelo, semillas y puntuación en ambas ejecuciones.

La [prueba de cambios en los recuerdos](memory/memory-sensitivity.mjs) repite seis preguntas con una ficha original, una ficha con un solo dato cambiado y una ficha retirada. Usa [casos ficticios](fixtures/memory-sensitivity.json), sin historial. El informe cuenta cuántos pares cambian correctamente y si aparece un dato retirado. Distingue entre decir «no consta» y respetar el formato de responder únicamente «No consta». Una respuesta que añade texto requiere revisión.

    node --import ./evals/memory/resolve-ts.mjs evals/memory/memory-sensitivity.mjs
    node --import ./evals/memory/resolve-ts.mjs evals/memory/memory-sensitivity.mjs --port 18089 --seed 42

Sin puerto se comprueba el contexto. Con puerto se evalúa Gemma local. Repetí con las semillas 43 y 44 para comprobar la estabilidad y conservá el JSONL para poder revisar las respuestas.

Para comparar un cambio de instrucciones, agregá `--prompt-root <checkout-anterior>` a una ejecución. Así se usa el prompt anterior con las mismas fichas, el mismo mensaje y el mismo recuperador.

El caso Fósforo también marca el nombre del interlocutor si la respuesta lo introduce sin que figure en la ficha. Una respuesta puede acertar el dato y fallar por añadir ese nombre. Con `--replay <respuestas.jsonl>` podés reevaluar respuestas guardadas sin iniciar el motor.

El ensayo llama al modelo directamente. Para probar también la comprobación que aplica Conversación antes de guardar o mostrar una respuesta, ejecutá las pruebas Rust de atribución.

    cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib conversation::attribution

- [Memoria](memory/) contiene la recuperación de lecciones y las pruebas de atribución. [R8](memory/r8/) reúne los informes, el procesador Python y sus pruebas.
- [Inferencia](inference/) contiene las comparaciones de Gemma y llama.cpp. [Support](inference/support/) contiene los auxiliares del motor de evaluación.

Los scripts se ejecutan desde la raíz del repositorio. Los resultados generados se guardan en `runtime/artifacts/`.

## Comparación léxica de recuperación

La [comparación](memory/compare-retrieval.mjs) pasa las mismas [fichas ficticias y preguntas en español](fixtures/retrieval-comparison.json) al recuperador de CEQIA, a SQLite FTS5 de OpenJarvis y a CandidateF BM25 de OpenAmika. Cada ruta devuelve hasta tres fichas. OpenAmika usa solo paquetes de hechos, sin vectores ni eventos candidatos. La medición registra la posición de la ficha esperada y si se adjunta contexto cuando falta el dato. No llama al modelo de lenguaje.

El parámetro `--nyxia-baseline` admite otro checkout de CEQIA con la ruta original al recuperador. Para incluir OpenAmika, indicá la ruta de su checkout y, si hace falta, el ejecutable de Python.

    node --import ./evals/memory/resolve-ts.mjs evals/memory/compare-retrieval.mjs --openamika-root D:\OpenAmika

Para añadir OpenJarvis compilá el [adaptador Rust](memory/comparison/openjarvis_retrieval.rs) como `src/main.rs` de un crate de prueba separado, con `serde_json = "1"` y `openjarvis-tools` apuntando a `rust/crates/openjarvis-tools` de ese checkout. Pasá la ruta del ejecutable resultante con `--openjarvis-bin`. Conservá el JSONL para identificar los casos que explican cada diferencia.

## Abstención con contexto incompleto

La [evaluación de abstención](memory/compare-abstention.mjs) usa un [corpus nuevo](fixtures/abstention-comparison.json) con ocho preguntas sin respuesta y cuatro controles con un dato verificable. Generá primero los rankings con `compare-retrieval.mjs --corpus evals/fixtures/abstention-comparison.json` y guardá el JSONL. Después ejecutá:

    node --import ./evals/memory/resolve-ts.mjs evals/memory/compare-abstention.mjs --rankings <rankings.jsonl> --port 18089 --seed 42

La evaluación mantiene fijos Gemma y el formato de contexto de CEQIA. Compara el turno sin recuerdos con los recuerdos que selecciona cada recuperador. Si dos recuperadores eligen las mismas fichas en el mismo orden, reutiliza la misma respuesta. Los resultados separan respuestas estrictas de «No consta» y aciertos en los controles. Revisá las respuestas que se apartan del formato para distinguir una abstención válida de una afirmación sin respaldo.

## Recuerdos corregidos y contradictorios

Usá `--corpus evals/fixtures/conflicting-memory.json` tanto en `compare-retrieval.mjs` como en `compare-abstention.mjs`. El corpus nuevo contiene cuatro correcciones explícitas, cuatro conflictos sin resolver y cuatro controles directos. Las indicaciones de vigencia figuran en el texto de las fichas. Los tres recuperadores reciben el mismo corpus y sus resultados pasan por el mismo Gemma y el mismo formato de contexto.

El informe comprueba si se recuperaron ambas versiones de un conflicto, si Gemma se abstuvo y si mencionó un dato reemplazado al contestar por el dato vigente. Revisá a mano si una respuesta con conflicto se abstiene con otras palabras o afirma una versión sin respaldo.
