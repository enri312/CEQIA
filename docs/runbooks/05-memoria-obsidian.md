# Memoria guardada de Alice en Obsidian

La bóveda está en `<directorio de datos>/obsidian`. En esta instalación, el
directorio de datos del lanzador es `D:\Alice Continuum\data`; si se configura
`ALICE_DATA_DIR`, se utiliza esa ubicación. Un checkout distinto usa su propia
carpeta `data/` salvo configuración expresa.

En Obsidian, elegir **Abrir carpeta como bóveda**, seleccionar esa carpeta y
abrir `Inicio.md`. Si ya se abrió `data/` como bóveda, las notas también se pueden
explorar dentro de su subcarpeta `obsidian/`; se recomienda abrir esta última
directamente para centrar el grafo en las notas.

En la bóveda local, `Inicio.md` enlaza las guías de consulta de `Guías/`, la
proyección `Memoria sincronizada/` y `Plantillas/`. Obsidian guarda las
preferencias y el espacio de trabajo en `.obsidian/`.

## Qué se sincroniza

La fuente de los recuerdos es `<directorio de datos>/memory`, que en la
instalación principal es `D:\Alice Continuum\data\memory`. El índice y el
**Mapa de la memoria** muestran esa ruta de forma explícita. La sincronización
consulta los almacenes de datos; no lee módulos TypeScript para crear recuerdos.

`Memoria sincronizada/` contiene una vista de los datos del propietario:

- Recuerdos de `memory/records.json`, con sus estados y procedencia.
- Selecciones de `memory/automatic-v1.json`, distinguiendo activas y retiradas.
- Hechos del perfil en `memory/owner-profile.json`.
- Notas existentes de `memory/notes/`, conservando su estructura relativa.
- Un mapa del almacenamiento real de `data/memory/`, con la función de cada fuente.

`records.json` es el almacén de registros actual. `sessions.json` corresponde al
formato anterior; Alice lo valida y migra sólo cuando falta `records.json`.
La vista no importa ambos como recuerdos nuevos ni convierte auditorías,
respaldos o revisiones en conocimiento adicional.

Los archivos JSON y las notas anteriores siguen siendo los originales.
La sincronización no modifica recuerdos, permisos, pesos de modelos ni la
selección del contexto de conversación. No exporta claves, auditorías, respaldos
ni el historial completo de diálogos.

Los recuerdos archivados, en conflicto, suprimidos, en reposo o retirados se
identifican como tales en esta vista para el propietario. Su presencia en
Obsidian no los habilita para la conversación de Alice.

## Actualización

El servidor Vite que utiliza el lanzador inicia la sincronización y vuelve a
comprobar las fuentes cada dos segundos. Al cerrar el servidor, se detiene.
La vista puede tardar un ciclo en reflejar un cambio guardado por Alice.

En una bóveda anterior, la primera sincronización migra `Alice (sincronizado)/`
a `Memoria sincronizada/` y actualiza los enlaces de `Inicio.md`. Comprueba el
marcador, el manifiesto y las huellas antes de mover la carpeta. Si coexisten
ambas carpetas o hay una edición manual dentro de la proyección, la sincronización
se detiene y conserva las notas. Revisá los enlaces de otras notas si usaban la
ruta anterior.

Desde la raíz del proyecto:

```powershell
npm run obsidian:sync
npm run obsidian:watch
```

El primer comando actualiza una vez; el segundo mantiene un observador hasta
cerrarlo con Ctrl+C. No es necesario ejecutar el observador manual cuando ya
está activo el servidor del lanzador. Una aplicación empaquetada que no utiliza
Vite requiere ejecutar el comando de sincronización o el observador por separado.

También se pueden seleccionar explícitamente el proyecto y los datos:

```powershell
node scripts/obsidian/sync.mjs --project-root "D:\Alice Continuum" --data-root "D:\Alice Continuum\data"
```

## Formateo manual con Python

Con Alice y cualquier observador de Obsidian cerrados, desde la raíz:

```powershell
npm run obsidian:sync:python
```

Este comando **actualiza la bóveda administrada**, como `obsidian:sync`.
Python sólo produce el Markdown de los recuerdos registrados, automáticos y
del perfil; Node conserva las validaciones, rutas, índices, notas de autoestudio,
conflictos y escrituras. Los JSON canónicos y las notas manuales se conservan.
La salida muestra `recordFormatter: "python"`. Con cero registros no se inicia
ningún proceso Python.

Para probar con una raíz de datos aislada, seleccionar su ruta absoluta:

```powershell
npm run obsidian:sync:python -- --data-root 'D:\Alice Prueba\data'
```

Usa el Python de `runtime/venv/Scripts/python.exe` en Windows o
`runtime/venv-linux/bin/python` en Linux. `ALICE_PYTHON_BIN` permite elegir otro
ejecutable mediante una ruta absoluta. El formateador no requiere PyMuPDF ni
paquetes adicionales. La distribución de Python en instaladores sigue pendiente.

Se procesa un lote de hasta 1.000 notas a la vez, sin servidor permanente.
Cada lote admite 8 MiB de entrada, 32 MiB de salida y diez segundos. Una ausencia,
fallo, cancelación o respuesta inválida del adaptador detiene la preparación
antes de escribir; el modo solicitado no cambia silenciosamente a Node.
El formato técnico JSON sigue serializándose en Node para conservar su
representación exacta, incluidos números y Unicode.

La vigilancia automática continúa con Node y `--watch --formatter python` se
rechaza. La medición del ensayo mostró más latencia al iniciar Python; este modo
es una opción por lotes, no una mejora de velocidad demostrada.
Ver [paridad, pruebas y mediciones](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/NODE_PYTHON_OBSIDIAN_REPORT_2026-11-15.md).

## Ediciones y conflictos

La sincronización es de **Alice hacia Obsidian**. Las correcciones operativas se
hacen en Alice. Una nota nueva escrita en Obsidian aún no se importa a su memoria
ni se usa automáticamente para responder.

Las notas manuales se guardan fuera de `Memoria sincronizada/`. Los archivos
administrados tienen un manifiesto de huellas; si se modifica uno a mano, la
sincronización informa un conflicto y conserva la edición. Mover la nota editada
fuera de esa carpeta y volver a sincronizar para regenerar la vista. Hasta
resolver el conflicto, la vista puede contener datos anteriores.

No retirar el manifiesto o el marcador para forzar un reemplazo. Ante un error
de lectura o un formato inválido, corregir la fuente mediante las herramientas
de Alice y volver a ejecutar la sincronización. Consultar los mensajes del
lanzador o del comando; los errores no imprimen el texto de los recuerdos.

La bóveda permanece excluida de Git junto con los demás datos privados. Incluirla
en los respaldos personales; el manifiesto sirve para sincronizar, no como copia
de seguridad.

Al actualizar una bóveda creada con el mapa de código anterior, la sincronización
retira únicamente las notas generadas que todavía coincidan con su manifiesto.
Si fueron editadas a mano, conserva el conflicto para proteger esos cambios.
Las notas personales y la configuración de Obsidian se mantienen.

## Verificación de la integración

```powershell
npm run test:obsidian
```

Las pruebas usan datos sintéticos aislados. Comprueban actualización, estados,
borrado de copias obsoletas, conservación de fuentes y notas manuales, conflictos
y límites de rutas. La revisión visual de la bóveda se realiza en Obsidian.
