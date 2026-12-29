# Memoria autobiográfica y voz continua del avatar

29 de diciembre de 2026 · CEQIA 0.2 Alfa · P13 ampliado · R9 abierta

## Cómo conversar

1. En el visor, abrí **Conversar por texto o voz**. El mensaje escrito y el dictado revisable siguen disponibles.
2. Elegí **Conversación continua** y leé el aviso. Al pulsar **Activar y autorizar Fish Audio**, la sesión abre el micrófono, conserva los intercambios de conversación y puede gastar saldo en cada respuesta. La transcripción se procesa en la notebook. Fish recibe el texto de salida, que puede incluir nombres y fechas. Para revisar cada frase antes del envío, usá el dictado por turnos.
3. Decí «CEQIA, ¿qué hicimos juntos en mayo de 2025?». Para las consultas de recuerdos también se admite «Asistente, escucha mi voz» seguido de la pregunta. El reconocimiento se aplica al texto transcrito. No identifica al hablante.
4. Durante la reproducción, probá «Espera, ¿qué pasó después?». La detección de habla corta el sonido. Solo tras una respuesta de cronología con evidencia se acepta esa continuación breve sin repetir el nombre. Las órdenes externas superpuestas con la reproducción quedan fuera de esta vía. Cuando CEQIA muestra una frase sin atender, **Detener y corregir lo oído** permite pasarla al borrador.
5. Para terminar, decí «Apaga el micrófono», pulsá **Apagar micrófono**, cerrá el panel o salí del visor. «Detén la conversación» mantiene el micrófono a la escucha. La sesión vence a las dos horas. Detener una respuesta ya solicitada no revierte el gasto del proveedor.

## Qué recuerda

Rust consulta las fichas confirmadas y vigentes. En episodios usa la declaración original del propietario. En enseñanzas admite el título «Recuerdo personal» o «Recuerdo compartido» y el hecho fechado como resumen. Una respuesta antigua de CEQIA no sirve como prueba. La aplicación no convierte conversaciones enteras en una autobiografía ni crea fichas por escuchar el ambiente.

| Consulta | Evidencia esperada |
|---|---|
| ¿Qué hice en mayo de 2025? | «El 15 de mayo de 2025 me mudé a Córdoba» |
| ¿Qué hicimos juntos en mayo de 2025? | «El 2 de mayo de 2025 empezamos el proyecto del avatar» y «El 18 de mayo de 2025 terminamos el primer diseño» |
| ¿Y después? | «El 3 de junio de 2025 probamos el visor» |
| ¿Y antes? | El episodio del 18 de mayo, inmediatamente anterior al de junio |

El plural se atribuye al relato del usuario. Por sí solo no demuestra que CEQIA haya participado. La ruta cubre expresiones concretas en primera persona y fechas en español. El motor distingue día, mes y año, valida el calendario y ordena por fecha declarada. Excluye fechas futuras. «Hoy» y «ayer» usan el calendario local y requieren una nueva fecha explícita para retomar otro día. Se reconocen verbos como empezar, visitar, terminar, probar, viajar, estudiar y aprender. El alcance exacto está en [el lector de episodios](../../Backend/src-tauri/src/memory/aliases/autobiography.rs).

El historial autorizado permite reconstruir «antes» y «después» entre superficies y reinicios. Una intervención ajena al tema corta la secuencia. Se conservan los límites de diez mensajes recientes y cuatro fichas por respuesta. Para un período más amplio, conviene preguntar por mes o por día. Se vuelven a cotejar el contenido y el orden de las citas antes de responder. El Volumen Cognitivo informa de los acontecimientos consultados.

## Verificación de escritorio

Se completaron seis turnos con dos procesos de Tauri y 5.000 fichas ficticias en un perfil aislado. Se revisaron la separación entre singular y plural, el orden de dos hechos, la continuidad de chat a visor tras reiniciar, la vuelta al episodio anterior y los casos de historial desactivado y memoria desactivada. El archivo de fichas conservó su huella.

Para reproducir la parte escrita desde la raíz del repositorio en Windows se usan los recursos locales de CEQIA.

~~~powershell
npm run build
node scripts/testing/desktop/p13-native.mjs --temporal
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib
node node_modules/vitest/vitest.mjs run --config Frontend/vite.config.ts --root . --maxWorkers=3
npm run test:obsidian
npm run avance
~~~

En la notebook pasaron 587 pruebas de Rust, 1.084 del frontend, 30 de Obsidian y dos de privacidad del índice. Se omitieron 53 de Rust y dos de interfaz. El frontend compiló con una advertencia sobre el tamaño de los paquetes. La prueba de privacidad se ejecutó con una configuración temporal de Git para el propietario del repositorio de Windows, sin cambiar la configuración global.

## Ensayo de voz y límites de R9

La prueba separada utilizó un micrófono virtual con frases sintéticas en español, WebView2, MediaRecorder, Whisper small en CPU y el avatar VRM. Se comprobó el circuito con una salida local de ensayo antes de autorizar los envíos reales. El comando anterior no activa Fish ni reproduce la medición acústica.

Whisper aislado interpretó «¿Y después?» como «Inés Wez». En la ventana, con el filtro de entrada, «Espera, ¿qué pasó después?» se transcribió como «Espera. ¿Qué pasones, pues?» y «¿Qué hicimos después?» como «Que hicimos Nesquise». El avatar interrumpió la reproducción y descartó esas frases sin ejecutar acciones. Se mantuvieron las reglas de reconocimiento estrictas.

En el perfil de laboratorio se habilitó **Probar señal directa para transcribir**. El detector de habla siguió usando el filtro y Whisper recibió la señal anterior al filtrado. Con el mismo audio de «Espera, ¿qué pasó después?» el reconocimiento fue correcto. No se cambiaron las preferencias del perfil personal. Una grabación sintética no establece la mejor configuración para un micrófono físico.

El movimiento labial utiliza la energía del audio que se reproduce, combina las expresiones del VRM y decae al terminar o interrumpir. No se han alineado fonemas individuales. El ensayo mide el valor interno de apertura, no la percepción humana de sincronía.

### Dos respuestas con Fish Audio real

En un perfil aislado con 5.000 fichas sintéticas se autorizó una sesión con un límite de dos frases ficticias. En la copia de ensayo se restringió la salida a las dos respuestas esperadas. El perfil habitual no se modificó. La auditoría registró dos síntesis completadas. Se conservaron las dos respuestas con citas en el historial de laboratorio, sin cambiar las fichas. No se publicó audio ni información del perfil de voz.

| Frase de entrada | Transcripción local | Síntesis externa | Apertura máxima observada |
|---|---:|---:|---:|
| Asistente, escucha mi voz. ¿Qué hicimos juntos en mayo de 2025? | 7,734 s | 50,382 s | 0,590 |
| Espera, ¿qué pasó después? | 7,628 s | 43,905 s | 0,755 |
| Apaga el micrófono | 6,865 s | Sin síntesis | 0 al terminar |

El primer turno citó las dos fichas de mayo. El avatar interrumpió su reproducción al detectar habla, procesó la segunda pregunta, citó el episodio de junio y volvió a escuchar. Al finalizar, todas las pistas del micrófono virtual estaban cerradas. La apertura se muestreó desde el visor, en una escala interna que no mide la precisión fonética. La espera desde el inicio de la transcripción hasta el estado de reproducción fue de unos 61 y 53 segundos. La mayor parte correspondió a Fish Audio en esta sesión. No son tiempos garantizados ni una estimación de todas las condiciones de red.

### Pendiente para aceptar R9

El siguiente ensayo debe usar voz humana, micrófono físico, auriculares y parlantes, primero en silencio y después con ruido. Comparar las mismas frases con y sin filtro, contar órdenes correctas al primer intento y registrar falsos positivos y latencia. Mantener la prueba escrita separada, los cinco turnos y las comprobaciones de ejecución efectiva del [plan de R9](../plans/R9-presence-voice-body.md). La señal directa funcionó mejor en esta muestra, pero todavía no justifica cambiar el ajuste predeterminado.
