# P13 · Apodos y continuidad de la conversación

28 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % del plan para 1.0, 17 de 20 hitos. Ampliación del hito de memoria asociativa.

## Cómo usarlo

1. Usá el perfil local de llama.cpp con recuerdos habilitados. El chat y el visor de texto del avatar usan la misma ruta. En un perfil sin proveedor guardado se elige llama.cpp para evitar iniciar con Ollama deshabilitado. Una selección guardada sigue teniendo prioridad.
2. Una enseñanza confirmada puede llevar «María López» como título y «Apodo: Majo» como resumen. También se admiten episodios confirmados cuya entrada original sea una declaración explícita, por ejemplo «A Luis Fernández le dicen Lucho», «Luis Campos, alias Lucho» o «El apodo de María López es Majo». El resumen histórico del asistente no sirve de fuente.
3. Preguntá «¿Quién es Lucho?». Revisá las fichas antes de autorizar. Si hay varias personas, CEQIA cita las opciones por número dentro de esa respuesta y pide aclaración. Respondé «Me refiero a Luis Campos». Para buscar a la inversa, probá «¿Qué apodo tiene Luis Campos?».
4. Si el historial está activo, podés retomar con «¿De quién hablábamos?» o «¿Y él?» incluso después de reiniciar. El referente procede de los mensajes recientes del propietario. Cambiar de tema interrumpe la cadena. Una aclaración contextual no cambia las fichas ni asigna el apodo para siempre.
5. En **Volumen Cognitivo**, los trazos rosa identifican las fichas recuperadas con recibo completo para la respuesta. El texto distingue una duda, una referencia resuelta o la falta de evidencia. Las líneas ámbar discontinuas siguen siendo propuestas. Las rutas de apodos no representan actividad neuronal en vivo ni crean asociaciones aprobadas.

## Límites y autorización

El controlador pide los identificadores a Rust al preparar la revisión. Solo envía los recuerdos elegibles que están disponibles en la pantalla y que fueron autorizados. Rust comprueba la lista completa de candidatos vigentes y sus textos al responder. Si hay discrepancias, recortes, más de cuatro coincidencias o ninguna ficha revisable, solicita más información. Una ficha archivada, suprimida o pendiente de eliminación no aporta evidencia. Las opciones ambiguas no reciben refuerzo automático. No se crea una nueva base de datos de personas.

La continuidad se limita a las intervenciones del propietario dentro de los últimos diez mensajes incluidos. El historial recibido debe coincidir con la cantidad declarada. Solo se reconocen fórmulas concretas, nombres completos con mayúsculas y apodos de una palabra. Las preguntas de identidad admitidas se procesan localmente en Rust. Si faltan fichas pueden terminar en una aclaración incluso cuando se esperaba una consulta general. Dos personas con exactamente el mismo nombre y apodo no se distinguen sin otro identificador. No se probó conversación de voz, micrófono ni Fish Audio.

## Ensayo en la notebook

Se usaron 4.997 distractores, dos episodios y una enseñanza sintética en Windows con Tauri y WebView2. Se comprobó la respuesta visible, su persistencia y la integridad del archivo de 5.000 recuerdos. El ensayo no modificó las fichas personales. La primera ejecución encontró un perfil vacío con Ollama inactivo. Se corrigió la selección inicial y se repitió el recorrido con llama.cpp.

| Turno | Superficie y entrada | Resultado comprobado |
|---|---|---|
| 1 | Chat · ¿Quién es Majo? | María López y una ficha |
| 2 | Visor tras reiniciar · ¿De quién hablábamos? | María López y la misma enseñanza |
| 3 | Chat · ¿Quién es Lucho? | Dos candidatos citados y petición de aclaración |
| 4 | Visor · Me refiero a Luis Campos | Luis Campos y una ficha |
| 5 | Chat · ¿Y él? | Luis Campos y una ficha |
| 6 | Chat sin historial · ¿De quién hablábamos? | Solicitud de nombre o apodo |
| 7 | Chat sin recuerdos · ¿Quién es Majo? | Sin identificación ni cita |

En el Volumen se comprobó el estado de ambigüedad y el de resolución. El ensayo mide el verificador determinista, sin evaluar la capacidad general de Gemma. También se probaron cambios de tema, una ficha archivada, la revisión parcial de un apodo compartido y la exclusión de respuestas anteriores del modelo. Pasaron 579 pruebas de biblioteca Rust con 53 omitidas, 1.077 de Vitest con dos omitidas y 30 de Obsidian. Se usó el árbol de trabajo local, que también tenía cambios previos de NOD excluidos de esta publicación.

## Reproducción

Desde la raíz en Windows, con los recursos locales instalados, ejecutá los siguientes comandos. El ensayo imprime su carpeta de datos y capturas.

```powershell
npm run build
node scripts/testing/desktop/p13-native.mjs --aliases
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib
node node_modules/vitest/vitest.mjs run --config Frontend/vite.config.ts --root . --maxWorkers=3
npm run test:obsidian
```
