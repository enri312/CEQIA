# P12 · De Autoestudio al documento desde Conversación y el avatar

26 de diciembre de 2026 · CEQIA 0.2 Alfa · 85 % del plan de producto

Para comparar el mismo campo en varios documentos desde el visor, ver [análisis documental](P12_ANALISIS_DOCUMENTAL.md). Esta página describe la consulta individual.

## Cómo usarlo

Elegí Gemma local y una lección de estadística con último ejercicio aprobado. En el espacio de trabajo local de CEQIA, guardá un archivo `prueba.md` con los campos en líneas separadas.

```text
Norte: [-1.5, 2, 4, 11.5]
Sur: [14, 1, 3, 8, 6]
```

En Conversación preguntá «Según prueba.md, ¿cuál es la media de Norte?». La suma es 16 y hay cuatro datos, así que la media es 4. En el visor abrí **Conversar por texto** y preguntá «Según prueba.md, ¿cuál es la mediana de Sur?». Revisá la solicitud y autorizá la lectura local. La lista ordenada es [1, 3, 6, 8, 14] y el valor central es 6.

## Qué verifica cada parte

1. [Conversación y visor](../../Backend/src-tauri/src/cloud.rs) utilizan la misma ruta para una pregunta documental de texto local. El visor admite una operación explícita sobre un campo de un archivo .md o .txt dentro del espacio de trabajo. Se mantienen bloqueadas la lectura libre de campos y las modificaciones de archivos. El visor muestra un aviso al revisar mensajes con estas extensiones. El backend decide qué operaciones admite.
2. [NOD](../../Backend/src-tauri/src/cloud/nod_evidence.rs) busca la ruta, lee el archivo, identifica el campo y comprueba la huella al releer. Una ambigüedad, un cambio detectado o una lista inválida impiden confirmar el resultado. Se cita el archivo, la línea, el fragmento y la huella.
3. [La transferencia](../../Backend/src-tauri/src/self_study/transfer.rs) exige aprobación vigente. Para media y mediana recupera el método si hay una [solución de Rust guardada](P12_PROCEDIMIENTOS_RUST.md) y validada al leer el historial. Calcula con los valores del archivo. Una corrección pendiente de repaso no habilita la lección. Sin corrección previa, una lección aprobada conserva su método curricular. Varianza muestral utiliza esta última ruta.
4. Rust admite listas JSON de 2 a 64 números entre −1 000 000 y 1 000 000 con punto y hasta tres decimales. Usa milésimas enteras. Comprueba el balance de las desviaciones en la media, el rango de los valores centrales en la mediana y las diferencias por pares en la varianza muestral.
5. [Volumen cognitivo](../../Backend/src-tauri/src/core_activity.rs) registra en cinco minutos los cálculos documentales individuales verificados y, como subconjunto, los que reutilizaron una corrección. La ruta ilumina memoria, contexto y salida. Las consultas rechazadas pueden producir una respuesta explicativa sin incrementar ambos contadores. No se cuentan comparaciones de varios archivos ni se atribuyen llamadas al modelo de lenguaje.

## Pruebas en la notebook

La [prueba nativa de Tauri](../../scripts/testing/desktop/learned-native.mjs) usa datos aislados. Rust simuló un fallo, guardó la corrección y registró un acierto posterior para cada lección. Se usaron documentos nuevos y se verificaron tres respuestas. Una lista con texto produjo una aclaración. La media de Norte en Conversación y la mediana de Sur en el visor coincidieron con los valores esperados y citaron líneas distintas. El Volumen contó dos cálculos, dos reutilizaciones y cero llamadas de lenguaje. El documento y Autoestudio quedaron intactos.

El backend y frontend preparados para Git pasaron 543 y 1033 pruebas respectivamente, con 48 y siete omitidas. En el escritorio del proyecto local también pasaron los recorridos de 20 consultas de selección de fuentes y 45 de razonamiento y documentos. La prueba usa el visor con el VRM cargado y el chat de texto. No incluye voz, inferencia generativa, archivos personales ni una sesión de estudio continua.

```powershell
New-Item -ItemType Directory -Force runtime/artifacts | Out-Null
$env:CEQIA_TEST_TRANSFER_SNAPSHOT = "$PWD/runtime/artifacts/transfer-sample.json"
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --no-default-features --lib -j 2
$env:CEQIA_TEST_TRANSFER_SNAPSHOT = $null
npm run build
node scripts/testing/desktop/p13-native.mjs --learned
node scripts/testing/desktop/p13-native.mjs --choice
node scripts/testing/desktop/p13-native.mjs --reasoning
```

Ejecutar los ensayos de escritorio de uno en uno porque comparten el puerto local 5173.

## ¿Dónde encajaría Lean?

[Lean](https://lean-lang.org/) permite expresar definiciones y demostrar propiedades matemáticas. Un ensayo futuro podría demostrar que al ordenar una lista de longitud impar el valor central satisface la condición de rango incluso con valores repetidos. Una demostración matemática por sí sola no verifica el código Rust, la interpretación de la pregunta ni la fiabilidad de los datos. [Aeneas](https://github.com/AeneasVerif/aeneas) ofrece una vía para traducir un subconjunto de Rust seguro hacia Lean. Queda por evaluar si admite las funciones concretas del proyecto. Recomiendo estudiarlo como herramienta de desarrollo opcional. No se instaló Lean ni se agregó una dependencia.
