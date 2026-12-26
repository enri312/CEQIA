# P12 · Procedimientos verificados después de un error de Gemma

CEQIA 0.2 Alfa · diciembre de 2026 · 17/20 hitos del plan para 1.0

## Qué se puede observar

En **Volumen cognitivo → Último repaso completado**, una respuesta incorrecta de una variante compatible puede mostrar «Gemma falló · multiplicar antes de sumar · Rust verificó orden de operaciones · 2 × 3 = 6, 3 + 6 = 9 · Repaso pendiente». La ficha del tema conserva la corrección. Si Gemma acierta más adelante, la solución de Rust queda identificada como anterior junto al número de intento. El encabezado mantiene la regla de omitir la atribución si dos lecciones comparten el último instante.

## Cómo se ejecuta

1. [Autoestudio](../../Backend/src-tauri/src/self_study.rs) evalúa los campos verificables de la respuesta y respeta las comprobaciones de pausa y cancelación. El rescate se limita a errores calificables en variantes de las seis lecciones de [diagnóstico](P12_CORRECCIONES.md). Los fallos técnicos, las preguntas iniciales del currículo y la práctica de varianza siguen sus rutas anteriores.
2. El [selector en Rust](../../Backend/src-tauri/src/self_study/resolver.rs) consulta el método guardado en la última corrección de esa lección. La primera vez lo determina por el identificador curricular. Un método incompatible se rechaza. Se elige entre seis operaciones programadas, sin ejecutar instrucciones del modelo.
3. Se extraen los operandos o proposiciones del enunciado generado. La solución se vuelve a calcular con la entrada actual. La clave del generador solo se usa al final para comprobar la coincidencia de los pasos exigidos o del texto. En una mediana asistida se contrasta el promedio final y se vuelve a ordenar la entrada original. No se confía en el texto explicativo de Gemma.
4. Si la comprobación pasa, se guarda el método y su desarrollo breve en `repair.solution` del registro de Autoestudio. Al leerlo, el backend reconstruye la variante a partir del intento original y verifica de nuevo el resultado. Se rechaza el registro si se alteró la solución. Una actualización que cambie el generador o la representación del resultado debe preservar esta reproducción o migrar los datos. Registros anteriores sin solución siguen siendo válidos. Para volver a versiones que rechazan campos nuevos se necesita una copia compatible.
5. La [proyección](../../Frontend/src/core/memory/study-repair.ts) distingue el resultado del sistema de la calificación del modelo. El rescate no suma un acierto a Gemma, no habilita la ficha fallida en Conversación y no cambia los pesos del modelo. Se conserva la última corrección por tema. La siguiente variante usa la guía del paso fallido y no recibe como respuesta la solución anterior.

| Familia | Procedimiento sobre el nuevo enunciado |
|---|---|
| Orden de operaciones | Multiplicación y suma con control de desbordamiento |
| Media | Suma de cuatro enteros y división exacta |
| Mediana | Ordenamiento y promedio de los dos valores centrales |
| Conjunción y disyunción | Mínimo y máximo de dos valores binarios |
| Contraposición | Intercambio y negación de las dos proposiciones |
| Premisa o conclusión | Identificación de la cláusula según «porque» o «por eso» |

Son plantillas de Autoestudio. Los procedimientos admiten las estructuras generadas y no pretenden resolver preguntas libres, listas arbitrarias ni argumentos generales. En las dos familias de texto una paráfrasis puede ser rechazada aunque exprese una idea correcta.

## Modelos y recursos

El [directorio de inferencia](../../Backend/src-tauri/src/runtime_paths.rs) predeterminado en esta notebook es `D:/CEQIA-model-evaluation`. Gemma 4 E2B es el modelo principal. [LFM3-1.7B y Qwen 3.5 4B](../../Backend/src-tauri/src/local_inference/specialists.rs) pueden revisar identificadores y citas en fichas cuando el presupuesto lo permite. Se ejecutan por turnos y pueden abstenerse. El cálculo de esta mejora es local en CPU y no llama a los especialistas. El ensayo usa Gemma con llama.cpp b13368, contexto 4096, temperatura cero y cuatro capas solicitadas en GPU.

## Resultados de la notebook · 25 de diciembre de 2026

| Tema | Gemma | Rust tras el fallo | Pendientes de solución |
|---|---:|---:|---:|
| Orden de operaciones | 3 | 2 | 0 |
| Media | 2 | 3 | 0 |
| Mediana | 0 | 5 | 0 |
| Conjunción y disyunción | 3 | 2 | 0 |
| Contraposición | 5 | 0 | 0 |
| Premisa y conclusión | 3 | 2 | 0 |
| **Total** | **16** | **14** | **0** |

Se obtuvieron soluciones para 30/30 ejercicios de estas plantillas, con 29 enunciados distintos. Cada familia comenzó con un fallo simulado fuera de las 30 respuestas reales. De los 16 aciertos de Gemma, 11 tuvieron guía y cinco fueron sin pista de método. Al igual que en la serie anterior, Gemma obtuvo 16/30. El cambio medido es que el sistema resolvió los 14 rechazos, sin sumarlos al registro de aciertos del modelo. Cinco fueron primeras soluciones en sus temas y nueve reutilizaron el método guardado. Por ejemplo, en mediana el primer resultado fue 7 y las cuatro reutilizaciones produjeron 12, 17, 22 y 11. Contraposición no requirió intervención en esta serie. Su procedimiento se comprobó de forma sintética.

La inferencia de la serie tardó 158,84 segundos incluyendo comprobaciones y persistencia. En 189 muestras de la RTX 3050 Laptop, el uso total máximo observado fue 3060 de 4096 MiB. Incluye otros procesos. El muestreo periódico puede omitir picos. No se ensayaron los tres modelos simultáneos, el avatar ni la voz.

- Rust sobre los cambios preparados para publicación, 541 aprobadas y 48 omitidas. Se ejercitaron 384 variantes sintéticas, métodos incompatibles, claves alteradas y una solución modificada en el historial.
- Frontend compilado, 1032 aprobadas y siete omitidas. Obsidian con 23 aprobadas en el proyecto local. Privacidad con dos aprobadas.
- Tauri con una muestra de aritmética generada por las pruebas de Rust. Se verificó en pantalla la atribución de la solución, el cálculo completo y el repaso pendiente. Esta comprobación no mide la latencia del visor durante un ciclo autónomo real.

## Reproducción en PowerShell

```powershell
New-Item -ItemType Directory -Force runtime/artifacts | Out-Null
$env:CEQIA_TEST_REPAIR_SNAPSHOT = "$PWD/runtime/artifacts/solver-sample.json"
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib -j 2
$env:CEQIA_TEST_REPAIR_SNAPSHOT = $null
npm run build
node scripts/testing/desktop/p13-native.mjs --solver
$env:CEQIA_INFERENCE_HOME = 'D:/CEQIA-model-evaluation'
node evals/p12-gemma.mjs --generalized *> runtime/artifacts/solver-live.log
node evals/p12-procedures-report.mjs runtime/artifacts/solver-live.log
```

El [informe](../../evals/p12-procedures-report.mjs) exige cinco turnos de cada familia. La columna guidedHits es un subconjunto de los aciertos del modelo. Una solución de Rust solo cuenta cuando el ensayo la ha vuelto a leer del disco después de una respuesta rechazada. El comando de Tauri usa una muestra sintética independiente. La sesión del modelo ejecuta generación, calificación y persistencia directamente, sin el planificador en segundo plano.
