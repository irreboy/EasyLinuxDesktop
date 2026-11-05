#!/usr/bin/env bash
# Pruebas sin ventanas: geometria, interaccion y reglas.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export CAJAS_APP_PATH="$SRC/app"
export CAJAS_OUT="${CAJAS_OUT:-/tmp/cajas-render.png}"

echo "== interaccion y reglas =="
gjs "$SRC/tests/interaccion.js"
echo
echo "== render =="
gjs "$SRC/tests/render-cajas.js"
