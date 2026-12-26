# P12 · Búsqueda documental y datos de entrenamiento

26 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % (17/20). Esta ampliación pertenece a P12, ya contabilizado.

## Qué autoriza cada consulta

En Conversación o en el avatar, seleccioná el motor local y revisá el alcance antes del envío. Los archivos deben estar en el espacio de trabajo de NOD.

| Consulta | Decisión local |
|---|---|
| Buscá informes de cosecha | Buscar por nombre y listar rutas sin abrir los documentos. |
| Revisá Piezas en los informes de taller | Si taller.md contiene `Piezas: [7, 3, 5]`, recuperar el procedimiento aprobado y calcular la mediana 5. |
| Analizá Ventas en los informes de cosecha | Leer hasta cuatro informes, verificar el campo y elegir una comparación según los datos. |

1. [Rust](../../Backend/src-tauri/src/cloud/nod_evidence/discovery.rs) reconoce Buscá, Encontrá, Revisá o Analizá con las estructuras anteriores. El tema es una palabra alfanumérica de 3 a 40 caracteres. NOD busca recursivamente con `search_files`. Se exige la palabra completa en el nombre de un .md o .txt. «precosecha.md» queda fuera. Un catálogo truncado, rutas ambiguas o más de cuatro resultados impiden la lectura.
2. Para analizar se exige la lección de mediana aprobada. NOD lee los documentos locales completos dos veces con `read_file` para comprobar su integridad. Se extrae un campo único por fuente. Con un valor individual aislado o una mezcla de números y listas se detiene.
3. Rust compara números o medianas de listas y comprueba rangos según la [regla de alertas](P12_ANALISIS_DOCUMENTAL.md). Vuelve a consultar el catálogo y la aprobación antes de informar. Cita archivo, línea y SHA-256. La comprobación detecta cambios entre lecturas, sin bloquear ediciones concurrentes. El usuario debe confirmar unidades compatibles.
4. La selección sigue reglas acotadas. Funciona sin inferencia adicional. El Volumen indica actividad registrada y correcciones reutilizadas. Una alerta estadística requiere revisión.

## Ensayo reproducible

Seguí la [preparación en Windows](P12_ANALISIS_DOCUMENTAL.md#reproducción-en-windows) hasta completar la compilación del frontend. Ejecutá el siguiente ensayo con el perfil aislado.

```powershell
node scripts/testing/desktop/p13-native.mjs --discovery
node --test evals/training/generate.test.mjs
node evals/training/generate.mjs
```

La [prueba nativa](../../scripts/testing/desktop/discovery-native.mjs) completó cinco consultas en Tauri con datos ficticios. El listado, la ausencia de coincidencias y cinco candidatos generaron solo búsquedas. Una lista y tres informes generaron ocho lecturas en total. El avatar citó las tres fuentes de 10, 11 y 99 y marcó 99 como posible anomalía. Los archivos conservaron su contenido. El Volumen registró un análisis con alerta y una corrección reutilizada.

En la copia preparada para Git pasaron 546 pruebas de Rust (48 omitidas) y 1033 del frontend (7 omitidas). El ensayo de ventana se ejecutó en el entorno local de desarrollo con los cambios locales existentes. Pasaron dos pruebas del generador.

## Qué se podría entrenar

El lote descrito abajo corresponde a la versión 1 del generador en el commit f16618a. El [piloto de Gemma y generador v2](P12_GEMMA_LORA.md) actualiza las cantidades y la evaluación.

El [generador](../../evals/training/generate.mjs) construye mensajes de sistema, consulta con estado ficticio y respuesta JSON con acción y motivo. Las acciones son etiquetas de decisión sin permiso de ejecución. El generador usa exclusivamente constantes y operaciones deterministas. Rechaza argumentos externos y funciona sin consultar conversaciones, fichas, documentos, registros o servicios. Relee los archivos generados y exige coincidencia exacta con la regeneración.

Cada ejecución crea una carpeta nueva en `runtime/artifacts/training-*` excluida de Git, con train.jsonl (128), validation.jsonl (32), test.jsonl (32) y manifest.json con cantidades y SHA-256. Los doce temas se reparten en grupos disjuntos de ocho, dos y dos. Se comprueban permisos, rechazo de alteraciones y unicidad de entradas.

Los conjuntos comparten dieciséis plantillas. Sirven para ensayar el formato y la selección del siguiente paso. Para medir generalización hacen falta consultas redactadas independientemente, datos faltantes y situaciones ambiguas. Comparar primero con Gemma sin ajuste, medir decisiones correctas y exigir cero lecturas indebidas. Reservar la prueba final hasta fijar el método. No se modificaron pesos ni se enviaron datos a Lightning AI.
