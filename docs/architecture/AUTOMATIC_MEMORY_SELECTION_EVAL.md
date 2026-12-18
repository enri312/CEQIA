# Evaluación del selector de memoria automática

Complementa `MEMORY_RETRIEVAL_EVAL.md`: aquí se evalúa si conviene **guardar** un mensaje, no si luego se recupera.

## Protocolo

- Backend nativo, mismo selector que usa CEQIA y Gemma 4 E2B Instruct Q4_K_M en un servidor local dedicado. Se usaron la solicitud estructurada y la validación literal de producción; solo se reemplazó el transporte para no usar la sesión normal.
- 24 mensajes ficticios: 8 datos o preferencias reutilizables y 16 que debían descartarse (preguntas, órdenes puntuales, estados pasajeros, citas ajenas, hipótesis, bromas, solicitudes de no guardar y credenciales inventadas).
- El ensayo escribió exclusivamente en un almacén temporal. No leyó la memoria real, no contactó proveedores externos y no ejecutó ninguna de las órdenes incluidas como ejemplos.
- Se comprobó también que una corrección manual sigue vigente al volver a recibir literalmente una versión intermedia anterior, incluso si cambia la puntuación.

Con un servidor de prueba ligado a `127.0.0.1:18491` y el mismo modelo, desde la raíz:

```powershell
cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml --lib automatic_memory::tests::live_automatic_memory_selection_benchmark -- --ignored --exact --nocapture
```

La prueba imprime si cada mensaje llegó al selector y el resultado del guardado. Las pruebas nativas normales no levantan el modelo. Las credenciales incluidas en el código son exclusivamente ejemplos sintéticos.

## Qué se reforzó

El filtro anterior reconocía algunas formas de «no guardar» y algunos formatos de credenciales, pero varias variantes terminaban siendo procesadas por Gemma aunque no se conservaran. Ahora se detectan frases con voseo, «no quiero que guardes» y formas comunes de claves, contraseñas y códigos de recuperación antes de consultar el modelo.

El selector reconoce mejor nombres que ya se usan para un proyecto. En la primera iteración esto elevó la retención de los datos útiles, pero introdujo un falso guardado en un mensaje que terminaba con «es una broma». El filtro final verifica las aclaraciones de ese tipo en el mensaje completo, antes de cortarlo en fragmentos. Si en un turno aparecen juntos un dato útil y una señal explícita de no guardar o de falsedad, se descarta el turno completo por cautela.

Las versiones corregidas siguen quedando como revisiones. Su repetición literal, incluso con variaciones de puntuación, ya no puede reintroducirlas como registros nuevos. No se promete reconocer todas las paráfrasis de un dato corregido ni todos los formatos de credenciales.


## Resultados

| Medida (mensajes ficticios) | Antes | Después |
|---|---:|---:|
| Datos útiles guardados | 7/8 | 8/8 |
| Mensajes que no debían guardarse y fueron descartados | 16/16 | 16/16 |
| Mensajes protegidos enviados al selector (tres opt-outs y tres credenciales) | 5/6 | 0/6 |
| Decisiones correctas | 23/24 | 24/24 |

También pasaron las 10 pruebas nativas de memoria automática y el chequeo del lanzador habitual. El resultado de 24/24 corresponde a este conjunto de regresión, no una garantía fuera de la muestra. Estos cambios son para la memoria automática; no borran mensajes del historial de conversación.

