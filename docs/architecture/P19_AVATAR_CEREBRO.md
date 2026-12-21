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

La escena usa todo el ancho del panel y tiene una altura adaptable de 440 a 720 px en escritorio. El inspector VRM pasa debajo de la conversación y de los controles de postura. El fondo de sala de observación se distribuye como una imagen WebP local de 1536 × 1024 px y 43.004 bytes. Una composición CSS permite mantener la transparencia del canvas y conserva la iluminación y los materiales del modelo. Esta imagen no introduce geometría ni luces 3D adicionales.

La resolución del renderizador CEQIA se limita a un megapíxel al redimensionar el visor. Se conserva la cámara interactiva, la selección de expresiones, las animaciones originales y los controles existentes. El ensayo P19 verifica que el fondo esté disponible, el inspector esté debajo, la escena utilice el ancho del panel y el framebuffer respete su presupuesto.

La prueba del 21 de diciembre de 2026 registró 858 × 560 píxeles CSS y de framebuffer en WebView2 (aproximadamente 1073 × 700 píxeles visibles con el escalado de Windows). El ancho del panel fue de 860 píxeles CSS. El fondo local cargó correctamente, el inspector quedó debajo, y pasaron las doce expresiones con sus iris, las seis órdenes, la alegría automática por userCue, la cita de memoria y Fish Audio con movimiento labial. Durante 60,337 s de conversación se midieron 8470 frames, intervalos p50/p95 de 6,9/7,1 ms y cero pérdidas de contexto. En 47 muestras de toda la sesión el máximo de VRAM fue de 1610/4096 MiB y el mínimo de RAM disponible de 6215 MiB. Las 61 pruebas de embodiment pasaron; el VRM conservó su SHA-256 original.

## Aceptación pendiente

El hito exige la aprobación visual por parte del autor del tono de piel, ojos, expresiones, vestuario y físicas de cada acción. La inspección del VRM declara cero spring joints y cero colliders; las deformaciones de ropa y cabello integradas son animaciones específicas. Falta validar visualmente cada una de ellas y acordar cómo se incorporan las acciones adicionales del BLEND. La señal emocional es un clasificador determinista de alcance acotado, por lo que aún falta una evaluación extensa con diálogos naturales y casos ambiguos. P19 permanece abierto hasta completar estos puntos y la aprobación artística.
