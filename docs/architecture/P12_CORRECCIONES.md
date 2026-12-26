# P12 · Diagnóstico y memoria de correcciones

25 de diciembre de 2026 · CEQIA 0.2 Alfa · 17/20 hitos para 1.0

Desde la [ampliación de procedimientos](P12_PROCEDIMIENTOS_RUST.md), el diagnóstico puede incluir una solución local verificada. Las mediciones de esta página corresponden al paso anterior.

## Qué cambia en Autoestudio

1. Si falla el ejercicio inicial de opción múltiple, se repasa la lección con una consigna general. Aún no hay evidencia de un paso concreto.
2. En las variantes, el [evaluador](../../Backend/src-tauri/src/self_study/prompts.rs) comprueba el formato y los resultados solicitados. El [diagnóstico](../../Backend/src-tauri/src/self_study/repair.rs) identifica el primer campo incorrecto. Una operación explicada correctamente y mal transcrita puede fallar. No se atribuye una causa mental ni se comprueba toda la explicación.
3. En el registro de la lección se guarda un campo opcional `repair` con el paso y el número de intento. Esa clave recupera una regla de corrección programada en Rust. No se guardan respuestas ni soluciones en ese campo. El próximo fallo reemplaza al anterior. Un fallo técnico conserva la calificación. Se admiten fichas antiguas sin el campo. Para volver a una versión que rechaza campos nuevos puede ser necesario restaurar un respaldo anterior.
4. El [generador](../../Backend/src-tauri/src/self_study/variants.rs) prepara otro problema de la misma familia. Recupera la regla si el último intento falló y la retira tras un acierto. Las plantillas son finitas. El sistema adapta el contexto de práctica y mantiene los pesos de Gemma.
5. El [Volumen](../../Frontend/src/core/memory/self-study.ts) muestra el estado en la ficha y en el último repaso completado si se puede identificar una única lección reciente. Cuenta los aciertos consecutivos desde el fallo, descontando el primero con ayuda. La ficha pendiente queda fuera de Conversación. El visor distingue los resultados guardados de la actividad actual.

| Lección | Primer desacuerdo | Corrección |
|---|---|---|
| Orden de operaciones | Producto o suma | Multiplicar los factores o incorporar el primer término |
| Media | Total, cantidad o división | Agrupar, contar o dividir |
| Mediana | Lista ordenada o promedio central | Ordenar en Rust los datos nuevos o trabajar con las posiciones centrales |
| Lógica booleana | Entradas, conjunción o disyunción | Revisar los valores o el operador |
| Contraposición | Texto de opción distinto | Invertir y negar ambas proposiciones |
| Argumento | Texto de opción distinto | Revisar el conector y elegir la premisa o conclusión |

Una discrepancia de texto puede deberse a una paráfrasis. Reutilizar estas reglas en variantes no demuestra aprendizaje abierto fuera de estas familias. La práctica de varianza mantiene su propio historial.

## Ensayo local con Gemma 4 E2B

Se amplió el [ensayo de tres rondas](P12_REPASO_VARIABLE.md) a cinco por lección con llama.cpp en la notebook. El fallo inicial simulado de cada tema solo inicia el repaso. Las 30 respuestas son del modelo, con 29 preguntas distintas porque una combinación booleana se repite. Se usaron datos temporales con generación, evaluación, escritura y relectura reales. No se midió el planificador en segundo plano.

| Serie inicial | Con ayuda | Sin pista de método | Total |
|---|---:|---:|---:|
| Orden de operaciones | 3/3 | 0/2 | 3/5 |
| Media | 2/3 | 0/2 | 2/5 |
| Mediana con recordatorio verbal | 0/5 | — | 0/5 |
| Conjunción y disyunción | 3/3 | 0/2 | 3/5 |
| Contraposición | 1/1 | 4/4 | 5/5 |
| Premisa o conclusión | 2/3 | 1/2 | 3/5 |
| **Total** | **11/18** | **5/12** | **16/30** |

De los 12 ejercicios inmediatamente posteriores a un error real, 7 se resolvieron con ayuda. En cuatro casos hubo otra ronda después del acierto guiado. Solo uno mantuvo el acierto al retirar la ayuda. En los otros tres aciertos guiados terminó la serie antes de comprobarlo. La ayuda depende del intento anterior y los problemas cambian. Estas proporciones no miden una ventaja causal ni se comparan directamente con las 18 preguntas históricas.

### Comprobación específica de la mediana

Los cinco rechazos iniciales empezaban en el orden de los datos. En una segunda serie, Rust ordenó la lista nueva cuando la respuesta anterior falló en ese paso. Gemma debía devolver la lista ordenada y su mediana. Hubo 0/5 aciertos. En dos casos con ayuda escribió 12 y 22 correctamente en la explicación, pero entregó 16 y 30 como resultados. El verificador los rechazó.

En la versión final, si se recupera la corrección de orden, Rust ordena la entrada nueva sin proporcionar la mediana. Gemma devuelve únicamente el promedio central y Rust lo contrasta con el resultado esperado. Si acierta, el próximo ejercicio vuelve a pedir la lista completa y la mediana sin ayuda. Si la discrepancia está en el resultado central, se registra ese paso por separado. Las tres series de mediana usan las mismas preguntas. Son ensayos de desarrollo, sin reserva ciega.

La repetición final de mediana dio **0/5**. Hubo tres fallos de orden y dos de promedio central. En las dos intervenciones con ordenamiento de Rust se recibieron 28 y 2 cuando correspondían 12 y 22. Ninguna respuesta incorrecta se aprobó. La simplificación del formato no mejoró la calificación y no se alcanzó la fase sin ayuda. Solo se repitió esta lección después de los cambios específicos. El siguiente experimento debería comprobar la selección de las dos posiciones centrales y la división como operaciones separadas en datos reservados.

## Verificación en Windows

- Rust en el conjunto preparado para Git con 540 aprobadas y 48 omitidas. Se probaron las 12 categorías con errores controlados, la relectura de disco, la retirada de la ayuda y la conservación de la nota ante respuestas no evaluables.
- Compilación del frontend y 1031 pruebas aprobadas con siete omitidas. Las pruebas de proyección cubren los tres estados de corrección.
- Obsidian con 21 aprobadas y dos omitidas, respaldo con 22 aprobadas y privacidad con dos aprobadas.
- En Tauri se observó «Corrección pendiente · multiplicar antes de sumar» con el registro sintético de aritmética. No se observó una sesión completa de entrenamiento con el visor abierto. El ensayo de inferencia se ejecutó por separado.

El avance se mantiene en 85 %. Este trabajo amplía P12. P04, P19 y P20 siguen abiertos.

## Cómo reproducir en Windows

Desde la raíz, con el entorno de inferencia de esta notebook.

```powershell
New-Item -ItemType Directory -Force runtime/artifacts | Out-Null
$env:CEQIA_TEST_REPAIR_SNAPSHOT = "$PWD/runtime/artifacts/repair-sample.json"
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib -j 2
$env:CEQIA_TEST_REPAIR_SNAPSHOT = $null
npm run build
node scripts/testing/desktop/p13-native.mjs --repair
$env:CEQIA_INFERENCE_HOME = 'D:/CEQIA-model-evaluation'
node evals/p12-gemma.mjs --generalized
node evals/p12-gemma.mjs --generalized --median-only
```

El [ensayo de escritorio](../../scripts/testing/desktop/p13-native.mjs) carga el ejemplo sintético de Rust con Autoestudio pausado y comprueba el diagnóstico en Tauri. Las líneas LIVE corresponden a calificaciones y REPAIR a la memoria después de guardar. El comando valida la ejecución. Solo `Ok(true)` cuenta como acierto. Las dos órdenes de inferencia usan la versión actual del procedimiento de mediana.
