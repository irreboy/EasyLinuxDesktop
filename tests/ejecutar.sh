#!/usr/bin/env bash
# Pruebas: geometria, interaccion, reglas, widgets, la ventana y los fondos.
#
#   ./tests/ejecutar.sh            todo menos la red
#   CAJAS_RED=1 ./tests/ejecutar.sh   incluye wallhaven.cc
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export CAJAS_APP_PATH="$SRC/app"
export CAJAS_OUT="${CAJAS_OUT:-/tmp/cajas-render.png}"

echo "== interaccion, reglas y widgets =="
gjs "$SRC/tests/interaccion.js"
echo
echo "== render =="
gjs "$SRC/tests/render-cajas.js"
echo
echo "== ventana de la aplicacion =="
gjs "$SRC/tests/ventana.js"
echo
echo "== fondos de pantalla =="
# Poner un fondo escribe en dconf, y dconf ignora XDG_CONFIG_HOME: sin un bus
# de sesion propio la prueba te cambiaria el fondo de verdad.
if ! command -v dbus-run-session >/dev/null; then
    echo "(omitida: falta dbus-run-session, y sin el la prueba tocaria tu fondo real)"
    exit 0
fi
TEMPORAL="$(mktemp -d)"
trap 'rm -rf "$TEMPORAL"' EXIT
XDG_CONFIG_HOME="$TEMPORAL/config" \
CAJAS_BUS_AISLADO=1 \
CAJAS_RED="${CAJAS_RED:-0}" \
    dbus-run-session -- gjs "$SRC/tests/fondos.js"
