$ErrorActionPreference = 'Stop'
$evalProjectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$absoluteWindowsPath = '^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)'
$evalInferenceHome = $env:ALICE_INFERENCE_HOME
if (-not $evalInferenceHome) {
    $evalInferenceHome = 'D:\Nyxia-model-evaluation', 'D:\Alice-model-evaluation' |
        Where-Object { Test-Path -LiteralPath $_ -PathType Container } |
        Select-Object -First 1
    if (-not $evalInferenceHome) { $evalInferenceHome = Join-Path $evalProjectRoot 'runtime/inference' }
}
if ($evalInferenceHome -notmatch $absoluteWindowsPath) {
    throw 'ALICE_INFERENCE_HOME debe contener una ruta absoluta.'
}

$evalResources = @{
    ALICE_LLAMA_SERVER = 'runtimes/llama-b10809/bin/llama-server.exe'
    ALICE_GEMMA_MODEL = 'models/gemma4-e2b/gemma-4-E2B-it-Q4_K_M.gguf'
    ALICE_GEMMA_PROJECTOR = 'models/gemma4-e2b/mmproj-F16.gguf'
}
foreach ($resource in @($evalResources.Keys)) {
    $configuredPath = [Environment]::GetEnvironmentVariable($resource)
    if (-not $configuredPath) { $configuredPath = Join-Path $evalInferenceHome $evalResources[$resource] }
    if ($configuredPath -notmatch $absoluteWindowsPath -or
        -not (Test-Path -LiteralPath $configuredPath -PathType Leaf)) {
        throw "Archivo no encontrado o ruta relativa en ${resource}: $configuredPath"
    }
    $evalResources[$resource] = $configuredPath
}

if (Get-NetTCPConnection -LocalPort 18089 -State Listen -ErrorAction SilentlyContinue) { throw 'El puerto local 18089 ya está en uso.' }
if (Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue) {
    $ollama = Invoke-RestMethod 'http://127.0.0.1:11434/api/ps' -TimeoutSec 5
    if ($ollama.models.Count -gt 0) { throw 'Ollama tiene un modelo activo. Se detuvo el inicio del ensayo.' }
}

$evalLogRoot = Join-Path $evalProjectRoot 'runtime\artifacts\gemma-evaluation'
[System.IO.Directory]::CreateDirectory($evalLogRoot) | Out-Null
$evalArgs = @('-m', ('"{0}"' -f $evalResources.ALICE_GEMMA_MODEL),
    '--mmproj', ('"{0}"' -f $evalResources.ALICE_GEMMA_PROJECTOR),
    '--host','127.0.0.1','--port','18089','-c','4096','-np','1','-ngl','24',
    '--mmproj-offload','--reasoning','off','--jinja','-t','8',
    '--cors-origins','http://127.0.0.1:18089','--no-cors-credentials','--no-agent',
    '--image-min-tokens','1120','--image-max-tokens','1120')
$evalProcess = Start-Process -FilePath $evalResources.ALICE_LLAMA_SERVER -ArgumentList $evalArgs -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $evalLogRoot 'llama-stdout.log') `
    -RedirectStandardError (Join-Path $evalLogRoot 'llama-stderr.log')
Write-Output ('Evaluation process PID: ' + $evalProcess.Id)
