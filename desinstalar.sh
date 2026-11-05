#!/usr/bin/env bash
# Desinstala Cajas de Escritorio y devuelve los iconos de Zorin.
set -euo pipefail

UUID="cajas-escritorio@vzion.net"
ZORIN_UUID="zorin-desktop-icons@zorinos.com"

gnome-extensions disable "$UUID" 2>/dev/null || true
python3 - "$UUID" <<'PY'
import subprocess, sys, ast
uuid = sys.argv[1]
actual = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'],
                        capture_output=True, text=True).stdout.strip()
lista = ast.literal_eval(actual) if actual.startswith('[') else []
if uuid in lista:
    lista.remove(uuid)
    nuevo = '[' + ', '.join("'%s'" % x for x in lista) + ']'
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', nuevo], check=True)
PY
rm -rf "$HOME/.local/share/gnome-shell/extensions/$UUID"
gnome-extensions enable "$ZORIN_UUID" 2>/dev/null || true

echo "Desinstalada. Cierra sesion y vuelve a entrar."
echo "La configuracion de las cajas sigue en ~/.config/cajas-escritorio/"
