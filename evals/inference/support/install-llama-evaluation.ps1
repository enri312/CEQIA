$ErrorActionPreference = 'Stop'
# Use the same pinned packages as CEQIA, without downloading Gemma.
& (Join-Path $PSScriptRoot '../../../scripts/bootstrap/install/install-gemma-windows.ps1') -RuntimeOnly
