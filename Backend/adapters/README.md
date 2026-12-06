# Adaptadores adaptados para Alice

Esta carpeta contiene versiones revisadas. Los originales de `runtime/reference-adapters/` se
conservan intactos y excluidos de Git. Nada aquí se ejecuta al iniciar Alice.

## Música en Ubuntu

`linux_media_bridge.py` se integra como recurso embebido de Rust, con una petición
JSON por stdin y un recibo acotado por stdout. Usa `/usr/bin/python3`, GI/AT-SPI
y MPRIS de la sesión de escritorio. No usa el entorno Python documental.
Admite Spotify Tus me gusta y exclusivamente la playlist configurada de YouTube,
con repetición completa, pausa y reanudación. El Chrome de Alice tiene un perfil
propio; las listas privadas requieren iniciar sesión en él.

Rust cancela y limita la duración del proceso. El ayudante deja de enviar
controles cuando termina su proceso padre; los reproductores externos conservan
su vida independiente. No recibe claves de proveedores ni copia credenciales
del navegador. Ver [instalación y órdenes de voz](../../docs/runbooks/04-ubuntu.md).

## Formateador de notas Obsidian

`obsidian_note_formatter.py` construye Markdown desde campos de texto ya
preparados por Node. Usa sólo la biblioteca estándar; no abre rutas, consulta
red ni accede a los almacenes. Recibe un JSON por stdin y devuelve las notas por
stdout. Admite hasta 1.000 notas y 8 MiB de entrada por lote, con salida máxima
de 32 MiB. El supervisor Node limita cada proceso a diez segundos, valida IDs
y estructura de respuesta y completa todos los lotes antes de escribir la bóveda.

El comando manual es `npm run obsidian:sync:python`, con Alice y su observador
cerrados. Actualiza la proyección administrada usando el escritor Node existente;
no modifica los recuerdos canónicos. La sincronización automática sigue usando
Node: el arranque de un proceso Python por cada revisión no mostró una ventaja.
Python se selecciona mediante `ALICE_PYTHON_BIN` absoluto o el entorno
`runtime/venv` en Windows / `runtime/venv-linux` en Linux.
Ver [uso y límites](../../docs/runbooks/05-memoria-obsidian.md#formateo-manual-con-python).

## Informe offline de reranqueo R8

El [procesador R8](../../evals/memory/r8/r8_rerank_report.py) recibe un lote de rankings numéricos por stdin y construye
el informe Top-1/Top-3 y de latencia media. El evaluador manual R8 conserva la
inferencia, recuperación TypeScript y verificación SHA-256. Python no recibe
textos ni IDs canónicos, no abre rutas ni llama a servicios.

El comando `npm run eval:r8:report -- --input <rankings.json>` sirve para analizar
un archivo elegido explícitamente. Sólo imprime JSON: no guarda informes ni
modifica la entrada. Usa el mismo Python seleccionable que Obsidian y sólo
biblioteca estándar. Límite de 10.000 filas, 1 MiB de entrada, 16 KiB de salida
y diez segundos; un fallo no recurre a otra implementación ni imprime los datos.
No interviene en el arranque. Ver [formato y alcance](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/NODE_PYTHON_R8_REPORT_2026-11-15.md).

## Lector documental

```powershell
python -m venv runtime/venv
.\runtime/venv\Scripts\python.exe -m pip install -r Backend/adapters/requirements.txt
.\runtime/venv\Scripts\python.exe -B Backend/adapters/document_reader.py --root docs --file MANUAL_DE_USO.md
.\runtime/venv\Scripts\python.exe -B -m unittest discover -s Backend/adapters -p 'test_*.py' -v
```

`--root` define la carpeta autorizada; `--file` selecciona el documento. La salida
JSON **contiene el texto del documento**: no publicar ni guardar salidas privadas
en Git. No usar una raíz amplia como todo el disco para una lectura puntual.

- MD/TXT: UTF-8, sin dependencias adicionales.
- PDF: requiere PyMuPDF en el Python seleccionado; no se instala automáticamente.
- Hasta 16 MiB, 2 millones de caracteres y 1000 páginas PDF.
- Fragmentos de 64 a 16000 caracteres; solapamiento máximo del 50 %.
- Referencias por página, posiciones exactas y SHA-256 del archivo leído.
- Sin llamadas a modelos, red, creación de índices ni escrituras de memoria.
- Un PDF sin texto devuelve `noText`; no se inventa OCR.

Se corrigieron dos problemas del prototipo: repetición indefinida del último
fragmento con solapamiento y consulta de longitud después de cerrar el PDF.

Estado: integrada en Identificación, sección «Documento local · Vista previa».
Seleccionar archivo y pulsar «Autorizar lectura y ver texto». Descartar elimina
la vista previa de la interfaz; no se crea un recuerdo. No se carga automáticamente
en la conversación ni se envía al modelo.

El comando Tauri `preview_document` recibe bytes, nunca rutas. Ejecuta el script
embebido en el backend con el Python del entorno privado, sin consola visible,
con un máximo de 30 segundos y 32 MiB de salida. Una extracción a la vez.
R1: `memory.document.preview`, confirmación en la UI (no es un grant R2), límites
nativos. R3 registra solicitud y resultado con SHA-256, sin nombre ni texto.
El inventario registra 35 capacidades. El entorno es local al checkout de desarrollo;
su distribución con un instalador sigue pendiente.

## Comprobación del 2026-09-04

- Cinco pruebas automatizadas aprobadas con archivos temporales de prueba.
- Lectura real de `docs/MANUAL_DE_USO.md`: 8 fragmentos, SHA-256 verificado.
- PDF validado con PyMuPDF real, documento controlado de dos páginas (una vacía),
  texto, numeración y huella. No es una prueba sobre un documento personal.
- Puente Rust/Python ejecutado con el manual real y auditoría en carpeta temporal:
  aprobado, sin crear memoria.
- 2026-09-05: prueba en WebView2 nativo con datos temporales. Selección del manual,
  autorización, expansión de fragmentos, descarte y error visible ante UTF-8 inválido
  aprobados. Cuatro eventos de auditoría por ejecución, sin texto ni nombre de archivo;
  fuente intacta y cero recuerdos escritos. [Prueba de documentos en Tauri](../../scripts/testing/desktop/probe_document_ui.cjs).
  Requiere una instancia QA aislada con depuración exclusivamente en loopback; no
  activar esa depuración en el lanzador cotidiano.

## Lanzador

`Iniciar Nyxia.cmd --check` no crea datos ni inicia Ollama o la aplicación.
Devuelve 0 si puede iniciar, 10 si Alice ya está abierta, 1 ante fallo de entorno
y 2 para argumentos desconocidos. Sin argumentos conserva el inicio habitual.

Prueba real: detectó la instancia PID 9268, devolvió 10 y no creó la carpeta de
datos temporal indicada. Un argumento desconocido devolvió 2. No se probó abrir
otra sesión porque la aplicación estaba en uso.

El servidor de desarrollo queda alineado con el lanzador: `127.0.0.1:5173` y
`strictPort=true`. No cambia silenciosamente a 5174 si el puerto está ocupado.

## Ejecutor Nod (`nod_executor.py`)

`nod_executor.py` expone 7 herramientas acotadas sobre una carpeta de trabajo
dedicada (`.md`, `.txt`, `.json` en UTF-8 hasta 256 KiB): `list_dir`,
`search_files`, `read_file`, `write_file`, `move_file`, `delete_file`
(papelera `.nod-trash/`) y `execute_terminal` (tareas fijas `python_version` y
`validate_json`, sin shell libre).

- Usa únicamente la biblioteca estándar de Python 3.13+.
- Las operaciones mutantes requieren `--approve <tool>` emitido por el backend.
- **Restricción de memoria / Obsidian:** `--root` debe apuntar siempre a una
  carpeta de trabajo separada; nunca debe apuntar a `data/memory/` ni a
  `data/obsidian/` (especialmente `Memoria sincronizada/`) para no interferir
  con la proyección unidireccional hacia Obsidian.
- Integrado en R1/R2/R3: capacidad `workspace.files.operate`, vista previa con
  `prepare_permission_request`, aprobación con `decide_permission_request` y
  ejecución con `execute_nod_tool_grant`. Cada mutación consume un grant
  `oneShot` ligado a la herramienta y a la huella SHA-256 de sus argumentos;
  después el backend emite `--approve <tool>` al adaptador.
- En **Conversación** con Gemma local, pedí por escrito una operación que
  mencione «espacio de trabajo». Por ejemplo: «En el espacio de trabajo,
  guardá nota-prueba.md con el texto Hola Nyxia». Revisá el destino, contenido
  y opción de reemplazo antes de elegir **Aprobar y ejecutar**. La solicitud
  caduca en un minuto; cancelar no ejecuta la operación. No se habilitan
  mutaciones desde el modo manos libres.
