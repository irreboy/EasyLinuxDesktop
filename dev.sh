#!/usr/bin/env bash
# Lanza la app en una ventana normal, sin tocar el escritorio real.
# Es la forma de iterar sin cerrar sesion.
#
#   ./dev.sh            ventana de 1920x1048
#   ./dev.sh --volcado  ademas imprime en que celda y caja cae cada icono
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GEOMETRIA="${GEOMETRIA:-0:0:1920:1048:1:0:0:0:0:0}"

if [[ "${1:-}" == "--volcado" ]]; then
    export CAJAS_DEBUG_LAYOUT=1
fi

exec gjs -I "$SRC/app" "$SRC/app/ding.js" -P "$SRC/app" -D "$GEOMETRIA" -M 0
