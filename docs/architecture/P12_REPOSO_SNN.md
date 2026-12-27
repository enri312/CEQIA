# P12 · Repasos en reposo con una red de impulsos

## Decisión y límites

Con la aplicación de escritorio abierta, CEQIA ya intenta un repaso de Autoestudio cada diez minutos. El experimento permite posponer ese repaso sin una orden nueva. Se habilita únicamente en Windows iniciando el escritorio desde una sesión con `$env:CEQIA_IDLE_SNN = "1"`. Para volver al comportamiento anterior cerrar CEQIA, poner `$env:CEQIA_IDLE_SNN = $null` y reiniciar. La opción de pausar Autoestudio sigue teniendo prioridad. No se instala un servicio ni se inicia la aplicación con Windows.

La [red en Rust](../../Backend/src-tauri/src/self_study/idle_snn.rs) se aplica a los repasos programados y al arranque automático. Con el filtro activado, el arranque espera ahora el primer impulso admisible. Sin el filtro y al reanudar manualmente se conservan las rutas previas. Ver [mirada y ciclo autónomo](P19_MIRADA_AUTOESTUDIO.md). El impulso solo permite consultar al [coordinador de Autoestudio](../../Backend/src-tauri/src/self_study.rs). Si no hay lección pendiente, ya existe un ciclo o el estudio se pausó, no hay lanzamiento. La conversación y la voz mantienen prioridad. El planificador de recursos sigue siendo responsable de la admisión de inferencias.

## Qué percibe

Se usa el tiempo desde la última entrada de la sesión, la RAM disponible, la alimentación externa y el ahorro de batería. Windows informa de la actividad de la sesión mediante [GetLastInputInfo](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getlastinputinfo) y de la alimentación mediante [GetSystemPowerStatus](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getsystempowerstatus). Una sesión inactiva puede corresponder a alguien que ve un vídeo. Estas señales no permiten saber si una persona está presente.

El filtro no registra teclas, texto, capturas, cámara, audio ni nombres de aplicaciones. Tampoco registra las muestras en disco, abre documentos de NOD, concede permisos a Gemma ni entrena pesos. Los repasos aceptados utilizan el temario y el almacenamiento normales de Autoestudio. El filtro controla el inicio de cada repaso. Mover el ratón después de iniciarlo no cancela por sí mismo la inferencia.

## Modelo y comprobación

Tres neuronas de [integración y disparo con fuga](https://neuronaldynamics.epfl.ch/online/Ch1.S3.html) usan pesos fijos. Cada paso conserva el 80 % del potencial, suma la entrada, emite un impulso al alcanzar 1,7 y vuelve a cero. Las neuronas de reposo y memoria disponible alimentan la de repaso. Es una simulación en CPU sin aprendizaje sináptico. No se afirma que resulte más eficaz que un temporizador.

Se toman muestras cada 30 segundos desde el minuto nueve. Las condiciones mínimas elegidas para el ensayo son cinco minutos de inactividad, alimentación externa sin ahorro de batería y 6144 MiB disponibles. Cualquier señal inválida, falta de margen o uso interactivo inhibe la decisión y borra la acumulación. Con 8192 MiB disponibles puede haber una propuesta en la tercera muestra, con 6144 MiB en la cuarta. Se respeta un intervalo mínimo de diez minutos entre intentos.

Antes de habilitarlo por defecto, comparar con el temporizador y con un filtro simple en sesiones reales. Registrar solo totales de repasos útiles, falsos inicios, interrupciones, consumo y latencia al volver a conversar. Probar pausa y reanudación, vídeo en reproducción con el equipo quieto y desconexión del cargador.

## Evidencia en Windows

Pasaron cinco pruebas deterministas y una con telemetría real. En la primera hora simulada solo había alimentación externa en cada instante exacto del temporizador. No se admitió ningún intento. En la segunda hora simulada hubo condiciones estables y se admitieron seis intentos separados por al menos diez minutos. El backend de la notebook pasó `cargo check --lib --locked --offline`. En tres muestras consecutivas de la notebook con corriente externa hubo 240 a 242 segundos de inactividad y entre 3803 y 3850 MiB disponibles. El filtro denegó los tres intentos. Los dos mínimos de admisión estaban incumplidos.

Para repetir sin tocar fichas ni iniciar inferencia, compilar desde la raíz con `rustc --edition=2021 --test Backend/src-tauri/src/self_study/idle_snn.rs -o "$env:TEMP/snn-test.exe"` y ejecutar `& "$env:TEMP/snn-test.exe" --include-ignored --nocapture`. La prueba en vivo lee las señales de la sesión y no exige un resultado específico de admisión. Falta observar en Tauri el inicio efectivo de una lección pendiente con margen suficiente.

## Conexión al Volumen Cognitivo

Con el filtro habilitado, Rust emite `idle-snn-spikes` solo cuando alguna neurona dispara. El evento contiene tres booleanos en orden de reposo, recursos y repaso. El [Volumen](../../Frontend/src/core/cognitive/volume-transport.ts) escucha mientras la vista está conectada en escritorio. Cada impulso aparece en verde durante ocho segundos. El inspector explica su significado. No se suman fichas, vínculos, eventos de auditoría ni lecciones completadas. El impulso de repaso solo solicita consultar al coordinador.

Se comprobó el disparo con señales simuladas y su limpieza después de una pausa. La telemetría real de Windows registró actividad reciente y bloqueó el repaso. El frontend recibió un evento simulado, mostró solo el proceso solicitado, lo retiró al cumplirse ocho segundos y desconectó el receptor al cerrar. La [aceptación en Tauri](P12_P19_ATENCION.md) separa la respuesta a entradas simuladas de la observación de Windows. Con seis muestras de Windows a intervalos reales de 30 segundos se verificó el primer disparo de repaso en el inspector. El diagnóstico salta la espera inicial de 510 segundos y deja deshabilitado el trabajador de Autoestudio. La opción sigue apagada por defecto.
