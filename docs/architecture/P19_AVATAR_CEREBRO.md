# P19 · El avatar como salida del cerebro de CEQIA

## Diseño en CEQIA 0.2 Alfa

El avatar VRM local recibe dos clases de señales del núcleo. Una describe la presentación de un intercambio de Conversación ya guardado. La otra expresa una orden explícita del usuario para una acción corporal o del visor. El frontend conserva el estado de animación y utiliza los clips del personaje instalado.

1. **Respuesta verificada.** El visor comparte la conversación, los permisos, las fichas y el historial con el chat. Rust obtiene el intercambio por su identificador local y devuelve el identificador de respuesta, la expresión y la procedencia de esa expresión. El frontend valida que corresponda al turno vigente. Si falta el intercambio o falla la revisión se usa neutral.
2. **Expresión.** Se admiten neutral, alegría, tristeza, ira, miedo, ansiedad, aburrimiento, vergüenza, desagrado, envidia, nostalgia y duda. Las señales comunicativas al inicio de la respuesta tienen prioridad. Cuando la respuesta no tiene señal, se puede usar una declaración emocional explícita de primera persona al comienzo del mensaje del usuario, reutilizando el detector de afectos de memoria. El plan dura seis segundos y se mantiene durante la voz. La selección manual prevalece mientras está activa. La emoción es una señal expresiva efímera y no una afirmación sobre una experiencia subjetiva, ni un diagnóstico del usuario.
3. **Cuerpo y visor.** Rust reconoce órdenes completas y acotadas de sentarse en el piso, sentarse en la silla, levantarse, activar o recoger el visor. El controlador del visor aplica la transición de postura existente si es elegible. Se rechazan las órdenes negadas, citas, consultas descriptivas y combinaciones arbitrarias. La respuesta generada por Gemma no puede ejecutar una acción física. El control PS5 sigue siendo manual.
4. **Voz y ojos.** Fish Audio se autoriza sobre el intercambio guardado. La apertura de labios se obtiene de la amplitud de audio y usa los canales aa y oh. Cada expresión selecciona su celda de iris del atlas original y los morphs del modelo. Los movimientos de cabello, ropa y visor usan los datos de animación existentes. Las preferencias de movimiento reducido siguen teniendo efecto.
5. **Piel.** Se retiró la multiplicación de color adicional (.96, .75, .68) aplicada al rostro, cuerpo y manos. El visor vuelve a usar el color y texturas exportados. La aprobación artística del tono restaurado corresponde al autor.
6. **Preservación.** El VRM instalado tiene 52.923.964 bytes, 55 huesos humanoides, 26 expresiones declaradas y 12/12 clips corporales disponibles. SHA-256 antes y después: da3daf7f067b260451f204533c138e37537adeb88f68c02f7432adf6c331b97b. El archivo BLEND de origen tampoco se abrió para escritura. El modelo y las capturas privadas quedan en el entorno local, excluidos de Git.

## Contratos

- El backend usa [avatar.rs](../../Backend/src-tauri/src/avatar.rs), comandos avatar_plan_presentation y avatar_plan_action. El primero consulta el historial local mediante verified_conversation_exchange_at. El segundo acepta exclusivamente texto de una orden del usuario y devuelve una acción enumerada.
- El frontend usa [avatar-brain.ts](../../Frontend/src/core/embodiment/avatar-brain.ts), [avatar-chat.ts](../../Frontend/src/core/embodiment/avatar-chat.ts), [avatar-ceqia.ts](../../Frontend/src/core/embodiment/avatar-ceqia.ts), [avatar-scene.ts](../../Frontend/src/core/embodiment/avatar-scene.ts), [avatar-voice.ts](../../Frontend/src/core/embodiment/avatar-voice.ts).
- El resultado utiliza neutral, uncertainty, responseCue o userCue para declarar la procedencia. Las señales ambiguas o las citas que incluyen palabras emocionales fuera de los patrones reconocidos se mantienen en neutral. Este mecanismo no requiere cargar otro modelo.

## Verificación

Pruebas del 21 de diciembre de 2026, Acer Nitro con RTX 3050 Laptop de 4 GiB y 24 GB de RAM instalada.

- Tres pruebas de Rust sobre los doce estados, las órdenes y la expresión empática explícita, incluidas negaciones, citas y ambigüedades.
- Suite completa del backend en el árbol de trabajo local con 527 pruebas aprobadas, 47 omitidas y cero fallos. El árbol de trabajo también contiene cambios en curso de NOD que se mantienen fuera de esta publicación.
- 61 pruebas de los módulos de embodiment del frontend, compilación TypeScript/Vite y comprobación Dioxus de las fuentes publicadas. Se compiló también una copia limpia del índice de Git para comprobar el conjunto específico de la publicación. Las dos pruebas de privacidad del repositorio pasaron.
- Primera ejecución nativa con Tauri/WebView2. Se comprobaron 12/12 expresiones seleccionadas, seis órdenes de postura y visor, una respuesta de Gemma con la cita correcta (JADE-43), Fish Audio con 6,53 s de reproducción y movimiento de labios detectado. La fase de conversación duró 60,31 s; mediana/p95 de intervalos de frame 6,9/7,1 ms; cero pérdidas de contexto WebGL. La ficha de prueba mantuvo su hash. El renderizador fue Intel UHD mediante ANGLE.

- En la segunda ejecución nativa se comprobaron 12/12 expresiones con peso facial superior a 0,95 y las doce posiciones correspondientes del atlas de iris, seis órdenes ejecutadas y dos órdenes negativas rechazadas por Rust. Con «Estoy feliz. ¿Cuál es el código del pedido del proyecto Mirlo?» la respuesta citó correctamente la ficha y el plan userCue activó alegría al margen de que el texto de Gemma fuera neutro. Latencia del turno 4,985 s, generación Fish 4,436 s, reproducción 7,184 s y sincronización labial observada.
- En 60,29 s de conversación de la segunda ejecución se registraron 8596 frames, intervalos p50/p95 6,9/7,1 ms y cero pérdidas de contexto. El monitoreo de toda la ejecución tomó 46 muestras y registró una VRAM máxima 1510/4096 MiB y RAM disponible mínima 6933 MiB. Esta prueba cubre un turno, y la duración extendida de tres modelos se documenta por separado en P18. El banco sintético y el VRM conservaron su hash.

Para repetir el ensayo, compilar el backend de escritorio y el frontend, configurar Fish Audio y ejecutar el siguiente comando desde la raíz del proyecto.

```powershell
node scripts/testing/desktop/p18-native.mjs --p19 --seconds 60 --out runtime/artifacts/p19-native
```

Se usa un banco sintético y un perfil aislado de WebView. La voz sólo recibe respuestas generadas a partir del banco sintético. La carpeta de evidencias debe mantenerse local.

## Espacio visual del avatar

La escena usa todo el ancho del panel y tiene una altura adaptable de 440 a 720 px en escritorio. El inspector VRM pasa debajo de la conversación y de los controles de postura. El fondo de sala de observación se distribuye como una imagen WebP local de 1536 × 1024 px y 43.004 bytes. Una composición CSS permite mantener la transparencia del canvas y conserva la iluminación y los materiales del modelo. La ayuda de cámara y la telemetría del mando se sitúan debajo del lienzo, dejando libres los pies y toda la escena. Esta imagen no introduce geometría ni luces 3D adicionales.

La resolución del renderizador CEQIA se limita a un megapíxel al redimensionar el visor. Se conserva la cámara interactiva, la selección de expresiones, las animaciones originales y los controles existentes. El ensayo P19 verifica que el fondo esté disponible, el inspector esté debajo, la escena utilice el ancho del panel y el framebuffer respete su presupuesto.

La prueba del 21 de diciembre de 2026 registró 858 × 560 píxeles CSS y de framebuffer en WebView2 (aproximadamente 1073 × 700 píxeles visibles con el escalado de Windows). El ancho del panel fue de 860 píxeles CSS. El fondo local cargó correctamente, el inspector quedó debajo, y pasaron las doce expresiones con sus iris, las seis órdenes, la alegría automática por userCue, la cita de memoria y Fish Audio con movimiento labial. Durante 60,337 s de conversación se midieron 8470 frames, intervalos p50/p95 de 6,9/7,1 ms y cero pérdidas de contexto. En 47 muestras de toda la sesión el máximo de VRAM fue de 1610/4096 MiB y el mínimo de RAM disponible de 6215 MiB. Las 61 pruebas de embodiment pasaron; el VRM conservó su SHA-256 original.

## Acciones originales de Blender y movimiento secundario

Se inspeccionó en modo de lectura `CEQIA - Ligero animable.blend` con Blender 5.3.1. Contiene 109 acciones, incluidos capítulos, material de demostración y pistas auxiliares. El paquete de publicación del autor incluye 55 clips a 30 fps. El VRM del paquete coincide byte a byte con el VRM instalado (SHA-256 ya registrado en este documento). Se importaron los 55 clips como datos privados, separados de las animaciones anteriores, con el conversor reproducible [import-ceqia-actions.py](../../scripts/avatar/import-ceqia-actions.py).

El comando local `avatar_zephir_clips` ofrece el catálogo únicamente cuando el modelo instalado coincide por SHA-256. `avatar_authored_clip` carga por identificador numérico una pista acotada, sin aceptar rutas externas. La interfaz valida el número de cuadros, nombres de huesos, cuaterniones y pesos de deformación. La reproducción conserva el VRM y restaura las poses de los huesos después de renderizar cada cuadro.

### Acciones conectadas al núcleo

| Orden explícita en el visor | Pista original |
|---|---|
| Ponete el visor / Activar visor | 19 · Ponerse el visor (4 s) |
| Elevar el visor / Recoger visor | 20 · Elevar el visor (4 s) |
| Proyectar el visor | 24 · Proyectar el visor (6,83 s) |
| Respirá suavemente | 1 · Respiración suave (10 s) |
| Pensá un momento | 21 · Pensar (4,23 s) |
| Caminá | 27 → 2 → 28 · Entrar, caminar y detener la marcha |
| Caminar hacia atrás | 4 |
| Corré | 5 |
| Da un paso a la izquierda / derecha | 6 / 7 |
| Girá a la izquierda / derecha | 8 / 9 |
| Saltá | 10 |

Las órdenes se reconocen en Rust con gramática completa y acotada. Se rechazan citas y negaciones. Se serializa la ejecución de las acciones para evitar superponer dos poses, se mantienen los controles PS5 y las transiciones ya verificadas de piso y silla. Los clips de caminar y correr se usan como ciclos corporales en el espacio del visor. El giro conserva la orientación final. La señal real de procesamiento de Conversación activa la acción original Pensar, y los huesos de la coleta reciben su animación de reposo incluso fuera de un turno. Fish Audio conserva la sincronización de labios durante el movimiento.

El fallo del visor se debía a que se utilizaban 71 muestras de posición y rotación del accesorio. Las pistas completas de Blender contienen 121 cuadros (poner y elevar), transformaciones de brazos, manos, cabello y visor, además de dos canales de deformación de la lente. El reproductor usa ambos canales y conserva el estado final hasta la siguiente orden. La acción de proyectar y recoger utiliza los 206 cuadros de la pista 24.

La ropa y el cabello conservan las curvas de deformación originales; los datos de piso y silla se interpolan a pasos de medio cuadro (60 Hz) y se actualizan los pesos de mezcla incluso cuando se repite el cuadro. El cuerpo y las piezas de ropa se evalúan en CPU con canales activos, evitando texturas densas de morphs en la GPU. Las tres articulaciones de la coleta reciben las curvas del modelo. Se incorporó también el nodo de mangas articuladas. Estas técnicas mejoran el movimiento preanimado; la inspección del BLEND encontró cero modificadores de simulación de tela o cuerpo blando, y el VRM declara cero spring joints y colliders. En esa etapa quedaban por calibrar las colisiones y las variantes de silla/sofá y pasos de equilibrio, así como aprobar artísticamente los movimientos y la integración de las pruebas de voz específicas. El catálogo completo no implica que todos los clips estén conectados a órdenes.

### Aceptación nativa del paquete original

El 21 de diciembre de 2026 se ejecutó la prueba en el WebView2 real de la notebook. Se confirmó la identidad de los 55 clips, el movimiento de la coleta en reposo, la ropa deformada en la postura sentada, la posición inferior de la ayuda y las 29 comprobaciones (12 expresiones/iris, cuatro transiciones de silla/piso y 13 órdenes de animación original). El brazo se movió durante la colocación y retirada del visor y el canal de proyección superó 0,7 en la acción completa. Se verificó además Pensar durante una consulta real de Gemma, alegría automática, la cita correcta y 6,58 s de voz Fish Audio con sincronización labial.

| Medición | Resultado |
|---|---:|
| Lienzo | 858 × 560 px CSS y de framebuffer |
| Ayuda debajo del lienzo | Sí |
| Cuadros durante acciones | 7834 |
| Intervalo de cuadros p50 / p95 durante acciones | 7,2 / 14,4 ms |
| Intervalo p50 / p95 durante conversación | 13,6 / 20,8 ms |
| VRAM máxima (61 muestras de toda la sesión) | 1801 / 4096 MiB |
| RAM disponible mínima | 5949 MiB |
| Pérdidas de contexto WebGL | 0 |
| Tiempo medido de conversación | 60,472 s |
| Hash de VRM y banco de fichas | Conservados |

La fluidez y el consumo corresponden a esta sesión concreta. Se observó una latencia de cuadros mayor durante la inferencia y la voz que durante las acciones. Pasaron 63 pruebas de embodiment y 527 pruebas de backend (47 omitidas) en el árbol de trabajo local, además de las dos pruebas de privacidad y la compilación del frontend del índice de publicación. Los datos y las capturas de la prueba se conservan localmente.

```powershell
node scripts/testing/desktop/p18-native.mjs --p19 --authored --seconds 60 --out runtime/artifacts/p19-authored
```

## Contactos en tiempo de ejecución

[El módulo de contactos](../../Frontend/src/core/embodiment/avatar-contacts.ts) actúa después de la pose de Blender y antes del dibujo. Reconstruye la posición de cada vértice con los pesos de sus huesos, en coordenadas del avatar. Las cápsulas siguen el tronco, los brazos y los muslos. Una esfera aproxima la capucha detrás del cuello. La coleta y sus dos cintas se separan del torso, la capucha y los muslos. El forro y la tela de la capucha se separan del tronco y las mangas de los brazos.

La corrección se limita a 12 mm tanto en la pose como en la malla local. Cada cuadro parte de la última deformación original, sin acumular cambios. Si faltan huesos, se conserva la animación. Para desactivar la capa basta omitir la llamada a `contacts?.()` en `avatar-ceqia.ts`. El VRM y el BLEND permanecen independientes de esta capa.

El ensayo nativo anterior ahora gira la cámara en silla y piso y registra contactos por vértice y cuadro en `actionFrameStats.contacts`. Una corrección limitada puede dejar penetración residual. Las cápsulas aproximan la forma del cuerpo. Quedan fuera el contacto exacto entre triángulos, la simulación libre de tela, el flequillo y los objetos del entorno.

### Ensayo del 21 de diciembre de 2026

En la notebook, Tauri y WebView2 completaron 29/29 comprobaciones con vistas traseras de silla y piso. En 6016 cuadros de seguimiento se contaron 216 correcciones de cabello y cintas en conjunto, 102 224 de capucha y 582 301 de mangas. Se limitaron 166 063 (24,25 %) y hubo cero inválidas. Son muestras por vértice y cuadro, no eventos independientes. El primer ensayo detectó amplificación en las articulaciones y motivó el segundo límite en coordenadas locales. En otro intento falló la petición de conversación durante una compilación concurrente. No se determinó su causa.

La repetición sin compilación simultánea duró 60,407 s de conversación tras las acciones. Gemma citó la ficha sintética correcta en 7,951 s y Fish reprodujo 6,635 s con movimiento de labios. El intervalo de cuadro mediano y el percentil 95 fueron 13,9 y 20,8 ms tanto en acciones como en conversación, sin pérdidas de contexto. La prueba previa de acciones registró 7,2 y 14,4 ms. Conviene perfilar el coste adicional. WebGL usó Intel UHD. En 66 muestras la RTX 3050 alcanzó 1618 de 4096 MiB y quedaron como mínimo 6841 MiB de RAM disponibles. El hash del VRM y el banco sintético se conservaron. Pasaron 65 pruebas del avatar y 527 de Rust con 47 omitidas en el árbol local. El frontend del índice compiló por separado.

## Cabello azul pizarra · 21 de diciembre de 2026

El visor aplica un factor de 2,25 a los canales de color lineal de los materiales «Cabello completo - Azul pizarra» y «Coleta - Azul pizarra y hebras». El factor se eligió para aclarar la textura conservando la proporción de color. No representa un porcentaje perceptual de brillo. [El ajuste](../../Frontend/src/core/embodiment/avatar-appearance.ts) se aplica una sola vez por material y guarda el color anterior para restaurarlo al liberar la escena. No cambia el archivo VRM, la escena de Blender, la piel, el iris, las cintas ni las luces.

La prueba de escritorio exige encontrar ambos materiales y guarda las vistas frontal y posterior. La prueba de materiales usa referencias compartidas para detectar si se aplicó el ajuste dos veces. La aprobación del color sigue a cargo del autor.

La repetición en Tauri con el cabello aclarado completó 29/29 comprobaciones y 60,426 s de conversación. Gemma respondió con la ficha correcta en 16,133 s y Fish Audio reprodujo 6,687 s con sincronización labial. Se observaron 1654 MiB de VRAM máxima y 4556 MiB de RAM disponible mínima en 65 muestras. El intervalo p95 de cuadro fue de 28 ms tanto en acciones como en conversación. No se perdieron contextos WebGL ni cambió el hash del VRM. Esta sesión breve no sustituye el ensayo prolongado de P18. Pasaron 66 pruebas del avatar, 528 pruebas Rust (47 omitidas por la suite) en el árbol local y dos de privacidad. El frontend del índice compiló por separado.

## Aceptación pendiente

El hito exige la aprobación visual por parte del autor del tono de piel, ojos, expresiones, vestuario y físicas de cada acción. La inspección del VRM declara cero spring joints y cero colliders; la corrección se ejecuta en el visor sobre las animaciones originales. Falta validar visualmente cada una de ellas y acordar cómo se incorporan las acciones adicionales del BLEND. La señal emocional es un clasificador determinista de alcance acotado, por lo que aún falta una evaluación extensa con diálogos naturales y casos ambiguos. P19 permanece abierto hasta completar estos puntos y la aprobación artística.
