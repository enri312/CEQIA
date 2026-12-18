$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
Set-Location -LiteralPath $root
$env:CEQIA_PROJECT_ROOT = $root
$env:ALICE_PROJECT_ROOT = $root
# La configuración actual tiene prioridad sobre la de instalaciones anteriores.
foreach ($suffix in @('FISH_REFERENCE_ID','INFERENCE_HOME','LLAMA_SERVER','GEMMA_MODEL','GEMMA_PROJECTOR','WHISPER_BIN','WHISPER_MODEL','PYTHON_BIN','GPU_LAYERS','OLLAMA_ENABLED','OLLAMA_MODEL','COMPATIBLE_BASE_URL','COMPATIBLE_API_KEY','COMPATIBLE_MODEL','AVATAR_PATH','ANIMATION_DIR','YOUTUBE_PLAYLIST_URL','YOUTUBE_PLAYLIST','PARAKEET_HOME','NEMOTRON_MODEL','NEMOTRON_BIN','BACKUP_DIR','BACKUP_PRIVATE_DIRECTORY','BROWSER_BIN','BROWSER_PATH')) {
    $current = "CEQIA_$suffix"
    if ([Environment]::GetEnvironmentVariable($current,'Process')) { continue }
    $value = [Environment]::GetEnvironmentVariable($current,'User')
    if (-not $value) { $value = [Environment]::GetEnvironmentVariable("ALICE_$suffix",'Process') }
    if (-not $value) { $value = [Environment]::GetEnvironmentVariable("ALICE_$suffix",'User') }
    if ($value) { [Environment]::SetEnvironmentVariable($current,$value,'Process') }
}
$checkOnly = ($env:CEQIA_CHECK_ONLY -eq '1') -or ($env:ALICE_CHECK_ONLY -eq '1')
$launchLock = $null
$lockAcquired = $false

function Get-VitePortConflict([int] $Port) {
    $owners = @()
    try {
        $owners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop |
            Select-Object -ExpandProperty OwningProcess -Unique)
    } catch { }
    $detail = foreach ($owner in $owners) {
        $process = Get-Process -Id $owner -ErrorAction SilentlyContinue
        if ($process) { "$($process.ProcessName) (PID $owner)" }
        else { "PID $owner" }
    }
    $message = "El puerto $Port de Vite está ocupado."
    if ($detail) { $message += " En escucha: $($detail -join ', ')." }
    return "$message Revisa ese proceso antes de volver a iniciar CEQIA."
}

function Test-LocalOllama([int] $TimeoutMs = 1000) {
    $response = $null
    try {
        $request = [Net.WebRequest]::Create('http://127.0.0.1:11434/api/version')
        $request.Proxy = $null
        $request.Timeout = $TimeoutMs
        $request.ReadWriteTimeout = $TimeoutMs
        $request.KeepAlive = $false
        $request.AllowAutoRedirect = $false
        $response = $request.GetResponse()
        return [int] $response.StatusCode -eq 200
    } catch {
        return $false
    } finally {
        if ($response) { $response.Close() }
    }
}

function Start-LocalOllama($Command, $Listeners) {
    if (-not $Command) { return $false }
    $ollamaListeners = @($Listeners | Where-Object { $_.Port -eq 11434 })
    foreach ($listener in $ollamaListeners) {
        if (-not [Net.IPAddress]::IsLoopback($listener.Address)) {
            throw 'Ollama está expuesto fuera de loopback.'
        }
    }
    if (-not $env:OLLAMA_MODELS -and (Test-Path -LiteralPath 'E:\Ollama\models' -PathType Container)) {
        $env:OLLAMA_MODELS = 'E:\Ollama\models'
    }
    if (Test-LocalOllama) { return $true }
    if ($ollamaListeners.Count -gt 0) { return $false }

    $env:OLLAMA_HOST = '127.0.0.1:11434'
    $timer = [Diagnostics.Stopwatch]::StartNew()
    try {
        Start-Process -FilePath $Command.Source -ArgumentList 'serve' -WindowStyle Hidden | Out-Null
    } catch {
        Write-Host "[CEQIA] Ollama no pudo iniciarse: $($_.Exception.Message)"
        return $false
    }
    while ($timer.ElapsedMilliseconds -lt 10000) {
        $remaining = 10000 - [int] $timer.ElapsedMilliseconds
        if ($remaining -le 0) { break }
        if (Test-LocalOllama -TimeoutMs ([Math]::Min(1000, $remaining))) { return $true }
        $remaining = 10000 - [int] $timer.ElapsedMilliseconds
        if ($remaining -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(250, $remaining)) }
    }
    return $false
}

try {
    if (Test-Path -LiteralPath (Join-Path $root '.alice-restore-incomplete')) {
        throw 'Esta carpeta contiene una restauración incompleta. Restaura en un destino nuevo.'
    }

    # El mutex se libera incluso si falla la compilación o se cierra el lanzador.
    # Permanece adquirido durante el respaldo y mientras Tauri está ejecutándose.
    $hasher = [Security.Cryptography.SHA256]::Create()
    try {
        $rootHash = [BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToUpperInvariant()))).Replace('-', '')
    } finally { $hasher.Dispose() }
    # La versión anterior usa el mismo nombre para bloquear este checkout.
    $launchLock = [Threading.Mutex]::new($false, "Local\AliceLauncher-$rootHash")
    try { $lockAcquired = $launchLock.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $lockAcquired = $true }
    if (-not $lockAcquired) {
        Write-Host '[CEQIA] CEQIA ya se está iniciando o ejecutando desde esta carpeta.'
        if ($checkOnly) { exit 10 }
        exit 0
    }

    $rootPrefix = $root.TrimEnd('\') + '\'
    foreach ($process in @(Get-Process -Name 'ceqia','ceqia-desktop','nyxia','nyxia-desktop','alice-continuum','alice-cognitive-core' -ErrorAction SilentlyContinue)) {
        $processPath = $null
        try { $processPath = $process.Path } catch { continue }
        if ($processPath -and [IO.Path]::GetFullPath($processPath).StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
            Write-Host "[CEQIA] CEQIA ya está abierta desde esta carpeta (PID $($process.Id))."
            if ($checkOnly) { exit 10 }
            exit 0
        }
    }

    $vitePort = 5173
    # Una consulta .NET sirve para Vite y Ollama. Se consulta el PID sólo si hay conflicto.
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($listeners.Port -contains $vitePort) { throw (Get-VitePortConflict -Port $vitePort) }

    $dataPath = $env:CEQIA_DATA_DIR
    if (-not $dataPath) { $dataPath = $env:NYXIA_DATA_DIR }
    if (-not $dataPath) { $dataPath = $env:ALICE_DATA_DIR }
    if (-not $dataPath) { $dataPath = Join-Path $root 'data' }
    if (-not [IO.Path]::IsPathRooted($dataPath)) { $dataPath = Join-Path $root $dataPath }
    $env:CEQIA_DATA_DIR = [IO.Path]::GetFullPath($dataPath)
    $env:ALICE_DATA_DIR = $env:CEQIA_DATA_DIR
    if ((Test-Path -LiteralPath $env:CEQIA_DATA_DIR) -and -not (Test-Path -LiteralPath $env:CEQIA_DATA_DIR -PathType Container)) {
        throw 'La ruta de datos es un archivo, no una carpeta.'
    }
    $env:CARGO_TARGET_DIR = Join-Path $root '.cargo-target'
    Write-Host "[CEQIA] Proyecto : $root"
    Write-Host "[CEQIA] Datos    : $env:CEQIA_DATA_DIR"
    Write-Host "[CEQIA] Caché    : $env:CARGO_TARGET_DIR"
    Write-Host ''

    $nodeVersionFile = Join-Path $root '.node-version'
    if (Test-Path -LiteralPath $nodeVersionFile -PathType Leaf) {
        $requiredNode = (Get-Content -LiteralPath $nodeVersionFile -Raw).Trim()
        $portableNode = Join-Path $env:LOCALAPPDATA "Programs\CeqiaNode\node-v$requiredNode-win-x64"
        if (Test-Path -LiteralPath (Join-Path $portableNode 'node.exe') -PathType Leaf) {
            $env:PATH = "$portableNode;$env:PATH"
        }
    }
    $node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $npm = Get-Command npm -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $cargo = Get-Command cargo -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $node) { throw 'No se encontró Node.js en PATH. Instala la versión indicada en .node-version.' }
    if (-not $npm) { throw 'No se encontró npm en PATH. Revisa la instalación de Node.js.' }
    if (-not $cargo) { throw 'No se encontró Rust/Cargo en PATH. Instala Rust con rustup y abre una nueva consola.' }
    & $node.Source -e "const [major, minor] = process.versions.node.split('.').map(Number); if (major !== 26 || minor < 13) process.exit(1); console.log('[CEQIA] Node     : ' + process.version);"
    if ($LASTEXITCODE -ne 0) { throw 'CEQIA requiere Node 26.13 o superior de la rama 26.' }
    $npmVersion = & $npm.Source --version
    if ($LASTEXITCODE -ne 0 -or "$npmVersion" -notmatch '^\d+\.\d+\.\d+$' -or [version] "$npmVersion" -lt [version] '11.20.0') {
        throw 'CEQIA requiere npm 11.20.0 o superior.'
    }
    Write-Host "[CEQIA] npm      : $npmVersion"
    $cargoVersion = & $cargo.Source --version
    if ($LASTEXITCODE -ne 0) { throw 'Rust/Cargo no pudo comprobar su versión.' }
    Write-Host "[CEQIA] Cargo    : $cargoVersion"
    Write-Host ''

    foreach ($requiredFile in @('package.json', 'node_modules\.bin\vite.cmd', 'node_modules\.bin\tauri.cmd', 'node_modules\@tauri-apps\cli\tauri.js', 'scripts\backups\cli.mjs')) {
        if (-not (Test-Path -LiteralPath (Join-Path $root $requiredFile) -PathType Leaf)) {
            throw "Falta $requiredFile. Comprueba la carpeta del proyecto y ejecuta npm ci para instalar dependencias."
        }
    }

    & $node.Source (Join-Path $root 'scripts\dioxus\build-state-controls.mjs') --check
    if ($LASTEXITCODE -ne 0) { throw 'Dioxus no está listo. Ejecuta npm run dioxus:build desde la raíz y vuelve a probar con --check.' }
    if ($checkOnly) {
        Write-Host '[CEQIA] Verificación del entorno de desarrollo completada.'
        Write-Host '[CEQIA] No se han comprobado modelos, micrófono, voz ni proveedores.'
        exit 0
    }

    [IO.Directory]::CreateDirectory($env:ALICE_DATA_DIR) | Out-Null
    $ollama = Get-Command ollama -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (Start-LocalOllama -Command $ollama -Listeners $listeners) {
        Write-Host '[CEQIA] Ollama   : LISTO en 127.0.0.1:11434'
    } else {
        Write-Host '[CEQIA] Ollama   : NO DISPONIBLE; Gemma local y los demás proveedores se comprueban dentro de CEQIA.'
    }
    Write-Host ''
    Write-Host '[CEQIA] Preparando el respaldo inicial y el arranque de escritorio...'
    Write-Host '[CEQIA] Para detenerla, cierra la ventana de CEQIA o presiona Ctrl+C aquí.'
    Write-Host ''
    & $node.Source (Join-Path $root 'scripts\backups\cli.mjs') run
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0) { Write-Host "[CEQIA] El inicio terminó con el código $exitCode. Revisa el último mensaje mostrado arriba." }
    exit $exitCode
} catch {
    [Console]::Error.WriteLine("[CEQIA] ERROR: $($_.Exception.Message)")
    exit 1
} finally {
    if ($lockAcquired) { $launchLock.ReleaseMutex() }
    if ($launchLock) { $launchLock.Dispose() }
}
