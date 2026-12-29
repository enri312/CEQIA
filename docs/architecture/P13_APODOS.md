# P13 · Apodos y continuidad de la conversación

29 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % del plan para 1.0, 17 de 20 hitos. Ampliación del hito de memoria asociativa.

## Familia, acontecimientos y dictado

### Uso en el visor

1. En Avatar, abrí **Conversar por texto o voz**. Pulsá **Dictar**, permití el micrófono y hablá. La captura respeta el dispositivo y los ajustes de voz de Configuración. **Terminar dictado** transcribe en el equipo. La toma se descarta al llegar a 60 segundos sin terminar. Cancelar, cerrar el panel o salir del visor detiene la captura y descarta cualquier transcripción tardía.
2. Corregí el borrador. Si ya había texto, el dictado se añade al final. El dictado no envía mensajes ni ejecuta órdenes. **Revisar** permite comprobar el contexto. **Autorizar y enviar** procesa la consulta. Las órdenes de movimiento locales conservan su comportamiento al pulsar **Revisar**.
3. Para escuchar la respuesta, pulsá **Revisar voz de Fish Audio** y verificá el texto. Los nombres y fechas de la frase pueden salir del equipo. Cancelá si no querés compartirlos. En el visor, cada síntesis externa requiere pulsar **Autorizar envío a Fish Audio** y puede consumir saldo. El audio del micrófono se procesa localmente. En las respuestas de identidad y acontecimientos las citas quedan en pantalla y se omiten de la locución.

### Ejemplo con fichas ficticias

| Ficha confirmada | Aporte |
|---|---|
| Mi hermana se llama Ana López | Identifica a la hermana. |
| Pablo Ruiz es el esposo de Ana López | Documenta el segundo vínculo. |
| Pablo Ruiz se graduó el 8 de mayo de 2023 | Documenta un acontecimiento de Pablo. |

Preguntá «¿Cómo se llama el esposo de mi hermana?». CEQIA debe citar las dos primeras fichas y explicar que Pablo sería tu cuñado. Con el historial habilitado, seguí con «¿Cuándo se graduó él?». La tercera cita corresponde a la graduación. Las marcas se numeran de nuevo en cada respuesta. El Volumen Cognitivo distingue un acontecimiento respaldado de otro pendiente.

El ejemplo usa el texto original de episodios confirmados. En una enseñanza confirmada se puede usar el nombre completo como título y «es el esposo de Ana López» o «se graduó el 8 de mayo de 2023» como resumen. Las deducciones no generan fichas ni entrenan el modelo.

### Límites y discrepancias

- Se reconocen esposo, marido, esposa, hijo e hija de un hermano o hermana, con nombres completos. «Mi cuñado» solo recorre el vínculo por hermanos. Si hay varios hermanos posibles se pide precisar. Una negación directa como «Pablo Ruiz ya no es el esposo de Ana López» detiene la deducción y muestra las fuentes. No se reconstruyen todos los cambios familiares en el tiempo.
- Se admiten «nació», «se graduó», «se casó» y «cumple años», con fechas de calendario como «el 8 de mayo de 2023». El cumpleaños también admite día y mes. Con dos fechas distintas para el mismo tipo de acontecimiento, CEQIA pregunta si son eventos diferentes o si hay que corregir una ficha. «¿Qué pasó con Ana López?» consulta los acontecimientos admitidos.
- Sigue vigente el límite de cuatro fichas por respuesta. Un nombre completo idéntico en dos personas sigue siendo ambiguo. La cobertura depende de las fórmulas admitidas y de la vigencia de las fichas locales.

### Prueba reproducible

Ejecutá desde la raíz en Windows con FFmpeg y el reconocimiento local instalados. La variable opcional apunta a un WAV sintético breve con la frase «¿Cómo se llama el esposo de mi hermana?». Sin ella la prueba escribe la pregunta. El ensayo no usa el micrófono ambiental ni gasta saldo de Fish Audio.

~~~powershell
npm run build
$env:CEQIA_TEST_DICTATION_WAV = "D:\CEQIA-Lab\Familia29\pregunta.wav"
node scripts/testing/desktop/p13-native.mjs --family
Remove-Item Env:CEQIA_TEST_DICTATION_WAV
~~~

Se probaron cinco turnos en dos procesos de Tauri con 5.000 fichas sintéticas, incluidas 4.988 de distracción. Se verificaron el sobrino, el esposo de la hermana, la graduación desde el chat tras preguntar en el visor, dos fechas de cumpleaños incompatibles y los recuerdos desactivados. Se comprobó la huella del archivo al terminar. La pista virtual pasó por MediaRecorder, FFmpeg y Whisper small en CPU. Se verificaron la cancelación, el cierre del panel, la liberación de pistas y la ausencia de envío automático. No se grabó el entorno ni se comprobó la acústica del micrófono físico.

En una ejecución aparte, con el mismo WAV y otras 5.000 fichas sintéticas, la aplicación reconoció la pregunta del esposo de la hermana y mostró la respuesta con dos citas. Se verificó la frase exacta sin las marcas antes de autorizar una única síntesis externa con nombres ficticios. La auditoría registró su finalización y el reproductor del visor llegó al final de los 8,49 segundos. Se conservó la huella de las fichas. No se evaluaron el sonido percibido ni la sincronización labial.

Pasaron 585 pruebas de Rust con 53 omitidas, 1.079 de interfaz con dos omitidas y 30 de Obsidian. El frontend compiló con una advertencia de tamaño de paquetes. El hito P13 ya estaba contabilizado.

## Relaciones personales y voz

29 de diciembre de 2026 · Ampliación de P13. El cómputo sigue en 17 de 20 hitos.

1. En el perfil local, usá una enseñanza confirmada con título «Ana López» y resumen «Relación: mi hermana». También se admite la entrada original de un episodio confirmado, por ejemplo «Mi hermana se llama Ana López», «Mi hermana es Ana López» o «Ana López es mi hermana». Las preguntas, negaciones y respuestas anteriores del modelo no establecen parentesco.
2. Probá «¿Cómo se llama mi amigo?». Si aparecen Mateo Cano y Pedro Vega, CEQIA muestra las dos fichas y pide elegir. Contestá «Me refiero a Pedro Vega» y seguí con «¿Y él?». La elección aclara la conversación actual. Para conservar un dato nuevo tiene que existir una ficha confirmada.
3. Probá «Cambiando de tema, ¿quién es mi hermana?» y después «¿Y ella?» en el visor. «Otro tema, ¿y ella?» pide precisar a quién te referís. Un mensaje intermedio ajeno a las fórmulas reconocidas también corta la búsqueda. El sistema prefiere perder continuidad antes que atribuirle un dato a otra persona.
4. En el Volumen Cognitivo, «Relación ambigua» y «Relación personal» señalan fichas consultadas y citadas. Se comprueba la vigencia al responder. El vínculo no se refuerza por el mero hecho de consultarlo.
5. En el visor, elegí «Revisar voz de Fish Audio». Las citas numéricas quedan visibles en el texto. La vista previa muestra el tono y la frase que se enviará. Cancelá si incluye nombres que no quieras compartir. La conversación continua por voz usa la autorización de sesión y puede enviar la respuesta completa con nombres a Fish Audio. Desactivá los recuerdos antes de iniciarla si querés evitarlos. En esa modalidad, aun sin historial previo, la aplicación conserva los turnos de la propia sesión para mantener el diálogo.

### Alcance

El controlador comparte identificadores y filtros entre texto y transcripciones. Rust reconoce «mi» seguido de amigo, amiga, hermano, hermana, madre, padre, hijo, hija, primo, prima o pareja. Consulta fichas locales, reúne vínculos y apodos por nombre completo cuando hay un solo candidato y comprueba cada cita. Si una búsqueda por apodo coincide con dos personas, evita ampliar a otras fichas de ambas. Las relaciones múltiples piden aclaración. Los límites de cuatro fichas y diez mensajes también se aplican aquí. Una corrección implícita en prosa libre no invalida automáticamente una ficha anterior. Hay que actualizar o archivar los datos obsoletos.

El visor comparte el reconocimiento local de Conversación mediante dictado por turnos. La [escucha continua](P13_CRONOLOGIA_Y_VOZ.md) se puede activar en Conversación y en el visor. El VRM y los pesos de los modelos se conservan.

### Verificación del 29 de diciembre

Tauri y WebView2 completaron 13 turnos en dos arranques con 5.000 fichas sintéticas, de las cuales 4.994 eran distractores. Se verificaron apodos, dos amigos con elección explícita, cambio a la hermana, «¿Y ella?» desde el visor, corte de tema, historial desactivado, recuerdos desactivados, estados del Volumen Cognitivo y vista previa de voz. La huella del archivo de recuerdos no cambió entre el inicio y el final. La primera comprobación de la vista previa falló porque omitía la indicación de tono de Fish. Se ajustó la expectativa y se repitió el recorrido completo.

Pasaron 583 pruebas de Rust con 53 omitidas, 1.079 de interfaz con dos omitidas y 30 de Obsidian. La compilación del frontend pasó con una advertencia de tamaño de paquetes.

### Prueba anterior de voz en Windows

El controlador se probó con una transcripción simulada y recuerdos activados y desactivados. En otra ejecución aislada de Tauri se inició una sesión real de voz, se envió una consulta ya transcrita y se comprobó la respuesta persistida con cita. En el visor se autorizó una sola síntesis de Fish Audio con nombre ficticio. La auditoría registró la finalización, el reproductor avanzó y alcanzó el final a los 4,21 segundos. Las 5.000 fichas sintéticas conservaron su huella. No se evaluaron la captura física, la precisión de la transcripción, la sincronización labial ni la calidad percibida del sonido.

El comando de prueba de abajo valida la vista previa y la cancela sin credenciales. La prueba real fue independiente. Para repetirla, usar una ficha ficticia, revisar la frase y autorizar explícitamente la síntesis en el visor. Puede consumir saldo.

## Cómo usarlo

1. Usá el perfil local de llama.cpp con recuerdos habilitados. El chat y el visor de texto del avatar usan la misma ruta. En un perfil sin proveedor guardado se elige llama.cpp para evitar iniciar con Ollama deshabilitado. Una selección guardada sigue teniendo prioridad.
2. Una enseñanza confirmada puede llevar «María López» como título y «Apodo: Majo» como resumen. También se admiten episodios confirmados cuya entrada original sea una declaración explícita, por ejemplo «A Luis Fernández le dicen Lucho», «Luis Campos, alias Lucho» o «El apodo de María López es Majo». El resumen histórico del asistente no sirve de fuente.
3. Preguntá «¿Quién es Lucho?». Revisá las fichas antes de autorizar. Si hay varias personas, CEQIA cita las opciones por número dentro de esa respuesta y pide aclaración. Respondé «Me refiero a Luis Campos». Para buscar a la inversa, probá «¿Qué apodo tiene Luis Campos?».
4. Si el historial está activo, podés retomar con «¿De quién hablábamos?» o «¿Y él?» incluso después de reiniciar. El referente procede de los mensajes recientes del propietario. Cambiar de tema interrumpe la cadena. Una aclaración contextual no cambia las fichas ni asigna el apodo para siempre.
5. En **Volumen Cognitivo**, los trazos rosa identifican las fichas recuperadas con recibo completo para la respuesta. El texto distingue una duda, una referencia resuelta o la falta de evidencia. Las líneas ámbar discontinuas siguen siendo propuestas. Las rutas de apodos no representan actividad neuronal en vivo ni crean asociaciones aprobadas.

## Límites y autorización

El controlador pide los identificadores a Rust al preparar la revisión. Solo envía los recuerdos elegibles que están disponibles en la pantalla y que fueron autorizados. Rust comprueba la lista completa de candidatos vigentes y sus textos al responder. Si hay discrepancias, recortes, más de cuatro coincidencias o ninguna ficha revisable, solicita más información. Una ficha archivada, suprimida o pendiente de eliminación no aporta evidencia. Las opciones ambiguas no reciben refuerzo automático. No se crea una nueva base de datos de personas.

La continuidad se limita a las intervenciones del propietario dentro de los últimos diez mensajes incluidos. El historial recibido debe coincidir con la cantidad declarada. Solo se reconocen fórmulas concretas, nombres completos con mayúsculas y apodos de una palabra. Las preguntas de identidad admitidas se procesan localmente en Rust. Si faltan fichas pueden terminar en una aclaración incluso cuando se esperaba una consulta general. Dos personas con exactamente el mismo nombre y apodo no se distinguen sin otro identificador. El ensayo original del 28 de diciembre se limitó al texto. La ampliación de voz se detalla arriba.

## Ensayo original en la notebook

Se usaron 4.997 distractores, dos episodios y una enseñanza sintética en Windows con Tauri y WebView2. Se comprobó la respuesta visible, su persistencia y la integridad del archivo de 5.000 recuerdos. El ensayo no modificó las fichas personales. La primera ejecución encontró un perfil vacío con Ollama inactivo. Se corrigió la selección inicial y se repitió el recorrido con llama.cpp.

| Turno | Superficie y entrada | Resultado comprobado |
|---|---|---|
| 1 | Chat · ¿Quién es Majo? | María López y una ficha |
| 2 | Visor tras reiniciar · ¿De quién hablábamos? | María López y la misma enseñanza |
| 3 | Chat · ¿Quién es Lucho? | Dos candidatos citados y petición de aclaración |
| 4 | Visor · Me refiero a Luis Campos | Luis Campos y una ficha |
| 5 | Chat · ¿Y él? | Luis Campos y una ficha |
| 6 | Chat sin historial · ¿De quién hablábamos? | Solicitud de nombre o apodo |
| 7 | Chat sin recuerdos · ¿Quién es Majo? | Sin identificación ni cita |

En el Volumen se comprobó el estado de ambigüedad y el de resolución. El ensayo mide el verificador determinista, sin evaluar la capacidad general de Gemma. También se probaron cambios de tema, una ficha archivada, la revisión parcial de un apodo compartido y la exclusión de respuestas anteriores del modelo. Pasaron 579 pruebas de biblioteca Rust con 53 omitidas, 1.077 de Vitest con dos omitidas y 30 de Obsidian. Se usó el árbol de trabajo local, que también tenía cambios previos de NOD excluidos de esta publicación.

## Reproducción

Desde la raíz en Windows, con los recursos locales instalados, ejecutá los siguientes comandos. El ensayo imprime su carpeta de datos y capturas.

```powershell
npm run build
node scripts/testing/desktop/p13-native.mjs --aliases
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib
node node_modules/vitest/vitest.mjs run --config Frontend/vite.config.ts --root . --maxWorkers=3
npm run test:obsidian
```
