# P13 · Identidades y rechazos persistentes

28 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % del plan. Esta ampliación de P13 mantiene 17 de 20 hitos.

## Uso

1. Abrí **Flujo cognitivo → Relaciones entre recuerdos → Sugerencias locales**. Cada cita puede mostrar indicios de persona, lugar u objeto.
2. Elegí **Rechazar sugerencia → Confirmar rechazo** para ocultar ese par en ambos sentidos. Cancelar deja todo como estaba. La decisión se aplica al par de identificadores y persiste si se edita el texto de una ficha. No se extiende a fichas nuevas con contenido parecido.
3. En **Pares rechazados**, elegí **Volver a permitir → Confirmar restitución**. El par vuelve a competir con los demás por los seis lugares disponibles si cumple las reglas. Solo revisar y confirmar una relación puede crear un vínculo. Para quitar un vínculo ya aprobado se usa el retiro de relaciones.
4. **Volumen Cognitivo** muestra cantidades de fichas episódicas confirmadas con indicios y pares rechazados. Una ficha puede aportar a varias categorías. Los números son recuentos de fichas, no de individuos únicos.
5. En **Obsidian**, después de sincronizar, abrí **Memoria sincronizada → Recuerdos sincronizados → Propuestas para revisar**. En cada nota aplicable aparece **Contexto estimado**. Los rechazos se cuentan sin enlazar a la otra ficha. El índice muestra el total guardado, mientras que cada nota cuenta solo pares con ambas fichas visibles. Las decisiones se cambian en CEQIA.

## Alcance y conservación

La clasificación usa las primeras 400 unidades UTF-16 de la intención, señales como «visitar», «llamar a» y vocabulario de objetos. Compara nombres compuestos y posibles dueños. Ante indicios incompatibles, descarta la sugerencia automática y la pregunta indirecta entre esos extremos. No cambia hechos ni relaciones confirmadas. La persona conserva la opción de revisar dos fuentes manualmente. No entrena a Gemma ni requiere un modelo adicional.

Rust guarda una revisión y hasta 1.000 pares de identificadores locales en `memory/association-preferences-v1.json`, sin las citas. Es información privada. Para rechazar exige confirmación, revisión vigente, dos episodios distintos y citas verificables. Para deshacer permite retirar la preferencia aunque una fuente ya no exista. La escritura reemplaza el archivo de forma atómica. El panel suspende sus sugerencias si no puede consultar la lista. El sincronizador comprueba la lista antes de publicar.

## Evaluación sintética

Ejecutar `node evals/memory/proposals.mjs` en la raíz con Node 26. Comparación con el motor de 6dc638f sobre los mismos pares. Los primeros cuatro grupos se usaron o revisaron durante el desarrollo. El último se agregó después de ajustar apellidos con partículas.

| Grupo | Aciertos entre relacionados antes y ahora | Falsos positivos antes | Falsos positivos ahora |
|---|---:|---:|---:|
| Desarrollo | 23/24 | 0/24 | 0/24 |
| Transferencia | 11/16 | 3/16 | 0/16 |
| Identidades | 8/8 | 5/8 | 0/8 |
| Nombres adicionales | 4/4 | 6/6 | 0/6 |
| Comprobación final | 4/4 | 4/6 | 1/6 |

El último grupo es pequeño. La precisión fue 4/5 entre propuestas y la tasa de falsos positivos 1/6 entre pares ajenos. «Contacto Luis Fernández» y «Contacto Luis Campos» se asociaron por compartir Luis sin que el clasificador reconociera el encabezado como señal de persona. Persisten seis omisiones en los dos primeros grupos. Estos resultados no estiman el rendimiento con datos personales.

## Comprobaciones en Windows

- `npm run build` y `node scripts/testing/desktop/p13-native.mjs --indirect`. Diez turnos entre Conversación y avatar con 5.000 episodios sintéticos, rechazo desde la ventana, lectura de la preferencia tras reiniciar, permisos, retiro, restauración y revisión de fuentes. Se realizó antes del ajuste final de apellidos.
- `node scripts/testing/desktop/p13-native.mjs --entities` sobre la compilación final. Con 5.000 episodios se verificaron una ficha con indicios de persona, una de lugar, cuatro de objeto y un par rechazado. Se revirtió el rechazo desde el panel sin crear una relación ni modificar las fichas.
- `node scripts/obsidian/sync.mjs --data-root <carpeta-del-ensayo>/approved` sobre la copia aprobada del primer ensayo. Se verificaron 5.000 notas y ambas fichas rechazadas sin enlaces cruzados. Se inspeccionó el Markdown generado, sin abrir el cliente de Obsidian.
- `cargo test --locked --no-default-features --lib knowledge_graph` en Backend/src-tauri dio 15 correctas y una omitida. Vitest dio 1.071 correctas y dos omitidas. `npm run test:obsidian` dio 29 correctas.
