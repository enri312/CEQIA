# P12 · Elegir el procedimiento con evidencia

20 de diciembre de 2026 · CEQIA 0.2 Alfa · 15/20 hitos (75 %)

**Gemma 4 E2B Q4_K_M sigue como principal.** Rust decide y comprueba los cálculos admitidos. Qwen 3.5 4B conserva su función de segunda opinión bajo demanda. P12 requiere al menos ocho respuestas completas por cada diez en dos series nuevas sin pistas y cero pasos incorrectos aceptados. Sigue abierto.

## Continuación

La [evaluación de memoria procedimental](P12_MEMORIA_PROCEDIMENTAL.md) mide problemas inéditos con y sin recuperación de ejemplos.

## Cómo usarlo

En el espacio de trabajo local, guardá `ensayo.md` con estas dos líneas de la misma unidad.

```text
Norte: [1, 1, 40]
Sur: [8, 9, 10]
```

1. Usá Conversación con el proveedor local y una lección vigente y aprobada en Autoestudio. Para dispersión hace falta además un ejemplo verificado de varianza muestral.
2. Probá «¿Qué serie tiene mayor promedio entre Norte y Sur en ensayo.md?». Norte obtiene 14 frente a 9. El valor extremo de 40 eleva su promedio.
3. Para elegir con memoria, usá una ficha de Enseñanza de tipo preferencia confirmada, con título `Criterio para cosecha` y contenido `mayor mediana`. También se admite un episodio confirmado cuyo texto del usuario sea `Criterio para cosecha: mayor mediana`. El resumen de una respuesta del asistente queda excluido.
4. Habilitá los recuerdos y preguntá «¿Qué serie gana según mi criterio para cosecha entre Norte y Sur en ensayo.md?». Comprobá que la ficha aparezca completa al revisar el mensaje. Sur gana con mediana 9 frente a 1. La respuesta cita la regla, la lección, ambas líneas y la huella del archivo.
5. Con «¿Qué serie es más estable entre Norte y Sur en ensayo.md?» gana Sur por varianza muestral 1 frente a 507.

El tema es una palabra de 2 a 40 letras, dígitos, guiones o guiones bajos. Para la ficha usá mayor o menor con media, mediana o dispersión. Se admiten de dos a seis campos distintos en un solo archivo MD o TXT, con listas JSON de 2 a 64 enteros entre −1 000 000 y 1 000 000. El usuario debe asegurar que las unidades sean comparables.

## Decisión y verificación

El [planificador](../../Backend/src-tauri/src/cloud/nod_evidence.rs) reconoce expresiones acotadas como «valor central al ordenar» y «reparto por igual». Una pregunta explícita no necesita consultar preferencias. Si el usuario solicita su criterio, [Memoria](../../Backend/src-tauri/src/memory/queries.rs) coteja lo revisado con los registros habilitados. Una coincidencia adicional vigente bloquea el cálculo aunque solo una haya entrado en el contexto. Una fuente ausente, recortada o no autorizada no puede elegir la medida.

NOD busca el archivo y lo lee dos veces. El documento solo aporta datos. Rust comprueba suma y cantidad para media, posiciones centrales para mediana y diferencias entre pares para varianza. [Compara fracciones sin redondear](../../Backend/src-tauri/src/self_study/transfer.rs) y conserva los empates. Antes de responder vuelve a comprobar la huella y el criterio. La consulta deja historial y auditoría, sin escribir en las fichas, el documento ni la calificación.

El [tutor](../../Backend/src-tauri/src/self_study/prompts.rs) cuenta el primer error de cada uno de los últimos seis ejercicios. Si el mismo paso falla al menos dos veces, busca una corrección aprobada de ese paso con otros datos. Si falta, mantiene la indicación específica. El primer intento de transferencia queda sin refuerzo. La práctica persiste en el registro que ya resume Volumen Cognitivo. No cambia los pesos, el porcentaje global ni las conexiones visibles por el solo hecho de consultar una ficha.

## Evidencia de la notebook

- En Tauri y WebView2 con perfil aislado pasaron 12/12 consultas sintéticas. Hubo tres decisiones con fichas, cinco explícitas y cuatro aclaraciones por duplicidad, ausencia, memoria apagada o pregunta sin criterio. Se comprobaron 24 operaciones de solo lectura, las citas, dos empates y la conservación de datos. Se sembraron fichas y aprobaciones sintéticas. La creación manual de la ficha queda fuera de esta prueba.
- Pasaron las 49 consultas anteriores de P12 con NOD y las 10 comprobaciones de P13 entre Conversación y el avatar, con reinicio y cambio de ficha. P13 verifica asociaciones y no cubre las nuevas preguntas estadísticas en el visor.
- Rust aprobó 520 pruebas, con 43 omitidas. Entre ellas se ejecutó aparte el tutor con E2B real en CPU. De seis ejercicios, dos se aprobaron al primer intento y tres tras una corrección. Tras repetir el error de suma de cuadrados, en el sexto recuperó un ejemplo comprobado. Falló la media y el verificador rechazó la respuesta. La recuperación funciona. Su beneficio sobre problemas sin ayuda queda por demostrar.
- En el [banco independiente](../../evals/fixtures/p12-choice.json), E2B acertó 5/16 decisiones, con una salida ilegible como JSON. Las 16 preguntas incluyen cuatro por cada medida y cuatro que piden aclaración. El formato y la consigna influyen en la abstención. Obtuvo 0/10 y 0/10 calculando media, suma de cuadrados, divisor y varianza sin pistas ni reintentos. Se exige JSON completo con enteros y fin normal.

| Texto con E2B | Mediana | p95 |
|---|---:|---:|
| Selección | 1,46 s | 9,33 s |
| Veinte ejercicios | 3,18 s | 3,87 s |

RTX 3050 Laptop de 4096 MiB, VRAM total inicial 714 MiB y máximo observado 1593 MiB a intervalos de 300 ms. Carga 3,14 s aparte. llama.cpp b10809, contexto 4096, 12 capas solicitadas en GPU, seis hilos, semilla 123, temperatura cero y límite de 192 tokens. Esta medición de texto excluye proyector, voz y visor. La convivencia prolongada sigue pendiente en P18.

## Elección del modelo

La [ficha de Google](https://huggingface.co/google/gemma-4-E2B-it) describe texto, imagen y audio. Se revisaron [Qwen 3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B) y [Qwen 3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B). En la [validación local anterior](AUXILIAR_GEMMA_02.md), 4B acertó 20/20 consultas de atribución frente a 17/20 de E2B, con medianas de 5,35 s y 0,50 s respectivamente. Es una tarea distinta. Para sustituir al principal se necesita demostrar una mejora en español, atribución y procedimientos nuevos, conservando la respuesta interactiva, las modalidades utilizadas y el margen de memoria con el avatar.

## Reproducción en Windows

Con los modelos instalados y los servicios de ensayo libres, ejecutá cada orden por separado desde la raíz. Ajustá la ruta de inferencia si corresponde.

```powershell
$env:CEQIA_INFERENCE_HOME='D:/CEQIA-model-evaluation'
python -X utf8 evals/inference/p12-choice.py
npm run test:p12:gemma -- --tutor
npm run test:p12:choice
npm run test:p12:nod
npm run avance
```

El [evaluador](../../evals/inference/p12-choice.py) genera resultados locales en `runtime/artifacts`. Su salida exitosa indica que midió el banco completo. El umbral se revisa en los aciertos. Reservá dos series nuevas para la siguiente decisión de cierre. Las pruebas de escritorio se ejecutaron con los cambios locales previos del lector documental y el panel presentes.
