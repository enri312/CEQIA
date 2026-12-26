# P12 · Repaso variable y autorización en Conversación

25 de diciembre de 2026 · CEQIA 0.2 Alfa · 17 de 20 hitos para 1.0

## Qué aprende CEQIA

El [selector de ejercicios](../../Backend/src-tauri/src/self_study/variants.rs) consulta el registro de cada lección al comenzar un repaso. El primer intento usa el currículo original. A partir del segundo, el contador de intentos selecciona una variante y el último resultado decide cuánta orientación dar. Una respuesta incorrecta deja la lección pendiente de repaso. El próximo ejercicio incluye una indicación del método. Una respuesta correcta activa la lección y retira esa indicación para el ejercicio siguiente.

| Lección | Qué cambia | Qué se recuerda tras un error |
|---|---|---|
| Orden de operaciones | Tres operandos | Prioridad de la multiplicación |
| Media aritmética | Cuatro datos de otra escala | Contar todas las observaciones |
| Mediana | Cuatro valores desordenados | Ordenar y promediar los dos centrales |
| Conjunción y disyunción | Valores de verdad de P y Q | Comprobar cada operador por separado |
| Contraposición | Antecedente y consecuente | Negar e intercambiar ambas proposiciones |
| Premisas y conclusión | Argumento, conectores y pregunta | Distinguir la razón de la conclusión |

Se conserva el esquema existente. La [orquestación](../../Backend/src-tauri/src/self_study.rs) evalúa la respuesta frente a la variante presentada y guarda el resultado en la lección original. La huella del currículo no cambia. Un fallo técnico no cuenta como error académico. El registro de estas seis lecciones conserva intentos, aciertos y resultado reciente. No diagnostica el paso exacto del error como en varianza. Las plantillas tienen ciclos finitos. Para los ejercicios numéricos y booleanos nuevos, el [evaluador](../../Backend/src-tauri/src/self_study/prompts.rs) exige los resultados intermedios y finales exactos. Se comprueban producto y suma, total y cantidad para la media, los cuatro datos ordenados para la mediana y las dos entradas junto con las dos salidas lógicas. En contraposición y lectura, se rotan las opciones y se compara el texto elegido con la clave. Se admite el guion de la lista de opciones. En el ensayo se detectaron tres rechazos incorrectos por copiar ese guion. Una paráfrasis válida aún puede rechazarse. La explicación breve se exige, pero no se valida frase por frase ni se guarda como conocimiento. Un resultado final correcto con pasos equivocados tampoco aprueba.

En el ensayo inicial, Gemma seleccionó la opción correcta mientras llamaba impar a un conjunto de cuatro elementos. Por eso se separó la respuesta comprobable del texto explicativo. Se probaron varios formatos con las mismas preguntas durante el desarrollo. No se trata de una prueba ciega.

## Qué podés probar en Conversación

Con Gemma local en texto, los [procedimientos en Rust](../../Backend/src-tauri/src/cloud/reasoning.rs) resuelven también estos casos. Son reglas programadas que funcionan incluso si Autoestudio está apagado.

- «Si hay actividad entonces hay consumo. Si hay consumo entonces hay registro. No hay registro. ¿Hay actividad?» permite encadenar dos contraposiciones con una negación explícita. La falta de un registro en el contexto, por sí sola, no prueba la negación.
- «¿Cuánto vale 17 + 8 × 6?» da 65 y muestra primero el producto. Admite tres enteros no negativos de hasta nueve dígitos con suma seguida de multiplicación.
- «El depósito está vacío porque falta el material. ¿Cuál es la premisa?» identifica la razón expresada y cita la oración. «El suelo está mojado, por eso la pista está cerrada. ¿Cuál es la conclusión?» identifica la conclusión. No se infiere que esas afirmaciones sean ciertas.

## Autorización

En el [recorrido anterior](P12_AUTONOMIA_LOCAL.md) desapareció la revisión antes del envío 13. Dos pruebas de regresión reprodujeron el cierre cuando se volvía a crear la lista de recuerdos con igual contenido, tanto con recuerdos habilitados como deshabilitados. El registro original no permite atribuir con certeza el incidente a un único evento.

El [controlador](../../Frontend/src/core/conversation/conversation-page-controller.ts) vuelve a preparar la solicitud y compara el mensaje, motor, modelo, contenido, recuentos, versiones locales, identificadores de memoria, referencias, aviso de protección y seguimiento de aclaraciones. Conserva una revisión equivalente. Si se retira una ficha usada, invalida la revisión. Cambiar de proveedor o de modelo también la cancela. La recarga jamás ejecuta el envío. Se mantiene la autorización explícita y la comprobación final antes del procesamiento.

## Cómo reproducir

El registro de 18 respuestas corresponde al commit `42fd8b4`. La orden actual ejecuta cinco rondas por tema. Ver el [diagnóstico y las pruebas posteriores](P12_CORRECCIONES.md).

```powershell
npm run build
node scripts/testing/desktop/p13-native.mjs --choice
node scripts/testing/desktop/p13-native.mjs --reasoning
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib -j 2
$env:CEQIA_INFERENCE_HOME = 'D:/CEQIA-model-evaluation'
node evals/p12-gemma.mjs --generalized
```

La ruta del último ensayo corresponde al entorno de esta notebook. El [banco local](../../Backend/src-tauri/src/self_study/tests/generalized.rs) usa un almacén temporal, un fallo inicial simulado por lección y tres respuestas reales por tema. Solo se cuentan las 18 respuestas del modelo. El servidor llama.cpp b13368 escucha en loopback con Gemma 4 E2B Q4_K_M, cuatro capas solicitadas en GPU, contexto 4096 y temperatura cero. La prueba usa el generador, evaluador y persistencia de Autoestudio directamente. El ciclo programado en segundo plano y la calidad de conversación libre quedan fuera de esta medición.

La comparación entre ejercicios guiados y sin pista adicional no mide causalidad. Cambian los ejercicios y el tipo de ayuda depende del resultado anterior. Para medir la mejora atribuible al método se necesita un banco reservado y una comparación con las mismas preguntas en ambos modos. Los pesos de Gemma permanecen iguales.

## Precisión del Volumen Cognitivo

El visor conserva la silueta y los controles. La precisión se define por la concordancia de sus indicadores con eventos observables. El [backend R3](../../Backend/src-tauri/src/core_activity.rs) analiza los eventos válidos de los últimos cinco minutos del archivo activo. La interfaz consulta la fuente cada cinco segundos. Comprueba cada segundo si la muestra superó los 15 segundos. El navegador puede retrasar esos temporizadores. Una fecha futura, una auditoría degradada o una lectura vencida no deben aparecer como señal reciente. El encabezado y las rutas usan la misma evaluación de vigencia.

| Indicador | Evidencia y alcance |
|---|---|
| Eventos | Se cuentan por separado solicitudes, ejecuciones y escrituras de los subsistemas. No equivalen a mensajes. |
| Salidas | Eventos de salida de la ventana temporal. Una respuesta que explica por qué falta evidencia también es una salida. En sesiones mixtas también pueden contar voz y acciones. |
| Lenguaje | Los ejercicios de Rust, los cálculos deterministas y las consultas documentales directas no implican por sí solos inferencia. Los eventos de lenguaje no miden tokens ni activaciones neuronales. |
| Memoria | Guardar el historial o la memoria de trabajo activa almacenamiento al terminar, sin encender la ruta de recuperación. Se iluminan fichas elegibles con recibo completo y contenido vigente. Contexto parcial no confirma qué fragmentos se usaron. |
| Autoestudio | La fase procede del estado local. Un último ejercicio identificado sin ambigüedad se separa del repaso actual. Las cifras de transferencia sin ayuda corresponden a prácticas con modo independiente registrado. |
| Intensidad y color | Estimaciones visuales. El peso depende de etapa, resultado y antigüedad. La intensidad global se satura cuando la suma de pesos alcanza cuatro. Una intensidad de 1 no demuestra inteligencia, esfuerzo máximo ni exactitud del 100 %. |

El [ensayo nativo](../../scripts/testing/desktop/reasoning-native.mjs) contrasta el JSONL de auditoría con el comando de Tauri y el texto del encabezado. Requiere la misma ventana temporal, una salida por consulta, cero rutas de lenguaje en el recorrido determinista y cero atribuciones de recuperación por las escrituras del historial. No mide todas las modalidades. Falta validar la sensibilidad con inferencia real, voz y actividad simultánea, y medir el retraso extremo a extremo en uso cotidiano.

### Criterio para las próximas pruebas del visor

Para comprobar la atribución de cada ruta, preparar sesiones con una llamada real y sesiones de control sin esa llamada. Comparar cada salida, recuperación e inferencia con su operación de origen. Medir por separado la precisión (activaciones justificadas sobre las mostradas), la cobertura (operaciones mostradas sobre las registradas) y el retraso desde el registro hasta la actualización del visor. Cuando no haya activaciones, informar el número de falsos positivos y dejar la precisión sin calcular.

Como objetivo de aceptación para recorridos controlados con la aplicación en primer plano, exigir que cada operación prevista se muestre una sola vez, que ningún control active la ruta equivocada y que el 95 % de los cambios se reflejen en seis segundos o menos. Si la fuente se interrumpe, la muestra debe dejar de presentarse como reciente al superar los 15 segundos, en la siguiente comprobación. Estos objetivos aún requieren pruebas mixtas y temporizadas. El recuento agregado por sí solo no demuestra correspondencia individual.

## Resultados en la notebook

Se usaron datos de prueba aislados en Windows. El ensayo del escritorio recorrió la ventana de Tauri y el de Gemma ejecutó el modelo local por separado.

- **Autorización**. Pasaron 21 pruebas del controlador y tres recorridos nativos consecutivos de 20 consultas cada uno. Se completaron los 60 envíos con revisión, incluido el turno 13 de cada recorrido. No se observó el cierre prematuro en esas repeticiones.
- **Conversación y NOD**. Pasaron 45 de 45 casos en la ventana, 37 de razonamiento y ocho de documentos. También se comprueba que la aplicación rechace entradas inválidas. Estos resultados corresponden a los procedimientos locales de CEQIA.
- **Volumen Cognitivo**. Al contrastar el encabezado con la auditoría, el límite de la lista dejaba visibles 200 de 351 eventos recientes (57,0 %). Se separó el recuento de la lista de auditoría. Al repetir el recorrido se contabilizaron 351 de 351 (100 % en esta muestra) y 45 salidas para 45 consultas. Hubo 90 escrituras de historial completadas, cero señales de recuperación y cero de lenguaje. El total incluye etapas que no encienden una región. La lista sigue limitada a 200. La medición solo cubre el archivo activo y puede perder parte de los cinco minutos si el archivo rota.
- **Backend**. La suite de Rust sin características predeterminadas completó 538 pruebas con 48 omitidas y ningún fallo.
- **Frontend**. La compilación pasó y las pruebas del conjunto preparado para Git dieron 1029 aprobadas y siete omitidas.

### Gemma 4 E2B con llama.cpp

Cada fila recoge tres ejercicios distintos de una lección. «Sin pista» indica que se retiró el recordatorio del método. Todos recibieron la consigna de formato. Los dos temas de texto ofrecen opciones.

| Lección | Con pista | Sin pista | Total |
|---|---:|---:|---:|
| Orden de operaciones | 2/2 | 0/1 | 2/3 |
| Media | 2/2 | 0/1 | 2/3 |
| Mediana | 0/3 | — | 0/3 |
| Conjunción y disyunción | 2/2 | 0/1 | 2/3 |
| Contraposición | 1/1 | 2/2 | 3/3 |
| Premisas y conclusión | 1/2 | 1/1 | 2/3 |
| **Total** | 8/12 | 3/6 | 11/18 |

El ensayo final duró 111 segundos y registró 11 de 18 respuestas aceptadas, siete rechazadas y cero fallos técnicos. Que termine correctamente el comando indica que se verificó la persistencia de los resultados. No implica que el modelo aprobara todos los ejercicios.

En 4 + 2 × 4, Gemma explicó el cálculo correctamente, pero entregó 2 como producto intermedio y 12 como resultado final. CEQIA rechazó ese par y el siguiente ejercicio recuperó la pista. En contraposición, las tres elecciones fueron correctas aunque hubo explicaciones incompletas. La mediana falló en los tres intentos. Por tanto, lo demostrado es la adaptación del repaso y la verificación de campos concretos. Queda por distinguir errores de transcripción y de método, y comparar ejercicios inéditos equivalentes con y sin historial antes de atribuir una mejora al aprendizaje.
