@echo off
setlocal EnableExtensions DisableDelayedExpansion
if not "%~2"=="" goto :invalid
if /i "%~1"=="--help" goto :help
if /i "%~1"=="-h" goto :help
set "CEQIA_CHECK_ONLY="
set "ALICE_CHECK_ONLY="
set "CEQIA_PREPARE_GEMMA="
if /i "%~1"=="--check" goto :check
if /i "%~1"=="--no-pause" goto :noninteractive
if /i "%~1"=="--prepare-gemma" goto :prepare-gemma
if not "%~1"=="" goto :invalid
goto :run

:check
set "CEQIA_CHECK_ONLY=1"
goto :run

:prepare-gemma
set "CEQIA_PREPARE_GEMMA=1"
goto :run

:noninteractive
set "CEQIA_NO_PAUSE=1"

:run
"%SystemRoot%\System32\chcp.com" 65001 >nul
title CEQIA - Memoria, cognicion y presencia
rem Usar la ruta del lanzador sin cambiar el directorio de la consola.
set "CEQIA_SCRIPT=%~dp0scripts\bootstrap\launch-windows.ps1"
if defined CEQIA_PREPARE_GEMMA set "CEQIA_SCRIPT=%~dp0scripts\bootstrap\install\install-gemma-windows.ps1"
set "CEQIA_POWERSHELL=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
set "CEQIA_EXIT_CODE=1"
if not exist "%CEQIA_SCRIPT%" (
  >&2 echo [CEQIA] ERROR: falta el script solicitado. Abre el lanzador desde la carpeta completa del proyecto.
  goto :fatal
)
if not exist "%CEQIA_POWERSHELL%" (
  >&2 echo [CEQIA] ERROR: no se encontro Windows PowerShell.
  goto :fatal
)

"%CEQIA_POWERSHELL%" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%CEQIA_SCRIPT%"
set "CEQIA_EXIT_CODE=%ERRORLEVEL%"
if not "%CEQIA_EXIT_CODE%"=="0" goto :fatal
exit /b 0

:help
echo [CEQIA] Uso: "Iniciar Ceqia.cmd" [--check ^| --no-pause ^| --prepare-gemma ^| --help]
echo [CEQIA] --check verifica el entorno sin abrir CEQIA ni iniciar un respaldo.
echo [CEQIA] --prepare-gemma instala Solo texto con CUDA y reanuda descargas parciales.
echo [CEQIA] --no-pause abre CEQIA y devuelve los errores sin esperar una tecla.
exit /b 0

:invalid
>&2 echo [CEQIA] Argumentos no validos. Usa Iniciar Ceqia.cmd --help.
exit /b 2

:fatal
if defined CEQIA_PREPARE_GEMMA exit /b %CEQIA_EXIT_CODE%
if defined CEQIA_CHECK_ONLY exit /b %CEQIA_EXIT_CODE%
if not defined CEQIA_NO_PAUSE if not defined ALICE_NO_PAUSE pause
exit /b %CEQIA_EXIT_CODE%
