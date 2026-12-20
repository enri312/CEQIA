# P12 · Razonamiento matemático y seguimiento de errores

20 de diciembre de 2026 · CEQIA 0.2 Alfa.

## Cambios

1. La transferencia independiente de varianza permite que Gemma escriba sus propias operaciones y entregue los cuatro valores en una línea final `RESULTADO`. El enunciado solo contiene la terna, la operación solicitada y el formato. No contiene la fórmula resuelta, ejemplos, pistas ni resultados calculados externamente.
2. Rust acepta una única conclusión completa y comprueba media, suma de cuadrados, divisor y varianza. El identificador de lección lo vincula Autoestudio. Un JSON histórico con identificador sigue siendo válido. El lector admite espacios opcionales, dos puntos o un signo igual después de RESULTADO. Rechaza conclusiones múltiples, texto posterior, JSON inválido, truncamientos y valores incorrectos.
3. Los intentos evaluables guardan el primer error y, si la respuesta final falla, el error final. Las fichas anteriores sin `finalError` siguen siendo válidas. Una respuesta incompleta conserva la calificación y el historial previos.
4. La recuperación prioriza el error que sigue sin resolverse y busca ejemplos aprobados entre los últimos 16 intentos, con preferencia por ternas de forma similar y correcciones pertinentes. El cálculo de recurrencia usa los seis últimos. Excluye repetir los mismos datos. Durante la transferencia con ayuda, y durante la práctica con memoria, el modelo también puede desarrollar sus operaciones.
5. Volumen Cognitivo muestra en la ficha existente el primer error, el fallo final cuando cambia y la proporción de aciertos sin pistas en el historial reciente. El modo independiente corresponde al primer intento. La consulta de documentos, el progreso curricular y las fibras respaldadas por referencias conservan su comportamiento.

El alcance actual comprende la varianza muestral de ternas enteras con resultados enteros. Las operaciones de listas más amplias ya están implementadas en las herramientas de Rust. Autoestudio utiliza memoria de procedimientos y verificación. No se realiza entrenamiento de los pesos del modelo en esta etapa.

## Evaluación

La prueba exploratoria utilizó seis ejercicios conocidos. Un JSON directo con campos ordenados y un JSON que incluía un desarrollo extenso obtuvieron 0/6 completos en cada variante. Los desarrollos extensos a menudo eran matemáticamente útiles, pero quedaron truncados. El segundo ensayo acotó el desarrollo dentro del JSON y se detuvo tras las primeras salidas incompletas. Otra variante produjo operaciones correctas con errores técnicos de formato, como un identificador de lección numérico. Esto llevó a separar ese identificador de los cuatro valores.

El ensayo final utiliza [dos series inéditas de diez ternas](../../evals/fixtures/p12-independent-work.json), una petición independiente por terna, sin herramientas ni reintento. Se ejecutó Gemma 4 E2B Q4_K_M con llama.cpp b10809, 24 capas solicitadas en GPU, contexto 4096, seis hilos y temperatura cero. El límite fue 384 tokens. La tarjeta RTX 3050 de la notebook tiene 4096 MiB de VRAM. Se observaron 1719 MiB en un muestreo puntual de VRAM total. La latencia no incluye la carga del modelo y no se midió la convivencia prolongada con el avatar y la voz.

Se conservó el archivo original de 20 respuestas en `runtime/artifacts/p12-gemma-lBWqLJ/independent-work.json`. Tras ampliar el lector para aceptar espacios opcionales alrededor de RESULTADO se recalificó el mismo archivo con el verificador de Rust. Las operaciones y respuestas del modelo permanecieron intactas.

| Banco con 384 tokens | Serie A | Serie B | Total |
|---|---:|---:|---:|
| Aciertos completos sin pistas | 5/10 | 5/10 | 10/20 |
| Primer fallo de formato o por truncamiento | 3 | 5 | 8 |
| Primer fallo en suma de cuadrados | 2 | 0 | 2 |

De las doce respuestas terminadas, diez fueron totalmente correctas. La mediana de latencia fue 8,58 s. En el ensayo anterior se habían obtenido 0/10 y 0/10 sin pistas. Son bancos y configuraciones distintos, por lo que la diferencia de aciertos muestra progreso experimental y no permite atribuirlo únicamente a la memoria.

En seis ciclos de práctica real con el procedimiento recuperado y la versión de 384 tokens, hubo cinco aprobaciones, dos iniciales con memoria y tres después de una corrección. El sexto ciclo terminó con una respuesta incompleta y conservó los cinco intentos evaluados. Esto confirma que el registro conserva los valores aprobados y que un fallo de formato no degrada la calificación previa.

Se amplió el presupuesto a 640 tokens y se indicó evitar repeticiones de las operaciones. El [segundo banco de esta etapa](../../evals/fixtures/p12-independent-expanded.json) contiene otras veinte ternas inéditas. Se calificó con el mismo verificador estricto.

| Banco con 640 tokens | Serie A | Serie B | Total |
|---|---:|---:|---:|
| Aciertos completos sin pistas | 7/10 | 5/10 | 12/20 |
| Primer fallo de formato (truncamiento) | 1 | 0 | 1 |
| Primer fallo en media | 0 | 1 | 1 |
| Primer fallo en suma de cuadrados | 2 | 4 | 6 |

El informe original está en `runtime/artifacts/p12-gemma-r3PPIb/independent-work.json`. La relectura admite también el delimitador RESULTADO= al comprobar el JSON completo. El resultado del modelo sigue intacto. La mediana de latencia fue 8,65 s y se midieron 1719 MiB de VRAM total máxima observada en 85 muestras durante un tramo de la ejecución. No se midió el pico de carga ni todos los momentos de las sesiones.

El banco anterior tuvo ocho truncamientos y este uno. Los bancos son diferentes, por lo que la mejora de finalización es evidencia de funcionamiento, sin aislar el efecto del límite de tokens. P12 continúa abierto por el criterio de al menos 8/10 en ambas series. El avance global se mantiene en 15/20 hitos (75 %).

## Candidatos públicos en Hugging Face

Se consultó el catálogo con filtros de 1 a 4,2 mil millones de parámetros, modelos sin restricciones de acceso y etiquetas de razonamiento o matemáticas. Se revisaron también las publicaciones de autores relevantes.

| Candidato | Interés para CEQIA | Condición |
|---|---|---|
| [Qwen3.8-2B destilado](https://huggingface.co/empero-ai/Qwen3.8-2B-Distill-GGUF) | Variante comunitaria de razonamiento, GGUF Q4_K_M de 1,312 GB según su ficha | Evaluar calidad, procedencia y compatibilidad |
| [Granite 4.2 3B](https://huggingface.co/ibm-granite/granite-4.2-3b) | Modelo de razonamiento multilingüe, español y herramientas según IBM | [GGUF oficial](https://huggingface.co/ibm-granite/granite-4.2-3b-GGUF) Q4_K_M de 2,244 GB. Verificar latencia y VRAM |
| [LFM3-Omni-2B](https://huggingface.co/LiquidAI/LFM3-Omni-2B) | Texto, imagen, video y audio como entradas, texto y voz como salidas según Liquid AI | [GGUF oficial](https://huggingface.co/LiquidAI/LFM3-Omni-2B-GGUF) Q4_K_M de 1,100 GB y proyector Q4_K_M de 0,292 GB. Requiere llama.cpp b11960 o posterior, posterior al b10809 de este primer ensayo. Windows ya cuenta con b13368 para la [evaluación del modelo de texto LFM3-1.7B](COMPARACION_LFM3_GEMMA4.md). Revisar licencia LFM antes de una integración |
| [Aion Instruct 2.3B](https://huggingface.co/microsoft/Aion-1.0-Instruct-2.3B) | Modelo pequeño multilingüe, disponible en GGUF según Microsoft | Comparar comprensión y atribución |
| [Phi-4-mini-reasoning](https://huggingface.co/microsoft/Phi-4-mini-reasoning) | Especializado en razonamiento y matemáticas | Medir ejecución cuantizada e interacción en español |
| [Qwen2.5-Math-1.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-Math-1.5B-Instruct) | Modelo especializado pequeño | Su ficha centra el uso en inglés y chino |

La [comparación local de MiniCPM5-2B con Gemma 4 E2B y análisis de Atlas](COMPARACION_MINICPM5_GEMMA4.md) mantiene a Gemma como modelo principal tras medir 42 consultas por modelo y un diagnóstico aclaratorio de seis ternas. Los candidatos son públicos. La búsqueda funcionó mediante el conector de Hugging Face sin solicitar credenciales en la conversación. Los resultados de las fichas de autor no equivalen a una prueba local. Gemma 4 E2B conserva el rol principal y Qwen 3.5 4B el de apoyo bajo demanda. Para una sustitución se requiere comparar condiciones equivalentes, incluyendo español, precisión y atribución de memoria, velocidad y recursos con el avatar.

## Volumen Cognitivo y validación

La sesión Tauri con perfil sintético pasó 12/12 consultas de selección y verificó visualmente la nueva información en Volumen Cognitivo. En la captura `runtime/artifacts/dioxus/native/p12-H1v7Gn/volumen-procedimientos.png` se observa la transición de primer fallo en suma de cuadrados a fallo final en divisor y transferencia sin ayuda 0/1, en la tarjeta de último repaso. Se comprobó que cabe dentro de la tarjeta de la ventana sin agregar controles. Los datos corresponden a una demostración aislada del registro.

- Backend Rust, 520 aprobadas, 46 omitidas. Se ejecutaron por separado la evaluación independiente, la recalificación y el ensayo de revisión de procedimientos.
- Frontend, 33 pruebas de los módulos de Autoestudio y actividad de Volumen aprobadas. Compilación de producción completada.
- Regresión de NOD, 49/49 consultas en Tauri y WebView2 con perfil aislado, incluyendo memoria de práctica y empates. Un primer intento de la regresión expiró al preparar el contexto de un mensaje mientras corría otro ensayo. La repetición posterior completa pasó. Evidencia local `runtime/artifacts/dioxus/native/p12-LajHUm`.
- Privacidad del índice, dos pruebas aprobadas. Los cambios locales previos del panel y el lector documental estaban presentes durante la aceptación de escritorio y siguen fuera de esta entrega.

## Reproducción

```powershell
$env:CEQIA_INFERENCE_HOME='D:/CEQIA-model-evaluation'
npm run test:p12:gemma -- --independent-expanded
npm run test:p12:gemma -- --procedure-revision
npm run test:p12:choice
npm run avance
```

Para revisar el banco original desde la raíz:

```powershell
$env:CEQIA_P12_WORK_REPORT='D:/CEQIA/runtime/artifacts/p12-gemma-lBWqLJ/independent-work.json'
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib recheck_independent_work -- --ignored --nocapture
```

Para revisar el segundo banco se establece `CEQIA_P12_EXPANDED=1` y se usa el archivo de ese ensayo. Los informes se generan localmente en runtime/artifacts. El modo de relectura conserva el archivo original y produce un segundo archivo con el resultado verificado. La prueba de transferencia concluye al procesar las veinte preguntas. Los aciertos verificados determinan el cumplimiento del hito.
