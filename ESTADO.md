# Estado — Cajas de Escritorio

Organizador tipo iTop Easy Desktop / Fences para Zorin OS 18.1 (GNOME 46,
Wayland), basado en `zorin-desktop-icons`. Ver `README.md` para uso y
arquitectura.

## Estado actual

El nucleo funciona en la ventana de desarrollo: cajas, reglas, asignacion por
arrastre, orden, scroll, crecimiento automatico, monitores, colores, brillo,
iconos propios, widgets, fondos y aplicacion de configuracion.

Widgets disponibles: reloj, clima y **pizarra de notas**. La pizarra admite
fondos de corcho, oscuro, blanco y cristal; crear y editar notas con doble clic;
moverlas; cambiar color; marcar como completadas; duplicar y eliminar. Posicion
y tamaño se guardan normalizados dentro del mismo JSON de las cajas.

La suite completa pasa. La prueba aislada de fondos termina con el mensaje
`A connection to the bus can't be made` al cerrar el bus temporal, pero todas
sus comprobaciones pasan y el comando devuelve 0.

**Lo instalado en el escritorio sigue siendo anterior a widgets, fondos y
pizarra.** Falta instalar esta version y probarla en el escritorio real.

## Siguiente paso

1. Ejecutar `./install.sh`, cerrar sesion y volver a entrar.
2. Probar en el escritorio real que cajas y widgets quedan debajo de los iconos,
   los menus abren y la transparencia se lee bien sobre el fondo.
3. Con eDP-1 y HDMI-1: mover cajas y pizarra entre pantallas por arrastre y menu,
   desconectar/reconectar una pantalla y comprobar el reanclaje.
4. Crear, editar, mover, completar y eliminar notas; redimensionar la pizarra y
   confirmar que la composicion se conserva tras cerrar sesion.
5. Probar reloj, clima, fondos y ventana de configuracion en la instalacion real.

## En cola

- Cajas respaldadas por carpetas reales de `~/Escritorio`. No empezar sin
  definir que ocurre al sacar un icono, como se monitorizan varios directorios y
  como se integra el deshacer de Nautilus: esta funcion mueve archivos reales.
- Encoger cajas automaticamente cuando sobra espacio.
- Iconos mas pequeños dentro de cajas pequeñas.
- Mas paginas de resultados de Wallhaven.
- Prevision de varios dias en clima.
- Redimensionar notas individualmente y admitir imagenes estilo Polaroid.
- Separar render e interaccion de widgets de `boxLayer.js`, que ya concentra
  demasiadas responsabilidades.

## Comandos

`./dev.sh`; `./captura.sh foto.png`; `./tests/ejecutar.sh`.
`captura.sh` dibuja la aplicacion sobre el fondo real porque Wayland bloquea
las capturas externas de `org.gnome.Shell.Screenshot`.

## Decisiones vigentes

- Un widget es una caja con `tipo`: comparte geometria, colisiones, monitores,
  color, brillo y JSON; no admite iconos ni se pliega.
- Las cajas se guardan en celdas, no pixeles. Las notas usan coordenadas
  normalizadas dentro de su pizarra.
- El dibujo se hace con Cairo en el `draw` del contenedor para quedar debajo de
  los iconos.
- El JSON editable en `~/.config/cajas-escritorio/cajas.json` es la fuente de
  verdad.
- Clima usa Open-Meteo sin cuenta ni clave y conserva la ultima lectura buena.
- La ventana comparte el proceso del escritorio y se abre por D-Bus; no debe
  existir una segunda instancia independiente.
- Los fondos los pinta GNOME mediante `picture-uri` y `picture-uri-dark`.
- Cursor y temas de iconos siguen delegados a Zorin Appearance / GNOME Tweaks.

## Avisos

- `dconf` ignora `XDG_CONFIG_HOME`; las pruebas de fondos deben usar
  `dbus-run-session`.
- Hidamari puede sobrescribir el fondo elegido.
- La extension de Zorin y esta no pueden convivir; `install.sh` desactiva la de
  Zorin.
- Al rebasar desde upstream, conservar el arreglo `scaleFactor` de `app/ding.js`.
