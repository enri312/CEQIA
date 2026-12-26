# Razonamiento local, personalidad y comparación documental

25 de diciembre de 2026 · Extensión de P08 y P12 · CEQIA 0.2 Alfa

## Uso en Conversación

Seleccioná Gemma local. Los tres prefijos activan resolutores de Rust sobre el mensaje actual, sin recuperar datos adicionales ni ejecutar las acciones descritas. También se reconocen [ejercicios completos sin prefijo y comparaciones con recuerdos](P12_AUTONOMIA_LOCAL.md). Las demás consultas abiertas mantienen la conversación habitual. La verificación cubre formatos acotados en español.

| Pregunta de prueba | Resultado esperado |
|---|---|
| Lógica: llueve. Si llueve entonces hay agua. Si hay agua entonces hay humedad. ¿Hay humedad? | Sí, con la cadena de premisas. |
| Planificá: publicar después de revisar. Escribir. Revisar después de escribir. | Escribir → Revisar → Publicar. |
| Texto: Rosa envió el paquete a Pablo. ¿A quién envió el paquete? | Pablo y la cita de la oración correspondiente. |
| Compará Estado en norte.md, sur.txt y este.md | Un valor por fuente, líneas y huellas. Si discrepan, queda pendiente la vigencia. |

[El resolutor](../../Backend/src-tauri/src/cloud/reasoning.rs) acepta hasta 24 frases, 140 caracteres por frase y 1800 bytes en el cuerpo del ejercicio. Para lógica y lectura terminá el contexto con un punto y escribí una pregunta entre signos de interrogación.

- **Lógica.** Aplica reglas de una premisa hasta que ya no aparecen hechos nuevos. Distingue negación explícita, dato desconocido y contradicción. Una regla de ida no autoriza la vuelta. Ante premisas incompatibles retiene la conclusión. No interpreta cuantificadores, disyunciones ni sinónimos.
- **Planificación.** Declarar cada tarea una vez. La forma admitida es «tarea después de requisito y requisito». Ordena y comprueba que todos los requisitos precedan a cada tarea. Detecta ciclos, repeticiones y ausencias. No optimiza tiempos, calendarios ni recursos.
- **Lectura.** Reconoce nombres simples, objetos con artículo y los verbos entregar, enviar, revisar, firmar y aprobar en pasado. Admite voz activa y pasiva para identificar al autor y voz activa para el destinatario. Preserva varias menciones, distingue revisar de aprobar y evita inventar un actor. Para relatos extensos o pronombres complejos usá la conversación abierta.

## NOD en varios documentos

[El comparador](../../Backend/src-tauri/src/cloud/nod_evidence/multi.rs) admite de dos a cuatro archivos MD o TXT del espacio de trabajo autorizados en Conversación. Cada documento debe incluir una línea como `Estado: Abierto`. Se busca el nombre sin distinguir mayúsculas. La etiqueta debe aparecer una sola vez por archivo. Los valores se comparan literalmente tras recortar espacios exteriores. Una diferencia de unidades, ortografía o mayúsculas puede cambiar el resultado. No deduce equivalencia semántica ni decide cuál fuente tiene autoridad.

NOD busca, lee, comprueba ruta y SHA-256 del contenido y vuelve a leer antes de responder. Un cambio detectado impide publicar el conjunto parcial. Las lecturas consecutivas no son una instantánea atómica. El texto del archivo se cita como dato y no se entrega al planificador. La ruta utiliza solamente las herramientas de búsqueda y lectura. No cubre PDF ni archivos arbitrarios fuera del espacio de trabajo.

## Medición en la notebook

El [banco común](../../evals/fixtures/razonamiento-local.json) se escribió durante el desarrollo. Sirve para detectar regresiones y no mide generalización a preguntas inéditas. La [prueba de escritorio](../../scripts/testing/desktop/reasoning-native.mjs) pasó por Conversación en Tauri y WebView2 con un almacén sintético aislado.

| Área | Evidencia |
|---|---|
| Lógica | 5/5, incluidas contradicción y premisa ausente |
| Planificación | 5/5, incluidas dependencia circular y tarea ausente |
| Comprensión literal | 5/5 con nombres, citas o ausencia de evidencia |
| Comparación documental | 4/4 comparaciones y 4/4 abstenciones esperadas |
| Auditoría NOD | 15 búsquedas, 25 lecturas, cero escrituras. Se conservaron los archivos y las fichas de prueba. |

Se corrigió la pérdida de mayúsculas en las tareas bloqueadas durante el primer ensayo. Se repitieron los 23 casos. La prueba con cuatro documentos tomó 3,53 s de extremo a extremo en esta ejecución. Otra prueba de Rust simuló un cambio en la segunda lectura con una nueva huella válida y exigió descartar toda la respuesta.

La suite de biblioteca de Rust con  `--locked --no-default-features --lib -j 2` completó 532 pruebas sin fallos y omitió 47. Pasaron las dos pruebas de privacidad y compiló el frontend desde una copia del índice de Git.

### Gemma y la personalidad

La [evaluación local](../../evals/razonamiento-local.mjs) utiliza Gemma 4 E2B Q4_K_M, llama.cpp b13368 en loopback, contexto 4096, seis hilos, diez capas solicitadas en GPU, temperatura cero y límite de 240 tokens. Con las 15 preguntas sin instrucciones de sistema ni herramientas terminó nueve respuestas y se truncaron seis, dos de lógica y cuatro de planificación. Terminar una respuesta no equivale a acertar. Se observó incluso una conclusión que contradecía el inicio de la misma respuesta. Esta medición no permite atribuir una ventaja general sobre otros modelos o asistentes.

En 59 muestras de la primera ejecución con las pruebas de personalidad se observaron 2813 MiB de VRAM total máxima y 5739 MiB mínimos de RAM disponible. La cifra incluye otras aplicaciones abiertas y no garantiza un techo permanente. El límite de generación del ensayo es distinto del chat cotidiano.

Se ajustaron las instrucciones compartidas y [la identidad local para texto](../../Backend/src-tauri/src/prompts/local-identity.txt). La primera versión confundía el nombre y el modelo. Tras dos ajustes adicionales, la revisión manual de cuatro consultas con las instrucciones finales confirmó que se presenta como CEQIA, identifica Gemma 4 E2B, admite que desconoce un dato personal, sugiere un paso ante frustración y mantiene una respuesta aritmética frente a una corrección falsa. La redacción aún puede mezclar formas de tratamiento. Se usaron preguntas conocidas para ajustar el tono. Falta un conjunto independiente de diálogos y la evaluación del autor.

## Comparación sin servicios pagos

Los README locales de OpenJarvis y OpenAmika describen ejecución local. La configuración de OpenJarvis contempla llama.cpp. OpenAmika recomienda Ollama con al menos 27B, fuera del perfil de prueba elegido. No se ejecutó ninguno de esos asistentes ni se les asignó puntuación. La exportación produce solamente preguntas e identificadores.

```powershell
npm run test:razonamiento
$env:CEQIA_INFERENCE_HOME = 'D:/CEQIA-model-evaluation'
node evals/razonamiento-local.mjs
node evals/razonamiento-local.mjs --persona
node evals/razonamiento-local.mjs --export > runtime/artifacts/raz-input.jsonl
```

Para comparar asistentes, usar el mismo banco exportado en sesiones limpias, un intento por caso y sin credenciales comerciales. Publicar por separado el rendimiento del modelo solo y el de cada asistente con herramientas. Registrar qué motor y modelo usó cada uno. Aceptar órdenes válidos alternativos y respuestas equivalentes. Medir aciertos, contradicciones, abstenciones, tiempo y memoria. Si el asistente no funciona localmente, registrar «sin medir».

No hubo entrenamiento ni transferencia de datos a Lightning AI. Antes de considerar un ajuste de pesos, reunir ejemplos de estilo aprobados, separar entrenamiento y evaluación por conversación, excluir fichas privadas y secretos, y comparar el resultado con la configuración local. Mantener los datos personales cambiantes en memoria recuperable. Cualquier servicio externo requiere una decisión aparte sobre datos y coste.
