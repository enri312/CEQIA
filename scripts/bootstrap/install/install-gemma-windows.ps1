param([switch] $RuntimeOnly)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$inference = $env:CEQIA_INFERENCE_HOME
if (-not $inference) { $inference = $env:ALICE_INFERENCE_HOME }
if (-not $inference) {
    $inference = @('D:\CEQIA-model-evaluation') |
        Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
}
if (-not $inference) { $inference = Join-Path $root 'runtime\inference' }
if ($inference -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)') {
    throw 'CEQIA_INFERENCE_HOME debe contener una ruta absoluta.'
}
$inference = [IO.Path]::GetFullPath($inference).TrimEnd('\') + '\'
$runtime = Join-Path $inference 'runtimes\llama-b13368'
$bin = Join-Path $runtime 'bin'
$model = Join-Path $inference 'models\gemma4-e2b\gemma-4-E2B-it-Q4_K_M.gguf'
$release = 'https://github.com/ggml-org/llama.cpp/releases/download/b13368'
$modelUrl = 'https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/0314792d7f1f7e229411f620751375812bb9faf2/gemma-4-E2B-it-Q4_K_M.gguf'
$packages = @(
    @{ Name = 'llama-b13368-bin-win-cuda-12.4-x64.zip'; Size = 389543210; Hash = '3295675782a69300436556f588fc56c3bd09200c6c9a259aca1114c0bcd56654' },
    @{ Name = 'cudart-llama-bin-win-cuda-12.4-x64.zip'; Size = 391443627; Hash = '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6' }
)
$requiredFiles = @('llama-server.exe', 'llama-server-impl.dll', 'llama.dll', 'ggml.dll', 'ggml-base.dll',
    'ggml-cpu-x64.dll', 'ggml-cuda.dll', 'mtmd.dll', 'cublas64_12.dll', 'cublasLt64_12.dll', 'cudart64_12.dll')
$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $node) { throw 'Instalá Node.js antes de preparar Gemma.' }

function Assert-Hash([string] $Path, [string] $Sha256) {
    $stream = [IO.File]::OpenRead($Path)
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $actual = [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-', '') }
    finally { $stream.Dispose(); $hasher.Dispose() }
    if ($actual -ne $Sha256) {
        throw "SHA-256 incorrecto en $Path. Revisá el archivo y apartalo antes de volver a intentar."
    }
}

function Receive-VerifiedFile([string] $Destination, [string] $Url, [long] $Size, [string] $Sha256) {
    if (Test-Path -LiteralPath $Destination) {
        Assert-Hash $Destination $Sha256
        Write-Host "[CEQIA] Ya verificado: $([IO.Path]::GetFileName($Destination))"
        return
    }
    $partial = "$Destination.part"
    Write-Host "[CEQIA] Preparando $([IO.Path]::GetFileName($Destination)). Tamaño: $Size bytes."
    & $node.Source (Join-Path $PSScriptRoot 'resume-download.mjs') $partial $Url $Size
    if ($LASTEXITCODE -ne 0) { throw 'Descarga interrumpida. Repetí --prepare-gemma para continuar.' }
    Assert-Hash $partial $Sha256
    [IO.File]::Move($partial, $Destination)
}

function Assert-EngineFiles([string] $Directory) {
    foreach ($file in $requiredFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $Directory $file) -PathType Leaf)) {
            throw "El motor de $Directory está incompleto. Falta $file. Apartá esa carpeta para volver a prepararlo."
        }
    }
}

$sha = [Security.Cryptography.SHA256]::Create()
try { $id = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($inference.ToUpperInvariant()))).Replace('-', '') }
finally { $sha.Dispose() }
$mutex = [Threading.Mutex]::new($false, "Local\Nyxia-Gemma-$id")
$locked = $false
try {
    try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw 'Otra preparación de Gemma ya está usando esta carpeta.' }
    Write-Host "[CEQIA] Gemma Solo texto (Windows x64, CUDA 12.4) en $inference"
    [IO.Directory]::CreateDirectory($runtime) | Out-Null
    if (-not $RuntimeOnly) {
        [IO.Directory]::CreateDirectory((Split-Path -Parent $model)) | Out-Null
        Receive-VerifiedFile $model $modelUrl 3106738272 '740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8'
    }
    if (Test-Path -LiteralPath $bin) {
        Assert-EngineFiles $bin
        Write-Host '[CEQIA] Motor existente completo.'
    } else {
        foreach ($package in $packages) {
            Receive-VerifiedFile (Join-Path $runtime $package.Name) "$release/$($package.Name)" $package.Size $package.Hash
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $staging = Join-Path $runtime ("bin.pending-" + [Guid]::NewGuid().ToString('N'))
        try {
            foreach ($package in $packages) {
                [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $runtime $package.Name), $staging)
            }
            Assert-EngineFiles $staging
            [IO.Directory]::Move($staging, $bin)
        } finally {
            if (Test-Path -LiteralPath $staging -PathType Container) {
                $absolute = (Resolve-Path -LiteralPath $staging).ProviderPath
                if ([IO.Path]::GetDirectoryName($absolute) -eq $runtime -and [IO.Path]::GetFileName($absolute) -match '^bin\.pending-[0-9a-f]{32}$') {
                    Remove-Item -LiteralPath $absolute -Recurse -Force
                }
            }
        }
        Write-Host '[CEQIA] Motor CUDA instalado desde paquetes verificados.'
    }
    if ($RuntimeOnly) { return }
    Write-Host '[CEQIA] Listo. Abrí CEQIA y elegí Configuración → Iniciar solo texto.'
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
