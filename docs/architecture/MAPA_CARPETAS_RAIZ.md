# Mapa de las carpetas de la raíz

La raíz es `D:\NYXIA` en esta instalación. Las rutas son relativas a
ella y los comandos se ejecutan desde allí. Este mapa distingue archivos del
proyecto, datos privados y resultados regenerables; mover una carpeta exige
revisar sus consumidores y probarlos antes de cambiarla.

| Carpeta | Función y tratamiento |
|---|---|
| `Frontend/` | Workspace de interfaz: `src/`, estilos, iconos, recursos públicos, entrada/configuración Vite/TypeScript y `crates/dioxus-ui/` con Rust/Dioxus. Su `dist/` es regenerable. |
| `Backend/` | `src-tauri/` contiene la aplicación nativa, memoria y configuración Tauri. `src-tauri/src/tools/` reúne herramientas invocadas por la app, como aritmética y lectura de documentos. `adapters/` conserva los adaptadores Python de la aplicación. |
| `evals/` | Evaluaciones reproducibles de memoria e inferencia, métricas R8 y casos ficticios de prueba. Los resultados generados quedan en `runtime/artifacts/`. |
| `scripts/` | Instalación y arranque (`bootstrap/`), compilación (`dioxus/`), respaldos (`backups/`), proyección de memoria (`obsidian/`) y pruebas de integración (`testing/`). Las rutas antiguas documentadas de evaluación delegan a `evals/`. |
| `docs/` | Manuales, guías operativas y contratos técnicos vigentes. El [índice](../README.md) incluye el acceso al archivo histórico. |
| `data/` | Memoria, conversación, auditorías y bóveda Obsidian privadas. El contenido no se publica en Git. La raíz de datos se resuelve con `NYXIA_DATA_DIR`, luego `ALICE_DATA_DIR` y después la carpeta predeterminada del lanzador. |
| `runtime/` | Configuración y recursos instalados; `artifacts/` para pruebas, `cache/` para cachés, `archives/` para recuperaciones, `drafts/` para originales de trabajo y `maintenance/` para intervenciones puntuales. Algunas guías están versionadas. |
| `experiments/` | Ensayos privados separados del producto principal. Se excluyen de Git; el respaldo recupera sus fuentes aplicando las exclusiones documentadas. |
| `.github/` | Flujos de integración y comprobaciones del repositorio. |
| `.cargo/` | Configuración de Cargo y ubicación del directorio de compilación. |
| `.git/` | Historial y configuración local del repositorio. |
| `node_modules/` | Dependencias npm compartidas del workspace; regenerables y excluidas de Git. No son código propio ni se borran durante una ejecución. |
| `.cargo-target/` | Resultados y caché de compilación Rust; regenerables, excluidos de Git. |

Los lanzadores y los manifiestos de coordinación npm permanecen en la raíz.
Vite, TypeScript y la entrada HTML viven en `Frontend/`; las herramientas comunes
`.cargo/`, `.node-version` y `rust-toolchain.toml` siguen en la raíz. Hay un único
`package-lock.json`; las dependencias de interfaz están declaradas en
`Frontend/package.json`. Los comandos habituales desde la raíz delegan al workspace.
No debe borrarse una carpeta generada durante una ejecución. Antes de limpiar
archivos privados o mover código, comprobar sus referencias y el respaldo.

## Recorrido de la memoria

```mermaid
flowchart LR
    UI["Interfaz · Frontend/"] -->|"Comandos Tauri por el puente TypeScript"| Core["Núcleo nativo · Backend/src-tauri/"]
    Core -->|"Lee y guarda"| Data["Memoria original · data/memory/"]
    Data -->|"Proyección en Markdown · scripts/obsidian/"| Vault["Consulta · data/obsidian/Memoria sincronizada/"]
    Home["Inicio.md de la bóveda"] --> Vault
    Home --> Guides["Documentación de consulta · Guías/"]
```

Las guías de [`runtime/`](../../runtime/README.md) y [`data/`](../../data/README.md)
explican sus ubicaciones y límites. La [revisión del 15 de noviembre](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/LOCAL_DATA_ORGANIZATION_REPORT_2026-11-15.md)
reubicó evidencias y auxiliares; mantuvo los datos operativos, modelos, entornos
y herramientas en sus rutas activas. Las nuevas pruebas Dioxus escriben en
`runtime/artifacts/dioxus/{browser,native}/`. Los scripts privados de
`runtime/maintenance/` son históricos y requieren revisar rutas antes de reutilizarlos.

El [mapa del backend](../../Backend/README.md#de-la-orden-a-la-reproducción) muestra
cómo se conectan la transcripción, Conversación y la reproducción de medios.

## Iconos de la interfaz

- `Frontend/crates/dioxus-ui/src/navigation_ui.rs` carga los SVG de
  `Frontend/icons/` para las pestañas de los núcleos cognitivo y de gobernanza.
- `Frontend/src/core/navigation/routes.ts` importa los cinco SVG de cámara y los
  entrega a `volume_page_ui.rs` para los controles de Volumen cognitivo.
- Las vistas reciben los SVG durante la compilación. Los componentes React
  anteriores están disponibles en el historial de Git.

## Verificación de rutas

Las pruebas comprueban las rutas de recursos literales compilados por Rust,
incluyendo módulos que no se ejecutan en Windows, y la renderización de iconos
de navegación. Las pruebas de respaldo y Obsidian usan datos ficticios y raíces
aisladas; no sustituyen una prueba de la instalación personal ni del micrófono.
La copia de seguridad verificada incluye código, datos y los elementos privados
permitidos por su política; no equivale a una copia fuera del disco D:.

El recorrido de asociaciones se comprueba en `scripts/testing/desktop/dioxus-native-smoke.mjs`
y las revisiones, la vigencia de fuentes y la privacidad de citas se prueban en
`Backend/src-tauri/src/knowledge_graph/associations.rs`. Los controles del motor
local se verifican en el recorrido Dioxus de Conversación y Configuración en
`scripts/testing/desktop/conversation-design-smoke.mjs`.

## Pruebas por función

| Carpeta | Contenido |
|---|---|
| `scripts/testing/desktop/` | Interfaz en Edge y Tauri, arranque de Ubuntu, documentos y controles de reproducción en Linux. |
| `scripts/testing/voice/` | Captura y transcripción, prueba de WebKit y muestras sintéticas locales en `.fixtures/`. |
| `scripts/testing/repository/` | Identidad, privacidad, recursos Rust y restricciones de acceso de Vite. |
| `evals/inference/` | Evaluaciones de Gemma y llama.cpp, lector de prompts de Rust y auxiliares del motor en `support/`. |
| `evals/memory/` | Recuperación de lecciones, uso y atribución de recuerdos y generación de informes en `r8/`. |
| `evals/fixtures/` | Casos ficticios versionados que consumen pruebas como la de varianza sin especificar. |

Los comandos de npm siguen disponibles desde la raíz. `scripts/bootstrap/install/`
agrupa la instalación de Whisper, los enlaces nativos de Node para Linux, el
acceso directo de Ubuntu y la configuración de Fish. `scripts/bootstrap/`
conserva los puntos de arranque que usan los lanzadores y el acceso directo.

## Orden y limpieza del 28 de noviembre

- `data/obsidian/Memoria sincronizada/` reúne la proyección que estaba en
  `Alice (sincronizado)/`. Se actualizaron el inicio, los enlaces y el espacio de
  trabajo de la bóveda local. Se verificaron 74 notas, 73 destinos de enlaces y
  la integridad de los 38 archivos de `data/memory/`.
- Las cinco guías de la bóveda local quedaron en `Guías/`, enlazadas desde
  `Inicio.md`. La antigua nota `Memoria de Alice.md` pasó a llamarse
  `Almacenamiento de Nyxia.md`. Se conservaron `Plantillas/`, `Adjuntos/` y la
  configuración de Obsidian.
- Las cachés anteriores de npm y compilación de Node de `runtime/artifacts/`
  se ubicaron en `runtime/cache/` antes de vaciarla. Se conservó el registro de
  la revisión de iconos en `runtime/artifacts/organization/2026-11-28/` y se
  retiró la salida temporal de comprobación de Tauri.
- Se retiraron el registro temporal de la generación de iconos Tauri y una
  captura duplicada con la misma huella SHA-256 que la copia conservada.
  Las pruebas de Edge descartan su perfil temporal al cerrar y conservan las
  capturas y los diagnósticos.
