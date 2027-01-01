# CEQIA

**CEQIA 0.2 Alfa · 85 % del plan para 1.0** · [Hitos y evidencias](docs/architecture/AVANCE_CEQIA.md)

<img src="Frontend/icons/app-ceqia.svg" alt="Emblema de CEQIA" width="96">

**Asistente personal de escritorio con IA local y memoria revisable.**

Conversá con Gemma en tu equipo, enseñale información a CEQIA y revisá qué recuerdos puede usar al responder. Antes de enviar un mensaje, podés ver qué historial y recuerdos incluye. Las acciones del equipo pasan por los permisos de Gobernanza.

[Instalar y arrancar](#instalar-y-arrancar) · [Manual de uso](docs/MANUAL_DE_USO.md) · [Arquitectura](docs/architecture/MAPA_CARPETAS_RAIZ.md) · [Evaluaciones](evals/) · [Roadmap](Roadmap.md)

## Qué podés probar

| Probá esto | Qué vas a ver |
|---|---|
| En **Conversación**, con Gemma local seleccionado, preguntá «¿Cuál es la varianza muestral de 3, 7 y 8?» | CEQIA devuelve **7**, explica el cálculo y muestra su origen como **Cálculo local**. |
| Abrí **Memoria** y elegí un recuerdo | Podés revisar su fuente, corregirlo o retirarlo del contexto. Obsidian ofrece una vista de consulta. |
| Abrí **Gobernanza → Capacidades y permisos** | Podés consultar qué acciones están disponibles, qué permisos tienen y cuándo se ejecutaron. |

**Estado del proyecto.** La prioridad es consolidar el núcleo cognitivo de R1 a R8. **R9 sigue abierta y en ajuste.** El texto y la voz se evalúan por separado. Las órdenes habladas todavía requieren pruebas acústicas y de repetibilidad.

[Arquitectura cognitiva, diagnóstico y criterios de aceptación](docs/architecture/ARQUITECTURA_COGNITIVA_CEQIA.md)

### Cambios recientes

**[R9 · Órdenes personales en Windows](docs/architecture/R9_ORDENES.md)** · Con el perfil calibrado y **Conversación continua** activa, decí en una frase «CEQIA, abre Discord», «CEQIA, abre Spotify» o «CEQIA, abre Google Chrome». Revisá el destino y esperá a que el diálogo indique que podés hablar. Decí **«Confirmo la apertura»** o **«Cancelar»**. También podés pulsar **Abrir**. La propuesta vence en 12 segundos. [Mediciones y calibración](docs/architecture/R9_CONFIRMACION.md).

**[R9 · Activación con tu voz en Windows](docs/architecture/R9_VOZ_PERSONAL.md)** · Con tu perfil local y **Conversación continua** activa, decí «CEQIA», esperá «Te escucho» y preguntá «¿Qué hicimos ayer?». El perfil también se comprueba en la siguiente frase. La voz del avatar se sigue generando con Fish Audio.

**[R9 · Voz del avatar](docs/architecture/R9_VOZ_PROGRESIVA.md)** · Con **Conversación continua** activa, probá «Oye, CEQIA, ¿qué hicimos ayer?». «Detén la conversación» vuelve a la espera y «Apaga el micrófono» termina la sesión. El visor conserva lo que oyó para que puedas corregirlo. La salida usa bloques de audio y adapta la boca a la señal.

**[Memoria autobiográfica y conversación continua](docs/architecture/P13_CRONOLOGIA_Y_VOZ.md)** · Preguntá «¿Qué hicimos juntos en mayo de 2025?» y después «¿Qué pasó después?». En el visor, **Conversación continua** pide autorizar Fish Audio para la sesión. Podés interrumpir la reproducción con la voz o apagar el micrófono. Para revisar cada envío, elegí el dictado por turnos.

**[Familia, acontecimientos y dictado](docs/architecture/P13_APODOS.md#familia-acontecimientos-y-dictado)** · En el visor, abrí «Conversar por texto o voz» y pulsá «Dictar». Preguntá «¿Cómo se llama el esposo de mi hermana?» y seguí con «¿Cuándo se graduó él?». CEQIA consulta las fichas confirmadas y pide aclaraciones si discrepan. Podés corregir el borrador antes de enviarlo y revisar la respuesta antes de autorizar Fish Audio.

**[Apodos en Conversación y el avatar](docs/architecture/P13_APODOS.md)** · Con recuerdos autorizados, probá «¿Quién es Lucho?». Si hay dos personas, elegí una con «Me refiero a Luis Campos». Con historial reciente habilitado, podés seguir en el visor con «¿De quién hablábamos?».

**[Personas, lugares y objetos](docs/architecture/P13_ENTIDADES.md)** · Al rechazar una sugerencia en Flujo cognitivo, podés indicar si se trata de personas, lugares u objetos distintos. CEQIA puede aplicar ese motivo a nuevas fichas. Las líneas ámbar discontinuas del Volumen Cognitivo indican coincidencias pendientes de revisión.

**[Revisar sugerencias de memoria](docs/architecture/P13_PROPUESTAS.md)** · En Flujo cognitivo, abrí Relaciones entre recuerdos. CEQIA puede relacionar «guardar archivos» con «almacenar ficheros». Podés contrastar dos citas sugeridas o pegar dos enlaces de Obsidian y decidir si corresponden al mismo asunto.

**[Conexiones indirectas y Obsidian](docs/architecture/P13_VINCULOS_USO.md#conexiones-indirectas)** · Probá «¿Qué recuerdos están relacionados con notebook?». CEQIA busca también «portátil», explica el episodio intermedio y cita cada vínculo aprobado. En Obsidian, las rutas se consultan desde la nota de origen sin crear una arista ficticia entre los extremos.

**[Memoria asociativa y Obsidian](docs/architecture/P13_VINCULOS_USO.md)** · «¿Qué recuerdos están relacionados con Aurora?» recupera ambos episodios de una relación aprobada aunque solo uno mencione el tema. La sincronización crea enlaces recíprocos en Obsidian. El Volumen Cognitivo distingue las solicitudes de la sesión y el total guardado de Gemma, LFM3 y Qwen.

**[Memoria y uso de modelos](docs/architecture/P12_CONTRASTE_NOD.md#recuperación-entre-cientos-de-fichas)** · Conversación y el avatar localizaron la corrección aprobada entre 1.000 fichas de prueba. El Volumen Cognitivo muestra solicitudes por sesión y acumuladas de Gemma, LFM3 y Qwen. Las respuestas conservan las citas sin mostrar la línea SHA-256. Obsidian pliega el registro técnico de las notas generadas.

**[Correcciones entre conversaciones y avatar](docs/architecture/P12_CONTRASTE_NOD.md#recordar-una-corrección-desde-el-avatar)** · Tras aprobar una versión en Conversación, probá «Recordame lo que corregimos» en el chat del avatar. Revisá las fichas y autorizá la lectura local. CEQIA comprueba la evidencia otra vez y cita las versiones. También admite «¿Qué corregimos hoy?» y «¿Qué corregimos ayer?».

**[Contraste de fichas y NOD](docs/architecture/P12_CONTRASTE_NOD.md)** · En Conversación local, probá «¿Se contradicen mis fichas sobre el estado de Proyecto Delta?» o «Contrastá el código del pedido de Proyecto Mirlo con ensayo.md». Rust cita las versiones y deja sin resolver la vigencia cuando falta evidencia. Si las fuentes discrepan, enviá la línea «Apruebo guardar…» de la versión que elijas. CEQIA conserva ambas fuentes y comprueba que sigan iguales antes de aplicar tu elección. Después podés preguntar «¿Cuál es el código del pedido del Proyecto Mirlo?» sin nombrar el archivo. Con las fichas habilitadas, CEQIA vuelve a comprobar las fuentes, cita ambas versiones y muestra la verificación en el Volumen Cognitivo.

**[Mirada y Autoestudio adaptativo](docs/architecture/P19_MIRADA_AUTOESTUDIO.md)** · El avatar orienta los ojos, la cabeza y el cuello. Una señal de la SNN provoca una mirada breve. La consulta y la verificación de una lección tienen un gesto propio. Si hay un error pendiente, el avatar relee el ejercicio y el Volumen Cognitivo muestra el motivo del repaso. Tras una corrección guiada de aritmética, media o mediana, el [Volumen muestra las pruebas sin pistas](docs/architecture/P12_PRUEBAS_SIN_PISTAS.md) con sus aciertos e intentos. El [seguimiento de retención](docs/architecture/P12_RETENCION.md) compara la prueba inicial, la evaluación inmediata y los controles a las 24 horas y a los siete días. El modo de reposo sigue siendo opcional.

**[Medianas verificadas y atención del avatar](docs/architecture/P12_P19_ATENCION.md)** · La política alcanzó 100/100 al repetir los casos conocidos. Los cuatro cálculos se comprobaron en Conversación con archivos de prueba. En Tauri se observó una señal de repaso de la SNN con datos reales de Windows y el movimiento de cabeza por reposo y puntero.

**[Verificador de NOD en Rust](docs/architecture/P12_VERIFICADOR_TRANSFERENCIA.md)** · En 100 estados nuevos Gemma base acertó 38 y LoRA 03 acertó 73. Con la política de Rust y el alcance simulado ambos alcanzaron 96, con 20/20 lecturas necesarias. La [SNN opcional](docs/architecture/P12_REPOSO_SNN.md) comunica sus impulsos al Volumen Cognitivo.

**[Piloto LoRA 03 en la notebook](docs/architecture/P12_PILOTO_03.md)** · Con el mismo perfil compartido, Gemma base logró 69/100, LoRA 02 logró 74/100 y LoRA 03 llegó a 82/100. Recuperó 15/20 lecturas necesarias, pero solo eligió verificar en 3/7 casos. Se conserva Gemma base en producción. El [filtro de reposo para Autoestudio](docs/architecture/P12_REPOSO_SNN.md) es opcional y está desactivado por defecto.

**[Piloto LoRA 02 en la notebook](docs/architecture/P12_PILOTO_02.md)** · Gemma pasó de 68 a 72 aciertos sobre 100 y redujo las lecturas prematuras de 14 a 1. Las lecturas necesarias reconocidas cayeron de 17 a 4 sobre 20. El adaptador sigue en evaluación.

**Primer piloto LoRA** · [Entrenamiento en Lightning AI y verificación de recarga](docs/architecture/P12_PILOTO_01.md). Cinco pasos con 40 ejemplos de entrenamiento y 20 de validación. El adaptador se recargó correctamente en una L4. Al admitir JSON en Markdown, tanto Gemma como el adaptador acertaron 8 de 20 decisiones. CEQIA conserva el modelo original.

**Preparación de LoRA** · [Referencia de Gemma 4 E2B y guía para Lightning AI](docs/architecture/P12_LORA_STUDIO.md). Gemma acertó 68/100 decisiones antes del ajuste. Hay 1200 ejemplos de entrenamiento y 240 de validación. Se probó la mecánica de LoRA en CPU con pesos aleatorios. El modelo instalado se conserva.

**Gemma 4 E2B y selección de herramientas** · [Piloto de 72 decisiones y criterio para LoRA](docs/architecture/P12_GEMMA_LORA.md). La mejor variante acertó 11/24. Rust conserva el control de permisos. El generador v2 prepara 576 ejemplos ficticios.

**Buscar sin conocer la ruta** · En Conversación o en el avatar, probá «Buscá informes de cosecha» para listar nombres o «Analizá Ventas en los informes de cosecha» para que CEQIA elija el cálculo local. [Permisos, pruebas y el primer lote de 192 ejemplos sintéticos para entrenar la selección de herramientas](docs/architecture/P12_BUSQUEDA_ENTRENAMIENTO.md).

**Análisis de documentos** · Probá «Analizá Ventas en enero.md, febrero.txt y marzo.md» en Conversación o en el visor. CEQIA selecciona la comparación según encuentre números o listas, cita cada fuente y muestra en Volumen los análisis con alertas. [Ejemplo y límites de la regla](docs/architecture/P12_ANALISIS_DOCUMENTAL.md).

**Cálculos desde el visor y Conversación** · Preguntá «Según prueba.md, ¿cuál es la mediana de Sur?». NOD consulta la fuente local, Rust aplica la lección aprobada y el Volumen distingue las correcciones reutilizadas. [Ejemplos y pruebas](docs/architecture/P12_NOD_VISOR.md).

**Cuando Gemma falla en Autoestudio** · CEQIA recuerda el procedimiento, lo vuelve a ejecutar con los datos nuevos y muestra en Volumen cognitivo la solución comprobada por Rust. La lección queda pendiente hasta que Gemma acierte. [Seis familias compatibles y resultados](docs/architecture/P12_PROCEDIMIENTOS_RUST.md).

**Memoria de correcciones** · Autoestudio reconoce el primer paso incorrecto en seis lecciones y adapta el próximo problema. En Volumen cognitivo se distingue una corrección pendiente, un acierto con pista y los aciertos posteriores sin ella. [Resultados en la notebook y límites](docs/architecture/P12_CORRECCIONES.md).

**Volumen Cognitivo** · El encabezado muestra cuándo se tomó la muestra y cuántas salidas registró la auditoría en cinco minutos. El cálculo local y las escrituras de historial se distinguen de las consultas de lenguaje y la recuperación de recuerdos. [Cómo interpretar y verificar las señales](docs/architecture/P12_REPASO_VARIABLE.md#precisión-del-volumen-cognitivo).

**Repaso con problemas nuevos** · Después del primer ejercicio, seis lecciones alternan ejemplos según el historial. Si hubo un error, el siguiente repaso incluye el método. Tras un acierto, se retira esa pista. En Conversación probá «Si hay corriente entonces hay señal. No hay señal. ¿Hay corriente?» o «¿Cuánto vale 17 + 8 × 6?». [Aprendizaje, autorización y medición](docs/architecture/P12_REPASO_VARIABLE.md).

**Razonamiento sin prefijos** · En Conversación con Gemma local, probá «Entregar después de revisar. Revisar. ¿En qué orden?» o «¿Qué archivo gana según mi criterio para cosecha al comparar Ventas en norte.md y sur.txt?». La segunda consulta requiere una ficha autorizada y la lección aprobada. [Ejemplos y verificaciones](docs/architecture/P12_AUTONOMIA_LOCAL.md). [Formatos, pruebas y límites](docs/architecture/RAZONAMIENTO_LOCAL_NOD.md).

**Selección de fuentes** · Preguntá «¿Cuál es el código del pedido del proyecto Mirlo?» para consultar una ficha confirmada o «Según ensayo.md, ¿cuál es la mediana de Norte?» para usar NOD en Conversación. Cuando un identificador requiere una segunda opinión, CEQIA puede recurrir a LFM3 y Qwen por turnos.

**Razonamiento matemático propio** · Gemma resolvió 19 de 20 ejercicios nuevos de varianza muestral sin pistas. CEQIA verifica los valores y recuerda el error que persiste. Volumen Cognitivo muestra la transferencia sin pistas y el cambio entre error inicial y final. [Evaluación y modelos públicos candidatos](docs/architecture/P12_RAZONAMIENTO_PROPIO.md).

**Memoria procedimental y transferencia** · Autoestudio recupera un ejemplo comprobado, el método general y el primer error recurrente para orientar problemas nuevos de varianza. Volumen Cognitivo distingue los aciertos iniciales con memoria de la transferencia sin apoyo. [Evaluación en la notebook y límites de P12](docs/architecture/P12_MEMORIA_PROCEDIMENTAL.md).

**Elegir el cálculo con una ficha** · Si tenés una preferencia confirmada con título `Criterio para cosecha` y contenido `mayor mediana`, preguntá «¿Qué serie gana según mi criterio para cosecha entre Norte y Sur en ensayo.md?». Revisá que la ficha figure en el contexto. CEQIA comprueba la lección, compara las listas y cita la ficha y las líneas. [Uso y evaluación de Gemma 4 E2B](docs/architecture/P12_ELECCION_MODELOS.md).

**Comparar series con el procedimiento de Autoestudio** · Después de un nuevo repaso aprobado de varianza muestral, preguntá «¿Qué serie es más estable entre Norte y Sur en datos.md?». CEQIA recupera el ejemplo, contrasta los cálculos y cita las dos líneas. Usá series con la misma unidad. [Ejemplo y límites de P12](docs/architecture/P12_TRANSFERENCIA_NOD.md#procedimientos-verificados).

**Preguntas sobre archivos y repaso adaptativo** · En Conversación probá «¿Qué valor queda en el centro al ordenar Producción en informe.md?». CEQIA elige la mediana, verifica los datos y cita la fuente. En Volumen Cognitivo, la ficha de varianza distingue un acierto inicial de una corrección con ayuda. [Alcance y resultados de P12](docs/architecture/P12_TRANSFERENCIA_NOD.md#repaso-adaptativo-y-volumen-cognitivo).

**Consultar y comprobar documentos con NOD** · En Conversación con Gemma local, escribí `Consulta en el espacio de trabajo: informe.md | Producción | mediana` para una línea como `Producción: [8, 2.5, 11, 4]`. Se admiten hasta tres decimales con punto. CEQIA comprueba la aprobación de la lección, calcula la mediana y cita la línea. Omití `| mediana` para leer el dato literal. [Uso, pruebas y límites de P12](docs/architecture/P12_TRANSFERENCIA_NOD.md).

**Cálculo por pasos en Conversación** · Probá «Suma 2,75 m y 85 cm en cm» con Gemma local. CEQIA muestra la conversión, la suma y su comprobación antes de responder 360 cm. También admite promedios, áreas y perímetros de rectángulos. [Ejemplos y límites de P08](docs/architecture/P08_MEDIDAS_NOD.md).

- **Fechas y personas.** En Conversación local, preguntá «¿Quién autorizó el proyecto Mirlo?» o «¿Cuál es la fecha de la reunión Mirlo?» con tus propias fichas. CEQIA [cita las explicaciones y muestra versiones incompatibles](docs/architecture/AUXILIAR_GEMMA_02.md#fechas-personas-y-contradicciones) cuando reconoce el asunto y el dato pedido.

- **Verificación local de identificadores.** Con Gemma y citas activas, Rust comprueba el código contra la ficha. Si la relación es dudosa, puede pedir una [segunda opinión a Qwen 3.5 4B en CPU](docs/architecture/AUXILIAR_GEMMA_02.md#verificador-en-conversación). Requiere el modelo local y telemetría NVIDIA.

- **[Asociaciones aprobadas en escritorio y avatar](docs/architecture/ARQUITECTURA_COGNITIVA_CEQIA.md#aceptación-nativa-p13).** En Flujo cognitivo, revisá y aprobá dos episodios. Con Gemma local y recuerdos activos, desde Conversación o el visor, preguntá «¿Qué vínculos confirmados tengo sobre Rust?». La respuesta comprueba el registro guardado y requiere que ambos episodios estén autorizados en el turno. El tema debe ser una palabra. Si desmarcás los recuerdos en Conversación, el visor también los excluye durante esa sesión.
- **Apoyo a Gemma 4 E2B.** En varianza, el primer intento se hace sin pistas numéricas. Ante un error de cálculo, Rust señala el primer paso incorrecto y permite una segunda respuesta con guía. Se califica el ejercicio una sola vez.

- **Autoestudio.** CEQIA alterna ocho muestras de varianza y verifica media, suma de cuadrados, divisor y resultado antes de aprobar el ejercicio.
- **Memoria asociativa.** En el chat local, pedí «¿Qué fichas relacionadas hay con el proyecto Delta?». Si dos fichas elegibles comparten un identificador inequívoco, CEQIA puede citar ambas como posible vínculo sin guardarlo automáticamente.

- **Interfaz.** El Dashboard distingue Conversación, Planificador y Memoria de las áreas de trabajo. El emblema, la navegación y los controles del Volumen cognitivo se actualizaron.
- **Memoria.** Volumen cognitivo registra la recuperación cuando el recibo confirma que el recuerdo se envió completo. Tauri, los respaldos y Obsidian comparten el criterio para elegir la carpeta de datos. [Datos y respaldos](#datos-respaldo-y-privacidad)
- **Herramientas y evaluación.** La varianza muestral se calcula en Rust. Si el tipo es ambiguo, CEQIA pide aclararlo. Los evaluadores de memoria e inferencia están agrupados en [evals](evals/). [Mapa del proyecto](docs/architecture/MAPA_CARPETAS_RAIZ.md)

<details>
<summary>Versiones, navegación y documentación técnica</summary>

[![Rust 1.101.0](https://img.shields.io/badge/Rust-1.101.0-DEA584?logo=rust&logoColor=black)](rust-toolchain.toml)
[![TypeScript 7.0.2](https://img.shields.io/badge/TypeScript-7.0.2-3178C6?logo=typescript&logoColor=white)](package-lock.json)
[![Dioxus 0.7.10](https://img.shields.io/badge/Dioxus-0.7.10-25A7D7?logo=rust&logoColor=white)](Frontend/crates/dioxus-ui/Cargo.toml)
[![Tauri 2.13.1](https://img.shields.io/badge/Tauri-2.13.1-FFC131?logo=tauri&logoColor=black)](Backend/src-tauri/Cargo.lock)
[![Node.js 26.15.1](https://img.shields.io/badge/Node.js-26.15.1-339933?logo=nodedotjs&logoColor=white)](.node-version)
[![npm 11.21.3](https://img.shields.io/badge/npm-11.21.3-CB3837?logo=npm&logoColor=white)](package.json)
[![Vite 8.4.1](https://img.shields.io/badge/Vite-8.4.1-646CFF?logo=vite&logoColor=white)](package-lock.json)
[![Vitest 5.1.2](https://img.shields.io/badge/Vitest-5.1.2-6E9F18?logo=vitest&logoColor=white)](package-lock.json)

En Conversación por texto con Gemma local, podés pedir la varianza muestral o poblacional de una lista explícita de enteros. **Cálculo local** muestra la fracción exacta, la media, la suma de las desviaciones al cuadrado y el divisor. Si el pedido omite el tipo de varianza, CEQIA te pide que lo aclares. [Herramientas locales](Backend/src-tauri/src/tools/) · [Evaluaciones](evals/)

El **Dashboard** reúne el estado del motor, los recursos del equipo y los accesos a Conversación, Planificador y Memoria. **Núcleo de gobernanza** muestra qué acciones puede ejecutar CEQIA, qué permisos tiene y qué ocurrió en cada ejecución.

Las tarjetas de **Áreas de trabajo** tienen iconos propios. Las tres consolas de cristal reúnen el mapa de flujo y las capas de memoria, el visor del rig y la calibración facial, y la compuerta de permisos con su registro de auditoría. [Iconos del Dashboard](Frontend/icons/dashboard/).

Cada tarjeta abre directamente su área. Usá las pestañas para recorrer sus pantallas y **← Dashboard** para elegir otra área.

El indicador **Recuerdos disponibles** cuenta los registros que pueden entrar en Conversación y las lecciones vigentes. Los recuerdos restringidos siguen en el catálogo para su revisión.

[Guías por tarea](docs/README.md) · [Documento maestro](docs/Proyecto_Ceqia.html) · [Herramientas locales](Backend/src-tauri/src/tools/)

</details>

## Instalar y arrancar

**Windows.** Para ejecutar el proyecto desde el código fuente necesitás Node.js y npm en las versiones indicadas arriba, Rust mediante rustup, las herramientas de compilación de C++ de Visual Studio y WebView2. Desde PowerShell, en la carpeta del proyecto, ejecutá estos comandos.

```powershell
npm ci
& '.\Iniciar Ceqia.cmd' --check
& '.\Iniciar Ceqia.cmd'
```

El lanzador de Windows se identifica como `[CEQIA]` e indica cuándo prepara el respaldo inicial. Usá `--help` para ver sus opciones y `--check` para comprobar Node, npm, Cargo, el puerto de Vite y los artefactos Dioxus sin abrir CEQIA. Si el puerto 5173 está ocupado, el aviso muestra el proceso y su PID cuando Windows los informa. Desde una terminal o automatización, `--no-pause` inicia CEQIA y devuelve los errores sin esperar una tecla. El respaldo conserva las fuentes del piloto de voz R9 y omite sus directorios de salida regenerables `output/` y `output-*/`. Cada copia que se publica o reutiliza se verifica por completo. El primer arranque compila la aplicación. En las siguientes sesiones podés abrir el lanzador con doble clic. [Arranque local](docs/runbooks/01-arranque-local.md).

Los lanzadores muestran la carpeta de datos efectiva. Tauri, la proyección de Obsidian y los respaldos dan prioridad a `CEQIA_DATA_DIR` y mantienen compatibilidad con `NYXIA_DATA_DIR` y `ALICE_DATA_DIR`, en ese orden. Si iniciás desde el lanzador sin esa configuración, usan `data/` del proyecto. Abrí la ventana de escritorio para consultar esos datos.

Si el editor avisa que `Iniciar Ceqia.cmd` cambió en disco mientras lo tenías abierto, elegí **Comparar**. Guardá una copia del borrador y recargá la versión en disco para incorporar sobre ella los cambios que quieras conservar.

Si `--check` indica que el módulo Dioxus está desactualizado después de editar sus fuentes o los iconos que incorpora, regeneralo con `npm run dioxus:build` y volvé a correr `--check`. La compilación requiere el destino Rust `wasm32-unknown-unknown`, `wasm-bindgen` 0.2.130 y las dependencias de Cargo en caché. Si faltan dependencias, `npm run dioxus:build -- --online` permite descargarlas.

CEQIA usa las bibliotecas Dioxus 0.7.10. La versión 0.7.11 se publicó para `dioxus-cli` y corrige `dx components`. La compilación de CEQIA usa Cargo y `wasm-bindgen`. [Notas de Dioxus 0.7.11](https://github.com/DioxusLabs/dioxus/releases/tag/v0.7.11).

Los lanzadores internos y las utilidades de instalación están en
[`scripts/bootstrap/`](scripts/bootstrap/). Las herramientas de instalación
están en [`scripts/bootstrap/install/`](scripts/bootstrap/install/). Si ya tenías un acceso directo de
Ubuntu, vuelve a registrarlo desde la ubicación nueva. [Acceso directo de Ubuntu](docs/runbooks/04-ubuntu.md#abrir-desde-el-menú-y-el-escritorio).

**Ubuntu.** Instalá las dependencias del sistema y del proyecto siguiendo la guía. Probá el entorno con `bash 'Iniciar Ceqia.sh' --check` y abrí CEQIA con `bash 'Iniciar Ceqia.sh'`. La validación en macOS sigue pendiente. [Instalación en Ubuntu](docs/runbooks/04-ubuntu.md).

**Primer mensaje.** Elegí el proveedor y modelo en **Configuración**. En **Conversación**, redactá tu mensaje y revisá los recuerdos, el historial y los permisos antes de autorizar el envío. Con Gemma podés elegir **Iniciar solo texto** en Configuración para reducir la VRAM. **Iniciar Gemma local** habilita también visión y audio. Los motores y modelos locales se instalan por separado. En Windows con NVIDIA compatible con CUDA, podés preparar Solo texto con `& '.\Iniciar Ceqia.cmd' --prepare-gemma`. Para usar un proveedor remoto, configurá sus credenciales en tu equipo y revisá el mensaje y el contexto antes de enviarlos. [Configurar conversación y voz](docs/runbooks/03-conversacion-y-voz.md).

La instalación de Windows usa **llama.cpp v1.2.0 (b13368)** con CUDA 12.4. Si ya tenés Gemma, el mismo comando verifica el modelo e instala el motor en otra carpeta. [Preparar el motor vigente](docs/runbooks/01-arranque-local.md#preparar-gemma-solo-texto) · [Comparación de Gemma 4 E2B y LFM3-1.7B en español con 4 GiB de VRAM](docs/architecture/COMPARACION_LFM3_GEMMA4.md). El [planificador de tres modelos](docs/architecture/P18_AVATAR_CONVIVENCIA.md) suspende Gemma antes de la revisión y ejecuta LFM3 y Qwen de forma secuencial, con preferencia por GPU cuando RAM y VRAM permiten la carga. Se conserva la opción CPU. En la notebook de referencia aprobó 30 minutos de convivencia con el avatar y Fish Audio, con 12/12 consultas y 2798 MiB de VRAM máxima.

## Qué funciona actualmente

| Área | Qué podés hacer |
|---|---|
| Conversación | Escribir, revisar el contexto y autorizar el envío. Con el reconocimiento y la síntesis configurados también hay conversación por turnos. |
| Memoria y Obsidian | Revisar fuentes, corregir recuerdos o retirar su acceso. La bóveda local permite consultar la proyección de la memoria. |
| Aprendizaje | Activar o pausar el autoestudio en **Configuración → Aprendizaje**. En **Memoria → Aprendizaje** se muestran las lecciones, las fuentes y los ejercicios aprobados. |
| Núcleo cognitivo | Inspeccionar actividad registrada en **Flujo cognitivo** y recuerdos y relaciones trazables en **Volumen cognitivo**. |
| Acciones y permisos | Revisar capacidades y permisos en Gobernanza. Spotify y la observación de ventana dependen de los adaptadores disponibles en cada sistema. |
| Presencia y avatar | Visor ampliado con sala de observación, conversación compartida, 12 expresiones, iris emocionales, voz Fish Audio y órdenes explícitas de postura, visor y acciones importadas de Blender. Corrección de contactos para coleta, cintas, capucha y mangas. Cabello azul pizarra aclarado desde el visor. [Evidencia y aceptación P19](docs/architecture/P19_AVATAR_CEREBRO.md). |

El alcance por plataforma y las pruebas pendientes se mantienen en el [roadmap](Roadmap.md).

El currículo de autoestudio abarca matemáticas, historia bíblica católica, psicología e inteligencia emocional, empatía, solidaridad, humildad, pensamiento crítico y ética. Gemma resuelve cada ejercicio y CEQIA comprueba la respuesta con el currículo. [Guía de autoestudio](docs/runbooks/06-autoestudio-al-arrancar.md).

El núcleo conecta Conversación, la memoria vigente y la actividad auditada. El Volumen cognitivo conserva los recuerdos guardados y atribuye un enlace de recuperación a una respuesta cuando el recibo confirma que recibió el contexto completo. Consultá las [dependencias de R1 a R8](Roadmap.md#dependencias-del-núcleo-entre-r1-y-r8).

En **Capacidades y permisos** podés consultar qué funciones están disponibles, cuándo se registró su última ejecución y qué resultado tuvo. **Auditoría y diagnóstico** permite consultar el detalle por capacidad. La tira plegada de su icono enlaza eventos de una operación y los cinco indicadores laterales representan las categorías del diagnóstico pasivo. El cabezal recorre las filas junto a la marca que agrupa los eventos. [Alcance de R1, R2 y R3](Roadmap.md#fase-r1--registro-de-capacidades).

## Lectura web y protección del contexto

Para leer una página pública desde Conversación, escribí `/leer-web https://example.org/`, revisá el enlace y pulsá **Autorizar lectura web**. CEQIA muestra el título, la dirección y un extracto de la fuente en la sesión. [Alcance de la consulta web](Roadmap.md#consulta-web-pública).

CEQIA trata el historial, los recuerdos recuperados y los datos de la ventana como referencias citadas. Si encuentra un encabezado o un marcador de rol reservado, recorta la copia que recibe el modelo y muestra un aviso con la fuente afectada en Conversación. El aviso también cubre la búsqueda ampliada y la preparación del contexto para voz. Los textos originales se conservan y los extractos web quedan fuera del contexto del modelo. [Protección del contexto](Roadmap.md#protección-del-contexto-del-modelo).

Volumen cognitivo atribuye la recuperación a los recuerdos enviados completos. Si una referencia se recorta, el resto de los recuerdos enviados conserva su evidencia y se puede evaluar su utilidad.

La defensa reconoce marcadores específicos. Las instrucciones engañosas redactadas como texto corriente todavía pueden influir en el modelo.

<details>
<summary>Recuperación de recuerdos y comprobaciones del núcleo</summary>

La comprobación del núcleo cognitivo lee el progreso real de autoestudio con `node evals/memory/study-retrieval-baseline.mjs`. Usa `CEQIA_DATA_DIR`, las variables anteriores compatibles o `data/`, en ese orden, y comprueba la recuperación, las fuentes y las exclusiones. La opción `--gemma` evalúa también la respuesta con el servidor local del puerto 18089. En **Volumen cognitivo**, la actividad visible procede de la auditoría registrada.

La combinación `--aplicacion --gemma` usa el prompt de Conversación por texto para comprobar cómo Gemma aplica lecciones aprobadas de inteligencia emocional, pensamiento crítico y ética. Incluye avisos oficiales antiguos o dirigidos a otra sede para evaluar si CEQIA orienta al usuario a comprobar su vigencia y a quiénes se aplican. Las respuestas se revisan con el criterio que imprime cada caso.

La [prueba de cambios en los recuerdos](evals/README.md) comprueba si Gemma sigue un dato o una persona cuando cambia la ficha y si se abstiene cuando la única fuente se retira. La identidad del interlocutor no basta para atribuirle una acción recordada.

La [comparación léxica de recuperación](evals/README.md#comparación-léxica-de-recuperación) usa las mismas fichas y consultas para comparar qué contexto seleccionan CEQIA, OpenJarvis y OpenAmika.

En Conversación por texto con Gemma local, las fichas autorizadas aparecen numeradas en la revisión del mensaje. Las referencias de la respuesta muestran el título de la ficha. Si las fichas contienen versiones pendientes del mismo tema, la respuesta puede explicar el desacuerdo y mostrar ambas referencias. Con títulos distintos, se compara un asunto nombrado y el dato pedido, como la fecha, la sala, el modelo, el respaldo o quién autorizó la entrega. La fecha de registro de una ficha no establece vigencia. La conversación distingue un cambio que ya rige, un cambio futuro y una propuesta pendiente.

En el visor de Avatar, abrí **Conversar por texto** con Gemma local seleccionado. **Revisar** muestra el historial y las fichas preparadas para el turno. Al pulsar **Autorizar y enviar**, CEQIA usa el mismo núcleo de Conversación y muestra sus citas junto con la respuesta. El intercambio se guarda en el historial compartido. Podés iniciar una cronología en una vista y aclarar la causa en la otra durante la misma sesión. El indicador muestra cuántas fichas recibió la última respuesta cuando el contexto llegó completo.

Autoestudio incorpora tres especializaciones de Ética con ejercicios propios: Ética profesional, Ética descriptiva y Ética del hacking. Cada lección entra en recuperación al aprobar su ejercicio.

Para consultar un dato histórico, preguntá, por ejemplo, «¿Cuál era la sala de la reunión Acacia el 9 de marzo de 2025?». Conversación admite fechas en español con día, mes y año, fechas ISO y referencias como «ayer» calculadas con la fecha local. Busca fichas del asunto y compara desde cuándo aplica cada cambio. Si las fichas no establecen qué dato regía ese día, lo indica con las referencias disponibles. [Casos de vigencia histórica](evals/fixtures/memory-historical.json).

Para comparar dos fechas, preguntá «¿Qué sala regía para la reunión Acacia el 9 de marzo de 2025 y el 15 de abril de 2025?». Con Gemma local por texto y la memoria autorizada, cada día muestra sus propias fichas. Si un extremo sigue sin confirmación, se conserva el resultado del otro y se indica que el cambio no puede establecerse. Los valores iguales indican coincidencia en las dos fechas consultadas. [Casos de comparación](evals/fixtures/memory-date-comparison.json).

Para recorrer un período completo, preguntá «Mostrá todos los cambios de sala de la reunión Acacia desde el 15 de enero de 2025 hasta el 10 de septiembre de 2025». En Conversación por texto, con la memoria autorizada, CEQIA arma localmente una cronología con el dato inicial, los cambios documentados y el dato de cierre. Señala qué fechas tienen versiones pendientes o quedan sin respaldo y cita las fichas en cada paso. Una ratificación del mismo valor conserva la vigencia y se omite como cambio. [Casos de cronología](evals/fixtures/memory-timeline.json).

La cronología explica por qué ocurrió un cambio cuando una ficha vincula explícitamente el motivo con ese dato y su fecha de vigencia. Podés escribir «Desde el 5 de marzo de 2025, la reunión Acacia se hará en la sala NIDO-36 porque se cerró el salón por mantenimiento» o añadir «Motivo del cambio» en la frase siguiente. CEQIA cita cada motivo documentado. Si las fichas discrepan, muestra el texto de cada versión con su cita y explica qué evidencia falta para confirmarla. Cuando falta un motivo, indica que las fichas no lo documentan. [Casos de atribución de causas](evals/fixtures/memory-timeline-causes.json).

Para actualizar una causa, enseñale a CEQIA una ficha que identifique el mismo asunto, el dato y su fecha de vigencia. En la frase siguiente, escribí «Confirmación de causa el 1 de junio de 2025: falló el módulo de lectura» o «Descarte de causa el 3 de junio de 2025: venció el contrato de mantenimiento». La cronología cita la revisión y conserva las versiones anteriores. Si dos revisiones del mismo día se contradicen, la causa queda sin confirmar. [Casos de revisión](evals/fixtures/memory-cause-revisions.json).

La revisión puede usar otra redacción si identifica de forma inequívoca el mismo hecho y el mismo elemento afectado. Por ejemplo, «falló el módulo de lectura» puede vincularse con «el módulo lector dejó de funcionar». Una ficha que sólo diga «falló el módulo» queda citada como revisión pendiente si la causa precisa sigue siendo ambigua.

Si una revisión dice «falló el módulo» y las fichas del mismo cambio mencionan el módulo de lectura y el de señal, CEQIA muestra las dos coincidencias posibles con sus citas y pide el nombre o identificador del componente. Aplica la misma distinción a causas de vencimiento cuando falta identificar el contrato o plazo. Las coincidencias posibles quedan pendientes. [Casos con varias coincidencias](evals/fixtures/memory-cause-candidates.json).

Podés aclarar la última cronología en la misma sesión de Conversación, con la memoria autorizada. Si CEQIA preguntó qué componente falló, respondé «Fue el módulo de lectura». Para un contrato podés indicar su identificador o una fecha registrada expresamente como vencimiento. Cuando el dato corresponde a una sola versión, CEQIA cita esa ficha y la revisión que motivó la duda. Las demás versiones siguen disponibles y la aclaración no modifica las fichas. Si las fichas cambiaron, CEQIA pide consultar de nuevo la cronología.

Después de aclarar una causa, usá **Proponer recuerdo de este intercambio** para ver qué se guardaría. Con tu confirmación, CEQIA añade una ficha de aclaración. Al repetir la cronología en otra conversación, cita esa ficha junto con la revisión y la versión que vinculaste. Las demás versiones siguen disponibles.

La [evaluación de abstención](evals/README.md#abstención-con-contexto-incompleto) mide cómo responde el mismo Gemma cuando no recibe contexto y cuando recibe recuerdos sobre el tema que pueden carecer del dato pedido.

La [comparación de recuerdos corregidos y contradictorios](evals/README.md#recuerdos-corregidos-y-contradictorios) comprueba si Gemma usa el dato vigente y evita elegir entre versiones que siguen sin confirmar.

Conversación destaca la incertidumbre cuando una ficha semántica indica que el dato sigue en revisión, en conflicto o pendiente de confirmación. Las fichas que comparten ese título se presentan en Conversación con su fuente y un aviso de dato pendiente. Sus detalles siguen disponibles en Memoria. Una corrección explícitamente confirmada conserva el dato vigente.

CEQIA está orientado a equipos con poca VRAM. La configuración de Conversación por texto con Gemma 4 E2B Q4_K_M y contexto de 4.096 tokens se probó en un Acer Nitro AN515-58 con RTX 3050 Laptop de 4 GiB. La compatibilidad de voz, avatar y equipos sin GPU dedicada se comprueba por separado.

Ante preguntas directas sobre un importe, un destinatario, una unidad de medida o una fecha, CEQIA incluye recuerdos que expresan el dato pedido. Una ficha que solo indica la hora de una reunión queda fuera al preguntar por el día. Si la pregunta pide ambos, se consideran las fichas de fecha y de hora.

Si una consulta identifica por nombre un proyecto, un equipo, un informe, una reunión o un taller, CEQIA busca ese nombre en el título o el resumen de los recuerdos. Las fichas que coinciden pueden llegar juntas a Conversación para que el modelo vea las posibles discrepancias.

Al buscar un comprobante de compra o un respaldo, CEQIA usa el tipo de documento pedido en el mensaje actual para distinguir recuerdos sobre el mismo equipo. Si pedís ambos, considera los dos.

En Conversación por texto con Gemma local, si una pregunta directa pide identificar a quien realizó una acción y la respuesta menciona al interlocutor sin que su nombre aparezca en el texto de un recuerdo autorizado, CEQIA muestra que la atribución carece de respaldo y registra que la retuvo.

En Windows, `powershell -File evals/inference/support/start-llama-evaluation.ps1` inicia el servidor de evaluación. Usa `CEQIA_INFERENCE_HOME` si está configurada. En esta instalación, la ruta elegida automáticamente es `D:\CEQIA-model-evaluation`.

En Conversación, algunas formulaciones indirectas sobre perímetro rectangular, ecuaciones lineales, media aritmética, humildad, pensamiento crítico y ética ayudan a encontrar la lección aprobada. La revisión previa al envío muestra por qué se seleccionó. [Resultados del núcleo cognitivo](Roadmap.md#próximo-paso-autorizado).

**Ampliar con Gemma** está disponible con Recuerdos activos. Si apagás Historial reciente, la búsqueda usa el mensaje actual. Si cambia un recuerdo seleccionado o su estado de acceso, CEQIA vuelve a comprobar el contexto antes del envío.

Al evaluar si una enseñanza fue útil en Conversación, CEQIA comprueba que siga vigente y que sea la misma versión que recibió el modelo. Si otro cambio se guarda primero, Memoria rechaza la escritura antigua y conserva el avance más reciente.

La opción `--humanidades` de la comprobación evalúa preguntas sobre las siete materias no matemáticas del currículo. El informe incluye las lecciones que siguen sin aprobación vigente. El ciclo de autoestudio da prioridad a las lecciones sin intento antes de repetir los ejercicios pendientes. [Guía de autoestudio](docs/runbooks/06-autoestudio-al-arrancar.md).

Con Gemma local seleccionado, CEQIA muestra **Cálculo local** para preguntas escritas que Rust puede resolver de forma exacta. Esto incluye medias de enteros, perímetros rectangulares con unidades compatibles y ecuaciones de la forma `ax + b = c`. Para cercar un terreno, la respuesta explicita cuándo el cálculo supone un rectángulo cerrado.

</details>

## Datos, respaldo y privacidad

`data/` guarda la memoria, la auditoría y la bóveda privada. `runtime/` reúne los recursos y la configuración de la instalación. Clonar el repositorio recupera el código y las guías. Para recuperar también tus recuerdos, usá los respaldos del lanzador. [Datos](data/README.md) · [Recursos locales](runtime/README.md) · [Respaldar y restaurar](docs/runbooks/07-respaldo-integral.md).

`runtime/cache/` es para archivos regenerables. Los parches y las copias de
recuperación se guardan en `runtime/archives/`.

## Desarrollo y verificación

La interfaz vive en `Frontend/`. Dioxus controla la navegación general y
renderiza las pantallas migradas, entre ellas Conversación, Auditoría y
diagnóstico, Configuración, Planificador, Volumen cognitivo, Memoria, Rostro,
Cuerpo y Avatar. Rostro consulta el diagnóstico local y R2 con la cámara cerrada.
Cuerpo conserva el esquema de referencia. Avatar integra el visor Three.js para
el modelo VRM local y carga el motor 3D al necesitarlo.
Gobernanza renderiza Capacidades y permisos, Procedimientos y Taller de
habilidades en Dioxus. Tauri sigue verificando las confirmaciones, las huellas
y el alcance de cada operación.
Configuración comparte el proveedor
y el historial con Conversación. El registro R7 del Planificador revisa los
recordatorios con Tauri antes de programarlos o cancelarlos. Rust mantiene
las sesiones de Actividad, Conversación, Memoria,
Aprendizaje y Observación de ventana. Memoria monta navegación, registros,
edición versionada, perfil, aprendizaje, sesión, capas, respaldo, Revisión y
ciclo y Consolidación en Dioxus. Tauri verifica las huellas, el plazo de
retención y los recibos antes de aceptar cambios.
Conversación comparte el borrador, el historial visible, el proveedor, el modelo
y los ajustes de comportamiento. La sesión registra los recuerdos revisados
y el modo de contexto aplicado a la respuesta. El adaptador de Conversación
gestiona la comunicación con Tauri y los recursos de voz y visión. Memoria
proyecta los recuerdos guardados y el estado de RAM usando los datos de Tauri.
Aprendizaje comparte entre Memoria y
Volumen cognitivo la última lectura válida del autoestudio y de los recuerdos
aprendidos al conversar. Volumen presenta el inspector, las señales y los
cambios observados desde la apertura en Dioxus. La escena conserva su dibujo
Canvas 2D y las asociaciones confirmadas por Tauri. Memoria también carga el
perfil confirmado por Tauri.
Conversación recupera lecciones activas con el último ejercicio aprobado y
Volumen permite inspeccionar también las pendientes de repaso o retiradas.
La observación de ventana solo presenta metadatos mientras R2 confirma el
permiso de sesión. El vencimiento o la revocación los retira de la interfaz.
Si un mensaje incluye esos metadatos, el permiso se comprueba otra vez antes del envío.
La entrada `Frontend/src/main.ts` monta la raíz Dioxus de
`Frontend/crates/dioxus-ui/src/app.rs`. Esa raíz controla la navegación y el
filtro de Auditoría. Los adaptadores TypeScript conectan las pantallas a
Tauri y al WebView. Si WebAssembly falla, la interfaz permite reintentar y
conserva los respaldos interactivos de Flujo, Estado y controles y relaciones
entre recuerdos. El arranque y las recuperaciones funcionan sin React.
`Backend/` contiene el núcleo nativo de Tauri y sus adaptadores.
El código nativo de voz está agrupado en [`Backend/src-tauri/src/voice/`](Backend/src-tauri/src/voice/).
Las funciones nativas de conversación están en [`Backend/src-tauri/src/conversation/`](Backend/src-tauri/src/conversation/).
La reproducción está en [`Backend/src-tauri/src/media/`](Backend/src-tauri/src/media/).
El [mapa del backend](Backend/README.md#de-la-orden-a-la-reproducción) muestra el recorrido de una orden.
La consulta del Dashboard reúne en un módulo el comando Tauri, el muestreo y
las lecturas por plataforma. [Módulo de estado del equipo](Backend/src-tauri/src/system_overview/).
Los iconos funcionales se editan en [Frontend/icons](Frontend/icons/). El emblema de CEQIA es una N facetada con reflejos cian y violeta en una placa oscura de doble bisel.
El [SVG del emblema](Frontend/icons/app-ceqia.svg) se usa en el Dashboard y es la fuente del favicon y los recursos nativos. [Actualizar los iconos](Frontend/README.md#iconos).
Los motivos de navegación representan el contenido de cada pantalla. El icono de Avatar combina el retrato del modelo local con la pose de referencia del rig, el catálogo de expresiones y el mando manual. En las pestañas, Volumen marca el recuerdo inspeccionado, Procedimientos alinea los pasos repetidos y Taller distingue el borrador, la simulación y la aprobación. Los controles del Volumen cognitivo conservan una señal central legible a 23 px. Los iconos de las pantallas y del Dashboard mueven piezas de su propio diseño, como la ficha de Memoria, la cápsula del micrófono y las guías de calibración. El Volumen muestra un impulso entre los lóbulos, el Taller escribe el borrador línea a línea y Procedimientos recorre los pares de pasos. En Avatar, los mechones y la cinta del cuello acompañan el balanceo del retrato con ritmos distintos. Las animaciones respetan la preferencia de movimiento reducido.
La entrada y las pruebas activas usan Dioxus y TypeScript. El piloto de sesión
de voz usa el mismo `VoiceLoop` que la aplicación. Las vistas React y sus
pruebas históricas quedaron en el historial de Git.
[Mapa del proyecto](docs/architecture/MAPA_CARPETAS_RAIZ.md) · [Estado de Dioxus](docs/architecture/DIOXUS_MIGRATION_STATUS.md).

```sh
npm test
npm run build
```

Las pruebas se agrupan por función en `scripts/testing/`. El
[índice de pruebas](docs/architecture/MAPA_CARPETAS_RAIZ.md#pruebas-por-función)
indica dónde buscar los recorridos de escritorio, voz, inferencia, memoria y
comprobaciones del repositorio.

Las skills de Codex del proyecto están en `.agents/skills/`.

- [ceqia-dioxus](.agents/skills/ceqia-dioxus/SKILL.md) para pantallas, navegación y compilación WASM.
- [ceqia-memory-data](.agents/skills/ceqia-memory-data/SKILL.md) para memoria, Obsidian y respaldos.
- [ceqia-git-delivery](.agents/skills/ceqia-git-delivery/SKILL.md) para commits y publicaciones en GitHub.
- [ceqia-r9-voice](.agents/skills/ceqia-r9-voice/SKILL.md) para diagnóstico y pruebas de voz.

El [mapa del proyecto](docs/architecture/MAPA_CARPETAS_RAIZ.md#verificación-de-rutas)
indica dónde se verifican las asociaciones de memoria y los controles del motor
local en Dioxus. Las pruebas de integración escriben sus resultados en
`runtime/artifacts/`.

La bóveda de Obsidian abre en `data/obsidian/Inicio.md`. Reúne las notas de
consulta en `Guías/` y la proyección automática en `Memoria sincronizada/`.
El [mapa del proyecto](docs/architecture/MAPA_CARPETAS_RAIZ.md) muestra cómo se
conectan la interfaz, el núcleo nativo y los datos.

<details>
<summary>Pruebas de voz, compatibilidad y trabajo pendiente</summary>

La verificación posterior a la migración incluye el arranque en Tauri para
Windows con datos aislados, las 15 pantallas en Edge y la recuperación con
WebAssembly bloqueado. La aceptación con voz, Spotify y el proveedor de uso
cotidiano sigue en R9. [Próximo paso](Roadmap.md#próximo-paso-autorizado).
Si CEQIA transcribe mal una orden, «Corregir en el borrador» recupera el texto
desde el diagnóstico de voz para editarlo y revisarlo antes de enviarlo.
En una escucha activa, **Enviar esta toma** manda al chat la frase que
acabás de decir aunque no incluya el nombre. La siguiente toma automática
vuelve a requerir que te dirijas a CEQIA.
Para cerrar R9, la escucha automática debe completar la secuencia de voz
al primer intento, sin repeticiones ni clics, con resultado verificable.
[Criterio de aceptación](Roadmap.md#próximo-paso-autorizado).
Para la escucha automática, decí «CEQIA, pausa Spotify» o «CEQIA, reproduce
Spotify». El nombre se pronuncia «Ník-sia». En Windows, una prueba con Parakeet,
el recorte y sensibilidad Normal pausó Spotify al primer intento. La
repetibilidad sigue en R9. El diagnóstico conserva el texto descartado aunque
el micrófono siga captando silencio.
En Windows, «CEQIA, reproduce mi playlist de Spotify» usa la lista
seleccionada por el propietario en `data/media-playlists.json`.
«Tus me gusta» sigue disponible como colección de Spotify.
En órdenes completas de reproducir, pausar o reanudar Spotify, la escucha
también reconoce «Mix» y «Mixia» como variantes transcritas del nombre.
La forma observada «Mixier anuda Spotify» se interpreta como la orden explícita
de reanudar. La escucha también recupera «Nixia, reanud de Spotify» cuando
aparece como orden completa. La precisión del reconocimiento general sigue en
validación.
Antes de transcribir con Whisper o Parakeet, CEQIA recorta los extremos de muy
bajo nivel si detecta señal sostenida y puede retirar al menos un segundo.
Conserva margen alrededor de la voz y las pausas internas.
En Windows, CEQIA baja Spotify al 3,5 % de su volumen inicial durante la
escucha, incluso si empieza a sonar después. El volumen se recupera al
cerrar el micrófono o terminar CEQIA normalmente. Cuando el dispositivo
ofrece cancelación de todo el audio del sistema, CEQIA la solicita sin
cambiar el micrófono seleccionado ni los demás ajustes de captura.
La captura filtrada también solicita aislamiento de voz si la plataforma
lo ofrece. La señal directa permite comparar con ese aislamiento desactivado.
En **Configuración → Audio de entrada** podés elegir micrófono y sensibilidad,
probar la señal previa a RNNoise y guardar la opción de bajar el volumen de
Spotify. Los cambios se aplican al iniciar la próxima escucha. Conversación
conserva el control de la escucha y el diagnóstico de los turnos.
Al transcribir la toma filtrada, CEQIA conserva el audio que entrega RNNoise.
La probabilidad de voz se usa para detectar el turno y sus pausas. El perfil
Normal evita así una segunda atenuación de las sílabas débiles.
Si la captura llega en estéreo, CEQIA mezcla los canales a mono antes de
RNNoise. El formato de Windows puede seguir en 48 kHz y 16 bits.
La comparación de Whisper y Parakeet en este equipo está en
[las pruebas de voz de R9](Roadmap.md#próximo-paso-autorizado).
En una prueba aislada en Windows con seis tomas sintéticas y fondo
mezclado, Gemma 4 E2B con LiteRT-LM 0.20.0 reconoció una de tres órdenes
positivas de Spotify. Con `llama.cpp` b10809 y con Transformers 5.24.1
reconoció cero. Los tres motores conservaron la negación. Transformers
usó CPU y lectura de pesos desde D:. El micrófono real y la
repetibilidad con música siguen pendientes.
Con 12 tomas sintéticas, Parakeet en CPU bajó la mediana de 2,47 s por toma
a 0,16 s al mantener el reconocedor cargado. Las 12 transcripciones coincidieron
entre ambos modos. El proceso cargado alcanzó un pico de 783 MiB de memoria
física. [Comparación acústica y pasos de R9](Roadmap.md#próximo-paso-autorizado).
El piloto local permite seleccionar el micrófono y muestra cuál abrió Edge.
Incluye una comparación aislada de la variante «Nizia» y un diagnóstico de
«Continúa la música» con y sin el nombre para distinguir la orden de reanudación
de la validación del destinatario.
En una toma real en silencio con el JBL, Whisper Small conservó el nombre
y la orden en «Hola, CEQIA. Continúa la música». Con música por auriculares,
ambos reconocedores conservaron la orden y confundieron el nombre.
El [ensayo local de Nemotron y el detector de activación en español](Roadmap.md#ensayos-de-activación-y-transcripción-en-español)
compara candidatos para R9 con las mismas tomas. La validación con voz real
sigue abierta. Tras las omisiones de Zipformer, el piloto evalúa una frase
completa transcrita por Nemotron como señal de activación. La regla ya
detectó la frase en dos tomas reales, una en silencio y otra con Spotify
sonando. El piloto de turno combinado simuló pausa y reanudación al primer
intento con música de fondo y descartó un control hablado. En una serie real
con música, el piloto simuló correctamente las cinco órdenes y descartó el
control sin clics entre tomas. Un piloto separado verificó pausa y
reanudación reales en Windows. Con voz real, Windows confirmó cinco de cinco
transiciones sin clics entre tomas. En Windows, `CEQIA_NEMOTRON_BIN` y
`CEQIA_NEMOTRON_MODEL` permiten seleccionar Nemotron con las rutas absolutas
al ejecutable local `parakeet-cli.exe` y al archivo GGUF de Unified ASR.
En Conversación, «Asistente, escucha mi voz. Poné la música en pausa» y
«Asistente, escucha mi voz. Continúa la música» usan el control de Spotify
y la confirmación hablada de CEQIA. La prueba nativa confirmó pausa y
reanudación con micrófono real y una pausa al decir «CEQIA, pausa Spotify».
Con el nombre se lograron 2/4 en una serie posterior. Se pueden probar
«CEQIA, continúa la música» y «CEQIA, poné la música en pausa».
La sensibilidad y el uso de señal directa se conservan al recargar la app.
Para probar Parakeet al arrancar CEQIA, definí `CEQIA_PARAKEET_HOME` con la
ruta absoluta a una instalación local que tenga `venv/` y `model/`.
El entorno usa `sherpa-onnx` y `model/` contiene `encoder.int8.onnx`,
`decoder.int8.onnx`, `joiner.int8.onnx` y `tokens.txt` de la edición INT8.
CEQIA usa la selección habitual de Whisper o Gemma al arrancar sin esa variable.
Para la conversación local, CEQIA arranca con Gemma 4 E2B y su proyector
multimodal. Las descargas de Qwen 2.5 Coder y Qwen 3.5 se pueden conservar
para pruebas aparte. El modelo principal sigue siendo Gemma 4.
La [comparación local de modelos de conversación](Roadmap.md#comparación-local-de-modelos-de-conversación)
repite los mismos casos en español antes de decidir un reemplazo.
La voz de salida de Fish Audio requiere internet. Se comprobó que Piper
puede generar audio en español en una prueba local, fuera del flujo de
conversación de CEQIA. [Piper](https://github.com/OHF-Voice/piper1-gpl).
En Windows, CEQIA detecta `D:\CEQIA-model-evaluation`. `CEQIA_INFERENCE_HOME` permite
indicar una ubicación distinta para Whisper y Gemma.
Tras validar R9, el Roadmap plantea evaluar **Nod**, el agente personal de
n8n Labs, como posible ejecutor externo de tareas acotadas.
[Alcance de la evaluación](Roadmap.md#evaluar-nod-de-n8n-labs).
En el laboratorio local `experiments/` se prueban siete herramientas
independientes de archivos y terminal. Cambiar archivos o ejecutar una tarea
de terminal requiere aprobación para esa llamada. El prototipo permanece
fuera del arranque y de las herramientas de CEQIA.

Después de los cinco turnos de R9 y de comprobar el autoestudio con Obsidian,
Python asumirá otra parte del formateo manual por lotes de las notas. Node.js seguirá
a cargo de Vite, npm y el arranque de desarrollo. [Reparto de responsabilidades](docs/architecture/REPARTO_NODE_PYTHON.md#próximo-incremento).

</details>

**Versión del producto** 0.2.0 · **Documento maestro** 0.67 · **Rama de trabajo** `master`. [Especificación ilustrada](docs/Proyecto_Ceqia.html).
