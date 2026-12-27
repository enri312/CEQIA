# CEQIA 0.2 Alfa · 85 % del plan para 1.0

El porcentaje mide hitos de producto con evidencia. Los 20 hitos tienen el mismo peso, cinco puntos por hito. No mide inteligencia, horas invertidas ni probabilidad de éxito. Es una primera estimación de ingeniería para esta hoja de ruta. Revisar el alcance al cambiar los objetivos. Una regresión reabre su hito.

La versión pública usa dos números. El tercer número técnico identifica correcciones. La versión de la documentación es independiente. El avance se muestra en el README y en este documento para mantener despejada la interfaz de uso diario.

## Lista de aceptación

### Base y protección

- [x] P01 · Historia consolidada y exclusión de datos privados. Ver commit `2f409df` y `npm run test:privacy`.
- [x] P02 · Interfaz reproducible en una copia limpia con dependencias bloqueadas. Ver `npm ci`, `npm run build` y `npm run dioxus:check`.
- [x] P03 · Respaldo, restauración fuera del origen y rechazo de copias corruptas en pruebas. Ver `npm run test:backup`.
- [ ] P04 · Instalar en un segundo entorno Windows y comprobar que una actualización y una reversión conservan la memoria.

### Conversación y razonamiento

- [x] P05 · Inferencia local en el equipo de referencia. Ver [pruebas de Gemma](ARQUITECTURA_COGNITIVA_CEQIA.md#verificación-en-windows).
- [x] P06 · Aritmética local con distinción de varianza muestral, poblacional y ambigua. Ver [pruebas de Conversación](../../Backend/src-tauri/src/cloud.rs).
- [x] P07 · Resolución temporal y citas bajo prueba, incluidos conflictos de causa. Ver [atribución](../../Backend/src-tauri/src/conversation/attribution.rs) y [casos](../../evals/fixtures/). Ampliado el 19 de diciembre de 2026 con [fechas, personas y explicaciones por ficha](AUXILIAR_GEMMA_02.md#fechas-personas-y-contradicciones). Esta ampliación pertenece a P07.
- [x] P08 · Encadenar dos herramientas, validar unidades y rechazar resultados sin respaldo en diez problemas nuevos. Exigir diez decisiones correctas y cero acciones fuera de alcance. [Prueba de escritorio y revisión de NOD](P08_MEDIDAS_NOD.md) · 10/10 y cero acciones externas. [Extensión local de P08 y P12](RAZONAMIENTO_LOCAL_NOD.md) del 25 de diciembre de 2026 comprobada en escritorio con 15/15 ejercicios estructurados y 8/8 decisiones de comparación documental. Se mantiene el peso original de los hitos.

### Memoria y aprendizaje

- [x] P09 · Recuperación de 14/14 fichas del conjunto conocido y exclusión de fichas retiradas. Ver [evaluación](../../evals/memory/brain-benchmark.mjs).
- [x] P10 · Persistencia, retiro, restauración e invalidación de asociaciones aprobadas en pruebas de disco aisladas. Ver [registro](../../Backend/src-tauri/src/knowledge_graph/associations.rs).
- [x] P11 · Autoestudio con comprobación independiente de pasos y conservación del historial de intentos. Ver [pruebas](../../Backend/src-tauri/src/self_study/tests.rs).
- [x] P12 · [Verificador de NOD y transferencia](P12_VERIFICADOR_TRANSFERENCIA.md). Política simulada con 96/100 y 20/20 lecturas, adaptador NOD probado con dos archivos sintéticos y SNN conectada al Volumen. Falta aceptación visual. Se conserva el cómputo de P12. [Piloto 03 en L4 y notebook](P12_PILOTO_03.md). 82/100, 14/16 en contrastes y dos propuestas sin vigencia explícita. Sigue fuera de producción. [Repaso opcional con SNN](P12_REPOSO_SNN.md) con seis pruebas en Windows, pendiente de validar en Tauri. Ambos trabajos amplían P12 sin sumar otro hito. [Piloto 02 en L4 y prueba local](P12_PILOTO_02.md). 72/100, una lectura prematura y solo 4/20 lecturas necesarias. Sin despliegue ni cambio de hito. [Piloto 01 en L4 con Gemma 4 E2B y recarga verificada](P12_PILOTO_01.md). Con Markdown, 8/20 en ambas variantes y cinco propuestas de lectura prematura en cada una. Sin despliegue. [Referencia de 100 problemas y preparación de LoRA](P12_LORA_STUDIO.md). [Piloto de Gemma y decisión sobre LoRA](P12_GEMMA_LORA.md). [Búsqueda por tema en NOD y preparación de datos sintéticos](P12_BUSQUEDA_ENTRENAMIENTO.md). [Planificación y alertas documentales](P12_ANALISIS_DOCUMENTAL.md). [Consultas a NOD desde Conversación y el visor con seguimiento en Volumen](P12_NOD_VISOR.md). [Ejecución verificada y atribución a Rust](P12_PROCEDIMIENTOS_RUST.md). [Diagnóstico y memoria de correcciones en el Volumen](P12_CORRECCIONES.md). [Seis lecciones con repaso variable](P12_REPASO_VARIABLE.md). [Ampliación de autonomía local y comprobaciones de errores](P12_AUTONOMIA_LOCAL.md). Conseguir al menos 8/10 en ejercicios de transferencia sin pistas, con dos conjuntos inéditos y sin aceptar pasos incorrectos. [Razonamiento propio, medición de esta etapa](P12_RAZONAMIENTO_PROPIO.md) · 10/10 y 9/10 en dos series inéditas de varianza muestral con Gemma 4 E2B, 640 tokens y llama.cpp b13368. Un formato incompleto quedó rechazado. El procedimiento comprobado con herramientas se evalúa por separado. [NOD con decimales](P12_TRANSFERENCIA_NOD.md#series-decimales-en-documentos) completó 52 consultas de escritorio con 40 respuestas verificadas y 12 abstenciones previstas.
- [x] P13 · En Tauri, aprobar una relación, reiniciar, consultarla en chat y visor, retirarla y confirmar que dejó de citarse. Repetir con una fuente modificada y con memoria desactivada. [Diez consultas en tres procesos de Tauri](ARQUITECTURA_COGNITIVA_CEQIA.md#aceptación-nativa-p13), 19 de diciembre de 2026. Repetir con `npm run test:p13`.
- [x] P14 · Validar 20 preguntas nuevas fuera del banco de ajuste. Exigir al menos 18 respuestas justificadas o abstenciones correctas y cero atribuciones a fichas excluidas. [Ensayo independiente](AUXILIAR_GEMMA_02.md) del 19 de diciembre de 2026 con recuperación de CEQIA y Qwen 4B en CPU, 20/20 y cero atribuciones excluidas. Gemma solo obtuvo 17/20. [Verificador de identificadores integrado](AUXILIAR_GEMMA_02.md#verificador-en-conversación). El 20/20 corresponde al auxiliar directo. La integración parcial no cierra P18.

### Presencia y operación

- [x] P15 · Historial, borrador y citas compartidos entre Conversación y visor actual en el ensayo nativo previo. Ver [controlador compartido](../../Frontend/src/core/conversation/conversation-app.ts) y [prueba de integración](../../Frontend/src/core/embodiment/avatar-conversation.test.ts).
- [x] P16 · Proyección de memorias y autoestudio sin sobrescribir los originales. Ver `npm run test:obsidian`.
- [x] P17 · Pruebas de permisos y auditoría de capacidades del escritorio. Ver [capacidades](../../Backend/src-tauri/src/capabilities.rs) y [auditoría](../../Backend/src-tauri/src/audit.rs).
- [x] P18 · Mantener voz, visor y modelo activos 30 minutos en 4 GB de VRAM. [Aceptación nativa con avatar y Fish Audio](P18_AVATAR_CONVIVENCIA.md#resultado-de-la-aceptación-de-30-minutos) completada en 1800,343 s, 12/12 turnos correctos y 12/12 reproducciones, 2798 MiB de VRAM máxima, 4027 MiB de RAM disponible mínima, latencia textual p50/p95 20,983/23,799 s, fluidez rAF p50/p95 6,9/7,1 ms y cero cierres o errores de memoria. Incluye Gemma, LFM3 y Qwen bajo llama.cpp b13368. Pruebas independientes de micrófono y percepción, calidad de transferencia P12 y aprobación del avatar P19 mantienen su alcance.
- [ ] P19 · Validar el VRM instalado en copia y obtener aprobación del autor sobre cuerpo, color de piel, expresiones, ojos, físicas y repertorio de acciones. [Integración de presentación y órdenes en Rust](P19_AVATAR_CEREBRO.md) con 12/12 expresiones e iris, seis acciones, alegría automática, Fish Audio y restauración de los materiales originales. En la prueba P19, 1510 MiB de VRAM máxima y 6933 MiB mínimos de RAM disponible. Visor ampliado con fondo WebP, inspector debajo y nueva prueba nativa con 1610 MiB de VRAM máxima. Importación de 55 clips privados de Blender, 13 órdenes originales conectadas, cabello y ropa interpolados, animación completa del visor y ayuda fuera del lienzo. Nueva prueba nativa con 29 comprobaciones y 1801 MiB de VRAM máxima. Contactos acotados de coleta, cintas, capucha y mangas en 6016 cuadros de seguimiento sin correcciones inválidas. Se aclararon los dos materiales de cabello y coleta en el visor. Pendientes revisar penetraciones residuales, variantes adicionales de asiento y movimiento y la aprobación artística.
- [ ] P20 · [Precisión del Volumen Cognitivo](P12_REPASO_VARIABLE.md#precisión-del-volumen-cognitivo). [Revisión del envío tras recargar recuerdos](P12_REPASO_VARIABLE.md) cubierta por regresión. Completar siete días de uso cotidiano con reinstalación, corrección de preferencias, pruebas de recuperación y sin incidencias críticas abiertas.

## Cuándo cambiar la fase

La fase Alfa admite cambios de arquitectura y pruebas de laboratorio. Para pasar a Beta deben estar cerrados todos los hitos salvo P19 y P20, con pruebas de escritorio y sin errores críticos de permisos, integridad o pérdida de datos. La versión 1.0 exige los 20 hitos y aceptación del autor. El cambio de fase se revisa explícitamente.

Para actualizar el indicador, revisar la evidencia, marcar o reabrir hitos y ejecutar `npm run avance -- --actualizar`. El comando `npm run avance` verifica el cálculo, el nombre de fase y las versiones de los manifiestos. La comprobación automática no sustituye revisar las pruebas.

[Arquitectura y plan técnico](ARQUITECTURA_COGNITIVA_CEQIA.md) · [Roadmap](../../Roadmap.md)
