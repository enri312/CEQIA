# CEQIA · Arquitectura cognitiva y plan de verificación

Decisión del 12 de diciembre de 2026. El objetivo es mantener un asistente local útil en una notebook con 4 GB de VRAM. El orden de trabajo es proteger la base, mejorar el aprendizaje y la memoria, probar la continuidad y medir el coste antes de sustituir el avatar.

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

Para la lección `statistics-3`, la cantidad de intentos selecciona una de cuatro muestras. Después del primer intento se presenta el desarrollo anterior. La guía proporciona las diferencias respecto del centro y plantea la suma sin dar el resultado actual. Gemma devuelve media, suma de cuadrados, divisor y varianza. Rust calcula esos cuatro valores independientemente y exige que todos coincidan. Una respuesta técnicamente inválida conserva el progreso. Un cálculo válido pero incorrecto cuenta como fallo. Se conserva el identificador y la huella de la lección.

Este ensayo mide resolución guiada. Queda probar problemas sin pistas, con diferente cantidad de datos, fracciones y muestras asimétricas. El verificador actual usa enteros y sólo se aplica a las ternas previstas.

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
| Media | Razonamiento en varios pasos, pendiente | Registrar operaciones verificables, reproducir el resultado con herramientas y detenerse si falta un dato. Verificar unidades, decimales, listas con texto y entradas inválidas. |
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
cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib live_variance_steps -- --ignored --nocapture
node --import ./evals/memory/resolve-ts.mjs evals/memory/brain-benchmark.mjs --port 18089
```

Para comparar con OpenJarvis y OpenAmika, fijar el modelo y su cuantización, hardware, corpus, permisos, semillas, contexto y rúbrica. Separar recuperación, generación y respuesta final de la aplicación. Registrar versiones, arranque frío, repeticiones, consumo y fallos. Publicar las limitaciones de cada adaptador. La comparación integral continúa pendiente. Ver [evaluaciones](../../evals/README.md).
