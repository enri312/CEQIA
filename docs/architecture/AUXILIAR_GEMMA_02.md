# Segunda opinión local para Gemma 4 E2B

Ensayo del 19 de diciembre de 2026 en CEQIA 0.2 Alfa. Esta comparación precede a la integración descrita al final. Los modelos ya estaban instalados en la notebook.

## Comparación inicial

Se evaluaron 20 preguntas sintéticas iguales para cada pareja. Doce exigen el identificador y la cita exacta, cuatro se refieren a fichas excluidas y cuatro carecen del dato solicitado. Gemma acertó 18/20 en cada repetición. Se eligió 4B por su precisión individual antes de ejecutar el segundo conjunto.

| Qwen 3.5 en CPU | Aciertos | Carga | Mediana | p95 | Pico total GPU | RAM libre mínima |
|---|---:|---:|---:|---:|---:|---:|
| 0.8B Q8_0 | 8/20 | 13,94 s | 1,85 s | 2,97 s | 3073 MiB | 4770 MiB |
| 2B Q4_K_M | 16/20 | 19,94 s | 1,48 s | 2,36 s | 3058 MiB | 4099 MiB |
| 4B Q4_K_M | 20/20 | 54,08 s | 4,14 s | 4,69 s | 3057 MiB | 3543 MiB |

Los tiempos por consulta incluyen la comprobación de residencia del auxiliar y excluyen la carga. El pico incluye escritorio y otros procesos durante toda la ejecución. Ningún auxiliar reprodujo identificadores excluidos. La regla de segunda opinión llegó a 20/20 con los tres tamaños porque sólo consultó los casos 17 y 20, ambos sin respuesta válida. Abstenerse siempre habría bastado en esos dos casos.

## Validación independiente de P14

Con otras 20 preguntas y sin cambiar las instrucciones, Gemma obtuvo 17/20 (mediana 0,50 s, p95 0,75 s) y Qwen 4B 20/20 (mediana 5,35 s, p95 6,90 s). Cada modelo citó correctamente las 12 respuestas disponibles. De las ocho abstenciones, Gemma acertó cinco y Qwen las ocho. Ninguno atribuyó datos a las cuatro fichas excluidas. [Resultados por pregunta](../../evals/inference/auxiliar-validacion.csv).

La carga del 4B tardó 41,43 s. Se observaron hasta 3071 MiB de VRAM total, al menos 892 MiB libres en GPU y 3681 MiB libres en RAM. Gemma respondió correctamente al volver a consultarlo.

| Estrategia | Aciertos | Qué sucedió |
|---|---:|---|
| Gemma con filtro literal, simulación | 19/20 | Descartó un código inventado y el ejemplo de las instrucciones en los casos 17 y 18. |
| Filtro y segunda opinión con varias fuentes, simulación | 19/20 | Las seis consultas extra sumaron 37,16 s con Qwen cargado. No corrigieron errores adicionales. |
| Qwen 4B consultado en todos los casos | 20/20 | En el caso 19 distinguió el anticipo del pago final y se abstuvo. |

El caso 19 tenía una sola ficha y el código del anticipo era auténtico. La regla nunca pidió otra opinión. Recomendamos evaluar 4B en CPU sólo ante dudas sobre qué atributo respalda una ficha, incluso si es la única. Antes de integrarlo, exigir que supere al filtro en un conjunto nuevo con fuentes reordenadas, sin perder aciertos ni citar fichas excluidas. Mantener Gemma como modelo interactivo.

P14 alcanza el umbral de 18/20 con el recuperador de CEQIA y Qwen en laboratorio. En los 12 positivos la fuente válida quedó primera, incluso en los seis con dos fichas. Quedan por evaluar fuentes válidas en segunda y tercera posición, respuestas abiertas y la ventana Tauri. El resultado no acredita una mejora del chat instalado.

## Método y alcance

- Intel Core i5-12450H, 24 GB de RAM, RTX 3050 Laptop de 4096 MiB. Gemma 4 E2B Q4_K_M en llama.cpp b10809 con 24 capas en GPU y 8 hilos. Qwen en una instancia aislada de Ollama con 4 hilos y cero capas en GPU. Contexto de 4096, temperatura 0, semilla 42, sin razonamiento extendido y máximo de 60 tokens.
- El recuperador de CEQIA selecciona las fichas. Se verifica la exclusión de archivadas, dormidas, suprimidas y pendientes de eliminación. El mensaje compacto contiene sólo las fichas seleccionadas y la pregunta con instrucciones breves. Se acepta el código exacto con su cita o «No consta», ignorando mayúsculas y punto final.
- Se consultó primero a Gemma y luego a Qwen con Gemma residente. Ollama informó cero bytes de VRAM del auxiliar tras cargar y tras cada consulta. Se volvió a consultar a Gemma al terminar. La regla combinada se simuló después sobre las respuestas guardadas. El filtro exige que el código figure literalmente en la ficha citada. Si hay varias fichas y el código pasa el filtro, se exige coincidencia de ambos modelos en código y cita. Ante duda se responde «No consta».
- Muestreo con nvidia-smi cada 200 ms. Se solicita detener el ensayo si se observan más de 3800 MiB usados, menos de 256 MiB de VRAM libre o menos de 1024 MiB de RAM libre. Puede haber picos entre muestras. Queda pendiente P18 con voz y visor durante 30 minutos.
- En un piloto separado con el mensaje largo de Conversación, Gemma cumplió el formato en 6/20. Con llama.cpp en CPU, 4B tardó 87,67 s en la primera respuesta y entre 12,96 y 14,72 s en las cuatro siguientes. Se interrumpió la sexta. El máximo global del piloto fue 3487 MiB. Cambiaron tanto el mensaje como el motor del auxiliar. En dos series exploratorias de varianza Gemma obtuvo 0/10 y 0/10 con salida JSON estricta y límite de 60 tokens. Hubo respuestas truncadas. P12 sigue abierto y este ensayo no evalúa el tutor de Rust.

## Repetición local

Desde la raíz, con Node 26, nvidia-smi, Ollama, los modelos locales y el servidor Gemma de CEQIA en el puerto 18089. El control inicial funciona sin cargar modelos.

~~~powershell
node --import ./evals/memory/resolve-ts.mjs evals/inference/auxiliar-02.mjs --check --compact --validacion
foreach ($size in '0.8b','2b','4b') {
  $env:CEQIA_EVAL_SIZE = $size
  node --import ./evals/memory/resolve-ts.mjs evals/inference/auxiliar-02.mjs --compact
  if ($LASTEXITCODE) { throw 'Ensayo interrumpido' }
}
$env:CEQIA_EVAL_SIZE = '4b'
node --import ./evals/memory/resolve-ts.mjs evals/inference/auxiliar-02.mjs --compact --validacion
node evals/inference/auxiliar-resumen.mjs '<carpeta>'
~~~

Sustituí `<carpeta>` por el directorio impreso en cada ejecución. Los registros se conservan localmente en `runtime/artifacts`. Para el piloto largo, usá `--pilot` sin `--compact` y configurá `CEQIA_EVAL_SERVER` y `CEQIA_EVAL_QWEN` con las rutas de llama-server y del GGUF 4B. El piloto se limita a cinco consultas del auxiliar. Los dos conjuntos publicados pasan a ser pruebas de regresión. Una nueva validación independiente requiere otras preguntas.

## Verificador en Conversación

La segunda etapa usa el GGUF de Qwen 3.5 4B con llama.cpp, sin iniciar Ollama. El verificador se ejecuta en el backend después de recibir el texto de Gemma y antes de presentar las citas y registrar el intercambio en el historial. El registro técnico del proveedor sigue midiendo la generación original. La auditoría de la operación incluye el tiempo de revisión y el resumen criptográfico de la respuesta final.

1. Se admiten preguntas directas en español sobre código, identificador, matrícula o número de inventario con una a cuatro fichas semánticas confirmadas y numeradas. Ejemplo de prueba con fichas sintéticas, «¿Cuál es el código del pedido del proyecto Mirlo?». Activá recuerdos y citas en la conversación local. Se excluyen cálculos locales, visión, voz, cronologías, propuestas de escritorio y proveedores externos.
2. Rust exige una referencia única y el código alfanumérico con guion y sufijo numérico en el resumen de esa ficha. Rechaza códigos inventados, ausentes de la fuente citada o ambiguos entre fichas. En el caso sencillo comprueba las palabras del asunto y evita iniciar otro proceso.
3. Si Gemma omite la cita, hay varias fichas, aparecen varios códigos en la fuente o falta correspondencia textual, Qwen recibe sólo la pregunta, los títulos y los resúmenes del turno. Se exige que produzca el mismo código y la misma marca. Si faltaba la cita, se devuelve únicamente el código con la referencia recuperada tras ese acuerdo. Una cita explícita incorrecta siempre se bloquea. Ni el historial ni la respuesta propuesta se incluyen en la revisión. El auxiliar carece de herramientas. El resultado de la verificación se excluye del aprendizaje automático.
4. Si discrepan o falla la revisión, CEQIA expresa que no puede confirmar el identificador. Los resultados de auditoría son `LOCAL_IDENTIFIER_MATCH`, `LOCAL_IDENTIFIER_WITHHELD`, `LOCAL_IDENTIFIER_AGREED`, `LOCAL_IDENTIFIER_DISAGREEMENT` y `LOCAL_IDENTIFIER_UNAVAILABLE`. El acuerdo sólo se refiere al identificador y su cita. El resto de la prosa de Gemma y las respuestas fuera de este formato no tienen verificación general.

### Recursos y repetición

Se espera `runtime/inference/models/qwen3.5-4b/Qwen3.5-4B-Q4_K_M.gguf` y el mismo llama-server configurado para Gemma. El auxiliar se ejecuta en localhost con puerto efímero, clave por proceso, cuatro hilos, contexto de 2048 y GPU deshabilitada para capas, operaciones y caché. No se descarga ningún modelo. Definir `CEQIA_DISABLE_QWEN=1` antes de abrir CEQIA permite desactivar la segunda opinión y mantener el control literal.

Se permite una sola revisión y hasta 1800 bytes de entrada. Se requieren 5 GiB de RAM disponibles al inicio. Si baja de 1 GiB, falla la telemetría, la GPU 0 supera 3800 MiB usados o quedan menos de 256 MiB libres, se descarta la revisión. El monitor muestrea cada 200 ms. Se esperan hasta 4 segundos por la primera muestra y 60 segundos por el auxiliar. Al terminar o cancelar se cierran los procesos propios. Estas medidas no controlan los picos entre muestras ni la actividad de otros programas.

Desde la raíz del repositorio, con Gemma de CEQIA ya iniciado en el puerto 18089, ejecutar los comandos siguientes. Para una ejecución aislada con el puerto libre, definir antes del segundo comando de Cargo la variable `$env:CEQIA_TEST_START_GEMMA="1"`. En ese modo el ensayo inicia y detiene su propia instancia de Gemma.

~~~powershell
Set-Location Backend/src-tauri
cargo test --lib --locked cloud::
cargo test --lib --locked notebook_qwen -- --ignored --nocapture
~~~

La prueba de hardware utiliza preguntas sintéticas y controles de respuesta conocidos. No escribe conversaciones en la memoria personal. Para observar el consumo total durante la prueba, ejecutar en otra terminal `nvidia-smi -i 0 --query-gpu=memory.used,memory.free --format=csv -lms 200`.

### Resultado de integración del 19 de diciembre de 2026

En la notebook de referencia, 504 pruebas de biblioteca aprobadas, 42 omitidas en la ejecución ordinaria. La prueba de hardware se ejecutó por separado con servidor propio y terminó en 47,55 s. La medición externa de la GPU incluyó el arranque y la salida. Registró 330 muestras y un máximo de 2836 MiB sobre 4096 MiB. En la ejecución aislada anterior se observaron 2924 MiB. Gemma respondió al final y no quedaron servidores de prueba.

| Consulta sintética | Resultado de la última ejecución |
|---|---|
| Identificador del recibo del pago final con sólo el anticipo BRUMA-73 | Qwen respondió «No consta» y rechazó el control incorrecto en 8,37 s. Gemma ya aclaraba la diferencia en su respuesta real, pero el verificador conservó sólo la abstención. Se pierde esa explicación. |
| Código del pedido frente al código de envío | Qwen confirmó JADE-39 [F2] en 10,45 s en el control. En la respuesta real Gemma omitió la cita. Rust recuperó [F2] con una revisión independiente y se comprobó la referencia a la ficha 2. |

Los tiempos son de dos revisiones de control, no percentiles. Se probaron el cuerpo de solicitud de Conversación, la inferencia, la verificación y el formato de cita. Un intento con el servidor compartido se interrumpió al dejar de responder Gemma. La repetición aislada evita esa dependencia. No se validaron la interacción gráfica, la persistencia del intercambio ni el ensayo prolongado P18. La tasa del conjunto anterior no se extrapola a estos dos casos.
