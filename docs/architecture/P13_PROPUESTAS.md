# P13 · Propuestas de memoria y preguntas pendientes

28 de diciembre de 2026 · CEQIA 0.2 Alfa · 17 de 20 hitos. Extensión de P13, sin sumar otro hito.

## De una pista a una relación

1. Abrí **Flujo cognitivo → Relaciones entre recuerdos → Sugerencias locales**. Compará los fragmentos y la palabra que motivó la propuesta.
2. Para traer una idea de Obsidian, abrí **Memoria sincronizada → Recuerdos sincronizados** en modo fuente. Copiá dos enlaces completos de **Recuerdos registrados** en una nota propia fuera de la carpeta administrada. Separalos con una flecha → en una sola línea.
3. Pegá esa línea en el panel de sugerencias de CEQIA y pulsá **Buscar fichas**. Los alias escritos en Obsidian se ignoran. Los identificadores se comparan localmente con los de las fichas actuales. No se ejecutan instrucciones ni se importan textos libres de la bóveda.
4. **Preparar revisión** completa el formulario con las citas actuales. Podés ajustarlas. Usá **Revisar relación** y solo si corresponde **Confirmar y guardar relación**. Rust comprueba citas literales, versión, huella y revisión. Una relación aprobada expresa tu criterio. No demuestra la veracidad del contenido.
5. Con el sincronizador activo o al ejecutar `npm run obsidian:sync`, el índice muestra preguntas y propuestas en texto plano. Las fichas contienen los enlaces aprobados. El retorno de Obsidian requiere copiar y pegar, sin vigilancia de notas privadas.

## Cómo se genera una pregunta

Un índice local busca términos y conceptos compartidos en las primeras 400 unidades UTF-16 de la intención de cada episodio confirmado, con hasta 32 palabras distintas por ficha. Ignora términos frecuentes, palabras cortas y estados excluidos. Cada término aporta el inverso del número de fichas que lo contienen. Aparecen hasta seis pares. El historial excluye tanto relaciones aprobadas como retiradas. Si la proyección del historial está desactualizada, Obsidian pospone las propuestas.

Por ejemplo, dos fichas mencionan Aurora y otras dos mencionan Cedro. Si comparten una ficha intermedia, CEQIA pregunta por evidencia adicional que conecte Aurora con Cedro. No guarda una tercera relación. El alcance depende del vocabulario y del contexto. No requiere GPU, modelos nuevos ni entrenamiento.

## Qué mide el Volumen Cognitivo

Con Autoestudio habilitado y una lectura de escritorio disponible, entre ciclos se cuentan los primeros fallos que terminaron en acierto y los primeros intentos independientes correctos sobre el total independiente. Un fallo corregido con ayuda no suma un acierto independiente. Son muestras de práctica conservadas por lección. El repaso prioritario puede ocupar ese espacio. La retención usa controles registrados a 24 horas y 7 días. Si faltan observaciones, no se asigna un cero.

Estas medidas no permiten deducir edad humana ni inteligencia general. Para evaluar razonamiento asociativo por separado, el banco de escritorio comprueba que la respuesta cite ambos vínculos y deje de usar el puente retirado o desactualizado.

## Reproducción

- `npm run build` y `node scripts/testing/desktop/p13-native.mjs --indirect` en Windows con WebView2. Usa 5.000 episodios sintéticos y un perfil aislado. La primera relación se revisa desde el formulario con una línea de enlaces simulada. La segunda se prepara mediante IPC. Se verifica que la revisión sola no escriba.
- `npm test` incluye el índice, las entradas inválidas, la exclusión de retiradas, las métricas y la proyección Markdown.
- Para inspeccionar la bóveda del ensayo, ejecutá `node scripts/obsidian/sync.mjs --data-root "<directorio del ensayo>/approved"`. Usá la copia aprobada para evitar mezclar las fases de retiro y cambio de contenido.

## Evidencia inicial de la notebook en a202c70

- El banco incluye 4.997 distractores y tres episodios relevantes. El índice encontró dos pares y formuló una pregunta sobre la ficha común. En 11 ejecuciones de Node con las fichas cargadas, la mediana fue de 56 ms y el intervalo de 32 a 134 ms. El dato excluye IPC, lectura, interfaz, escritura en disco y generación de respuestas.
- La copia aprobada produjo 5.000 notas Markdown. Se verificaron los vínculos recíprocos, la explicación indirecta en los extremos y la ausencia de un enlace directo inventado. La primera sincronización tardó varios minutos con otras pruebas activas. Se comprobaron los archivos, sin abrir el cliente Obsidian.
- La primera ejecución nativa agotó los 15 segundos de una llamada del controlador con otros ensayos en paralelo. El límite para este banco pasó a 90 segundos por llamada. La espera de la aplicación no cambió.
- La suite inicial pasó 1.066 pruebas de Vitest, 15 de entrenamiento, 27 de Obsidian, 22 de respaldo y 2 de privacidad. Se omitieron dos de Vitest y una de entrenamiento. Tras añadir el caso de la ficha intermedia se repitieron las 21 pruebas específicas de interfaz y las 27 de Obsidian.
- La repetición en Tauri completó 10 de 10 turnos entre Conversación y el avatar en tres procesos. Se comprobaron permiso activo, permiso desactivado, retiro, restauración y cambio de la ficha intermedia. La fuente se mantuvo idéntica dentro de cada fase. El ensayo evalúa la ruta determinista y no mide la capacidad general de Gemma.

## Asociaciones con palabras distintas

Medición histórica de 6dc638f. Para la siguiente evaluación ver [entidades y rechazos](P13_ENTIDADES.md).

El panel y el índice de Obsidian utilizan la misma función. Reconoce grupos de vocabulario local y expresiones como «copia de seguridad». Cuenta una sola pista por concepto, incluso cuando una ficha usa varios sinónimos. Se requieren al menos dos conceptos distintos o un término idéntico con inicial mayúscula en ambas fichas que aparezca dentro de una frase en una de ellas y no pertenezca al diccionario. Esta excepción conserva nombres de proyecto como Aurora, aunque puede confundir homónimos.

«Guardar archivos en carpeta» y «Almacenar ficheros en directorio» aportan tres pistas. Las citas siguen siendo literales. Los grupos más amplios se usan solo para sugerir. Las respuestas de Conversación y el avatar siguen dependiendo de los vínculos aprobados. Los términos que aparecen en más de diez episodios se omiten en la prueba de 5.000 recuerdos. Esto reduce ruido y también puede perder coincidencias útiles.

### Medición por pares

Ejecutar `node evals/memory/proposals.mjs` desde la raíz con Node 26. El banco compara un par por vez antes de la aprobación. El conjunto de desarrollo sirvió para ajustar el diccionario. El segundo se escribió después de fijar las reglas y se evaluó sin reajustarlas. Ambos son sintéticos y pequeños. No representan la distribución de una bóveda personal ni la precisión de las seis sugerencias al mezclar todos los recuerdos.

| Banco | Versión | Relaciones detectadas | Falsos positivos entre ajenos | Precisión de las propuestas |
|---|---|---:|---:|---:|
| Desarrollo | a202c70 | 6/24 | 17/24 | 26,1 % |
| Desarrollo | Actual | 23/24 | 0/24 | 100 % |
| Casos nuevos | a202c70 | 1/16 | 6/16 | 14,3 % |
| Casos nuevos | Actual | 11/16 | 3/16 | 78,6 % |

En los casos nuevos, la tasa de falsos positivos bajó del 37,5 % al 18,75 %. Confundió Santiago de Chile con Santiago Pérez y dos pares de equipos de distintos dueños. Omitió cinco paráfrasis, entre ellas «sin corriente en el hogar» y «apagón en casa». El próximo criterio es reducir los cruces de identidad conservando la recuperación en un banco nuevo.

### Obsidian con 5.000 notas

Ejecutar `node scripts/obsidian/benchmark.mjs` con TEMP y TMP en un disco de pruebas. Crea un directorio temporal nuevo, imprime su ruta y conserva los archivos para inspección. Comprueba que la fuente siga intacta y que una nota ajena a la corrección conserve su fecha de modificación. El banco no abre el cliente de Obsidian.

| Operación | Antes | Ahora | Reducción |
|---|---:|---:|---:|
| Crear la bóveda | 29,338 s | 15,836 s | 46 % |
| Repetir sin cambios | 3,895 s | 2,522 s | 35 % |
| Corregir una ficha | 4,001 s | 1,705 s | 57 % |

Una ejecución por versión en esta notebook, con los mismos datos y carpetas nuevas. El sistema de archivos, la caché y la carga de Windows pueden cambiar los tiempos. La sincronización procesa hasta cuatro notas simultáneas y termina la validación antes de escribir. Conserva las comprobaciones de enlaces simbólicos, huellas y ediciones manuales. Si falla una tarea, espera a que terminen las que están en curso antes de liberar la bóveda. Cada escritura es individual. No hay una transacción global sobre toda la bóveda.

### Comprobación de la actualización

La ventana Tauri mostró las tres propuestas esperadas entre 4.995 distractores y cinco episodios de prueba. Una de las tres relacionó frases con vocabulario distinto. Se completaron los 10 turnos de Conversación y avatar sobre los vínculos de Aurora y Cedro. Pasaron la compilación, 1.069 pruebas de Vitest (dos omitidas) y 28 pruebas de Obsidian, incluida la conservación de una edición manual al final de un lote de 18 notas. No se usaron recuerdos privados.
