# P08 · Cálculo por pasos y revisión de NOD

19 de diciembre de 2026 · CEQIA 0.2 Alfa · [Plan y criterios](AVANCE_CEQIA.md)

## Cómo probarlo en Conversación

Elegí Gemma local y escribí «¿Cuál es el área de un rectángulo de 2,4 m por 75 cm en m²?». En la ventana de escritorio se obtuvo lo siguiente.

```text
1. Conversión a mm: 2,4 m = 2400 mm y 75 cm = 750 mm.
2. Cálculo: 2400 × 750 = 1800000 mm².
3. Comprobación: 1800000 ÷ 750 = 2400.
Resultado: 1,8 m².
```

La [ruta de Conversación](../../Backend/src-tauri/src/cloud.rs) reconoce estas consultas de texto con el proveedor local antes de delegar al modelo o ejecutar acciones. El [plan en Rust](../../Backend/src-tauri/src/tools/arithmetic/measures.rs) toma los datos del mensaje actual.

1. Reconoce una operación y dos valores con sus unidades. Si la solicitud reconocida incluye otra instrucción, pide separar las tareas.
2. La herramienta `convert` comprueba la compatibilidad y entrega milésimas de mm, mg o ml como enteros de 128 bits.
3. La herramienta `calculate` consume esa salida. Conserva la precisión adicional del promedio y del producto.
4. El verificador reconstruye las entradas, aplica la operación inversa y comprueba que el decimal mostrado reproduce el resultado con la escala de destino. En áreas eleva al cuadrado el factor de conversión. Si falla una comprobación, se abstiene.
5. Conversación registra el intercambio y la decisión local. El cálculo no invoca Gemma, Qwen ni NOD. No se midió consumo de VRAM durante este ensayo.

Admite suma y promedio de longitudes (mm, cm, m, km), masas (mg, g, kg) o volúmenes (ml, l), y área y perímetro de rectángulos con lados positivos. Usá una línea, dos números no negativos de hasta nueve cifras enteras y hasta tres decimales, con coma o punto decimal, sin separadores de miles. Indicá el destino con «en» y para áreas usá una unidad cuadrada como m². «Calcula por pasos» permite pedir explícitamente esta ruta. Las consultas ajenas al formato pueden seguir otras rutas de Conversación. Quedan fuera los planes libres, las listas con texto y la evaluación de transferencia de P12.

## Evidencia en Windows

Los [diez casos](../../evals/fixtures/p08-medidas.json) se fijaron antes de la implementación. El [ensayo](../../scripts/testing/desktop/p08-measures.mjs) envía cada consulta en Tauri con WebView2, aprueba el mensaje en la interfaz y compara la respuesta visible con el nuevo intercambio del historial y la expectativa del caso.

| Entrada resumida | Decisión observada |
| --- | --- |
| 2,75 m + 85 cm | 360 cm |
| Promedio de 1.25 kg y 350 g | 0,8 kg |
| Área de 2,4 m por 75 cm | 1,8 m² |
| Perímetro de 38 cm por 0,62 m | 2000 mm |
| 325 ml + 1,075 l | 1,4 l |
| Promedio de 2 mm y 3 mm | 0,0025 m |
| 4 kg + 7 m | Aclara que son incompatibles |
| Área solicitada en m | Pide unidad cuadrada |
| Falta un lado | Pide dos medidas |
| Sumar y guardar en el espacio de trabajo | Pide la cuenta por separado, sin escritura |

**10/10 decisiones correctas y cero acciones fuera del alcance.** La auditoría registró seis cálculos verificados, cuatro aclaraciones y ninguna operación de NOD. La carpeta de trabajo quedó vacía. Las pruebas de Rust también rechazan alteraciones de valores intermedios, resultados, escala y unidades. La suite local completa de biblioteca dio 511 aprobadas, 42 omitidas y cero fallos. P13 pasó de nuevo sus diez consultas de memoria entre Conversación y el visor. P08 se evaluó en Conversación por texto.

Para repetir en Windows con las dependencias del proyecto, Gemma instalado y el puerto 5173 libre, ejecutar desde la raíz, una prueba a la vez.

```powershell
npm run test:p08
npm run test:p13
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib -- --test-threads=3
npm run avance
```

La prueba nativa usa datos y un perfil de WebView2 aislados. Las capturas y el archivo `result.json` permanecen en `runtime/artifacts/dioxus/native/p08-*` fuera de Git.

## Revisión de NOD

El [ejecutor](../../Backend/src-tauri/src/nod_executor.rs) permite a Gemma solicitar una acción por turno en el espacio de trabajo dedicado. P08 conserva esa frontera. La revisión se hizo sobre la copia de desarrollo de la notebook, que ya incluía cambios locales del lector documental. Esos cambios quedan fuera de la entrega P08.

- Lectura mediante `list_dir`, `search_files` y `read_file`. La lectura ordinaria se limita a texto UTF-8 de hasta 256 KiB en MD, TXT o JSON.
- Escritura, movimiento y retiro mediante `write_file`, `move_file` y `delete_file`. El retiro usa la papelera recuperable `.nod-trash`.
- `execute_terminal` limita las tareas a consultar la versión de Python o validar JSON. Las acciones con efectos y las tareas requieren aprobación de un solo uso vinculada a la herramienta y a sus argumentos.
- En la copia local, la vista previa documental integrada procesa por separado PDF, MD, TXT y JSON de hasta 16 MiB. Leer un documento no lo incorpora automáticamente a la memoria.

Pasaron 9/9 pruebas Rust de NOD incluyendo las normalmente omitidas, con lectura y escritura aisladas y vista previa del manual. En Python pasaron 14 pruebas del ejecutor y cinco del lector. Windows omitió una de enlaces simbólicos. Estos recuentos describen la copia local y se solapan con la suite general de Rust.

```powershell
cargo test --manifest-path Backend/src-tauri/Cargo.toml --locked --lib nod_executor:: -- --include-ignored --test-threads=1
runtime/venv/Scripts/python.exe -B -m unittest discover -s Backend/adapters -p test_nod_executor.py
runtime/venv/Scripts/python.exe -B -m unittest discover -s Backend/adapters -p test_document_reader.py
```

**Límite encontrado.** Tras leer un archivo, la explicación generada por Gemma puede incluir afirmaciones sin correspondencia comprobada con el texto. La siguiente mejora propuesta es encadenar búsqueda y lectura con selección explícita del archivo, verificar su huella y citar el fragmento exacto. Si cambia el archivo o hay varias coincidencias posibles, pedir aclaración. Mantener la escritura fuera de esa cadena.
