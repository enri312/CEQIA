---
name: nyxia-dioxus
description: Modifica y verifica las pantallas, rutas, controles e iconos de Nyxia en Dioxus. Usala para cambios de interfaz o fallos de arranque relacionados con el módulo WASM.
---

# Trabajar en la interfaz de Nyxia

- Ubicá la pantalla en `Frontend/src/core/navigation/routes.ts`. La vista y sus modelos están en `Frontend/crates/dioxus-ui/src`. El transporte TypeScript conecta la vista con Tauri y el estado de la sesión. Revisá ambos lados cuando cambie un control, evento o payload.
- Conservá las rutas, iconos y acciones que el usuario quiera mantener. En una reorganización, ubica las preferencias persistentes en Configuración y deja en cada pantalla los controles necesarios para la tarea actual. Comprueba el estado compartido al salir y volver, especialmente borradores, preferencias y permisos del turno.
- Regenerá el WASM al cambiar fuentes del crate o SVG incrustados en `navigation_ui.rs`. Si el árbol contiene iconos u otras entradas de compilación modificadas fuera de tu tarea, consultá el [procedimiento de compilación separada](references/wasm.md).
- Usá `npm run build` y `Iniciar Nyxia.cmd --check` para comprobar compilación y entorno. Si el cambio afecta apertura, navegación o IPC, serví el build con `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort` y ejecutá `npm run test:dioxus:native` en Windows. La prueba usa datos ficticios y necesita que el ejecutable del proyecto esté libre. `npm run test:conversation:browser` cubre la interfaz con IPC simulado, incluidos tamaños estrechos.

Para localizar scripts, componentes y pruebas existentes, consultá el [mapa de carpetas](../../../docs/architecture/MAPA_CARPETAS_RAIZ.md). Informá por separado el resultado de la compilación y el de la ventana nativa.
