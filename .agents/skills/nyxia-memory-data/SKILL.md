---
name: nyxia-memory-data
description: Revisa la persistencia de Nyxia, la proyección de Obsidian y las copias locales. Usala para recuerdos ausentes, rutas de datos, migraciones de almacenamiento o recuperación de respaldos.
---

# Trabajar con la memoria y los datos locales

- Confirmá el checkout activo y la raíz efectiva de datos antes de tocar rutas. En Windows el lanzador resuelve `NYXIA_DATA_DIR`, luego `ALICE_DATA_DIR` y después `data/`. `Iniciar Nyxia.cmd --check` muestra la ruta efectiva. En esta instalación usá D: para respaldos, restauraciones y temporales.
- Al investigar recuerdos ausentes, seguí la ruta desde el almacén hasta la pantalla. `memory/records.json` es canónico, `memory/sessions.json` es heredado y `obsidian/Memoria sincronizada/` es una proyección. Identificá por separado estado de lectura, filtro de la vista y disponibilidad del recuerdo para conversación. Consultá la [guía de Obsidian](../../../docs/runbooks/05-memoria-obsidian.md) para conocer los archivos de origen y el manejo de notas manuales.
- Probá cambios de esquema y sincronización con datos ficticios y rutas aisladas. `npm run test:obsidian` comprueba la proyección y `npm run test:backup` cubre respaldo y restauración. Una proyección correcta sólo verifica la vista de Obsidian. Para comprobar lectura y cambios reales de Memoria en Tauri, usá el ensayo nativo con datos separados.
- En una restauración solicitada, seguí la [guía de respaldo integral](../../../docs/runbooks/07-respaldo-integral.md). Verificá la copia y restaurá en una carpeta nueva mediante la CLI. Revisá la integridad y la ruta de datos antes de abrirla. Conservá las credenciales recuperadas para revisión del propietario.
