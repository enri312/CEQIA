# Abrir CEQIA en Windows

## Primera instalación

1. Instalá Node.js y npm en las versiones del proyecto, Rust mediante rustup, las herramientas de C++ de Visual Studio y el runtime WebView2. [Versiones del proyecto](../../README.md).
2. Abrí PowerShell en la carpeta que contiene `Iniciar Ceqia.cmd` y ejecutá `npm ci`.
3. Comprobá el entorno y abrí CEQIA.

```powershell
& '.\Iniciar Ceqia.cmd' --check
& '.\Iniciar Ceqia.cmd'
```

En la consola, `[CEQIA]` anuncia el respaldo inicial. El primer inicio compila la aplicación. En las siguientes sesiones basta con abrir el archivo `.cmd`. Cuando veas el Dashboard, entrá en **Conversación** y comprobá que haya un proveedor listo. [Configurar un modelo, la voz y el primer mensaje](03-conversacion-y-voz.md).

`--help` muestra el uso. `--check` revisa versiones, dependencias, el puerto
5173 y la correspondencia entre las fuentes y el WASM de Dioxus. Termina sin
abrir CEQIA, iniciar Ollama ni preparar respaldos. Devuelve `0` si el entorno está
listo, `10` si hay una instancia del mismo checkout y `1` si falla una comprobación.
Usá `--no-pause` para iniciar desde una terminal o automatización y recibir el
código de salida inmediatamente si ocurre un error. El doble clic conserva la
pausa ante un fallo para que puedas leerlo.

## Preparar Gemma Solo texto

En Windows x64 con GPU NVIDIA compatible con CUDA 12.4, ejecutá `& '.\Iniciar Ceqia.cmd' --prepare-gemma`. La preparación instala Gemma 4 E2B Q4_K_M y llama.cpp en la carpeta de inferencia. Si se interrumpe una descarga, repetí el comando. Se conserva el archivo parcial y se comprueba SHA-256 antes de publicar cada descarga. Reservá 6 GB libres para una instalación inicial o 2,3 GB adicionales para actualizar solo el motor si ya tenés Gemma.

El instalador prepara [llama.cpp v1.2.0](https://github.com/ggml-org/llama.cpp/releases/tag/v1.2.0), compilación [b13368](https://github.com/ggml-org/llama.cpp/releases/tag/b13368), en `runtimes/llama-b13368/bin`. Cerrá CEQIA antes de volver a abrirla con el motor actualizado. El backend de Windows prefiere ese ejecutable y reconoce b10809 si todavía falta el nuevo. Las carpetas de modelos, memoria y voz se conservan. Las evaluaciones apuntan a b13368 de forma predeterminada.

Para probar una reversión temporal con una instalación anterior, cerrá CEQIA y usá una nueva ventana de PowerShell. Indicá la carpeta real de inferencia en la primera línea. La variable se aplica solo a esa sesión. Al cerrarla se recupera la selección habitual.

```powershell
$homeInferencia = 'D:/CEQIA-model-evaluation'
$env:CEQIA_LLAMA_SERVER = Join-Path $homeInferencia 'runtimes/llama-b10809/bin/llama-server.exe'
if (-not (Test-Path -LiteralPath $env:CEQIA_LLAMA_SERVER -PathType Leaf)) { throw 'Falta el motor anterior' }
& '.\Iniciar Ceqia.cmd'
```

Una ruta explícita en `CEQIA_LLAMA_SERVER` tiene prioridad. Si la configuraste antes, comprobá que apunte al motor deseado. LFM3 requiere el motor nuevo y queda reservado para las evaluaciones.

Se usa la ruta absoluta de `CEQIA_INFERENCE_HOME` cuando está configurada. Si ya existe la instalación de evaluación en D:, se usa esa misma carpeta. En una instalación nueva se usa `runtime/inference/`. Para usar los archivos preparados, abrí CEQIA y elegí **Configuración → Iniciar solo texto**. El modo de visión y audio requiere instalar el proyector por separado.

## Si el arranque se detiene

| Qué ves | Qué comprobar |
|---|---|
| Falta una dependencia | Revisá el nombre que indica el lanzador. Usá `npm ci` en la raíz para instalar las dependencias JavaScript del archivo de bloqueo. |
| CEQIA ya está abierta | Buscá la ventana o la consola de esa sesión. Si la compilación sigue en curso, esperá a que abra la ventana. |
| El puerto 5173 está ocupado | El aviso identifica el proceso y su PID si Windows los informa. Verificá a qué sesión pertenece antes de cerrarla. |
| CEQIA abre, pero el proveedor local no está listo | Instalá el motor y el modelo adecuados para tu equipo. En una instalación nueva se buscan en `runtime/inference/`. Podés elegir otra ubicación mediante una ruta absoluta en `CEQIA_INFERENCE_HOME`. Los cambios de entorno se aplican al volver a abrir CEQIA. |
| Necesitás transcripción local | En PowerShell, ejecutá `& '.\scripts\bootstrap\install\install-whisper-local.ps1' -Model small`. El instalador comprueba las descargas. Para usar un modelo ya instalado, indicá su ruta absoluta en `CEQIA_WHISPER_MODEL`. [Configuración de voz](03-conversacion-y-voz.md). |

## Datos de la instalación

El lanzador muestra la carpeta de datos efectiva al abrir y con `--check`. Podés elegirla con `CEQIA_DATA_DIR`. Por defecto se usa `data/` del proyecto. En **Memoria** podés comprobar el estado del archivo local y consultar o pausar el autoestudio. La bóveda `obsidian/` está dentro de la misma carpeta de datos. [Autoestudio](06-autoestudio-al-arrancar.md) · [Obsidian](05-memoria-obsidian.md).

El lanzador programa respaldos al abrir CEQIA, cada 15 minutos y al cerrar normalmente. Comprobá el destino configurado antes de depender de esas copias. [Respaldo integral y restauración](07-respaldo-integral.md).
