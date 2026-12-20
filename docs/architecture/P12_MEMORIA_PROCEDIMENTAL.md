# P12 · Memoria procedimental y transferencia

20 de diciembre de 2026 · CEQIA 0.2 Alfa · 15/20 hitos (75 %).

## Funcionamiento

1. Autoestudio conserva el procedimiento de varianza únicamente después de comprobar los cuatro valores. El historial guarda el primer paso erróneo y el resultado final de hasta 16 intentos evaluables.
2. Al preparar el ejercicio, el tutor busca un ejemplo comprobado entre los últimos seis intentos. Prioriza una corrección del error recurrente cuando existe y excluye la terna objetivo, incluso si se reordenaron sus valores.
3. El tutor combina el ejemplo verificado con la regla general y una indicación sobre el paso problemático. Si recupera un ejemplo, la corrección utiliza la regla y los datos nuevos, sin entregar las desviaciones ni los cuadrados calculados del ejercicio objetivo.
4. Cada bloque de transferencia empieza sin ejemplos ni pistas. Ante un error se permite una segunda respuesta con apoyo. Si no hay un procedimiento recuperable se conserva la guía prevista por Autoestudio.
5. Rust comprueba el formato completo, la media, la suma de cuadrados, el divisor y la varianza. Una respuesta truncada o no evaluable conserva la calificación anterior. Solo un resultado comprobado puede guardar un ejemplo.
6. El nuevo campo opcional `firstMode` registra la condición del primer intento en la misma escritura del historial. Los valores son `practice`, `recall` e `independent`. Las fichas antiguas conservan el historial previo. Volumen Cognitivo muestra las proporciones de aciertos iniciales con memoria y de transferencia sin ayuda dentro de la ficha existente. Los intentos sin condición registrada quedan fuera de esas proporciones.

El procedimiento se limita actualmente a la lección statistics-3, ternas enteras con media y varianza enteras. La aplicación documental con NOD y Rust mantiene el alcance de listas variables y resultados fraccionarios. Las correcciones modifican el contexto recuperado y el registro local. Los pesos de Gemma permanecen fijos.

## Comparación controlada con Gemma 4 E2B

Se ejecutó un servidor local llama.cpp b10809 con el modelo Q4_K_M, contexto 4096, un espacio de inferencia, 12 capas solicitadas en GPU, seis hilos, temperatura cero y 192 tokens máximos. Se utilizó la RTX 3050 Laptop de 4096 MiB. Durante la prueba se observaron 1276 MiB de VRAM total en un muestreo puntual. No se midió el máximo ni la convivencia con voz y avatar.

Primero se practicaron seis ejercicios reales con Gemma y el verificador de Rust sobre un registro aislado. Tres resultaron aprobados, dos al primer intento con memoria procedimental y uno tras una corrección. Los otros tres fallaron. Las tres pruebas aprobadas contenían ejemplos de ternas simétricas. El historial se volvió a cargar desde disco y se congeló durante la evaluación.

Se reservaron [dos series inéditas de diez ternas](../../evals/fixtures/p12-memory-transfer.json). Las pruebas verifican que no coincidan con los bancos anteriores ni con las ternas curriculares. Cada terna se consultó dos veces, una sin pistas y otra con la misma pregunta y el procedimiento recuperado. Se alternó el orden de ambas condiciones. Cada petición es independiente, sin reintentos. La evaluación no escribe los resultados del banco en la memoria de práctica.

| Resultado en 20 ejercicios | Sin pistas | Con procedimiento recordado |
|---|---:|---:|
| Serie A completa | 0/10 | 0/10 |
| Serie B completa | 0/10 | 0/10 |
| Primer fallo de formato o rango | 16 | 7 |
| Primer fallo en media | 2 | 5 |
| Primer fallo en suma de cuadrados | 2 | 8 |
| Mediana de latencia | 4,60 s | 3,71 s |

En los mismos problemas, el primer error se desplazó a un paso posterior en 10 casos, se mantuvo en nueve y retrocedió en uno. La respuesta evaluable aumentó de 4/20 a 13/20. Todos los cálculos con un paso erróneo se rechazaron. El efecto medido combina un ejemplo recuperado y la regla general, por lo que aún falta un control con solo la regla para atribuir cuánto aporta específicamente el recuerdo. Tampoco se demostró dominio de la varianza ni una mejora sin ayuda. El cuadro mide la primera falla, de modo que una mejora en formato permite detectar errores numéricos antes ocultos.

El umbral de P12 sigue siendo al menos 8/10 por serie inédita sin pistas, con los cuatro pasos correctos. El resultado mantiene 75 % del plan. La mejora de contexto y su observación dentro de Volumen son avances verificables, aun con déficit de cálculo en Gemma. Las respuestas asistidas no cuentan para cerrar el hito.

## Regresión y ventana de escritorio

- 520 pruebas de Rust aprobadas, 43 omitidas por la suite. Se ejecutó aparte la prueba real de Gemma.
- 29 pruebas del módulo de memoria de Autoestudio aprobadas y compilación de producción completada.
- En Tauri y WebView2 pasaron las 12 consultas P12 con un perfil sintético que incluía el campo opcional de modo. Se confirmaron las decisiones por media, mediana y varianza, la atribución, los empates y las aclaraciones. El directorio de prueba fue `runtime/artifacts/dioxus/native/p12-z712yk`. Las métricas de Volumen se comprobaron mediante pruebas del frontend. Queda pendiente inspeccionar visualmente su ficha con datos de práctica reales.
- Las dos pruebas de privacidad del índice superaron la revisión. Las modificaciones locales previas del panel y del lector documental estaban presentes durante el ensayo de escritorio.

## Reproducir

Desde la raíz de CEQIA en Windows, con el motor local y los pesos ya instalados:

```powershell
$env:CEQIA_INFERENCE_HOME='D:/CEQIA-model-evaluation'
npm run test:p12:gemma -- --memory-transfer
npm run test:p12:choice
npm run avance
```

La primera orden genera un archivo local `memory-transfer.json` en `runtime/artifacts/p12-gemma-*` con las respuestas, la condición, su duración y el primer error, además del historial de seis ejercicios. El código de salida acredita la finalización de la prueba, y los aciertos registrados determinan el cumplimiento de P12. El ensayo real utilizó `runtime/artifacts/p12-gemma-Mn4XfI/memory-transfer.json`. El archivo contiene únicamente casos sintéticos. La configuración y los recuerdos personales permanecieron en sus almacenes habituales.

## Archivos

- [Selección de ejemplos y verificador](../../Backend/src-tauri/src/self_study/prompts.rs).
- [Prueba comparada con el historial persistido](../../Backend/src-tauri/src/self_study/tests.rs).
- [Vista de memoria de Autoestudio](../../Frontend/src/core/memory/self-study.ts).
