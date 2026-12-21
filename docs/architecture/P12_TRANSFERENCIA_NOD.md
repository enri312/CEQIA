# P12 · Transferencia de aprendizaje y consulta documental con NOD

20 de diciembre de 2026 · CEQIA 0.2 Alfa · [Avance del plan](AVANCE_CEQIA.md)

**P12 sigue abierto.** El criterio requiere al menos 8/10 en cada una de dos series inéditas sin pistas y cero pasos incorrectos aceptados. Se informa por separado lo que resuelve Gemma por sí solo y lo que resuelve el programa con herramientas. El avance se mantiene en 15/20 hitos.

## Uso en Conversación

Con Gemma local seleccionado, usá un archivo de texto UTF-8 del espacio de trabajo de CEQIA, por ejemplo `informe.md` con estas dos líneas.

```text
# Producción semanal
Producción: [8, 2, 11, 4]
```

- `Consulta en el espacio de trabajo: informe.md | Producción` devuelve la cita literal, la ruta, la línea y la huella SHA-256.
- `Consulta en el espacio de trabajo: informe.md | Producción | mediana` ordena los valores y obtiene 6. También admite `media`, `promedio` y `varianza muestral`. La lección correspondiente debe estar aprobada y vigente.
- Si existen dos archivos del mismo nombre, indicá la ruta relativa, por ejemplo `taller/informe.md`. Si hay dos líneas con la misma etiqueta, se solicita una etiqueta única.

Es una consulta de texto en Conversación, con un formato explícito de hasta 400 caracteres. Admite archivos MD o TXT dentro de los límites de NOD (256 KiB), líneas de hasta 800 bytes sin caracteres de control y campos de la forma `etiqueta: valor`. Para calcular, el valor debe ser una lista JSON de 2 a 64 números con hasta tres decimales de −1 000 000 a 1 000 000. Quedan fuera PDF, texto libre sin etiquetas, voz y visor. La ruta de herramientas libres de Gemma conserva su comportamiento anterior.

## Qué comprueba CEQIA

1. [Conversación](../../Backend/src-tauri/src/cloud.rs) reconoce la petición explícita antes de delegar. El [lector](../../Backend/src-tauri/src/cloud/nod_evidence.rs) llama únicamente a `search_files` y `read_file` mediante el ejecutor de NOD. Rechaza búsquedas incompletas y rutas ambiguas.
2. Rust comprueba la ruta, calcula la huella del contenido y selecciona la única línea con esa etiqueta. El documento aporta datos. Su texto no se entrega al modelo para ejecutar instrucciones.
3. Para una operación, [Autoestudio](../../Backend/src-tauri/src/self_study/transfer.rs) valida el registro contra el currículo y exige la última aprobación activa. El usuario elige la operación y Rust aplica una regla programada. Esto no demuestra que Gemma haya aprendido a escogerla. La consulta no modifica aciertos, intentos ni activación de fichas.
4. La media se comprueba por el equilibrio de las desviaciones y la mediana por los rangos de los valores centrales. Para varianza muestral se compara la suma de desviaciones cuadradas con la suma de diferencias cuadradas entre pares dividida por n. Se revisan media, suma, divisor y resultado con aritmética entera y fracciones exactas.
5. Se relee el archivo y se exige la misma huella antes de citar. Una cita demuestra qué decía esa versión del documento. La veracidad del dato de origen queda fuera de esta prueba. La respuesta y el fragmento citado pueden quedar en el historial local de Conversación. La auditoría distingue `NOD_DOCUMENT_VERIFIED` y `NOD_DOCUMENT_WITHHELD`.

## Resultados en la notebook

Se fijaron [dos series de diez ternas](../../evals/fixtures/p12-transfer.json) antes de ejecutar el modelo. El control detecta duplicados incluso tras ordenar las muestras. Los veinte casos son distintos de los ocho ejercicios de desarrollo y de los 1024 de práctica. Ahora que se publican, sirven para regresión. La siguiente aceptación requiere dos series nuevas.

| Comprobación | Serie A | Serie B |
| --- | ---: | ---: |
| Gemma solo, media correcta | 8/10 | 8/10 |
| Suma de cuadrados correcta | 1/10 | 0/10 |
| Divisor correcto | 3/10 | 0/10 |
| Varianza final correcta | 0/10 | 0/10 |
| Los cuatro campos correctos | 0/10 | 0/10 |
| Conversación con NOD y Rust, pasos, cita y resultado correctos | 10/10 | 10/10 |

[Ensayo directo](../../evals/p12-gemma.mjs) con Gemma 4 E2B it Q4_K_M y llama.cpp b10809 en CPU, seis hilos, contexto 4096, temperatura cero y un máximo de 192 tokens. Cada petición nueva incluye el ejercicio y el formato de cuatro enteros, sin ejemplos, fórmula, pista, herramienta ni reintento. En 17 de 20 respuestas Gemma usó 3 como divisor en lugar de 2. Se midió el modelo base en este formato. No se midió un efecto causal del estudio ni el consumo máximo de VRAM.

[Prueba nativa](../../scripts/testing/desktop/p12-transfer.mjs) en Tauri y WebView2 con documentos y aprobaciones sintéticos en una carpeta aislada. Las 29 respuestas visibles coincidieron con el historial. Hubo 23 consultas verificadas (20 varianzas, media, mediana y cita literal) y seis abstenciones (falta de aprobación, aprobación retirada, archivo ambiguo, etiqueta repetida, lista inválida y ruta fuera de alcance). Las 78 operaciones completadas fueron de búsqueda o lectura. La instrucción incrustada en una cita no se ejecutó. El documento permaneció intacto. Se usó la copia local con la migración previa del lector documental, que queda fuera de este commit. La ruta nueva utiliza el contrato de búsqueda y lectura ya disponible en GitHub.

Ejemplo observado con `Lote 1: [14,9,10]` en la línea 2 de `uno/serie.md`. Gemma solo respondió 11, 47, 3 y 15. NOD y Rust obtuvieron media 11, suma de cuadrados 14, divisor 2 y varianza 7. La verificación independiente dio 42 / (3 × 2) = 7.

## Práctica y reproducción

El [tutor](../../Backend/src-tauri/src/self_study/prompts.rs) alterna bloques de ocho repasos conocidos y ocho ejercicios de práctica. El contador persistente determina la terna y conserva la misma durante la corrección. El primer intento de práctica omite la regla y el ejemplo resuelto. Una corrección guiada posterior conserva la política de Autoestudio y queda fuera de la puntuación independiente. Se comprobaron la separación de bancos, las 1024 ternas generadas y el rechazo de pasos alterados. El historial de varianza ahora distingue el primer error y el resultado tras la corrección. El mecanismo no modifica los pesos del modelo.

Desde la raíz, en Windows, con las dependencias instaladas y el puerto 5173 libre, ejecutar por separado.

```powershell
npm run test:p12:gemma
npm run test:p12:nod
npm run test:p08
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib -- --test-threads=3
npm run avance
```

Para Gemma se puede definir `CEQIA_INFERENCE_HOME` con el directorio de instalación que contiene `models` y `runtimes`, y `CEQIA_LLAMA_SERVER` para un ejecutable alternativo. La evaluación directa devuelve código 1 si alguna serie queda por debajo del umbral. Los resultados locales se guardan en `runtime/artifacts/p12-gemma-*` y `runtime/artifacts/dioxus/native/p12-*`. La primera prueba de biblioteca de esta etapa registró 515 aprobadas, 42 omitidas y cero fallos.

## Repaso adaptativo y Volumen Cognitivo

Segunda medición del 20 de diciembre de 2026. P12 permanece abierto. El objetivo es conseguir al menos ocho respuestas con todos los pasos correctos en cada serie nueva sin ayuda. Las consultas documentales y el repaso con ayuda se evalúan por separado.

### Cómo recuerda los errores

En `statistics-3`, Rust contrasta por orden el formato, la media, la suma de cuadrados, el divisor y el cociente. Se conserva el primer fallo para evitar contar sus consecuencias como errores independientes. Una respuesta final correcta con una operación anterior incorrecta se rechaza. Si el primer intento falla hay una oportunidad de corregir, con ayuda sobre ese paso.

El [registro local](../../Backend/src-tauri/src/self_study/model.rs) incluye un campo opcional `practice` con hasta 16 pares de primer error y resultado final por ficha de varianza. Se actualiza al guardar un ejercicio evaluable. Una interrupción, cancelación o respuesta final imposible de evaluar no suma un intento. Los contadores históricos siguen acumulándose. El registro no guarda las respuestas crudas ni crea una ficha por intento.

El [tutor](../../Backend/src-tauri/src/self_study/prompts.rs) examina los seis últimos resultados. Si el mismo primer error aparece al menos dos veces, prioriza el más frecuente en los repasos y en la corrección guiada. No agrega ese recordatorio al primer intento de los bloques de transferencia. Se adapta el contexto de práctica, sin entrenar los pesos del modelo.

Los registros anteriores se leen sin inventar el historial que falta. Una versión anterior con validación estricta puede rechazar `practice` tras guardar el primer ejercicio de varianza con esta versión. Para una reversión, conservar y restaurar una copia previa de `memory/self-study-v1.json` con la aplicación cerrada, preservando aparte el avance más reciente. Las pruebas usaron almacenes temporales.

### Qué cambia en Volumen

El [último repaso](../../Frontend/src/core/cognitive/volume-live-activity.ts) distingue acierto al primer intento, corrección con ayuda y necesidad de repaso. El [detalle de la ficha](../../Frontend/src/core/memory/self-study.ts) añade el primer paso fallido y el número de aciertos iniciales en la ventana reciente. «Primer intento» puede incluir la regla general durante un repaso y no equivale a superar la evaluación independiente.

La ficha conserva su identidad. Un intento adicional no aumenta el número de recuerdos. Si falla el resultado final, la ficha permanece visible para repasar pero se excluye de la recuperación. Un aprobado con ayuda habilita de nuevo la lección siguiendo la política de Autoestudio. La información de errores queda fuera del contenido curricular enviado a Conversación. No se modifican la silueta, las fases ni los controles.

### Elección de herramienta en Conversación

Con Gemma local seleccionado, el [selector de Rust](../../Backend/src-tauri/src/cloud/nod_evidence.rs) reconoce preguntas acotadas en español sobre un campo y un archivo MD o TXT. NOD busca el archivo, lee la línea, comprueba la huella y vuelve a leer antes de responder. La lectura literal no necesita una lección. Los cálculos requieren una aprobación vigente y pasan por el verificador matemático de P12.

| Pregunta sobre una línea `Ventas: [8, 2, 11, 4]` | Acción |
| --- | --- |
| ¿Qué valor queda en el centro al ordenar Ventas en informe.md? | Ordena y comprueba la mediana, 6 |
| ¿Cuánto toca por igual al repartir Ventas en informe.md? | Calcula la media, 25/4 |
| ¿Cuál es la varianza muestral de Ventas en informe.md? | Comprueba la varianza, 65/4 |
| ¿Qué dice Ventas en informe.md? | Cita literal |
| Calculá la varianza de Ventas en informe.md | Pide aclaración al faltar el tipo |

La selección utiliza patrones de texto y una lista cerrada de operaciones. El documento no elige la acción. Las órdenes mixtas de lectura y escritura probadas se detienen. Para otras redacciones sigue disponible la sintaxis explícita con barras verticales. Esta función no verifica todas las respuestas de texto libre del modelo.

### Evidencia de la segunda medición

| Ensayo | Resultado y límites |
| --- | --- |
| [Dos nuevas series](../../evals/fixtures/p12-independent.json) en CPU, Gemma 4 E2B Q4_K_M, primer intento sin pistas | 0/10 y 0/10 con los cuatro campos correctos. Dos varianzas finales acertadas en la primera serie se rechazaron por pasos erróneos. El divisor fue incorrecto en 18/20. |
| [Tutor real](../../Backend/src-tauri/src/self_study/tests.rs) con llama.cpp y almacenamiento aislado | Seis ejercicios de repaso conocidos. Dos aciertos iniciales, tres correcciones con ayuda y un fallo final. El refuerzo por dos errores de suma de cuadrados se activó en el sexto ejercicio, que falló en la media. |
| Tauri y WebView2 con documentos y estados de Autoestudio sintéticos | 35/35 decisiones esperadas. 27 respuestas verificadas y ocho abstenciones. De seis consultas nuevas, cuatro eligieron la operación esperada y dos se abstuvieron. 90 llamadas a búsqueda o lectura. Se observó el cambio de estado en Volumen. |
| Regresión de la copia local | Rust 517 aprobadas y 43 omitidas por defecto. El ensayo del tutor se ejecutó por separado. Vitest 1025 aprobadas y dos omitidas. |

El ensayo independiente midió al modelo base sin inyectar el historial. El repaso guiado utilizó ejercicios diferentes. Estas mediciones demuestran que la adaptación se activa. Todavía no demuestran una mejora en la transferencia. Para medirla hacen falta nuevas muestras reservadas y una comparación controlada con y sin refuerzo.

Reproducción desde la raíz con el motor local disponible, una orden a la vez.

```powershell
npm run test:p12:gemma -- --independent
npm run test:p12:gemma -- --tutor
npm run test:p12:nod
```

El primer comando devuelve código 1 si alguna serie queda por debajo del umbral. El segundo verifica que se pueda calificar, guardar y releer cada respuesta del modelo, e informa los aciertos pedagógicos por separado. El tercero comprueba la respuesta visible y el historial en escritorio, además de ambos estados de Volumen. Las capturas y los datos de ejecución permanecen fuera de Git.

## Series decimales en documentos

En un archivo de prueba `datos.md`, usá dos líneas con la misma unidad.

```text
Norte: [-0.1,0.1]
Sur: [0,1]
```

Preguntá «¿Cuál es la varianza muestral de Norte en datos.md?». Con una lección vigente, CEQIA debe obtener 1/50 y citar la línea original. Tras un repaso aprobado con procedimiento, «¿Qué serie es más estable entre Norte y Sur en datos.md?» debe elegir Norte frente a 1/2 para Sur.

La coma separa elementos en JSON. Usá punto decimal y hasta tres cifras. Rust valida la lista y convierte las cifras originales a milésimas enteras. Para la media y la mediana divide por 1000 al presentar el resultado. Para la varianza y las diferencias cuadráticas divide por 1 000 000. Se rechazan exponentes, cadenas, valores fuera de rango y precisión excesiva. Los resultados se muestran como fracciones reducidas. El cálculo asistido por NOD mantiene su propia evaluación, separada del razonamiento sin herramientas de P12.

### Verificación nativa del 21 de diciembre de 2026

Con `npm run test:p12:nod`, la ventana Tauri de la notebook ejecutó 52 consultas con fichas y archivos sintéticos aislados. Se verificaron 40 respuestas y 12 abstenciones previstas. La auditoría de NOD contó 48 búsquedas y 87 lecturas. El archivo original se conservó. Se verificaron la varianza 1/50, su cita y huella, la comparación contra la serie de varianza 1/2 y el rechazo de cuatro decimales. También se comprobó en Volumen Cognitivo que el error y el repaso con ayuda siguen distinguiéndose. Las pruebas de Rust cubren empates de media y mediana con distinta longitud y el límite de 64 datos.

## Procedimientos verificados

Tercera medición del 20 de diciembre de 2026. La memoria de procedimientos se limita a la varianza muestral. CEQIA conserva una resolución comprobada y reutiliza el método programado en Rust. El modelo no genera código ni define herramientas nuevas.

### Ejemplo reproducible

En un archivo `datos.md` del espacio de trabajo, con mediciones en las mismas unidades y escalas, escribí estas líneas.

```text
Norte: [2, 4, 6]
Sur: [3, 4, 5, 4]
Este: [10, 12, 14]
```

En Conversación con Gemma local, después de aprobar un nuevo repaso de varianza muestral, probá estas preguntas.

- «¿Qué serie es más estable entre Norte y Sur en datos.md?» selecciona Sur. Su varianza es 2/3 y la de Norte es 4.
- «¿Qué serie varía más entre Norte, Sur y Este en datos.md?» conserva el empate entre Norte y Este.
- «¿Qué serie varía menos entre Norte y Este en datos.md?» también informa el empate.

Se interpreta estabilidad como menor varianza muestral absoluta. La herramienta no comprueba si dos series tienen unidades comparables ni deduce una tendencia temporal. Se admiten entre dos y seis etiquetas distintas del mismo documento, con listas JSON de 2 a 64 números cada una. Los límites de lectura y permisos de NOD se conservan.

### Qué se guarda y cómo se aplica

1. [Autoestudio](../../Backend/src-tauri/src/self_study.rs) contrasta la respuesta final de Gemma con el resultado esperado en los cuatro campos. Solo si todos coinciden almacena una copia normalizada del ejemplo en `practice[].procedure` con los tres valores de entrada, media, suma de cuadrados, divisor y varianza. La ficha indica si hizo falta ayuda. El historial sigue acotado a 16 ejercicios.
2. Al recargar, [el validador](../../Backend/src-tauri/src/self_study/domain.rs) compara el ejemplo con el ejercicio correspondiente al contador persistido. Un ejemplo alterado invalida la lectura del avance hasta recuperar una copia correcta. Los registros anteriores sin ese campo siguen siendo legibles. Para comparar se exige un nuevo intento aprobado con ejemplo. Una respuesta fallida posterior bloquea el uso del ejemplo previo.
3. [El selector](../../Backend/src-tauri/src/cloud/nod_evidence.rs) identifica mínimo o máximo y el conjunto de campos. Solo permite búsquedas y lecturas. Una etiqueta ausente, repetida o inválida cancela la comparación completa.
4. [El plan de cálculo](../../Backend/src-tauri/src/self_study/transfer.rs) vuelve a comprobar el ejemplo y la corrección del divisor. Calcula cada media, suma de cuadrados y varianza con enteros y fracciones exactas. Comprueba que la suma de desviaciones sea cero y valida la suma de cuadrados con las diferencias entre pares. Compara los cocientes mediante productos cruzados y verifica el orden otra vez por pares. Una serie de cuatro valores usa divisor tres aunque el ejercicio guardado tuviera tres valores y divisor dos.
5. La respuesta incluye resultados intermedios, el ejemplo aprobado, las citas de las líneas y la huella del archivo releído. La consulta no modifica el avance. Volumen indica la disponibilidad del procedimiento en el detalle de la misma ficha. El ejemplo no se añade al contexto general del modelo.

La versión anterior con validación estricta puede rechazar el nuevo campo al retroceder de versión. Conservá una copia previa de `memory/self-study-v1.json` para una reversión y preservá aparte los avances nuevos. Las pruebas de desarrollo utilizaron almacenes aislados.

### Pruebas del procedimiento

Se reservaron [dos series adicionales](../../evals/fixtures/p12-procedures.json) antes de implementar la comparación. Una prueba comprueba que ninguna terna se repita, incluso al ordenar, respecto de las dos evaluaciones anteriores, el repaso inicial y las 1024 prácticas. Quedan disponibles como regresión. La próxima aceptación necesita otros datos.

| Prueba | Evidencia de esta ejecución |
| --- | --- |
| Gemma 4 E2B Q4_K_M, CPU, sin pistas ni herramientas | 0/10 y 0/10. Acertó 11 medias, una suma de cuadrados, dos divisores y ninguna varianza. |
| Procedimiento en Tauri con las mismas 20 ternas | Diez preguntas de comparación, diez decisiones correctas y 20 cálculos correctos. Se contrastaron los pasos, citas, ejemplo y huella. |
| Ejemplo de control | Las series [18, 12, 15] y [10, 16, 1] dieron varianzas 9 y 57. CEQIA seleccionó la primera como la más estable. |
| Escritorio completo con datos sintéticos | 49 consultas, 38 respuestas verificadas y 11 abstenciones. Se preservó un empate con tres series. La auditoría registró 127 llamadas de búsqueda o lectura. |
| Regresión de la copia local | 518 pruebas Rust aprobadas y 43 omitidas por defecto. Vitest registró 1026 aprobadas y dos omitidas. La compilación de la interfaz terminó correctamente. |

La prueba de escritorio usa un ejemplo aprobado sintético en un perfil temporal. Las pruebas de Rust guardan y recargan la ficha, alteran por separado los cuatro valores del procedimiento y comprueban la desactivación tras un fallo. El ensayo con Gemma real ejecuta el tutor sobre seis repasos conocidos y comprueba la recuperación en disco con un problema distinto después de cada intento. En esta ejecución se aprobaron dos al primer intento y tres con corrección, y se recuperó el procedimiento desde disco las cinco veces. El sexto ejercicio falló y bloqueó la comparación.

```powershell
npm run test:p12:gemma -- --procedures
npm run test:p12:gemma -- --tutor
npm run test:p12:nod
npm run avance
```

La primera orden devuelve código 1 mientras el modelo no alcance ambos umbrales. La segunda depende del modelo instalado y de la ruta de inferencia configurada. Las dos pruebas usan CPU y un servidor temporal local. La tercera abre la aplicación de escritorio y verifica el historial visible. Las modificaciones previas del lector documental y del panel local permanecieron en la copia de prueba. P12 sigue abierto y el avance global permanece en 15 de 20 hitos.
