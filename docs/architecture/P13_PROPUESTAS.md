# P13 · Propuestas de memoria y preguntas pendientes

28 de diciembre de 2026 · CEQIA 0.2 Alfa · 17 de 20 hitos. Extensión de P13, sin sumar otro hito.

## De una pista a una relación

1. Abrí **Flujo cognitivo → Relaciones entre recuerdos → Sugerencias locales**. Compará los fragmentos y la palabra que motivó la propuesta.
2. Para traer una idea de Obsidian, abrí **Memoria sincronizada → Recuerdos sincronizados** en modo fuente. Copiá dos enlaces completos de **Recuerdos registrados** en una nota propia fuera de la carpeta administrada. Separalos con una flecha → en una sola línea.
3. Pegá esa línea en el panel de sugerencias de CEQIA y pulsá **Buscar fichas**. Los alias escritos en Obsidian se ignoran. Los identificadores se comparan localmente con los de las fichas actuales. No se ejecutan instrucciones ni se importan textos libres de la bóveda.
4. **Preparar revisión** completa el formulario con las citas actuales. Podés ajustarlas. Usá **Revisar relación** y solo si corresponde **Confirmar y guardar relación**. Rust comprueba citas literales, versión, huella y revisión. Una relación aprobada expresa tu criterio. No demuestra la veracidad del contenido.
5. Con el sincronizador activo o al ejecutar `npm run obsidian:sync`, el índice muestra preguntas y propuestas en texto plano. Las fichas contienen los enlaces aprobados. El retorno de Obsidian requiere copiar y pegar, sin vigilancia de notas privadas.

## Cómo se genera una pregunta

Un índice local busca términos compartidos en las primeras 400 unidades UTF-16 de la intención de cada episodio confirmado, con hasta 32 palabras distintas por ficha. Ignora términos frecuentes, palabras cortas y estados excluidos. Cada término aporta el inverso del número de fichas que lo contienen. Aparecen hasta seis pares. El historial excluye tanto relaciones aprobadas como retiradas. Si la proyección del historial está desactualizada, Obsidian pospone las propuestas.

Por ejemplo, dos fichas mencionan Aurora y otras dos mencionan Cedro. Si comparten una ficha intermedia, CEQIA pregunta por evidencia adicional que conecte Aurora con Cedro. No guarda una tercera relación. Es descubrimiento por coincidencia de términos, limitado ante homónimos o paráfrasis. No requiere GPU, modelos nuevos ni entrenamiento.

## Qué mide el Volumen Cognitivo

Con Autoestudio habilitado y una lectura de escritorio disponible, entre ciclos se cuentan los primeros fallos que terminaron en acierto y los primeros intentos independientes correctos sobre el total independiente. Un fallo corregido con ayuda no suma un acierto independiente. Son muestras de práctica conservadas por lección. El repaso prioritario puede ocupar ese espacio. La retención usa controles registrados a 24 horas y 7 días. Si faltan observaciones, no se asigna un cero.

Estas medidas no permiten deducir edad humana ni inteligencia general. Para evaluar razonamiento asociativo por separado, el banco de escritorio comprueba que la respuesta cite ambos vínculos y deje de usar el puente retirado o desactualizado.

## Reproducción

- `npm run build` y `node scripts/testing/desktop/p13-native.mjs --indirect` en Windows con WebView2. Usa 5.000 episodios sintéticos y un perfil aislado. La primera relación se revisa desde el formulario con una línea de enlaces simulada. La segunda se prepara mediante IPC. Se verifica que la revisión sola no escriba.
- `npm test` incluye el índice, las entradas inválidas, la exclusión de retiradas, las métricas y la proyección Markdown.
- Para inspeccionar la bóveda del ensayo, ejecutá `node scripts/obsidian/sync.mjs --data-root "<directorio del ensayo>/approved"`. Usá la copia aprobada para evitar mezclar las fases de retiro y cambio de contenido.

## Evidencia de la notebook

- El banco incluye 4.997 distractores y tres episodios relevantes. El índice encontró dos pares y formuló una pregunta sobre la ficha común. En 11 ejecuciones de Node con las fichas cargadas, la mediana fue de 56 ms y el intervalo de 32 a 134 ms. El dato excluye IPC, lectura, interfaz, escritura en disco y generación de respuestas.
- La copia aprobada produjo 5.000 notas Markdown. Se verificaron los vínculos recíprocos, la explicación indirecta en los extremos y la ausencia de un enlace directo inventado. La primera sincronización tardó varios minutos con otras pruebas activas. Se comprobaron los archivos, sin abrir el cliente Obsidian.
- La primera ejecución nativa agotó los 15 segundos de una llamada del controlador con otros ensayos en paralelo. El límite para este banco pasó a 90 segundos por llamada. La espera de la aplicación no cambió.
- La suite inicial pasó 1.066 pruebas de Vitest, 15 de entrenamiento, 27 de Obsidian, 22 de respaldo y 2 de privacidad. Se omitieron dos de Vitest y una de entrenamiento. Tras añadir el caso de la ficha intermedia se repitieron las 21 pruebas específicas de interfaz y las 27 de Obsidian.
- La repetición en Tauri completó 10 de 10 turnos entre Conversación y el avatar en tres procesos. Se comprobaron permiso activo, permiso desactivado, retiro, restauración y cambio de la ficha intermedia. La fuente se mantuvo idéntica dentro de cada fase. El ensayo evalúa la ruta determinista y no mide la capacidad general de Gemma.
