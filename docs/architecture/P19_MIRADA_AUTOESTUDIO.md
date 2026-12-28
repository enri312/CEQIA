# P19 y P12 · Mirada coordinada y Autoestudio adaptativo

## Alcance del gesto

El VRM instalado declara cuello, cabeza y ambos ojos en el esqueleto humanoide. El examen de los pesos del modelo encontró 129 vértices del iris por ojo y 14 y 12 del reflejo respectivamente. Se usan los cuatro huesos normalizados. No se alteran el archivo VRM, las texturas, las formas de expresión ni los clips privados de Blender.

El [control de mirada](../../Frontend/src/core/embodiment/avatar-gaze.ts) recibe los ángulos limitados por la [atención del visor](../../Frontend/src/core/embodiment/avatar-attention.ts). Reparte la amplitud entre los ojos como pareja (32 %), la cabeza (47 %) y el cuello (21 %). Las velocidades de aproximación exponencial son 35, 10 y 5 por segundo. Los ojos reaccionan primero. La dirección se aplica sobre la animación y se deshace al terminar el cuadro para evitar acumular rotaciones. Si falta uno de los dos ojos, se omite la pareja y se redistribuye su parte hacia la cabeza. Si falta el cuello, la cabeza recibe su parte.

En el visor frontal los límites totales son aproximadamente 10,3 grados horizontales y 4,9 verticales. Son parámetros iniciales de diseño. No se estima la posición del usuario ni se activan la cámara o el micrófono. La orientación sigue el puntero dentro del lienzo. El movimiento reducido, una pose manual, las acciones corporales, la voz, el procesamiento, la selección manual de expresiones y una pestaña oculta inhiben la reacción. El avatar restablece el movimiento al quedar libre sin reproducir una señal que ya pasó.

## Qué representa el comportamiento

La [integración local](../../Frontend/src/core/embodiment/avatar-ceqia.ts) recibe dos eventos desde Tauri. Solo el visor suscrito reacciona. Al desmontarse libera los receptores.

| Evento | Reacción del avatar | Significado |
|---|---|---|
| Impulsos de reposo o recursos sin impulso final | Mantiene su comportamiento | Aún no se solicitó revisar el calendario |
| Tercer impulso de idle-snn-spikes | Breve inclinación de la mirada | El filtro permite comprobar si hay una lección pendiente |
| self-study-updated con consulting o checking y estudio habilitado | Mirada baja con un barrido corto | El trabajador informa consulta o verificación |
| Fin, pausa, error o aplazamiento | Cancela la señal y regresa al reposo | El gesto no certifica un acierto |

El gesto inicial dura hasta 1,4 segundos de animación y el de estudio hasta tres por señal. El puntero tiene prioridad. El resultado válido se obtiene del registro de Autoestudio. La SNN no escoge la respuesta, no modifica pesos de Gemma y no recibe autoridad para abrir documentos o iniciar acciones externas.

## Ciclo del escritorio

En Windows, al iniciar con `$env:CEQIA_IDLE_SNN = '1'`, el [coordinador](../../Backend/src-tauri/src/self_study.rs) respeta la pausa y espera la admisión también al abrir la aplicación. Así se evita que el ciclo de arranque se adelante al primer impulso. El arranque convencional sigue disponible quitando la variable antes de abrir el programa. La reanudación manual conserva su conducta anterior.

La SNN comienza a tomar muestras en el minuto nueve cada 30 segundos. El primer intento puede ocurrir a partir del minuto diez. Exige inactividad sostenida, al menos 6144 MiB disponibles, alimentación externa y ahorro desactivado. Se respeta la prioridad de la voz y del trabajo interactivo. El coordinador comprueba la habilitación, la disponibilidad de un ejercicio pendiente y la ausencia de otro ciclo. Solo entonces se solicita un ejercicio a Gemma local. Tras verificarlo se guarda un intento. Una respuesta incorrecta puede producir un resultado parcial. Un impulso sin trabajo elegible no inicia una lección. Mover el ratón tras la admisión no cancela por sí solo un trabajo en curso.

## Cómo repetir en Windows

Usar el entorno local del proyecto, el modelo Gemma instalado y el VRM disponible. Los ensayos de escritorio comparten el puerto de vista previa y deben ejecutarse uno por vez. El lanzador usa perfiles de WebView2 y datos sintéticos separados bajo runtime/artifacts/dioxus/native.

```powershell
npm run build
node scripts/testing/desktop/p13-native.mjs --study-cycle
node scripts/testing/desktop/p13-native.mjs --study-rehearsal
node scripts/testing/desktop/p13-native.mjs --autonomy
$env:CEQIA_SELF_STUDY_LIVE = '1'
cargo test --lib --locked --offline --manifest-path Backend/src-tauri/Cargo.toml -- live_single_review_after_simulated_idle --ignored --nocapture
$env:CEQIA_SELF_STUDY_LIVE = $null
```

- [Ciclo completo](../../scripts/testing/desktop/study-cycle-native.mjs). Arranca con un perfil habilitado y vacío y observa el planificador normal. El ensayo espera hasta 15 minutos. Verifica el impulso, las fases, el gesto, el intento guardado y la lectura por IPC. Si hay actividad continua, falta de energía o recursos, el filtro puede permanecer cerrado.
- [Visor](../../scripts/testing/desktop/autonomy-native.mjs). La prueba visual acelerada de impulsos se hace con Autoestudio desactivado. Se comprueban después los ángulos de la mirada en ambos sentidos, el retorno y la suspensión por control manual y movimiento reducido.
- [Prueba independiente de Rust](../../Backend/src-tauri/src/self_study/tests.rs). Simula solamente la entrada al filtro, ejecuta una lección real con el motor local, cierra su instancia y relee el estado de un directorio temporal. El resultado no depende de que el equipo esté desocupado durante diez minutos.

## Evidencia de la notebook

El visor de Tauri registró el giro horizontal hacia la derecha de cabeza, cuello y ojos en 0,0384, 0,0161 y 0,0293 radianes respectivamente. Al invertir la dirección se observaron −0,0416, −0,0135 y −0,0317. Son muestras durante la transición. Se comprobó el retorno al centro y la cancelación de los seis componentes angulares con movimiento reducido y con la pose manual. Las pruebas de Three.js verificaron la simetría de ambos ojos y la restauración de la pose durante 120 cuadros.

El ensayo independiente de Rust pasó por preparación, consulta y verificación. Gemma aprobó arithmetic-1 en un intento y se pudo releer la ficha temporal. La batería general del frontend pasó 1056 pruebas con dos omitidas, además de 16 de evaluación, 23 de Obsidian, 22 de respaldos y dos de privacidad.

El primer intento de escritorio perdió comunicación con WebView2 y la siguiente instancia encontró el puerto ocupado. Se separaron los lanzamientos, se amplió el tiempo de espera de las lecturas de la sesión larga y se limitó la suspensión de WebView2 solo en los perfiles de diagnóstico del ciclo.

El modo adicional `--study-rehearsal` solo se ejecuta en una compilación de depuración de Windows con perfil vacío, carpeta de WebView2 aislada, marcador del ensayo y ejecutable de prueba coincidente. En ese modo cada dos segundos representan treinta y se sustituye la inactividad por 480 segundos. Se conservan las medidas de memoria y alimentación de Windows, las prioridades de voz y primer plano, el coordinador, el motor local y la escritura de la lección. El proceso puede iniciar un único repaso. El modo normal no usa ese reloj.

## Resultado en la notebook

- En 15 minutos con el reloj normal y actividad reciente de teclado o ratón, el perfil aislado quedó vacío. Ese ensayo no permitió observar un inicio espontáneo. La repetición posterior se describe al final.
- En el ensayo acelerado de Tauri se observaron los impulsos de reposo, recursos y admisión, los gestos de revisión y estudio y las fases de preparación, consulta, verificación y finalización. El registro de arithmetic-1 coincidió con el almacenamiento del perfil aislado. Gemma local obtuvo un acierto en un intento. La captura y el registro permanecen fuera del repositorio.
- La suite de Rust pasó 557 pruebas y omitió 51. La compilación del frontend terminó con advertencia de tamaño de paquetes. Las pruebas se ejecutaron en el árbol de trabajo local.
- CEQIA 0.2 Alfa conserva 17 de 20 hitos completos (85 %). P19 sigue abierto para revisión visual y aprobación artística.

## P12 · Elección de un repaso por error previo

1. Con Autoestudio habilitado y `CEQIA_IDLE_SNN=1`, la SNN comprueba el reposo y los recursos. El coordinador sigue limitando cada admisión a un ejercicio. Sin esa variable se mantiene el calendario convencional y el arranque por lotes.
2. El [selector de Rust](../../Backend/src-tauri/src/self_study.rs) busca primero el fallo pendiente más antiguo entre todos los niveles. En un empate favorece el diagnóstico disponible. Si el último ejercicio evaluado falló y acumula al menos dos fallos, intercala una lección inédita cuando existe. Para elegir contenido nuevo usa el plan curricular, que favorece áreas aún sin explorar. El ciclo de arranque por lotes conserva su propio orden.
3. En los temas que tienen [variantes](../../Backend/src-tauri/src/self_study/variants.rs), CEQIA genera otro problema y recupera la pista del paso fallado cuando existe. Otros temas reutilizan la pregunta curricular. Solo una evaluación favorable activa la ficha. Los fallos técnicos y aplazamientos no cuentan como respuestas incorrectas.
4. El identificador temporal `retryLessonId` acompaña al turno de trabajo en curso. El Volumen muestra el título y el diagnóstico disponibles. Durante la consulta y la comprobación el avatar hace dos barridos cortos. Un acierto con pista sigue siendo asistido. El mecanismo usa el historial local y no modifica pesos de Gemma.
5. Para reproducir el ensayo en Windows, ejecutar `npm run build` y luego `node scripts/testing/desktop/p13-native.mjs --study-retry`. El perfil de depuración aislado parte de un acierto y un fallo sintético de producto en arithmetic-1. Se simula la ausencia, se conserva la comprobación de recursos y se pide a Gemma resolver el siguiente ejercicio. Los datos personales no forman parte del ensayo.

### Evidencia y límites

En dos ensayos con la misma ficha inicial Gemma falló el producto, tanto con un ejemplo numérico ajeno como con una pista algebraica. Rust comprobó por separado 2 × 4 = 8 y 4 + 8 = 12. El Volumen mostró el fallo y conservó el repaso pendiente. Al separar el enunciado en dos preguntas cortas, Gemma acertó ambos valores y el Volumen registró «Acierto con pista». La presentación guiada conserva la pregunta canónica para el cálculo independiente en Rust. Se comprobaron cuatro variantes en pruebas de código. La repetición final en Tauri confirmó el gesto de relectura, el motivo visible durante la consulta, el acierto asistido y la coincidencia entre el estado de la aplicación y la ficha en disco.

Cada lanzamiento usó un perfil nuevo con el mismo historial ficticio. El cambio de redacción se implementó en el programa. El ensayo prueba la recuperación del diagnóstico, la selección y la respuesta asistida en un caso. Falta medir la transferencia sin pistas a problemas inéditos y el inicio con ausencia natural. La batería del árbol local pasó 560 pruebas de Rust (51 omitidas), 1058 de frontend (2 omitidas), 15 evaluaciones (1 omitida), 23 de Obsidian y 22 de respaldo. Las dos pruebas de privacidad pasaron al repetirlas con un directorio HOME temporal en D para que Git reconociera al propietario del repositorio.

### Inactividad natural en Windows · 28 de diciembre de 2026

La repetición de `node scripts/testing/desktop/p13-native.mjs --study-cycle` con la versión 4020909, antes de recompilar el seguimiento, confirmó el inicio autónomo. Windows registró 549 segundos sin entrada durante una lectura intermedia. La aplicación usó el reloj real y un perfil aislado sin lecciones. A los 596 segundos desde el inicio del registro pasó a preparación, a los 601 consultó a Gemma y a los 604 había completado la verificación. Se registraron los tres impulsos, los gestos de revisión y estudio y una ficha activa de arithmetic-1 aprobada al primer intento. El ensayo cerró la instancia de prueba. Esta evidencia sustituye el pendiente de inicio natural del primer ensayo. La [retención](P12_RETENCION.md) tiene su propio calendario.
