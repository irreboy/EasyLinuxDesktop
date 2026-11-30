# Cajas de Escritorio

Organizador de escritorio para Zorin OS / Ubuntu con GNOME, al estilo de
iTop Easy Desktop o Fences: los iconos viven dentro de **cajas** con titulo,
plegables, que se llenan solas segun reglas. Ademas trae **widgets** de reloj,
clima y pizarra de notas, un **gestor de fondos de pantalla** con rotacion
automatica, y una **aplicacion propia** desde la que se ve y se configura todo.

Es un fork de `zorin-desktop-icons` (a su vez fork de Desktop Icons NG), asi
que hereda el arrastre, las miniaturas, los menus de archivo y —lo importante
en Wayland— el mecanismo que ancla la ventana a la capa del escritorio.

## Instalacion

```bash
./install.sh
```

Desactiva `zorin-desktop-icons` (las dos dibujan los mismos iconos y no pueden
convivir) e instala esta en su lugar. **En Wayland hay que cerrar sesion y
volver a entrar**: el shell no recarga extensiones en caliente.

Para volver atras: `./desinstalar.sh`.

## La aplicacion

Despues de instalar aparece **Cajas de Escritorio** en la rejilla de
aplicaciones, con su icono. Es la ventana desde la que se ve y se toca todo
sin tener que acertar con el clic derecho en el sitio justo del escritorio:

| Seccion | Que hay |
|---|---|
| **Cajas** | Todas tus cajas con su color, tamaño, cuantos iconos tienen y sus reglas. Crear, renombrar, reglas, *Mas opciones...* (el mismo menu que en el escritorio) y eliminar |
| **Widgets** | Los relojes y climas puestos, con sus ajustes debajo: 12/24 h, segundos y fecha; ciudad, Fahrenheit y actualizar |
| **Fondos de pantalla** | La galeria de tu carpeta, la busqueda en internet y la rotacion automatica |
| **Escritorio** | Los ajustes de los iconos del escritorio (tamaño, que se muestra, alineacion) y los compartidos con Nautilus |
| **Acerca de** | Que es, version y donde esta la configuracion |

Tambien se abre con *clic derecho en el escritorio → Cajas de Escritorio...*,
o desde la terminal con `cajas-escritorio` (o `cajas-escritorio fondos` para
entrar directo a una seccion).

> La ventana **vive dentro del proceso que dibuja el escritorio**, asi que lo
> que tocas ahi se ve al instante y no hay dos copias de los datos. El
> lanzador no arranca nada: ese proceso tiene que ser hijo del shell para
> anclarse a la capa del fondo en Wayland, asi que lo que hace es pedirle por
> D-Bus que muestre la ventana (`gapplication action io.github.irreboy.Cajas
> configurar`). Si la extension no esta activa, el lanzador lo dice en vez de
> abrir una ventana muerta.

## Uso

| Accion | Como |
|---|---|
| Abrir la aplicacion | Rejilla de aplicaciones → *Cajas de Escritorio*, o clic derecho en el escritorio → *Cajas de Escritorio...* |
| Crear una caja | Clic derecho en el escritorio → *Nueva caja aqui*, o *Nueva caja* en la aplicacion |
| Poner un reloj o el clima | Clic derecho en el escritorio → *Nuevo widget aqui* |
| Cambiar el fondo de pantalla | Clic derecho en el escritorio → *Fondos de pantalla...* |
| Poner una imagen del escritorio de fondo | Clic derecho en ella → *Poner como fondo de pantalla* |
| Mover | Arrastrar la cabecera |
| Redimensionar | Arrastrar la esquina inferior derecha |
| Plegar / desplegar | Clic en el triangulo, doble clic en la cabecera, o la rueda del raton sobre ella |
| Ver el resto de iconos | Rueda del raton dentro de la caja, o arrastrar la barra de la derecha |
| Ocultar todo | Doble clic en el fondo del escritorio; otro doble clic lo devuelve |
| Renombrar, color, emoji, orden, brillo, tamaño de icono, fijar, reglas, borrar | Clic derecho en la cabecera |
| Graduar el brillo | Ctrl + rueda del raton sobre la caja |
| Icono propio de una carpeta | Clic derecho en ella → *Cambiar icono...* |
| Meter un icono | Arrastrarlo dentro de la caja (queda fijado a ella) |
| Sacar un icono | Arrastrarlo fuera: se queda fuera aunque una regla lo capture |
| Sacar todos | Menu de la caja → *Soltar iconos de la caja* (vuelven a las reglas) |

### Color

Menu de la caja → *Color*: gris (sin acento), azul, verde, ambar, rojo,
violeta o turquesa. Tiñe cabecera, borde y un velo del cuerpo; se guarda en
`color` dentro del JSON.

### Aspecto de cada caja

- **Color**: siete acentos, o gris sin acento.
- **Emoji**: un emoji (o dos letras) delante del nombre, para reconocerla de un
  vistazo: 📁 Proyectos, 🔗 Accesos.
- **Brillo del cristal**: de *Cristal* (casi invisible sobre el fondo) a
  *Solido*. Tambien con **Ctrl + rueda** sobre la caja, de decima en decima.
  La cabecera y el borde conservan siempre un minimo de contraste para que se
  puedan agarrar.
- **Tamaño de los iconos**: cada caja puede llevarlos mas pequeños o mas
  grandes que el resto del escritorio, para apretar mas o para destacar.

### Iconos propios

*Cambiar icono...* en el menu de cualquier carpeta o archivo del escritorio
abre un selector de imagenes con vista previa; *Restaurar icono original* lo
deshace. Se guarda como metadato del archivo (`metadata::custom-icon`), que es
lo mismo que usa Nautilus, asi que el icono se respeta tambien fuera de aqui.

### Lo que NO hace esto (y donde se hace)

El cursor del raton y los temas de iconos del sistema son ajustes de Zorin, no
de las cajas: se cambian en **Zorin Appearance**, que ya viene instalado y
tiene catalogo y vista previa. El menu del escritorio incluye un acceso
directo: *Cambiar aspecto del sistema...*.

### Orden y fijado

Menu de la caja → *Ordenar*: manual (como los sueltes), por nombre, tipo,
fecha o tamaño. El orden se aplica cada vez que se reparte la caja, asi que
los iconos nuevos entran en su sitio solos.

*Fijar* bloquea la caja: no se mueve ni se redimensiona con el raton, para no
descolocarla sin querer. Se sigue pudiendo plegar y usar su menu.

*Crecer sola con los iconos* decide si la caja se agranda cuando no caben los
suyos. Se desmarca sola la primera vez que la redimensionas a mano.

### Widgets: reloj, clima y pizarra

*Nuevo widget aqui* en el menu del escritorio pone un **reloj**, el **clima** o
una **pizarra de notas**. Un widget es una caja mas en todo lo que importa
—ocupa celdas del grid, se mueve, se redimensiona, se le pone color y brillo
del cristal, se fija, se lleva a la otra pantalla y se guarda en el mismo
JSON— con dos diferencias: no lleva cabecera y **no admite iconos dentro**.
En reloj y clima se arrastra desde cualquier punto; en la pizarra, desde el
fondo que queda libre entre las notas.

El **reloj** se dibuja con la letra mas grande que quepa en su caja, con la
fecha debajo en español. En su menu: 24 horas o 12, mostrar los segundos y
mostrar la fecha. Si lo encoges a una sola fila, la fecha se calla y manda la
hora. Se repinta solo una vez por minuto (o por segundo si pides segundos), y
solo el trozo de pantalla que ocupa.

El **clima** pide la ciudad la primera vez: escribes el nombre, eliges de la
lista y lo que se guarda es la coordenada. Muestra simbolo, temperatura,
descripcion, maxima y minima del dia y el nombre del sitio; segun lo estrecho
que lo dejes va dejando caer lo menos importante, y si no cabe la fila entera
apila el simbolo sobre la temperatura. En su menu: cambiar de ciudad, grados
Fahrenheit y *Actualizar ahora*.

Los datos son de [Open-Meteo](https://open-meteo.com), que es gratis y **no
pide cuenta ni clave**. Se consulta al entrar y cada media hora; lo unico que
viaja es la coordenada que elegiste (y el nombre que escribas al buscar la
ciudad). Sin red se sigue viendo la ultima lectura buena, y pasadas dos horas
se marca *sin conexion* en una esquina.

La **pizarra** simula un tablero de corcho, una pizarra oscura, un tablero
blanco o cristal. Doble clic en el fondo crea una nota; doble clic en una nota
la edita; se arrastra para moverla dentro del tablero y su menu permite cambiar
el color, marcarla como completada, duplicarla o eliminarla. Las posiciones y
tamaños se guardan normalizados, asi que la composicion sobrevive al
redimensionar el widget. El menu de la pizarra tambien puede borrar de una vez
las notas completadas.

### Fondos de pantalla

La seccion **Fondos de pantalla** de la aplicacion (o *Fondos de pantalla...*
en el menu del escritorio) tiene dos pestañas:

- **Mi carpeta**: las imagenes de `~/Imagenes/Fondos` en miniatura; pulsa una
  y se pone. *Añadir imagen...* copia cualquier foto a esa carpeta (sin
  sobrescribir: si el nombre se repite, lo numera) y la pone. *Abrir carpeta*
  la abre en el gestor de archivos.
- **Buscar en internet**: busca en [wallhaven.cc](https://wallhaven.cc) sin
  cuenta ni clave, solo contenido apto y de 1920x1080 para arriba. Pulsa un
  resultado y se descarga a tu carpeta y se pone. Lo que viaja es el texto que
  busques; las miniaturas se guardan en la cache, no en la carpeta.

Abajo, **Cambiar solo** rota el fondo cada 15 minutos, cada hora, cada 6 horas
o cada dia, eligiendo al azar otra imagen de la carpeta (nunca la que ya
esta). La cuenta va contra el reloj, no contra un contador, asi que apagar el
equipo no la reinicia ni dispara diez cambios seguidos al volver.

Tambien desde el escritorio: clic derecho sobre cualquier imagen → *Poner como
fondo de pantalla*, que es el camino mas corto de todos.

Se escriben las dos claves de GNOME, `picture-uri` y `picture-uri-dark`: con
el tema automatico de Zorin, poner solo una deja el fondo cambiando al pasar
de dia a noche.

> **Si usas un fondo animado** (Hidamari, Variety, Komorebi...) manda ese
> programa, que reescribe la clave cuando quiere: lo que elijas aqui puede
> durar poco. El gestor lo detecta y avisa al abrirse.

### Reglas de clasificacion

Cada caja tiene una lista de reglas, una por linea. Un archivo del escritorio
entra en la primera caja cuya regla encaje:

```
*.pdf            por nombre o extension (glob, ignora mayusculas)
informe*         por prefijo
mime:image/*     por tipo de contenido
carpetas         cualquier directorio
enlaces          lanzadores .desktop
recientes:7      modificado en los ultimos 7 dias
mayores:100MB    a partir de ese tamaño (KB, MB o GB)
```

El dialogo de reglas va diciendo cuantos elementos del escritorio encajan
mientras escribes, asi que ves el efecto antes de guardar.

Arrastrar un icono a una caja crea una **asignacion manual**, que manda sobre
las reglas; arrastrarlo fuera lo marca como suelto, tambien por encima de las
reglas. *Soltar iconos de la caja* borra esas marcas y devuelve el mando a las
reglas.

### Formas

Encoge o estira una caja como quieras: la forma que le dejes manda sobre el
crecimiento automatico.

| Si la dejas... | ...crece asi |
|---|---|
| Mas ancha que alta (p. ej. 6x1, 8x2) | Se alarga a lo ancho y conserva sus filas: una tira de una fila sigue siendo una sola linea de iconos |
| Mas alta que ancha (1x4, 2x5) | Crece hacia abajo y conserva sus columnas: dos columnas siguen siendo dos |
| Cuadrada (4x4) | Crece compacta, por el lado mas corto |

El minimo es una celda, asi que una caja de 1x1 es valida. Si no cabe todo lo
que le toca, **no se deforma ni suelta los iconos fuera**: aparece una barra de
scroll en su lado derecho y el resto del contenido queda ahi, a un giro de
rueda. La cabecera dice que tramo estas viendo (*viendo 1-20*).

**El tamaño que le des a mano manda.** En cuanto la redimensionas por la
esquina, la caja deja de crecer sola y se queda exactamente con esas celdas:
puedes tener una caja de 1x1 con veinte iconos dentro y pasarlos con el
scroll. Para devolverla al crecimiento automatico, marca *Crecer sola con los
iconos* en su menu.

**Una caja que no has tocado crece sola.** Mientras no la hayas
redimensionado, si los iconos que le tocan no caben se agranda siguiendo su
forma (la tabla de arriba) mientras tenga sitio libre alrededor, sin pisar
otras cajas ni salirse de la pantalla. Cuando ya no puede crecer, tambien tira
de scroll.

### Varias pantallas

Cada pantalla tiene sus propias cajas. Para llevar una de una a otra:

- **arrastrandola** por la cabecera hasta cruzar el borde: la vista previa
  salta a la otra pantalla y ahi se queda al soltar; o
- **clic derecho en la cabecera -> Llevar a la pantalla**, que la coloca en el
  primer hueco libre (con dos monitores de 1920 es bastante mas corto).

Mientras arrastras o redimensionas, la vista previa se marca **en rojo** si ahi
no cabe (pisa otra caja o se sale). Al soltar en rojo la caja aterriza en la
ultima posicion valida del recorrido, no se queda encima de la otra.

Si desconectas un monitor, las cajas que vivian en el **no se pierden**: al
arrancar se las devuelve a una pantalla que exista, recortadas a su rejilla.

## Configuracion

Todo lo que haces con las cajas y los widgets se guarda solo en
`~/.config/cajas-escritorio/cajas.json` y sobrevive a reinicios: las cajas y
donde estan, su tamaño y forma, color, orden, reglas, si estan plegadas o
fijadas, por donde va su scroll, y que iconos has arrastrado a mano a cada
una. Copia ese archivo y tienes la copia de seguridad entera.

Se puede editar a mano:

```json
{
  "version": 1,
  "boxes": [
    {"id": "b1", "nombre": "Proyectos", "monitor": 0,
     "col": 0, "row": 0, "cols": 4, "rows": 4,
     "plegada": false, "reglas": ["carpetas"]}
  ],
  "assignments": {}
}
```

`col`/`row`/`cols`/`rows` van en celdas del grid de iconos, no en pixeles, y
`monitor` es el indice del monitor: cada pantalla tiene sus propias cajas.

Un widget es una caja con `tipo` (`reloj`, `clima` o `pizarra`, frente al
`iconos` por defecto) y sus ajustes propios en `conf`:

```json
{"id": "w1", "nombre": "Reloj", "tipo": "reloj", "monitor": 0,
 "col": 11, "row": 6, "cols": 4, "rows": 2,
 "conf": {"formato24": true, "segundos": false, "fecha": true}}

{"id": "w2", "nombre": "Clima", "tipo": "clima", "monitor": 0,
 "col": 14, "row": 0, "cols": 2, "rows": 2,
 "conf": {"lugar": "Santiago", "lat": -33.45, "lon": -70.66, "unidad": "c"}}

{"id": "w3", "nombre": "Pizarra", "tipo": "pizarra", "monitor": 0,
 "col": 8, "row": 2, "cols": 5, "rows": 4,
 "conf": {"fondo": "corcho", "notas": [
   {"id": "n1", "texto": "Revisar respaldos", "x": 0.08, "y": 0.1,
    "w": 0.28, "h": 0.24, "color": "amarillo", "rotacion": -1,
    "completada": false}
 ]}}
```

Lo de los fondos va aparte, en `~/.config/cajas-escritorio/fondos.json`:
`carpeta`, `rotacion` (en minutos, 0 = no rotar) y `ultimoCambio`.

## Desarrollo

```bash
./dev.sh              # abre la app en una ventana normal, sin tocar el escritorio
./dev.sh --volcado    # ademas imprime en que celda y caja cae cada icono
./captura.sh foto.png # retrata el escritorio con tus iconos sobre tu fondo
CAJAS_CAPTURA_APP=cajas ./captura.sh foto.png   # ademas, la ventana (foto-app.png)
./tests/ejecutar.sh   # pruebas sin ventanas + render de la capa a PNG
CAJAS_RED=1 ./tests/ejecutar.sh   # incluye la busqueda en wallhaven.cc
```

Las pruebas de fondos corren dentro de `dbus-run-session`: poner un fondo
escribe en dconf, y **dconf ignora `XDG_CONFIG_HOME`** (las escrituras van al
demonio del bus de sesion, que usa el entorno real). Sin un bus propio, la
prueba te cambiaria el fondo de verdad; `tests/fondos.js` se planta si no
detecta que lo tiene.

`captura.sh` existe porque GNOME en Wayland no deja hacer capturas de pantalla
desde fuera: la app se dibuja a si misma sobre el fondo de escritorio real y
guarda un PNG. Es la forma de ver como quedara algo sin cerrar sesion.

`dev.sh` es la forma de iterar: no hace falta cerrar sesion para ver un cambio.
Con el abierto, `./recursos/cajas-escritorio` abre la ventana de esa instancia
de pruebas (el lanzador intenta primero la real y despues la de desarrollo).

### Donde esta cada cosa

| Archivo | Que hace |
|---|---|
| `app/boxStore.js` | Modelo, persistencia en JSON y evaluacion de reglas |
| `app/captura.js` | Retrato de la app a PNG, para verla sin capturas de pantalla |
| `app/boxLayer.js` | Geometria, dibujo, interaccion y menus de caja |
| `app/desktopGrid.js` | Grid de iconos. Parcheado: dibujo, eventos y ocupacion de celdas |
| `app/desktopManager.js` | Gestor global. Parcheado: asignacion, plegado, recolocacion, widgets, fondos y la ventana |
| `app/appWindow.js` | La ventana de la aplicacion y sus cinco secciones |
| `app/fondosPagina.js` | La seccion de fondos (galeria, internet y rotacion) |
| `recursos/` | Icono, lanzador y entrada de la rejilla de aplicaciones |
| `app/clima.js` | Consulta a Open-Meteo y traduccion de los codigos WMO |
| `app/fondos.js` | Fondo de pantalla, carpeta propia, rotacion y wallhaven |
| `app/fondosWindow.js` | La ventana del gestor de fondos |

Una caja es un rectangulo en celdas del grid, pero **reparte su interior con
su propia rejilla**: la cabecera cuesta solo sus 30 px, no una celda entera,
asi que una caja de 3x3 da nueve huecos y no seis (`slotFor` en boxLayer, que
`_addFileItemTo` usa para posicionar). Un icono asignado a una caja solo
puede ocupar celdas utiles de **su** caja; un icono libre solo puede ocupar
celdas que no pertenezcan a ninguna caja. Antes de repartir los iconos, cada
caja crece lo necesario para que quepan los suyos, salvo que este fijada o le
hayas dado el tamaño a mano (`tamanoManual`); lo que no cabe se queda dentro
de la caja, fuera de la ventana visible, y se llega a ello con la barra de
scroll: un icono de una caja nunca aparece suelto por el escritorio.

## Limitaciones conocidas

- Las cajas que aun no has redimensionado crecen solas pero nunca encogen: si
  quieres una mas pequeña, achicala a mano y se queda asi.
- Con cajas definidas se ignoran *mantener apilados* y *mantener ordenados*:
  esos modos recolocan todo por su cuenta y pelearian con las cajas.
- Las cadenas nuevas estan en español; las heredadas usan el catalogo de
  `zorin-desktop-icons` instalado en el sistema.

## Licencia

GPL-3.0, heredada de Desktop Icons NG (C) 2019 Sergio Costas y del fork de
Zorin OS.
