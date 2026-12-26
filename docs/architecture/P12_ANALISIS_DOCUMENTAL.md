# P12 · Planificación de análisis documental

26 de diciembre de 2026 · CEQIA 0.2 Alfa · 17/20 hitos para 1.0

Si desconocés las rutas, podés [buscar informes por tema](P12_BUSQUEDA_ENTRENAMIENTO.md). Las instrucciones siguientes usan rutas explícitas.

## Qué pedirle a CEQIA

Con Gemma local seleccionada y la lección de mediana aprobada en Autoestudio, creá entre dos y cuatro archivos .md o .txt en el espacio de trabajo de NOD. Cada campo debe aparecer una sola vez por archivo. Usá las mismas unidades.

| Archivo | Primera línea | Segunda línea |
|---|---|---|
| enero.md | Ventas: 10 | Serie: [9, 10, 11] |
| febrero.txt | Ventas: 11 | Serie: [10, 11, 12, 98] |
| marzo.md | Ventas: 99 | Serie: [10, 11, 12] |

En Conversación o en el chat de texto del visor, revisá y autorizá una de estas preguntas.

- «Analizá Ventas en enero.md, febrero.txt y marzo.md».
- «Revisá Serie en enero.md, febrero.txt y marzo.md».
- «Compará Ventas en enero.md, febrero.txt y marzo.md y detectá anomalías».

«Compará Ventas en enero.md y febrero.txt» conserva la comparación literal anterior. Para el análisis numérico usá «Analizá» o «Revisá». Las rutas y el campo los elige el usuario. CEQIA decide el procedimiento según los datos. El alcance se limita a estas consultas y a los archivos autorizados. No busca automáticamente todos los informes de un período.

## Decisiones y verificaciones

1. El [selector de NOD](../../Backend/src-tauri/src/cloud/nod_evidence.rs) identifica el objetivo y comprueba los nombres antes de leer. El [lector compartido](../../Backend/src-tauri/src/cloud/nod_evidence/multi.rs) exige rutas distintas, una coincidencia por archivo y campo, y una segunda lectura con la misma huella. El informe cita las líneas y sus huellas.
2. El [planificador local](../../Backend/src-tauri/src/cloud/nod_evidence/analysis.rs) trata un número por documento como una serie entre documentos. Si todos los campos son listas, analiza cada lista por separado y después compara sus medianas. Una mezcla de listas y números se rechaza. Las listas admiten de 2 a 64 valores. Los números admiten signo, punto y hasta tres decimales, entre −1 000 000 y 1 000 000. No se infieren conversiones de unidades.
3. Rust ordena y verifica los rangos de los valores centrales contando cuántos elementos son menores y mayores. Usa enteros escalados para conservar los decimales. Calcula la desviación absoluta mediana, la mediana de las distancias absolutas al centro. Comprueba cada alerta tanto con la distancia como con los límites del intervalo.
4. Elegimos como regla exploratoria una distancia estrictamente mayor a tres desviaciones absolutas medianas sin factor de escala. La igualdad no activa alerta. Con dispersión nula se marcan diferencias para revisar. Con menos de tres observaciones solo se comparan valores. Una muestra pequeña, cambios de escala o estacionalidad pueden producir señales engañosas. Una alerta no confirma un error ni su causa.
5. El [Volumen Cognitivo](../../Backend/src-tauri/src/core_activity.rs) muestra los análisis verificados de los últimos cinco minutos y cuántos tuvieron al menos una alerta. Cuenta una vez cada informe aunque señale varios valores. No suma los informes a las consultas individuales de NOD ni atribuye inferencia de lenguaje a las operaciones de Rust. Una respuesta de aclaración puede sumar una salida sin incrementar los análisis.

## Aprendizaje y posible ajuste futuro

El planificador ejecuta reglas comprobables. Autoestudio conserva intentos y correcciones fuera de Gemma. En esta ruta el cálculo funciona sin inferencia generativa y no se modifican los pesos del modelo.

Un posible experimento futuro en [Lightning AI](https://lightning.ai/docs/platform/train/finetune-models/training-guide) sería ajustar un modelo para interpretar preguntas expresadas de formas distintas y elegir herramientas. Primero conviene preparar ejemplos sintéticos revisados, separar familias de problemas entre entrenamiento y evaluación, y medir el modelo actual con preguntas reservadas. Después habría que comparar la versión ajustada en llama.cpp en la misma notebook, incluidas las abstenciones correctas, las citas, el tiempo de respuesta y el máximo de memoria. Las soluciones que Rust obtuvo después de un fallo de Gemma no deben contarse como aciertos del modelo base. No se transfirieron datos a Lightning AI ni se entrenó un modelo. Lean queda fuera del alcance.

## Reproducción en Windows

```powershell
New-Item -ItemType Directory -Force runtime/artifacts | Out-Null
$env:CEQIA_TEST_TRANSFER_SNAPSHOT = "$PWD/runtime/artifacts/transfer-sample.json"
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib -j 2
$env:CEQIA_TEST_TRANSFER_SNAPSHOT = $null
npm run build
node scripts/testing/desktop/p13-native.mjs --plans
```

El [ensayo de escritorio](../../scripts/testing/desktop/plans-native.mjs) crea un perfil aislado y tres documentos sintéticos. Requiere la instalación local de NOD, WebView2 y el visor VRM. El perfil incluye una aprobación de prueba generada en Rust y mantiene pausado Autoestudio.

## Resultados de la notebook

En la ventana de Tauri, con tres documentos sintéticos, se verificaron cuatro respuestas.

| Entrada | Resultado |
|---|---|
| Una lista y un valor individual | Pidió unificar el formato. No se registró un análisis completado. |
| Valores 10, 11 y 12 | Mediana 11, sin alertas. |
| Ventas de 10, 11 y 99 | Conversación identificó 99 en marzo.md, línea 1. |
| Tres listas de la segunda línea | El visor señaló 98 en la posición 4 de febrero.txt. Las tres medianas comparadas entre sí no generaron otra alerta. |

Los tres informes incluyeron las tres fuentes y sus huellas. Las verificaciones del archivo, del historial de Autoestudio y del registro de actividad pasaron. Volumen mostró 91 eventos, cuatro salidas, tres análisis y dos informes con alertas. No hubo señales de lenguaje. No se evaluaron voz, interpretación libre, datos reales ni precisión estadística general.

Se probaron los cambios preparados para Git en una copia aislada. Rust pasó 545 pruebas con 48 omitidas. El frontend pasó 1033 con siete omitidas. La prueba de escritorio se hizo en el proyecto local con datos aislados. Esta ampliación de P12 mantiene el 85 % del plan de producto. Quedan P04, P19 y P20.
