# Segunda opinión local para Gemma 4 E2B

Ensayo del 19 de diciembre de 2026 en CEQIA 0.2 Alfa. La aplicación conserva su configuración. Los modelos ya estaban instalados en la notebook.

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
