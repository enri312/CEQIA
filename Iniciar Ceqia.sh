#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")"
if [[ -e .alice-restore-incomplete ]]; then
  echo 'Esta carpeta contiene una restauracion incompleta. Restaura en un destino nuevo.' >&2
  exit 1
fi
if [[ ${1:-} != '' && ${1:-} != '--check' ]]; then
  echo 'Uso: bash "Iniciar Ceqia.sh" [--check]' >&2
  exit 2
fi
# rustup may have been installed after the desktop session began.
if ! command -v cargo >/dev/null && [[ -f $HOME/.cargo/env ]]; then
  source "$HOME/.cargo/env"
fi
# Credentials stay on the Linux home filesystem, outside the shared checkout.
fish_config="${XDG_CONFIG_HOME:-$HOME/.config}/ceqia/fish.env"
if [[ ! -e $fish_config && ! -L $fish_config ]]; then
  fish_config="${XDG_CONFIG_HOME:-$HOME/.config}/alice-continuum/fish.env"
fi
if [[ -f $fish_config ]]; then
  source "$fish_config"
fi
# Private, Linux-only shell configuration; never loaded by the Windows launcher.
if [[ -f runtime/ubuntu.env ]]; then
  set -a
  source runtime/ubuntu.env
  set +a
fi
# Compatibilidad de configuración instalada.
for suffix in FISH_REFERENCE_ID INFERENCE_HOME LLAMA_SERVER GEMMA_MODEL GEMMA_PROJECTOR WHISPER_BIN WHISPER_MODEL PYTHON_BIN GPU_LAYERS OLLAMA_ENABLED OLLAMA_MODEL COMPATIBLE_BASE_URL COMPATIBLE_API_KEY COMPATIBLE_MODEL AVATAR_PATH ANIMATION_DIR YOUTUBE_PLAYLIST_URL YOUTUBE_PLAYLIST PARAKEET_HOME NEMOTRON_MODEL NEMOTRON_BIN BACKUP_DIR BACKUP_PRIVATE_DIRECTORY BROWSER_BIN BROWSER_PATH; do
  legacy="ALICE_${suffix}"
  canonical="CEQIA_${suffix}"
  if [[ -z ${!canonical:-} && -n ${!legacy:-} ]]; then
    export "$canonical=${!legacy}"
  fi
done
for tool in node npm cargo pkg-config; do
  command -v "$tool" >/dev/null || { echo "Falta $tool. Consulta docs/runbooks/04-ubuntu.md" >&2; exit 1; }
done
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a===26&&b>=13?0:1)' || {
  echo 'Se requiere Node.js 26.13 o superior de la rama 26.' >&2; exit 1;
}
pkg-config --exists webkit2gtk-4.1 || { echo 'Falta WebKitGTK 4.1 y sus dependencias de desarrollo.' >&2; exit 1; }
[[ -x node_modules/.bin/tauri ]] || { echo 'Ejecuta npm ci en esta carpeta.' >&2; exit 1; }
export CEQIA_DATA_DIR="${CEQIA_DATA_DIR:-${NYXIA_DATA_DIR:-${ALICE_DATA_DIR:-$PWD/data}}}"
[[ $CEQIA_DATA_DIR == /* ]] || { echo 'La ruta de datos de CEQIA debe ser absoluta.' >&2; exit 1; }
export ALICE_DATA_DIR="$CEQIA_DATA_DIR"
# Keep Linux artifacts separate when this checkout is shared with Windows.
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.cargo-target/linux}"
echo "[CEQIA] Proyecto: $PWD"
echo "[CEQIA] Datos: $CEQIA_DATA_DIR"
echo "[CEQIA] Caché Linux: $CARGO_TARGET_DIR"
node --version
cargo --version
node node_modules/@tauri-apps/cli/tauri.js --version
if [[ ${1:-} == '--check' ]]; then exit 0; fi
mkdir -p -- "$CEQIA_DATA_DIR"
command -v flock >/dev/null || { echo 'Falta flock (paquete util-linux).' >&2; exit 1; }
# The lock belongs to this checkout; unrelated apps are never closed.
mkdir -p -- runtime
exec 9>runtime/alice-launch.lock
flock -n 9 || { echo 'CEQIA ya está iniciada desde esta carpeta.' >&2; exit 1; }
exec node scripts/backups/cli.mjs run
