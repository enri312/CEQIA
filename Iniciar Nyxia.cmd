@echo off
setlocal EnableExtensions DisableDelayedExpansion
if not "%~2"=="" goto :invalid
if /i "%~1"=="--help" goto :help
if /i "%~1"=="-h" goto :help
set "NYXIA_CHECK_ONLY="
set "ALICE_CHECK_ONLY="
set "NYXIA_PREPARE_GEMMA="
if /i "%~1"=="--check" goto :check
if /i "%~1"=="--no-pause" goto :noninteractive
if /i "%~1"=="--prepare-gemma" goto :prepare-gemma
if not "%~1"=="" goto :invalid
goto :run

:check
set "NYXIA_CHECK_ONLY=1"
goto :run

:prepare-gemma
set "NYXIA_PREPARE_GEMMA=1"
goto :run

:noninteractive
set "NYXIA_NO_PAUSE=1"

:run
"%SystemRoot%\System32\chcp.com" 65001 >nul
title Nyxia - Memoria, cognicion y presencia
rem Usar la ruta del lanzador sin cambiar el directorio de la consola.
set "NYXIA_SCRIPT=%~dp0scripts\bootstrap\launch-windows.ps1"
if defined NYXIA_PREPARE_GEMMA set "NYXIA_SCRIPT=%~dp0scripts\bootstrap\install\install-gemma-windows.ps1"
set "NYXIA_POWERSHELL=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
set "NYXIA_EXIT_CODE=1"
if not exist "%NYXIA_SCRIPT%" (
  >&2 echo [NYXIA] ERROR: falta el script solicitado. Abre el lanzador desde la carpeta completa del proyecto.
  goto :fatal
)
if not exist "%NYXIA_POWERSHELL%" (
  >&2 echo [NYXIA] ERROR: no se encontro Windows PowerShell.
  goto :fatal
)

"%NYXIA_POWERSHELL%" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%NYXIA_SCRIPT%"
set "NYXIA_EXIT_CODE=%ERRORLEVEL%"
if not "%NYXIA_EXIT_CODE%"=="0" goto :fatal
exit /b 0

:help
echo [NYXIA] Uso: "Iniciar Nyxia.cmd" [--check ^| --no-pause ^| --prepare-gemma ^| --help]
echo [NYXIA] --check verifica el entorno sin abrir Nyxia ni iniciar un respaldo.
echo [NYXIA] --prepare-gemma instala Solo texto con CUDA y reanuda descargas parciales.
echo [NYXIA] --no-pause abre Nyxia y devuelve los errores sin esperar una tecla.
exit /b 0

:invalid
>&2 echo [NYXIA] Argumentos no validos. Usa Iniciar Nyxia.cmd --help.
exit /b 2

:fatal
if defined NYXIA_PREPARE_GEMMA exit /b %NYXIA_EXIT_CODE%
if defined NYXIA_CHECK_ONLY exit /b %NYXIA_EXIT_CODE%
if not defined NYXIA_NO_PAUSE if not defined ALICE_NO_PAUSE pause
exit /b %NYXIA_EXIT_CODE%
