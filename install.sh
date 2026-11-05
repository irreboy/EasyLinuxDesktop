#!/usr/bin/env bash
# Instala Cajas de Escritorio como extension de GNOME Shell del usuario.
set -euo pipefail

UUID="cajas-escritorio@vzion.net"
ZORIN_UUID="zorin-desktop-icons@zorinos.com"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

echo "==> Instalando en $DEST"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r "$SRC/app" "$SRC/schemas" "$DEST/"
cp "$SRC"/*.js "$SRC/metadata.json" "$DEST/"

echo "==> Compilando esquemas"
glib-compile-schemas "$DEST/schemas"

# Las dos extensiones dibujan los iconos del escritorio: no pueden convivir.
if gnome-extensions list --enabled 2>/dev/null | grep -qx "$ZORIN_UUID"; then
    echo "==> Desactivando $ZORIN_UUID (dibuja los mismos iconos)"
    gnome-extensions disable "$ZORIN_UUID"
fi

if gnome-extensions enable "$UUID" 2>/dev/null; then
    echo "==> Extension activada"
else
    # GNOME todavia no la ve (en Wayland no detecta extensiones nuevas hasta
    # reiniciar la sesion), asi que la apuntamos a mano en la lista del shell:
    # si no, al volver a entrar tampoco se cargaria.
    echo "==> Registrandola en la lista del shell"
    python3 - "$UUID" <<'PY'
import subprocess, sys, ast
uuid = sys.argv[1]
actual = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'],
                        capture_output=True, text=True).stdout.strip()
lista = ast.literal_eval(actual) if actual.startswith('[') else []
if uuid not in lista:
    lista.append(uuid)
    nuevo = '[' + ', '.join("'%s'" % x for x in lista) + ']'
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', nuevo], check=True)
PY
fi

cat <<'FIN'

Listo. En Wayland hay que cerrar sesion y volver a entrar para que GNOME
cargue la extension (un reinicio del shell con Alt+F2 r no funciona aqui).

Despues:
  - clic derecho en el escritorio -> "Nueva caja aqui"
  - clic derecho en la cabecera de una caja -> renombrar, reglas, eliminar
  - arrastra la cabecera para mover, la esquina inferior derecha para
    redimensionar, el triangulo (o doble clic) para plegar

Configuracion: ~/.config/cajas-escritorio/cajas.json
Para volver a los iconos de Zorin:  ./desinstalar.sh
FIN
