# P12 · Razonamiento sin prefijos, criterios y errores recurrentes

25 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % del plan de 1.0, con 17 de 20 hitos cerrados. Esta ampliación corresponde a P08 y P12. P04, P19 y P20 conservan sus criterios de aceptación.

## Qué reconoce Conversación

Con Gemma local en texto, CEQIA intenta interpretar el mensaje completo antes de solicitar inferencia. Los [resolutores en Rust](../../Backend/src-tauri/src/cloud/reasoning.rs) aceptan las formas anteriores y también estas consultas.

| Ejemplo | Comprobación |
|---|---|
| Hay niebla. Si hay niebla entonces baja la visibilidad. ¿Baja la visibilidad? | Muestra las premisas y la consecuencia. No invierte la regla. |
| Pintar después de lijar. Lijar después de limpiar. Limpiar. ¿En qué orden? | Comprueba que limpiar precede a lijar y lijar a pintar. Solo propone un orden. |
| Sara envió la maqueta a Leo. ¿A quién envió la maqueta? | Identifica al destinatario y cita la frase. |

La ruta implícita exige una pregunta relacionada con una regla, una lectura que se pueda analizar completa o tareas con dependencias «después de» y nombres en infinitivo o letras. Los prefijos siguen disponibles. Una frase como «Me siento mejor después de dormir» debe continuar por la conversación normal. Los [límites de gramática](RAZONAMIENTO_LOCAL_NOD.md) siguen vigentes. La selección se hace mediante reglas y puede equivocarse con formas parecidas. No se evalúan comprensión abierta, voz ni visión.

## Decidir entre archivos con una preferencia

1. Activá recuerdos en Conversación. Confirmá una preferencia titulada **Criterio para cosecha** con contenido **mayor mediana**. Debe estar recuperada y autorizada para este turno. Autoestudio debe tener aprobada la lección de mediana.
2. En el espacio de trabajo, usá `alfa.md` con la línea `Ventas: [1, 1, 40]` y `beta.txt` con `Ventas: [8, 9, 10, 9]`.
3. Preguntá «¿Qué archivo gana según mi criterio para cosecha al comparar Ventas en alfa.md y beta.txt?».
4. La mediana favorece a beta.txt, con 9 frente a 1. Una ficha de **mayor media** para otro tema favorece a alfa.md, con 14 frente a 9. CEQIA cita la preferencia, la lección, los archivos, las líneas y las huellas.

El [comparador](../../Backend/src-tauri/src/cloud/nod_evidence/multi.rs) permite de dos a cuatro archivos MD o TXT y un campo único por archivo. El tema del criterio ocupa una palabra. NOD solo busca y lee. El contenido documental no puede elegir herramientas. Se valida la ficha antes de buscar y antes de responder. Si falta autorización o hay criterios incompatibles, se retiene la conclusión. Las lecturas verificadas no constituyen una instantánea atómica. La comparación literal de texto sigue disponible con «Compará Estado en norte.md y sur.txt».

## Cómo influye el error

[Autoestudio](../../Backend/src-tauri/src/self_study/prompts.rs) conserva el paso que falló. El [comparador de varianzas](../../Backend/src-tauri/src/self_study/transfer.rs) requiere una lección activa y una práctica aprobada con ejemplo verificable. Si el mismo paso falló al menos dos veces entre los últimos seis intentos relevantes, añade un cálculo independiente sobre cada serie nueva. Dos aciertos independientes consecutivos retiran el antecedente. Un último repaso fallido impide reutilizar el procedimiento.

Para comprobar la suma de cuadrados se resta el primer dato a cada observación. Con esas diferencias se reconstruyen la suma y la dispersión. Se cuentan los datos restantes para comprobar el divisor muestral y se contrasta el orden por diferencias entre pares. La respuesta indica el paso que motivó la comprobación. Consultar archivos no genera calificaciones, fichas nuevas ni modificaciones de los pesos de Gemma. Esta adaptación se limita a varianza muestral.

## Entorno de diciembre

| Componente | Decisión |
|---|---|
| Rust | 1.100.1 → 1.101.0, con rustfmt, Clippy y destino WASM. rustup 1.29.4. Se conservaron los compiladores anteriores. |
| Tauri | Núcleo y CLI 2.13.0 → 2.13.1. Cargo resolvió actualizaciones compatibles de backend y Dioxus. |
| Windows | Node portátil del lanzador 26.14.0 → 26.15.1, ZIP verificado con SHA-256, npm 11.21.3. Se conserva el Node global. |
| Interfaz | La revisión de npm mantuvo TypeScript 7.0.2, Vite 8.4.1, Vitest 5.1.2, Three 0.187.0 y three-vrm 3.6.1. Dioxus 0.7.10 y wasm-bindgen 0.2.130 continúan fijados. |
| Python | El entorno local pasó de PyMuPDF 1.26.4 a la versión 1.28.2 fijada en requirements.txt. La instalación aislada de 2.3 falló por falta de distribución compatible de onnxruntime en Python 3.15. Se mantiene la advertencia de retirada futura de ByteString. |
| Inferencia | Sin cambios de pesos, Fish Audio, llama.cpp ni Whisper. El alcance de la actualización son las dependencias de compilación y los adaptadores de CEQIA. |

## Reproducción en Windows

```powershell
npm run test:razonamiento
npm run test:p12:choice
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib -j 2
npm run avance
```

Los ensayos de escritorio usan WebView2, fichas y archivos sintéticos aislados. El escenario de escritorio introduce un historial controlado. La prueba de biblioteca guarda dos respuestas corregidas, vuelve a leer el historial, comprueba una comparación nueva y bloquea la reutilización tras un fallo posterior. Estos casos no constituyen un banco independiente de generalización ni miden cambios de inteligencia del modelo.

## Resultados en la notebook

- La compilación de Windows con Tauri 2.13.1 terminó correctamente. Las pruebas de biblioteca de Rust pasaron tanto en la copia de trabajo como en la copia preparada para publicar. En cada una se aprobaron 534 y se omitieron 47.
- En la copia de publicación, npm ci y la compilación de la interfaz pasaron. Vitest registró 1023 pruebas aprobadas y 7 omitidas. Una ejecución previa con node_modules enlazado falló al servir un icono de prueba. La repetición con instalación propia y los 14 casos de la frontera HTTP ejecutados en el proyecto pasaron. La comprobación de privacidad pasó 2/2.
- El módulo Dioxus publicado se generó con las fuentes del índice. Se regeneró aparte la interfaz de trabajo con los cambios locales preexistentes. Compilación y manifiestos verificados. Quedan avisos de tamaño de paquetes de Vite y una variable mutable innecesaria en Dioxus.
- Python pasó 19 pruebas de lectura y NOD y omitió una, tanto en el destino aislado como en el entorno actualizado de trabajo. pip check no comunicó incompatibilidades.
- En la ventana local de Tauri se aprobaron 41/41 casos de razonamiento y NOD. Fueron 15 ejercicios con prefijos, 15 equivalentes sin prefijos, tres variaciones nuevas sin prefijos, cuatro comparaciones literales y cuatro abstenciones. El registro de herramientas solo contiene búsquedas y lecturas.
- La segunda sesión pasó 20/20 consultas de P12. Se añadieron seis casos de elección entre dos documentos, con cuatro respuestas verificadas y dos abstenciones por conflicto y falta de autorización. El cambio de preferencia alteró la elección sobre las mismas series. Tras dos errores previos de divisor se verificó la comprobación adicional con una serie nueva de cinco valores. La auditoría de NOD mostró 17 búsquedas y 34 lecturas. Volumen Cognitivo mostró el primer fallo en suma de cuadrados y el fallo final en divisor del ensayo de repaso fallido.
- Los dos recorridos de ventana se ejecutaron con la interfaz local de trabajo. La copia de publicación se verificó por separado mediante compilación, Vitest y pruebas de biblioteca de Rust. No se midieron consumo sostenido ni inferencia libre de Gemma en esta ronda.
- Estabilidad pendiente de P20. De tres ejecuciones del recorrido de 20 preguntas, dos finalizaron completas. La intermedia agotó el tiempo al esperar el botón de autorización del turno 13. La pantalla mostraba el editor y no se envió esa consulta. La última repetición pasó sin modificar los permisos. No se identificó la causa en aquel ensayo. [Seguimiento de la invalidación al recargar recuerdos](P12_REPASO_VARIABLE.md).
