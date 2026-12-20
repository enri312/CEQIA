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

Es una consulta de texto en Conversación, con un formato explícito de hasta 400 caracteres. Admite archivos MD o TXT dentro de los límites de NOD (256 KiB), líneas de hasta 800 bytes sin caracteres de control y campos de la forma `etiqueta: valor`. Para calcular, el valor debe ser una lista JSON de 2 a 64 enteros de −1 000 000 a 1 000 000. Quedan fuera PDF, texto libre sin etiquetas, voz y visor. La ruta de herramientas libres de Gemma conserva su comportamiento anterior.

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

El [tutor](../../Backend/src-tauri/src/self_study/prompts.rs) alterna bloques de ocho repasos conocidos y ocho ejercicios de práctica. El contador persistente determina la terna y conserva la misma durante la corrección. El primer intento de práctica omite la regla y el ejemplo resuelto. Una corrección guiada posterior conserva la política de Autoestudio y queda fuera de la puntuación independiente. Se comprobaron la separación de bancos, las 1024 ternas generadas y el rechazo de pasos alterados. El historial existente sigue registrando el resultado final de estudio. El mecanismo no modifica los pesos del modelo.

Desde la raíz, en Windows, con las dependencias instaladas y el puerto 5173 libre, ejecutar por separado.

```powershell
npm run test:p12:gemma
npm run test:p12:nod
npm run test:p08
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib -- --test-threads=3
npm run avance
```

Para Gemma se puede definir `CEQIA_INFERENCE_HOME` con el directorio de instalación que contiene `models` y `runtimes`, y `CEQIA_LLAMA_SERVER` para un ejecutable alternativo. La evaluación directa devuelve código 1 si alguna serie queda por debajo del umbral. Los resultados locales se guardan en `runtime/artifacts/p12-gemma-*` y `runtime/artifacts/dioxus/native/p12-*`. La suite de biblioteca de la copia local registró 515 aprobadas, 42 omitidas y cero fallos.
