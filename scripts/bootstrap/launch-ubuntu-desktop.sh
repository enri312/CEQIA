#!/usr/bin/env bash
set -uo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
state="${XDG_STATE_HOME:-$HOME/.local/state}/ceqia"
mkdir -p -- "$state"
bash "$root/Iniciar Ceqia.sh" >> "$state/launcher.log" 2>&1
status=$?
if (( status != 0 )) && command -v zenity >/dev/null; then
  if tail -n 1 "$state/launcher.log" | grep -q '^CEQIA ya está iniciada'; then
    zenity --info --title='CEQIA' --text='CEQIA ya está abierta. Selecciona su ventana para continuar.'
  else
    zenity --error --title='CEQIA' --text="No se pudo iniciar CEQIA. El registro está en: $state/launcher.log"
  fi
fi
exit "$status"
