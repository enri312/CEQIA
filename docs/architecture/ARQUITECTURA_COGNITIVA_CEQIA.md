# CEQIA · Arquitectura cognitiva y plan de verificación

Decisión del 12 de diciembre de 2026. El objetivo es mantener un asistente local útil en una notebook con 4 GB de VRAM. El orden de trabajo es proteger la base, mejorar el aprendizaje y la memoria, probar la continuidad y medir el coste antes de sustituir el avatar.

[Avance global, versión y requisitos para Beta](AVANCE_CEQIA.md)

## Arquitectura acordada

El diagrama muestra responsabilidades. Las flechas hacia personalidad, voz y expresión corporal describen también conexiones que quedan por completar.

```mermaid
flowchart TD
    U[Conversación o visor] --> C[Controlador compartido]
    C --> P[Permisos y selección de contexto]
    P --> N[Núcleo cognitivo]
    N <--> M[Memoria y procedencia]
    N <--> R[Razonamiento y herramientas locales]
    N <--> A[Autoestudio y revisión]
    N --> V[Verificación de evidencia y atribución]
    V --> E[Estado cognitivo y respuesta]
    E --> T[Personalidad y continuidad]
    T --> X[Conversación]
    T --> Y[Voz]
    T --> Z[Avatar VRM]
    Z --> O[Ojos, rostro y cuerpo]
```

| Responsabilidad | Implementación y límite |
|---|---|
| Entrada común | [Controlador de Conversación](../../Frontend/src/core/conversation/conversation-page-controller.ts) y [visor](../../Frontend/src/core/embodiment/avatar-conversation.ts). Compartir historial, permisos y fuentes. Una vista nueva no debe crear una segunda memoria. |
| Selección y atribución | [Recuperación](../../Frontend/src/core/memory/memory-retrieval.ts), [contexto](../../Frontend/src/core/conversation/cloud-payload.ts) y [citas](../../Backend/src-tauri/src/conversation/attribution.rs). Separar los datos del usuario, las respuestas antiguas, las lecciones y los resultados calculados. |
| Persistencia | El registro canónico es `memory/records.json` bajo la raíz efectiva de datos. [Grafo](../../Backend/src-tauri/src/knowledge_graph.rs) y [revisiones](../../Backend/src-tauri/src/knowledge_graph/associations.rs) validan versiones y evidencia. Obsidian es una proyección. Una coincidencia temporal no autoriza una escritura. |
| Aprendizaje | [Coordinador](../../Backend/src-tauri/src/self_study.rs), [evaluación](../../Backend/src-tauri/src/self_study/prompts.rs) y [progreso](../../Backend/src-tauri/src/self_study/domain.rs). Se registra el desempeño por lección, sin modificar los pesos de Gemma. |
| Cálculo y modelo | [Conversación en Rust](../../Backend/src-tauri/src/cloud.rs) puede resolver cálculos mediante [aritmética local](../../Backend/src-tauri/src/tools/arithmetic.rs). Autoestudio verifica por separado lo producido por el modelo. |
| Presencia | Rust y Tauri controlan recursos. [El visor TypeScript](../../Frontend/src/core/embodiment/avatar-scene.ts) interpreta el VRM. Blender conserva la obra editable. Python puede preparar exportaciones aisladas. Integrar las acciones por etapas. |

## Límite de modelos y presupuesto de recursos

Decisión del 20 de diciembre de 2026. CEQIA admite como máximo tres modelos de lenguaje. Rust coordina la selección de los modelos y mantiene una única memoria y un único historial de conversación. Whisper, Fish Audio y el visor son componentes de percepción y presentación cuyos recursos también se incluyen en las mediciones.

| Rol | Modelo | Política inicial |
|---|---|---|
| Principal | Gemma 4 E2B Q4_K_M | GPU con descarga parcial de capas. Texto normalmente y proyector cuando se necesita percepción |
| Especialista candidato | LFM3-1.7B Q4_K_M | GPU preferida si cabe tras suspender Gemma, con alternativa CPU. Salida breve para extracción y revisión |
| Verificador | Qwen 3.5 4B Q4_K_M | GPU parcial o CPU bajo demanda, después de cerrar LFM3. Consultarlo cuando el verificador de Rust detecte incertidumbre que requiere una segunda opinión |

La coordinación se realiza a nivel de aplicación. Un modelo Mixture of Experts (MoE) usa un enrutador interno y expertos dentro de sus propias capas. En CEQIA los modelos son independientes y reciben únicamente el contexto necesario y autorizado de la misma memoria. Se pueden usar menos de tres modelos en cualquier sesión. La integración del candidato depende de demostrar mejoras con los bancos nuevos acordados.

La instalación objetivo es Windows con llama.cpp b13368 (v1.2.0), 24 GB nominales de RAM y 4096 MiB de VRAM. La versión b10809 queda archivada fuera del flujo normal. El [planificador de P18](PLANIFICADOR_RECURSOS_P18.md) coordina los tres GGUF en la revisión de identificadores. Gemma se suspende antes de cargar un auxiliar. Cuando el presupuesto lo permite, LFM3 usa 24 capas y Qwen 24 de sus 32 capas en GPU, siempre con carga secuencial.

La medición puntual de Windows mostró 23,71 GiB de RAM visible y 8,32 GiB disponibles según `FreePhysicalMemory`. El escritorio ocupaba 427 MiB de VRAM. Es una sesión con otras aplicaciones abiertas y el valor disponible cambia durante el uso. Los tamaños de archivo GGUF no equivalen a la memoria de ejecución. La caché de contexto, los buffers de cómputo, Windows, voz y avatar también consumen recursos.

### Política para el planificador de inferencia

- Mantener una sola generación de modelo de lenguaje activa y un solo modelo cargado con capas en GPU. Suspender Gemma al quedar inactivo durante cinco segundos. Esperar a que descargue sus pesos antes de lanzar LFM3 y Qwen secuencialmente. Liberar cada especialista al terminar su tarea. En Windows, cuando el margen es escaso, el controlador solicita reducir la memoria física residual del proceso propio de Gemma que ya está suspendido.
- Empezar con contexto de 4096 tokens y una petición de inferencia a la vez. Rust resuelve cálculos exactos y consultas de memoria deterministas directamente cuando puede.
- Usar un objetivo de 3500 MiB de VRAM total y un margen mínimo de 3 GiB de RAM disponible. Comprobar el margen antes de cada carga y durante la inferencia. Los valores se validan en P18.
- Cuando el margen resulte insuficiente, suspender Autoestudio durante la interacción, evitar la carga adicional y responder con el modelo principal o una abstención justificada. No depender de la paginación de Windows como capacidad normal de inferencia.
- Compartir las fichas seleccionadas y los resultados verificados por Rust. Las conclusiones de un modelo no pasan a la memoria persistente sin el mecanismo de validación y autorización de CEQIA.

### Criterio de aceptación

1. Comparar Gemma solo y Gemma con un especialista activo bajo demanda, usando bancos inéditos de 20 consultas por tarea. Exigir una mejora verificable de precisión o abstención, ninguna cita excluida y registrar correcciones falsas y latencia total p50/p95.
2. Comparar Qwen en CPU mediante llama.cpp con el resultado previamente medido del auxiliar. Validar disponibilidad real de RAM y comprobar que la carga se libera. Los tres roles pueden aprobarse por separado.
3. Ejecutar P18 durante 30 minutos con voz y visor activos. Registrar RAM disponible mínima, VRAM máxima, latencia, fluidez y fallos. Exigir cero cierres y errores de memoria, sin exceder 4096 MiB y comprobar el margen objetivo. Si el modelo auxiliar no cabe, el planificador debe diferirlo y conservar la conversación.

La [comparación de Gemma con LFM3](COMPARACION_LFM3_GEMMA4.md) aporta los resultados iniciales. La [prueba de cooperación inicial](PLANIFICADOR_RECURSOS_P18.md#resultados-en-la-notebook) aprobó la secuencia textual en 55,62 s con ambos especialistas en CPU. La [aceptación nativa de P18](P18_AVATAR_CONVIVENCIA.md#resultado-de-la-aceptación-de-30-minutos) completó los 30 minutos con 12/12 consultas y voz Fish Audio, 2798 MiB de VRAM máxima y 4027 MiB de RAM disponible mínima. La evaluación de transferencia inédita P12 y la [aceptación artística P19](P19_AVATAR_CEREBRO.md) siguen pendientes. El plan de presentación de Rust reutiliza los intercambios verificados del historial y el detector de afectos explícitos; el avatar ejecuta únicamente las acciones corporales enumeradas solicitadas por el usuario.

## Punto de partida y avance

El diagnóstico inicial registró 494 pruebas Rust y 1.013 Vitest aprobadas. La rama local estaba 12 commits detrás de GitHub, con 330 archivos modificados, 17 eliminados y 61 entradas nuevas en el resumen de Git. La consolidación `2f409df` conserva como padre `fab0114`. Los archivos privados y el modelo de Blender quedan fuera de la publicación.

| Medición | Diagnóstico | Avance y alcance |
|---|---|---|
| Autoestudio | 50 de 51 lecciones disponibles. Varianza muestral acumulaba 112 intentos sin aprobar. | Prueba aislada con Gemma 4 E2B Q4_K_M. De 2/5 con respuesta estructurada a 5/5 con guía de diferencias. Cuatro ternas equidistantes y una repetición. El registro real conserva su estado hasta un próximo ejercicio válido. |
| Selección de contexto | 9/9 en matemáticas y 17/17 en humanidades. | Mide inclusión de la lección. La respuesta y la explicación requieren verificaciones independientes. |
| Fichas ficticias | 13/14 primeras posiciones y 3/6 consultas negativas con alguna ficha. | 14/14 y 1/6 tras ampliar vocabulario y restringir sujetos con nombre. El vocabulario es léxico. Queda evaluar paráfrasis inéditas. |
| Atribución de actores | 3/4 según el evaluador, 4/4 en revisión humana. | Se corrigió el reconocimiento de CEQIA junto al nombre histórico. Una corrección del evaluador no implica mejora del modelo. |
| Grafo local | Tres nodos, uno confirmado y dos por revisar, sin relaciones. | Es una observación de esa instalación. El nuevo vínculo por referencia es provisional y no aumenta las relaciones persistentes. |

### Verificación en Windows

- 497 pruebas de la biblioteca Rust aprobadas y 40 omitidas en la ejecución base. La prueba de varianza con servidor local se ejecutó por separado.
- 1.017 pruebas Vitest aprobadas y dos omitidas. También pasaron 23 pruebas de Obsidian, 22 de respaldo y dos de privacidad.
- Se comprobó Dioxus y se compiló la interfaz con dependencias instaladas mediante `npm ci --offline` en una copia limpia del índice de Git. Vite advirtió sobre paquetes de más de 500 kB. Esto no verifica el instalador ni la ventana nativa.
- Los 148 archivos de datos conservaron sus huellas SHA-256. Las evaluaciones de generación emplearon fichas ficticias y un servidor de texto local con 4.096 tokens de contexto, 16 capas descargadas a la GPU, cuatro hilos y un turno simultáneo.
- El resultado del ejercicio se comprobó por separado del guardado. Una prueba con almacenamiento temporal conservó los fallos al pasar de 112 intentos fallidos a un acierto en el intento 113. Ningún intento de laboratorio se anotó en el progreso personal.

En la ejecución final de 20 preguntas con semilla 42, el modelo devolvió el dato esperado en 14/14 y atribuyó los roles en 4/4. La mediana fue de 2.507 ms y no se detectaron datos prohibidos ni respuestas truncadas. El evaluador reconoció 5/6 abstenciones. En el caso restante, el modelo dijo «La etiqueta Violeta no tiene un color definido en la información que tengo». La revisión humana lo clasifica como abstención. La medición corresponde al modelo con contexto preparado, antes del procesamiento final de escritorio.

### Fallos observados durante el ajuste

Una ejecución confundió el nombre de una etiqueta con una propiedad del objeto. Otra intercambió al autor de una corrección con el asistente. Al preguntar quién encargó una tarea y a quién, dos instrucciones de prueba invirtieron los roles. La guía actual pide identificar el sujeto del pedido y el de la acción solicitada. Se conserva el caso Lince del [banco de pruebas](../../evals/memory/brain-benchmark.mjs) para detectar regresiones.

La evaluación automática reconoce expresiones concretas de abstención. Revisar por separado si el texto reconoce la falta de información con otra redacción. El acierto de un código de documento tampoco demuestra que los actores estén bien atribuidos. Estos casos se usaron durante el ajuste y no sustituyen un conjunto independiente.

### Cómo se evalúa la varianza

En CEQIA 0.2 Alfa, `statistics-3` alterna bloques de ocho ejercicios de repaso con bloques de ocho ternas de práctica tomadas de una secuencia reproducible de 1024 muestras distintas. Gemma devuelve la media, suma de cuadrados, divisor y varianza. En repaso la primera petición incluye la regla general. En práctica se suprime la regla en el primer intento. Rust calcula los cuatro valores de forma independiente.

Si la respuesta falla, se indica el primer paso incorrecto o se solicita otro JSON cuando el formato o el rango numérico impiden evaluarla. Sólo se permite una segunda respuesta pedagógica. Si existe un ejemplo aprobado distinto del ejercicio objetivo, el tutor recupera esa solución anterior y la regla general de cálculo. Si falta, la guía de corrección de ternas indica las diferencias o descompone los cuadrados. Gemma tiene que completar los resultados. El ejercicio se califica una sola vez. Si la respuesta final es inválida se conserva el avance previo. Un resultado evaluable pero incorrecto cuenta como fallo. En varianza se conservan los últimos 16 resultados evaluables con su primer error y la aprobación final en la misma escritura del registro. El [tutor adaptativo](P12_TRANSFERENCIA_NOD.md#repaso-adaptativo-y-volumen-cognitivo) usa los seis más recientes para reforzar fallos repetidos. El [registro del modo de intento](P12_MEMORIA_PROCEDIMENTAL.md) distingue práctica, recuperación procedimental y transferencia independiente. En la [transferencia matemática](P12_RAZONAMIENTO_PROPIO.md), Gemma realiza sus propias operaciones antes de entregar cuatro valores estrictamente verificados. El historial identifica el error final cuando persiste después de la corrección. Volumen muestra los aciertos iniciales por condición en la misma ficha. Los registros antiguos conservan su historial sin atribuirles una condición desconocida. La proyección para Conversación conserva únicamente el contenido curricular aprobado.

El [procedimiento de varianza](P12_TRANSFERENCIA_NOD.md#procedimientos-verificados) se conserva como un ejemplo comprobado asociado al intento aprobado. El planificador local decide el número de cálculos a partir de los campos solicitados y la dirección de la comparación según la pregunta. Verifica los pasos con la identidad de diferencias entre pares y conserva empates. Los pasos disponibles están definidos en Rust.

La [elección del procedimiento](P12_ELECCION_MODELOS.md) admite una medida explícita o una regla revisada del propietario. Conversación solo pasa títulos de episodios y pares de título y contenido de preferencias autorizadas. Memoria contrasta el origen con el registro local y su vigencia. NOD solo recibe la ruta de lectura. Rust verifica los valores y vuelve a comprobar la regla antes de citarla. En Autoestudio un error recurrente puede activar una corrección aprobada de otro ejercicio. Las pruebas sin pistas permanecen separadas.

La lección conserva su identidad y su huella. Este mecanismo no entrena los pesos ni crea un segundo proceso de inferencia. Las tareas de fondo respetan la pausa de estudio y ceden el motor a la voz. La herramienta de cálculo de Conversación sigue funcionando por separado. El tutor sigue limitado a ternas de resultados enteros. La [consulta documental con NOD](P12_TRANSFERENCIA_NOD.md) acepta listas de longitud variable y resultados fraccionarios, sin modificar el avance de estudio.

#### Evidencia de CEQIA 0.2 Alfa

Prueba local con Gemma 4 E2B Q4_K_M, llama.cpp, contexto de 4.096 tokens, 16 capas de GPU, cuatro hilos y una sola secuencia. Se usó un servidor de prueba independiente de la aplicación. Las ocho muestras forman parte del material de desarrollo.

| Muestras | Primer intento correcto | Corregidas con ayuda | Correctas al terminar |
|---|---:|---:|---:|
| Cuatro equidistantes | 2 | 2 | 4 |
| Cuatro asimétricas | 0 | 2 | 2 |
| Total | 2/8 | 4/6 | 6/8 |

El verificador rechazó las respuestas finales para [2, 3, 7] y [3, 7, 8]. La comprobación en vivo exige cuatro aciertos finales en las muestras simétricas. Las asimétricas se informan por separado. La [prueba independiente de transferencia](P12_TRANSFERENCIA_NOD.md) del 20 de diciembre obtuvo 0/10 en cada serie sin ayuda. P12 sigue abierto. El historial de uso personal no se utiliza para las pruebas. Los resultados no se extrapolan a otros temas.

### Cómo se consultan las asociaciones persistentes

En Núcleo → Flujo cognitivo, seleccionar los episodios y citar un fragmento exacto de cada título. Pulsar «Revisar relación» y luego «Confirmar y guardar relación». En Conversación o en el visor, con Gemma local y los recuerdos habilitados, escribir «¿Qué vínculos confirmados tengo sobre Rust?». Se admite un tema de una palabra. La consulta usa las fichas autorizadas visibles en el turno. Si el recuperador sólo presenta una, la respuesta pide dos episodios completos. No se adjunta un vecino del grafo en secreto.

Rust vuelve a leer el registro de revisiones y verifica las versiones, los fragmentos citados y la vigencia de ambas fuentes. El tema debe aparecer como palabra en al menos uno de los títulos. Se rechazan títulos duplicados y referencias recortadas. El vínculo aprobado identifica una relación entre episodios, sin certificar los hechos narrados. Si se retira la relación o cambian los originales, deja de poder citarse por esta vía. Esta pregunta local no llama al modelo ni programa una nueva extracción automática. La creación de relaciones desde el propio chat sigue pendiente.

### Aceptación nativa P13

El 19 de diciembre de 2026 se verificó el escritorio de Windows en la notebook con Tauri, WebView2, Dioxus y el VRM actual. El [ensayo reproducible](../../scripts/testing/desktop/p13-native.mjs) usa un perfil nuevo, dos episodios sintéticos y el registro real de asociaciones en una carpeta temporal de la ejecución. Desactiva el autoestudio y el aprendizaje automático para aislar las escrituras.

1. En Configuración se seleccionó Gemma local. En Flujo cognitivo se citó «Rust» en los dos episodios. La revisión previa dejó el registro vacío. Sólo la confirmación creó la revisión 1.
2. Se cerró el primer proceso y se abrió otro sobre el mismo almacén de prueba. En cada pantalla se escribió «¿Qué vínculos confirmados tengo sobre Rust?», se comprobó el contexto y se autorizó el turno. El visor exigió el VRM cargado. Cada respuesta mostrada se cotejó con un nuevo intercambio del historial y su identificador de operación local.
3. En Conversación → Contexto y permisos se desmarcó «RAG local de recuerdos». El permiso se comparte entre chat y visor durante la sesión y los cambios invalidan revisiones pendientes. Al reiniciar se aplican los valores iniciales del proveedor. La relación aprobada persiste independientemente de ese permiso.
4. Se retiró la relación y se reactivaron los recuerdos. Después se restauró la relación. Se verificó por SHA-256 que el archivo de episodios seguía intacto.
5. Con CEQIA cerrada se cambió el título del segundo episodio de prueba manteniendo «Rust». En un tercer proceso se comprobó que la revisión 3 seguía guardada pero la fuente ya no estaba vigente. El archivo modificado conservó su nueva huella al terminar.

| Estado | Conversación | Visor del avatar |
|---|---|---|
| Aprobada tras reiniciar | Dos fichas y dos citas | Dos fichas y dos citas |
| Recuerdos desactivados | Ninguna ficha en el contexto | Ninguna ficha en el contexto |
| Retirada, revisión 2 | Sin vínculo vigente | Sin vínculo vigente |
| Restaurada, revisión 3 | Ambas citas recuperadas | Ambas citas recuperadas |
| Segunda fuente modificada | Sin vínculo vigente | Sin vínculo vigente |

**Resultado de P13.** Diez consultas correctas. Para repetir, con el puerto 5173 libre, el entorno de desarrollo de Windows, el motor Gemma instalado y el VRM local disponible, ejecutar `npm run test:p13` en la raíz. El comando compila la interfaz y el ejecutable de depuración, abre tres procesos sucesivos y deja capturas y `result.json` bajo `runtime/artifacts/dioxus/native/p13-*`. No publicar los perfiles ni las capturas del avatar. La consulta de asociaciones la resuelve Rust sin generar texto con Gemma ni Qwen. No se verificaron voz, uso prolongado, datos personales ni el nuevo avatar de Blender.

### Cómo se propone una asociación

Ejemplo ficticio para Conversación local con recuerdos habilitados.

1. Una ficha «Proyecto Delta» menciona «expediente ZX-42». Otra titulada «Entrega final» menciona el mismo expediente.
2. Preguntá «¿Qué fichas relacionadas hay con el proyecto Delta?».
3. Si hay una única ficha inicial y una única candidata elegible con la misma referencia tipificada, se pueden presentar ambas. El tipo debe coincidir entre expediente, pedido, contrato, lote o caso. El identificador admite de dos a doce letras, un guion y de dos a diez dígitos.
4. Rust comprueba las dos referencias completas, cita los títulos y declara que el vínculo queda sin confirmar. Una coincidencia de código por sí sola no establece causalidad.
5. Repetí con una ficha archivada, otra coincidencia, un código distinto y la memoria desactivada. No debe agregarse una segunda ficha por esta vía. La asociación provisional tampoco debe reforzar automáticamente a la segunda ficha.

El mecanismo se limita a consultas explícitas de texto local, con un asunto identificado por nombre. La búsqueda híbrida puede prevalecer. Queda probar el recorrido completo en Tauri y diseñar la aprobación de propuestas desde esta respuesta.

## Plan de trabajo y criterios de cierre

| Prioridad | Trabajo y estado | Evidencia exigida para cerrar |
|---|---|---|
| Alta | Consolidación de Git y privacidad, publicada | SHA local y remoto iguales, historial recuperable, índice sin datos privados y construcción reproducible desde una copia limpia. Repetir la construcción en otra instalación. |
| Alta | Aprender de errores, parcial | Conservar fallos previos, rechazar una respuesta acertada con pasos incorrectos, demostrar transferencia a ejercicios inéditos y comprobar el progreso al reiniciar. |
| Alta | Recuperación semántica, parcial | Repetir las 14 consultas positivas y seis negativas, agregar preguntas inéditas y medir precisión, abstención y latencia por separado. Evitar contexto irrelevante. |
| Alta | Memoria asociativa, parcial | Citar dos fichas sin confirmar coincidencias dudosas. Exigir aprobación para persistir, comprobar recarga, revocación y cambio de versión sin alterar los originales. |
| Alta | Procedencia y vigencia, parcial | Por afirmación distinguir ficha, cálculo, modelo o dato sin verificar. Probar dos fechas, cambios intermedios, causas discrepantes, aclaración aprobada y nueva conversación en ambas vistas. |
| Media | Razonamiento en varios pasos para medidas · [P08](P08_MEDIDAS_NOD.md) | Rust convierte dos medidas, calcula y comprueba por inversión la operación y la unidad de salida. Pide aclaración ante datos insuficientes dentro del formato admitido. Quedan fuera las listas con texto, los planes libres y la transferencia de P12. |
| Media | Personalidad y continuidad, parcial | Probar corrección de una preferencia, cambio de vista y reinicio. Respetar el dato vigente y el retiro de permisos sin inventar memoria. |
| Media | Recursos y coexistencia, pendiente | Con el mismo modelo y preguntas comparar conversación sola, con voz y con visor. Registrar RAM, VRAM máxima, latencia mediana y p95, fluidez y fallos. Exigir ausencia de agotamiento de memoria. |
| Posterior | Presencia y nuevo VRM, pendiente | Probar una copia de la revisión vigente de Blender. Comparar cuerpo entero, iris, parpadeo, labios, pelo, accesorios, físicas y clips propios en la notebook. Reemplazar únicamente tras aprobación visual y conservar reversión. |

La presencia deberá reflejar reposo, consulta, razonamiento, respuesta e incertidumbre mediante eventos observables. Respetar los colores de ojos diseñados en Blender y movimientos discretos. Mantener preferencias en Configuración. Una animación no constituye evidencia de aprendizaje.

## Repetición local

Desde la raíz, con las dependencias instaladas, ejecutar en PowerShell.

```powershell
npm test
npm run build
npm run dioxus:check
cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib
node --import ./evals/memory/resolve-ts.mjs evals/memory/brain-benchmark.mjs
node --import ./evals/memory/resolve-ts.mjs evals/memory/study-retrieval-baseline.mjs
node --import ./evals/memory/resolve-ts.mjs evals/memory/study-retrieval-baseline.mjs --humanidades
```

Para evaluar respuestas hace falta un servidor local compatible con llama.cpp en la dirección de bucle local. En este ejemplo se usa el puerto 18089. Las fichas del banco de pruebas son ficticias. El ensayo de varianza no escribe el progreso personal.

```powershell
$env:CEQIA_QUIZ_PORT = '18089'
cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib live_variance_tutor -- --ignored --nocapture
node --import ./evals/memory/resolve-ts.mjs evals/memory/brain-benchmark.mjs --port 18089
```

Para comparar con OpenJarvis y OpenAmika, fijar el modelo y su cuantización, hardware, corpus, permisos, semillas, contexto y rúbrica. Separar recuperación, generación y respuesta final de la aplicación. Registrar versiones, arranque frío, repeticiones, consumo y fallos. Publicar las limitaciones de cada adaptador. La comparación integral continúa pendiente. Ver [evaluaciones](../../evals/README.md).
