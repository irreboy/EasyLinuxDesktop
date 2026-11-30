#!/usr/bin/env bash
# Instala Cajas de Escritorio como extension de GNOME Shell del usuario.
set -euo pipefail

UUID="cajas-escritorio@irreboy.github.io"
ZORIN_UUID="zorin-desktop-icons@zorinos.com"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

echo "==> Instalando en $DEST"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r "$SRC/app" "$SRC/schemas" "$SRC/recursos" "$DEST/"
cp "$SRC"/*.js "$SRC/metadata.json" "$DEST/"

echo "==> Compilando esquemas"
glib-compile-schemas "$DEST/schemas"

# La aplicacion: lanzador, icono y entrada en la rejilla de aplicaciones. El
# lanzador no arranca otro proceso (el del escritorio tiene que ser hijo del
# shell para anclarse en Wayland): le habla por D-Bus al que ya corre.
echo "==> Instalando el lanzador de la aplicacion"
BIN="$HOME/.local/bin"
ICONOS="$HOME/.local/share/icons/hicolor/scalable/apps"
APPS="$HOME/.local/share/applications"
mkdir -p "$BIN" "$ICONOS" "$APPS"
install -m 755 "$SRC/recursos/cajas-escritorio" "$BIN/cajas-escritorio"
install -m 644 "$SRC/recursos/cajas-escritorio.svg" "$ICONOS/cajas-escritorio.svg"
sed "s|@LANZADOR@|$BIN/cajas-escritorio|" \
    "$SRC/recursos/cajas-escritorio.desktop.in" > "$APPS/cajas-escritorio.desktop"
chmod 644 "$APPS/cajas-escritorio.desktop"
gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
update-desktop-database "$APPS" 2>/dev/null || true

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

Despues, "Cajas de Escritorio" aparece en la rejilla de aplicaciones: ahi se
ven y se configuran las cajas, los widgets y los fondos. Tambien:
  - clic derecho en el escritorio -> "Nueva caja aqui"
  - clic derecho en la cabecera de una caja -> renombrar, reglas, eliminar
  - arrastra la cabecera para mover, la esquina inferior derecha para
    redimensionar, el triangulo (o doble clic) para plegar
  - clic derecho en el escritorio -> "Nuevo widget aqui" (reloj o clima)
  - clic derecho en el escritorio -> "Fondos de pantalla..." (galeria,
    descarga de wallhaven.cc y rotacion automatica)
  - clic derecho en una imagen -> "Poner como fondo de pantalla"

Configuracion: ~/.config/cajas-escritorio/cajas.json y fondos.json
Para volver a los iconos de Zorin:  ./desinstalar.sh
FIN
