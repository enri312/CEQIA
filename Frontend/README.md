# Frontend de Alice Continuum

Workspace de la interfaz. `src/main.ts` arranca la raíz Dioxus desde
`crates/dioxus-ui/src/app.rs`. Los adaptadores TypeScript conectan sus
pantallas y mantienen disponibles los reintentos si falla WebAssembly.

| Ruta | Contenido |
|---|---|
| `src/` | Entrada, navegación, pantallas, componentes, estilos, contratos y lógica TypeScript existente. |
| `crates/dioxus-ui/` | Raíz de la aplicación, sesiones compartidas y vistas Rust/Dioxus. |
| `src/dioxus/dioxus-ui/pkg/` | WASM y bindings versionados, verificados contra las fuentes. |
| `src/Legacy/` | Entrada anterior, vistas React y pruebas históricas con configuración JSX propia. |
| `icons/` | Catálogo SVG consumido por la interfaz. Los iconos nativos de Tauri siguen en el backend. |
| `public/` | Recursos estáticos y licencias, publicados en las mismas URL que antes. |
| `dist/` | Build regenerable que Tauri utiliza; excluido de Git. |
| `vite.config.ts`, `tsconfig*.json`, `index.html` | Configuración y entrada de la interfaz. |

Desde la raíz del repositorio se mantienen los comandos:

```powershell
npm ci
npm run dev
npm run build
npm test
```

La raíz coordina el workspace npm; `package-lock.json` y las dependencias
compartidas en `node_modules/` permanecen allí. Las dependencias de interfaz se
declaran en este `package.json`; Tauri y las pruebas integrales se coordinan desde
el manifiesto raíz. No hay un segundo lockfile que sincronizar.
Vite también puede mantener caché regenerable en `Frontend/node_modules/.vite/`.

`npm run dioxus:check` y `npm run dioxus:build` se ejecutan desde la raíz.
Los scripts de aceptación de navegador y Tauri están en `scripts/testing/desktop/`.

## Retiro de Legacy

La entrada activa `src/main.ts` arranca Dioxus. Los archivos de `src/Legacy/`
quedan fuera de la compilación TypeScript de la app. Vitest aún ejecuta
diez archivos de pruebas de esas vistas. El
[piloto histórico de sesión de voz](../scripts/testing/voice/conversation-session-pilot/client.tsx)
todavía importa `HandsFreeVoice` desde `Legacy`. Para retirar la carpeta
del repositorio hay que sustituir o retirar ese piloto y revisar qué casos
de sus pruebas históricas necesitan cobertura en la implementación activa.

La prueba del 29 de noviembre de 2026 compiló una copia del Frontend sin
`Legacy` y la abrió en Tauri con datos aislados. Pasaron los recorridos de
navegación, Memoria y consolidación. En esa misma copia, al compilar el piloto
histórico de voz, Vite confirmó que faltaba su importación de `HandsFreeVoice`.

Si el arranque avisa que el WASM no corresponde a las fuentes, ejecutá
`npm run dioxus:build` con el target Rust `wasm32-unknown-unknown` y
`wasm-bindgen` 0.2.105 disponibles. El script permite apuntar a instalaciones
locales con `--rust-root` y `--bindgen`. `Iniciar Nyxia.cmd --check` comprueba
el entorno y los artefactos sin abrir la aplicación.

Los datos, Obsidian, modelos, credenciales, configuración privada y ensayos no
pertenecen a este workspace: conservan sus ubicaciones en `data/`, `runtime/` y
`experiments/`. El servidor Vite mantiene bloqueados esos directorios, incluso
cuando las dependencias npm se comparten con la raíz.

Actividad usa la sesión compartida de Rust. Las recuperaciones de Flujo, Estado
y controles y relaciones entre recuerdos se cargan al fallar WebAssembly y
mantienen sus selecciones, borradores y confirmaciones según la vista. React y
React DOM son dependencias de desarrollo de las pruebas históricas.
[Inventario de la migración](../docs/architecture/DIOXUS_MIGRATION_STATUS.md).

## Iconos

Editá los SVG funcionales en [`icons/`](icons/). Si cambiás un icono incluido en
el módulo de Dioxus, ejecutá `npm run dioxus:build` desde la raíz y comprobá el
resultado con `npm run dioxus:check`.

La compilación usa el objetivo `wasm32-unknown-unknown` de Rust y
`wasm-bindgen` 0.2.105. Si la caché local de Cargo todavía está vacía,
`npm run dioxus:build -- --online` descarga las dependencias al preparar el entorno.

Si cambia `icons/app-alice.svg`, actualizá su copia en `public/favicon.svg` y
generá los formatos nativos desde la raíz con
`npm run tauri -- icon Frontend/icons/app-alice.svg --output runtime/artifacts/iconos-tauri`.
Revisá el resultado y copiá los archivos de escritorio desde el directorio de
salida a `Backend/src-tauri/icons/`. Android conserva los dos iconos de lanzador
de 72 × 72 píxeles de `mipmap-hdpi`.
