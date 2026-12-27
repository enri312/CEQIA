# CEQIA 0.2 Alfa · Mediana, prueba SNN y atención del avatar

## De la selección a un cálculo comprobable

El [examen anterior](P12_VERIFICADOR_TRANSFERENCIA.md) dejó cuatro decisiones mal clasificadas en los dos modelos. La entrada contenía una única serie numérica y el protocolo de análisis de NOD pedía hallar su centro. En este contexto Rust elige la mediana tras validar la serie. Los estados con una mediana ya calculada conservan prioridad y pasan a comprobación de fuentes. La regla no redefine preguntas libres sobre tendencia, diferencia o evolución.

| Caso | Serie | Mediana verificada en Conversación |
|---|---|---:|
| 17 | 33, 31, 15 | 31 |
| 33 | 30, 28, 12 | 28 |
| 45 | 34, 32, 16 | 32 |
| 89 | 32, 30, 14 | 30 |

La primera prueba vuelve a ejecutar la política sobre las 200 acciones archivadas de Gemma base y LoRA 03. Cada corrida pasa de 96 a 100 sobre 100, de 1 a 5 sobre 5 selecciones de mediana y mantiene 20/20 lecturas necesarias y cero prematuras. Son casos conocidos. El protocolo especifica la salida de 95 casos mediante el estado. Las calificaciones originales de los modelos sin reglas permanecen en 38 y 73. No hubo entrenamiento ni inferencias nuevas para esta comparación.

La segunda prueba usa el adaptador real de NOD en la notebook. Cada serie se escribió en un documento temporal. Se pidió «Analizá Datos en los informes de mosaicos» y se repitió la solicitud cambiando el tema. En la ventana nativa se verificaron la respuesta visible, el cálculo, la reutilización del procedimiento aprobado y la cita con archivo, línea y SHA-256. Se contaron 16 lecturas en total para las cinco consultas de una serie y los tres documentos comparados desde el visor, incluyendo la relectura. Se compararon los archivos al finalizar.

El [verificador](../../Backend/src-tauri/src/cloud/nod_evidence/verifier.rs) trabaja con una serie de 2 a 64 valores admitidos por el analizador decimal. [Autoestudio](../../Backend/src-tauri/src/self_study/transfer.rs) exige aprobación vigente, calcula con milésimas y comprueba el rango de las posiciones centrales. La prueba del backend incluye una serie par con negativos y decimales cuyo resultado fue 5/2. Se rechazaron un valor solitario, un nulo, una lista con sufijo de unidad y una matriz anidada. Esta validación no detecta unidades incompatibles que falten en el texto.

## SNN en la ventana nativa

La [prueba de diagnóstico](../../Backend/src-tauri/src/self_study/desktop_probe.rs) solo se compila en Windows con aserciones de depuración. El lanzador requiere un directorio de datos de prueba, el ejecutable de aceptación correspondiente y una variable explícita. Sustituye el arranque de Autoestudio durante la prueba. No inicia tareas reales ni guarda señales en las fichas.

- Windows aporta muestras reales de actividad y recursos a una red independiente de diagnóstico. La cadencia de un segundo sirve para comprobar la comunicación. No representa el consumo del planificador normal.
- La segunda red recibe condiciones de reposo simuladas. Un segundo representa 30 segundos del planificador. La ventana de diez minutos usa la misma función de decisión y emisión de Rust que el escritorio. Se vieron Reposo, Recursos y Repaso en el Volumen. El inspector de Repaso explicó el alcance y los tres nodos caducaron a los ocho segundos.
- La señal de repaso permite consultar al coordinador. Solo el coordinador determina si hay trabajo pendiente. La aceptación de un repaso natural completo con inactividad prolongada y la comparación contra un temporizador siguen abiertas. El modo normal continúa desactivado por defecto.

La prueba adicional `--snn-live` utiliza únicamente señales del equipo. Omite los 510 segundos previos al inicio del muestreo y desde ese punto consulta Windows cada 30 segundos durante un máximo de doce muestras. El disparo se evalúa con los umbrales normales. El perfil permanece aislado y no puede iniciar un repaso. Una admisión prueba que el filtro lo permitiría. No demuestra que haya una lección vencida.

En la notebook se recibieron seis muestras válidas de Windows. Las primeras cinco no autorizaron el intento. La sexta produjo una señal de repaso que se verificó en el gráfico y en el inspector de la ventana Tauri. Duración de muestreo de unos tres minutos, sin sustituir los valores de inactividad, RAM ni alimentación. El archivo de estudio permaneció idéntico.

## Primer comportamiento autónomo del avatar

El [controlador de atención](../../Frontend/src/core/embodiment/avatar-attention.ts) decide entre reposo, observación, orientación y bloqueo. Tras diez segundos del reloj de animación en reposo comienza una mirada lateral de tres segundos. Alterna de lado en ciclos de 18 segundos. Si se detiene el puntero dentro del lienzo, espera 180 ms y orienta la cabeza brevemente según la posición relativa. El giro se limita a unos 10,3 grados horizontales y 4,9 verticales. La orientación usa las coordenadas del visor frontal. No calcula la posición de una persona ni reconstruye el espacio 3D.

La [integración VRM](../../Frontend/src/core/embodiment/avatar-ceqia.ts) guarda la rotación de la animación y la restaura después de dibujar cada cuadro. El movimiento se inhibe durante voz, procesamiento, control manual, arrastre, pose de referencia, acciones de Blender y movimiento reducido. No se modifica el archivo VRM. No usa cámara, audio, capturas, red ni un modelo adicional. Las señales del puntero solo se procesan sobre el lienzo. En esta primera etapa la SNN y la atención eran independientes. La [etapa siguiente](P19_MIRADA_AUTOESTUDIO.md) añade coordinación de ojos y cuello y reacciones a señales de Autoestudio.

En Tauri se comprobó el estado de observación espontánea, el cambio de signo del ángulo al mover el puntero de derecha a izquierda, el retorno al centro, la inhibición durante la emulación de movimiento reducido y la prioridad de la pose manual. Se conservaron los archivos de estudio del perfil aislado.

Se adopta del documental la separación entre percepción, decisión y movimiento. La primera implementación emplea reglas y rotaciones acotadas. Quedan para otro ensayo el seguimiento de objetos virtuales, la coordinación de ojos y cuello y la cinemática inversa de las manos. La aceptación artística corresponde al autor del avatar.

## Controles de regresión

La suite general de Rust pasó 556 pruebas y omitió 50. Se ejecutó también el grupo específico de 18 pruebas con las comprobaciones manuales de telemetría y NOD habilitadas. Una prueba adicional contrasta el cálculo con una tabla de frecuencias para las 63 longitudes admitidas, en ambos órdenes. Vitest pasó 1052 pruebas y omitió dos, incluidas en el alcance de la suite las 169 comprobaciones de cognición y avatar. Las seis suites de entrenamiento usan el ejecutor de Node. Se separaron de Vitest y se incorporaron a `npm test`. Pasaron sus 16 pruebas con CEQIA_VERIFY04 definido.

## Repetición

Desde la raíz en Windows con el VRM, el adaptador Python y los recursos locales disponibles. Para el modo discovery preparar la muestra sintética de dos lecciones descrita en [NOD y visor](P12_NOD_VISOR.md). El modo autonomy no necesita esa muestra.

```powershell
npm run build
node scripts/testing/desktop/p13-native.mjs --discovery
node scripts/testing/desktop/p13-native.mjs --autonomy
node scripts/testing/desktop/p13-native.mjs --snn-live
$env:CEQIA_VERIFY04 = Join-Path $env:TEMP 'verify04.exe'
rustc --edition=2021 evals/training/verify04.rs -o $env:CEQIA_VERIFY04
node --test evals/training/*.test.mjs
node evals/training/report04.mjs $env:CEQIA_VERIFY04
```

El lanzador crea perfiles aislados y evidencias dentro de runtime/artifacts/dioxus/native. Las capturas, el modelo y los perfiles de WebView2 se mantienen fuera de Git.
