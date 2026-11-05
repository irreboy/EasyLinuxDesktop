# Estado — Cajas de Escritorio

Organizador tipo iTop Easy Desktop / Fences para Zorin OS 18.1 (GNOME 46,
Wayland). Fork de `zorin-desktop-icons`. Ver README.md para uso y arquitectura.

## Donde esta

Nucleo funcional terminado y probado en ventana de desarrollo. Instalado como
extension real del escritorio; **falta la ronda de comprobacion en el
escritorio de verdad con las dos pantallas** (exige cerrar sesion).

Funciona: crear, mover, redimensionar, plegar, renombrar y borrar cajas;
persistencia en JSON; auto-clasificacion por reglas; asignacion manual
arrastrando iconos dentro y fuera; crecimiento automatico de la caja cuando
sus iconos no caben, con aviso en la cabecera si ya no puede crecer; rejilla
interior propia (la cabecera no gasta una fila); acento de color; orden
interno (nombre, tipo, fecha, tamaño); fijar una caja; reglas por fecha y
tamaño con contador en vivo; resaltado de la caja destino al arrastrar;
rueda del raton para plegar; doble clic en el fondo para ocultarlo todo;
mover cajas entre pantallas (arrastrando o por el menu de la cabecera);
crecimiento fiel a la forma (tiras, columnas y cuadradas); barra de scroll
cuando el contenido no cabe; emoji, brillo del cristal graduable y tamaño de
icono por caja; icono propio por archivo; acceso a Zorin Appearance.

## En cola

**Cajas respaldadas por una carpeta real** de `~/Escritorio`: el salto de
organizador visual a organizador de verdad, y lo unico grande que queda. Se
dejo fuera a proposito porque mueve archivos del usuario: hay que decidir que
pasa al sacar un icono, monitorizar varios directorios y encajarlo con las
operaciones de Nautilus (que dan deshacer). No empezarlo sin acordar antes ese
comportamiento.

Menores: encoger una caja automaticamente cuando le sobra sitio; iconos mas
pequeños dentro de cajas pequeñas.

## Como ver el resultado

`./captura.sh foto.png` dibuja la app con los iconos reales sobre el fondo de
pantalla del usuario. GNOME en Wayland deniega `org.gnome.Shell.Screenshot` a
procesos externos, asi que esta es la unica forma de revisar el aspecto sin
cerrar sesion. En modo retrato la ventana se pinta transparente y sin marco
(`CAJAS_CAPTURA` en desktopGrid) para que la imagen sea fiel.

## Siguiente paso

Ya instalado con los arreglos. Cerrar sesion, entrar y comprobar en el
escritorio real:

1. Que las cajas quedan por debajo de los iconos, que el clic derecho en la
   cabecera abre el menu, y que la transparencia se ve bien sobre el fondo.
2. Con dos monitores (eDP-1 y HDMI-1, ambos 1920x1080): arrastrar una caja de
   una pantalla a la otra cruzando el borde, y probar tambien *Llevar a la
   pantalla* del menu. Comprobar que las cajas se quedan en su monitor y que
   mover una ventana entre pantallas no las descoloca.
3. Mover y agrandar varias cajas, cerrar sesion inmediatamente y comprobar al
   volver que los cambios siguen ahi.

## Aprendido probando

Tres fallos salieron de usarlo de verdad (mover y agrandar cajas, y un
reinicio del PC en medio):

- **Mover y redimensionar no comprobaban nada**: `_fits` solo se usaba para el
  crecimiento automatico, asi que una caja se podia soltar encima de otra y
  quedaban superpuestas. Ahora la vista previa se marca en rojo cuando no cabe
  y al soltar la caja aterriza en la ultima posicion valida del arrastre.
- **El guardado va con 400 ms de retardo y `flush()` no lo llamaba nadie**: un
  corte de corriente o un cierre de sesion justo despues de mover una caja se
  llevaba el cambio por delante. Ahora se fuerza el guardado al soltar una
  caja, al crearla y al recibir SIGTERM (que es como gnome-shell cierra el
  proceso al salir de la sesion).
- **Una caja apuntando a un monitor que ya no existe desaparecia sin remedio**:
  `boxesForMonitor` no la devolvia (no se dibujaba) pero `_addFilesToDesktop`
  si colocaba sus iconos, que se esfumaban del escritorio. Pasa al desconectar
  una pantalla o si los indices bailan entre sesiones.
  `_reattachBoxesToMonitors` la devuelve a una pantalla valida y le recorta la
  geometria a la rejilla, al crear los grids y al cambiar la resolucion.

El crecimiento automatico pisaba la forma elegida: encoger una caja a una fila
no servia de nada porque volvia a ganar filas. Ahora `ensureCapacity` decide
la direccion **una sola vez**, con la forma que tiene al empezar: recalcularla
en cada paso desempataba las cajas cuadradas y acababa convirtiendolas en
tiras. Si no puede crecer en su direccion, no se deforma: desborda y avisa.

El reparto de iconos agrupa por si tienen coordenadas guardadas, y eso rompia
el orden pedido en el menu de la caja (tres iconos acababan al final). Los
iconos de una caja se colocan ahora en un bucle propio al principio de
`_addFilesToDesktop`, ignorando sus coordenadas: dentro de una caja manda la
caja.

Soltar un icono en una caja llena parecia "no hacer nada": la asignacion se
guardaba pero el icono se desbordaba fuera y volvia a su sitio. De ahi el
crecimiento automatico (`_growBoxesToFit` en desktopManager, `ensureCapacity`
en boxLayer) y el contador de desbordados en la cabecera. Cuidado al tocar ese
flujo: tras soltar hay que recolocar **todo** el escritorio, porque la caja
puede haber crecido sobre celdas que ocupaban iconos sueltos.

## Decisiones tomadas

- **El cursor y los temas de iconos NO se implementan aqui.** Zorin Appearance
  y GNOME Tweaks ya estan instalados y lo hacen mejor, con catalogo y vista
  previa, y son ajustes de todo el sistema, no de las cajas. Lo que si falta
  en el sistema, y por eso si esta aqui, es el icono propio de un archivo
  suelto del escritorio.

- **El scroll es por filas y se implementa ocultando iconos, no recortando.**
  Los iconos son widgets sueltos dentro de un `Gtk.Fixed`, sin clipping por
  caja: si se desplazaran en pixeles se dibujarian fuera, encima del resto.
  La caja calcula su ventana visible (`scrollOf * cols`, `capacityOf`) y los
  que quedan fuera se retiran del grid. La barra se pinta con cairo como las
  cajas.

- **Fork en vez de extension nueva**: hereda el anclaje a la capa del
  escritorio en Wayland, que es la parte dificil, mas drag&drop y miniaturas.
- **Dibujo cairo en el handler `draw` del contenedor**, no widgets: ese
  handler corre antes que el dibujo de los hijos, asi que las cajas quedan
  por debajo de los iconos sin tocar el orden de la pila.
- **Cajas en celdas, no en pixeles**: sobreviven a cambios de resolucion y de
  tamaño de icono.
- **El JSON es editable a mano** y es la fuente de verdad; no hay panel de
  preferencias propio.

## Avisos

- Las dos extensiones no pueden convivir: `install.sh` desactiva la de Zorin.
- `app/ding.js` tenia un bug del upstream en modo linea de comandos (generaba
  la clave `zoom` donde el grid espera `scaleFactor`, dejando la geometria en
  NaN). Corregido aqui; si alguna vez se rebasa contra upstream, vigilarlo.
- Los avisos `gtk_window_resize: assertion 'width > 0'` al arrancar con
  `dev.sh` son del upstream y no afectan.
