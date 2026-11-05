#!/usr/bin/env bash
# Retrata la app como se vera en el escritorio: dibuja las cajas con sus
# iconos sobre tu fondo de pantalla y lo guarda en un PNG.
#
# Existe porque GNOME en Wayland no deja hacer capturas desde fuera.
#
#   ./captura.sh                 -> /tmp/cajas.png
#   ./captura.sh ~/mi-foto.png   -> donde tu digas
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESTINO="${1:-/tmp/cajas.png}"
GEOMETRIA="${GEOMETRIA:-0:0:1920:1048:1:32:0:0:0:0}"

CAJAS_CAPTURA="$DESTINO" \
CAJAS_CAPTURA_ESPERA="${ESPERA:-6}" \
    gjs -I "$SRC/app" "$SRC/app/ding.js" -P "$SRC/app" -D "$GEOMETRIA" -M 0

echo "Listo: $DESTINO"
