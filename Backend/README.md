# Backend de Nyxia

- `src-tauri/`: aplicación Rust/Tauri, comandos nativos, memoria, permisos,
  configuración, recursos y manifiestos Cargo. Tauri sigue descubriendo este proyecto
  al iniciarse desde la raíz.
- `src-tauri/src/voice/` reúne la entrada y salida de audio, las sesiones, el
  perfil de voz, el ajuste de volumen de Spotify en Windows y la transcripción
  con Whisper o Parakeet.
- `src-tauri/src/media/` reúne la interpretación de órdenes de reproducción,
  las playlists de Spotify y el control de Spotify y YouTube por plataforma.
- `src-tauri/src/conversation/` reúne comportamiento, historial, aprendizaje,
  referencias y sesiones de visión. `cloud.rs` recibe los turnos y coordina esas
  funciones con el proveedor seleccionado.
- `src-tauri/src/tools/` reúne las herramientas nativas de aritmética y lectura
  de documentos. Tauri sigue exponiendo `preview_document` a la interfaz.
- `adapters/`: adaptadores Python con sus pruebas y requisitos. Rust incorpora
  el lector de documentos, el puente de medios de Linux y el transcriptor Parakeet.
  El formateador Obsidian se invoca desde el comando Node manual y usa sólo la
  biblioteca estándar de Python; no participa en el arranque automático.
- El procesador de informes R8 está junto a sus pruebas en
  [evals/memory/r8](../evals/memory/r8/) y se ejecuta bajo demanda desde Node.

Los datos privados no están aquí: se mantienen en `data/`, y los modelos, entornos
y recursos locales en `runtime/` o en las rutas configuradas por el propietario.
La interfaz Dioxus está en `Frontend/crates/dioxus-ui/`, porque
es una vista de la aplicación, no un servicio del backend.
El resto de la interfaz y sus recursos están en [Frontend](../Frontend/README.md).

Desde la raíz, `npm test`, `npm run build` y los lanzadores mantienen sus usos.
Para las pruebas nativas se usa `cargo test --locked --manifest-path Backend/src-tauri/Cargo.toml`.

## De la orden a la reproducción

```mermaid
flowchart LR
    Text["Texto de Conversación"] --> Dispatch["cloud.rs · recibe el turno"]
    Voice["voice/ · transcribe la toma"] -->|"Texto aceptado"| Dispatch
    Dispatch -->|"Orden de reproducción"| Media["media/actions.rs · interpreta y ejecuta la orden"]
    Media -->|"Resuelve playlists de Spotify"| Playlists["media/spotify_playlists.rs"]
    Media --> Windows["media/windows.rs · control de escritorio"]
    Media --> Linux["media/linux.rs · puente Python de Linux"]
```

`voice/spotify_volume.rs` reduce y restaura el volumen de escucha en Windows.
`linux_media.rs` resuelve permisos de captura en WebKitGTK.
