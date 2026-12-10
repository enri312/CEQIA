# Abrir Nyxia en Windows

## Primera instalación

1. Instalá Node.js y npm en las versiones del proyecto, Rust mediante rustup, las herramientas de C++ de Visual Studio y el runtime WebView2. [Versiones del proyecto](../../README.md).
2. Abrí PowerShell en la carpeta que contiene `Iniciar Nyxia.cmd` y ejecutá `npm ci`.
3. Comprobá el entorno y abrí Nyxia.

```powershell
& '.\Iniciar Nyxia.cmd' --check
& '.\Iniciar Nyxia.cmd'
```

En la consola, `[NYXIA]` anuncia el respaldo inicial. El primer inicio compila la aplicación. En las siguientes sesiones basta con abrir el archivo `.cmd`. Cuando veas el Dashboard, entrá en **Conversación** y comprobá que haya un proveedor listo. [Configurar un modelo, la voz y el primer mensaje](03-conversacion-y-voz.md).

`--help` muestra el uso. `--check` revisa versiones, dependencias, el puerto
5173 y la correspondencia entre las fuentes y el WASM de Dioxus. Termina sin
abrir Nyxia, iniciar Ollama ni preparar respaldos. Devuelve `0` si el entorno está
listo, `10` si hay una instancia del mismo checkout y `1` si falla una comprobación.
Usá `--no-pause` para iniciar desde una terminal o automatización y recibir el
código de salida inmediatamente si ocurre un error. El doble clic conserva la
pausa ante un fallo para que puedas leerlo.

## Preparar Gemma Solo texto

En Windows x64 con GPU NVIDIA compatible con CUDA 12.4, ejecutá `& '.\Iniciar Nyxia.cmd' --prepare-gemma`. La preparación instala Gemma 4 E2B Q4_K_M y llama.cpp en la carpeta de inferencia. Si se interrumpe una descarga, repetí el comando. Se conserva el archivo parcial y se comprueba SHA-256 antes de publicar cada descarga. Reservá unos 5 GB libres para el modelo, los paquetes y el motor extraído.

Se usa la ruta absoluta de `ALICE_INFERENCE_HOME` cuando está configurada. Si ya existe la instalación de evaluación en D:, se usa esa misma carpeta. En una instalación nueva se usa `runtime/inference/`. Para usar los archivos preparados, abrí Nyxia y elegí **Configuración → Iniciar solo texto**. El modo de visión y audio requiere instalar el proyector por separado.

## Si el arranque se detiene

| Qué ves | Qué comprobar |
|---|---|
| Falta una dependencia | Revisá el nombre que indica el lanzador. Usá `npm ci` en la raíz para instalar las dependencias JavaScript del archivo de bloqueo. |
| Nyxia ya está abierta | Buscá la ventana o la consola de esa sesión. Si la compilación sigue en curso, esperá a que abra la ventana. |
| El puerto 5173 está ocupado | El aviso identifica el proceso y su PID si Windows los informa. Verificá a qué sesión pertenece antes de cerrarla. |
| Nyxia abre, pero el proveedor local no está listo | Instalá el motor y el modelo adecuados para tu equipo. En una instalación nueva se buscan en `runtime/inference/`. Podés elegir otra ubicación mediante una ruta absoluta en `ALICE_INFERENCE_HOME`. Los cambios de entorno se aplican al volver a abrir Nyxia. |
| Necesitás transcripción local | En PowerShell, ejecutá `& '.\scripts\bootstrap\install\install-whisper-local.ps1' -Model small`. El instalador comprueba las descargas. Para usar un modelo ya instalado, indicá su ruta absoluta en `ALICE_WHISPER_MODEL`. [Configuración de voz](03-conversacion-y-voz.md). |

## Datos de la instalación

El lanzador muestra la carpeta de datos efectiva al abrir y con `--check`. Podés elegirla con `NYXIA_DATA_DIR`, que tiene prioridad sobre el alias `ALICE_DATA_DIR`. Por defecto se usa `data/` del proyecto. En **Memoria** podés comprobar el estado del archivo local y consultar o pausar el autoestudio. La bóveda `obsidian/` está dentro de la misma carpeta de datos. [Autoestudio](06-autoestudio-al-arrancar.md) · [Obsidian](05-memoria-obsidian.md).

El lanzador programa respaldos al abrir Nyxia, cada 15 minutos y al cerrar normalmente. Comprobá el destino configurado antes de depender de esas copias. [Respaldo integral y restauración](07-respaldo-integral.md).
