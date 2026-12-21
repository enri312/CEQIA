# P18 · Planificador de recursos para tres modelos

CEQIA 0.2 Alfa · 20 de diciembre de 2026

La etapa inicial que se documenta aquí usó los dos especialistas en CPU. El [ensayo posterior de latencia y convivencia del avatar](P18_AVATAR_CONVIVENCIA.md) amplía la política con descarga gráfica secuencial y la prueba de escritorio con Fish Audio.

## Alcance implementado

El núcleo Rust mantiene un máximo de tres modelos de lenguaje en la cadena de revisión de identificadores. Gemma 4 E2B es el modelo principal. LFM3-1.7B y Qwen 3.5 4B son auxiliares temporales en CPU, ejecutados con el mismo llama.cpp b13368. La integración utiliza la carpeta de inferencia de CEQIA y las rutas configuradas en `CEQIA_LFM3_MODEL` y `CEQIA_QWEN_MODEL` cuando se proporcionan. Requiere los GGUF ya instalados.

Rust conserva el historial, las fichas autorizadas, el control literal de las citas, los permisos y el resultado final. Las consultas simples que Rust puede verificar directamente omiten los auxiliares. Para las consultas de identificadores que requieren verificación adicional, los dos especialistas reciben la pregunta y las mismas fichas autorizadas, sin ver la respuesta propuesta. La cadena confirma el identificador únicamente si Qwen coincide con el dato y la referencia admitidos por Rust. Si LFM3 emite una respuesta completa y discrepa de Qwen, se conserva la incertidumbre. Si LFM3 no está disponible, se puede recurrir al verificador Qwen. Si Qwen no está disponible, la revisión queda sin confirmar.

## Secuencia de inferencia

```mermaid
sequenceDiagram
    participant R as Rust
    participant G as Gemma (GPU)
    participant L as LFM3 (CPU)
    participant Q as Qwen (CPU)
    R->>G: Consulta con contexto autorizado
    G-->>R: Respuesta
    R->>R: Verificación literal
    opt Identificador que necesita segunda opinión
        R->>G: Esperar suspensión y verificar /props
        G-->>R: Modelo descargado por inactividad
        R->>R: Comprobar margen de memoria
        R->>L: Consulta independiente
        L-->>R: Código y cita
        R->>R: Cerrar proceso de LFM3 y medir memoria
        R->>Q: Consulta independiente
        Q-->>R: Código y cita
        R->>R: Cerrar Qwen y comprobar el acuerdo
    end
    R->>G: Próxima petición, previa admisión
```

El [controlador](../../Backend/src-tauri/src/local_inference.rs) comparte el bloqueo de generación y la reserva de primer plano con Autoestudio. Las dos revisiones ocurren dentro de esa misma reserva. El cambio de generación o la detención del motor cancela la revisión y libera los procesos propios. Se comprueba el estado de Ollama por compatibilidad con otras funciones existentes. La cadena no necesita iniciar Ollama.

La opción `--sleep-idle-seconds 5` del motor vigente permite descargar Gemma al quedar inactivo, incluido su contexto, preservando el servidor y su perfil. Antes de cargar un especialista se espera el estado `is_sleeping` de `/props` durante un máximo de 15 s. La próxima petición a Gemma despierta el modelo tras comprobar de nuevo el margen previsto de memoria. Las fichas y el historial de CEQIA siguen disponibles, porque residen en el núcleo y se envían de nuevo en cada solicitud. Referencia [llama.cpp b13368](https://github.com/ggml-org/llama.cpp/blob/b13368/tools/server/README.md#sleeping-on-idle).

## Presupuesto y ejecución

| Parámetro | Política implementada |
|---|---|
| RAM disponible | 3072 MiB como margen de operación |
| Admisión de un modelo | Tamaño GGUF más 768 MiB estimados de contexto y buffers, además del margen de RAM. La estimación se comprueba durante la ejecución |
| VRAM total con GPU NVIDIA en Windows | Hasta 3500 MiB y al menos 512 MiB libres según la capacidad del dispositivo |
| Admisión Gemma | Reserva gráfica estimada de 1450 MiB en 24 capas y 1300 MiB extra con proyector, ajustada si se solicitan más capas |
| Contexto, concurrencia y caché | 4096 tokens, una solicitud por servidor y caché RAM limitada a 128 MiB en Gemma |
| LFM3 | Cuatro hilos, cero capas y operaciones en GPU, razonamiento de 512 tokens adicionales, temperatura 0,1, top-k 50 y penalización de repetición 1,1 |
| Qwen | Cuatro hilos, cero capas y operaciones en GPU, temperatura cero y 60 tokens máximos |
| Plazos y muestreo | 200 ms durante la inferencia, hasta 4 s para iniciar telemetría y hasta 90 s por especialista |

El [monitor de recursos](../../Backend/src-tauri/src/local_inference/resources.rs) usa RAM disponible de sysinfo y memoria total usada de NVIDIA. El inicio falla si las reservas exceden el margen. Durante la inferencia, la pérdida de datos de telemetría o la falta de margen interrumpe la operación. Al abandonar una revisión se cierra el servidor temporal que le pertenece. En instalaciones CPU explícitas y otras plataformas se verifica RAM. La medición gráfica no NVIDIA todavía requiere un monitor específico del sistema.

Los presupuestos son conservadores y dependen de la disponibilidad que informa el sistema operativo. Windows puede reasignar memoria a otros procesos y el muestreo puede perder picos entre lecturas. Se conserva la protección por permisos y referencias aunque resulte imposible cargar un auxiliar. El mecanismo limita la caché de inferencia sin escribir datos de usuario en el modelo.

## Reproducción

En la notebook, con Node.js, Rust, Python y `psutil` instalados, cerrar cualquier sesión CEQIA que use el puerto 18089. Usar los pesos existentes y el motor b13368. Desde la raíz:

```powershell
$env:CEQIA_INFERENCE_HOME = 'D:/CEQIA-model-evaluation'
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib local_inference::tests::live_three_model_budget -- --ignored --exact --nocapture
```

Para registrar muestras, usar el [monitor externo](../../evals/inference/three-model-resources.py) y pasar la ruta del ejecutable de pruebas indicada por Cargo. El monitor crea un perfil aislado y comprueba roles de los procesos, uso simultáneo de auxiliares, RAM y VRAM. Las preguntas son sintéticas. Los registros se guardan en `runtime/artifacts`.

```powershell
python -X utf8 evals/inference/three-model-resources.py --test-exe $rutaEjecutableDePruebas
```

La prueba comprueba un rechazo de reserva imposible sin agotar memoria, una consulta de Gemma, el acuerdo de ambos auxiliares y una segunda respuesta de Gemma en el mismo servidor. Se prohíbe el arranque si hay otro servidor llama.cpp activo. El monitor también aplica un límite de emergencia de 3900 MiB de VRAM o 1 GiB de RAM disponible.

## Aceptación pendiente de P18

### Resultados en la notebook

Intel Core i5-12450H, 23,71 GiB de RAM visible, NVIDIA RTX 3050 Laptop de 4096 MiB. Se ejecutó el banco sintético usando Gemma 4 E2B Q4_K_M con 24 capas en GPU y los dos GGUF auxiliares Q4_K_M con cero capas en GPU.

| Ensayo | Resultado | VRAM máxima total | RAM disponible mínima |
|---|---|---:|---:|
| Gemma residente durante la revisión | LFM3 respondió. Qwen fue diferido por margen insuficiente | 1826 MiB | 4327 MiB |
| Descarga por inactividad, primer ensayo | Los tres respondieron. Gemma volvió a responder y Rust pasó la prueba. El monitor externo detectó una carrera al finalizar el PID | 1764 MiB | 3470 MiB |
| Descarga por inactividad, repetición con monitor corregido | Prueba real aprobada, 55,62 s | 1723 MiB | 3493 MiB |

La última ejecución registró 269 muestras. LFM3 devolvió `GIRASOL-39 [F1]` y Qwen devolvió el mismo identificador con su cita. Gemma identificó el dato en su respuesta inicial y volvió a responder al final sin cambiar de PID. El caso corresponde a fichas sintéticas conocidas. Se midió un máximo de **597 MiB de VRAM total durante LFM3** y **495 MiB durante Qwen**. Los dos auxiliares no coexistieron. La reserva imposible fue rechazada. El servidor de Gemma y los dos auxiliares cerraron sus procesos propios. El registro completo está en `runtime/artifacts/three-model-resources-xty2d6lb/result.json`. Las dos corridas anteriores quedaron en `three-model-resources-vn85e_gf` y `three-model-resources-m1agjq9w`.

El resultado confirma que descargar los pesos de Gemma para las revisiones reduce el consumo gráfico y permite pasar del primer especialista al segundo sin agotar el margen físico medido. El coste de una cadena completa es apreciable en CPU. La primera revisión fue de aproximadamente 33 s de residencia de LFM3 y 8 s de Qwen. La duración incluye cargar y cerrar los modelos. Se reserva la cadena para consultas que requieren esa comprobación.

En la copia aislada del índice de Git pasaron 523 pruebas de Rust, con 47 omitidas por la suite habitual. Se ejecutó por separado la prueba de ciclo de vida de Gemma en texto y con proyector. Un primer intento fue diferido por margen insuficiente. Tras incluir el diagnóstico detallado de capacidad, la repetición aprobó ambos perfiles en 10,36 s. La prueba recibe una respuesta de texto en cada perfil y verifica su cierre. Queda pendiente la aceptación de entradas reales de imagen y audio con el proyector después de la suspensión. Las dos pruebas de privacidad del índice también pasaron.

### Trabajo pendiente

La prueba textual verifica la secuencia y las reservas de esta implementación. Los 30 minutos con voz, visor, proyector y Autoestudio intermitente siguen pendientes. También faltan bancos inéditos que midan precisión y falsas correcciones del conjunto en comparación con Gemma y con Gemma más Qwen. La integración actual se limita a identificadores que ya pasan por el verificador existente. El avance queda sujeto a la lista oficial de hitos.
