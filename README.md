# Cajas de Escritorio

Organizador de escritorio para Zorin OS / Ubuntu con GNOME, al estilo de
iTop Easy Desktop o Fences: los iconos viven dentro de **cajas** con titulo,
plegables, que se llenan solas segun reglas.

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

## Uso

| Accion | Como |
|---|---|
| Crear una caja | Clic derecho en el escritorio → *Nueva caja aqui* |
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

El minimo es una celda, asi que una caja de 1x1 es valida. Si en su direccion
ya no cabe (topa con otra caja o con el borde), **no se deforma ni suelta los
iconos fuera**: aparece una barra de scroll en su lado derecho y el resto del
contenido queda ahi, a un giro de rueda. La cabecera dice que tramo estas
viendo (*viendo 1-20*). Con *Fijar* la caja conserva el tamaño exacto que le
des y todo lo demas se consulta con el scroll.

**Las cajas crecen solas.** Si los iconos que le tocan no caben, la caja se
agranda (manteniendose compacta) mientras tenga sitio libre alrededor, sin
pisar otras cajas ni salirse de la pantalla. Si ya no puede crecer, la cabecera
avisa: *Proyectos (+3 sin sitio)*.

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

Todo lo que haces con las cajas se guarda solo en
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

## Desarrollo

```bash
./dev.sh              # abre la app en una ventana normal, sin tocar el escritorio
./dev.sh --volcado    # ademas imprime en que celda y caja cae cada icono
./captura.sh foto.png # retrata la app con tus iconos sobre tu fondo de pantalla
./tests/ejecutar.sh   # pruebas sin ventanas + render de la capa a PNG
```

`captura.sh` existe porque GNOME en Wayland no deja hacer capturas de pantalla
desde fuera: la app se dibuja a si misma sobre el fondo de escritorio real y
guarda un PNG. Es la forma de ver como quedara algo sin cerrar sesion.

`dev.sh` es la forma de iterar: no hace falta cerrar sesion para ver un cambio.

### Donde esta cada cosa

| Archivo | Que hace |
|---|---|
| `app/boxStore.js` | Modelo, persistencia en JSON y evaluacion de reglas |
| `app/captura.js` | Retrato de la app a PNG, para verla sin capturas de pantalla |
| `app/boxLayer.js` | Geometria, dibujo, interaccion y menus de caja |
| `app/desktopGrid.js` | Grid de iconos. Parcheado: dibujo, eventos y ocupacion de celdas |
| `app/desktopManager.js` | Gestor global. Parcheado: asignacion, plegado y recolocacion |

Una caja es un rectangulo en celdas del grid, pero **reparte su interior con
su propia rejilla**: la cabecera cuesta solo sus 30 px, no una celda entera,
asi que una caja de 3x3 da nueve huecos y no seis (`slotFor` en boxLayer, que
`_addFileItemTo` usa para posicionar). Un icono asignado a una caja solo
puede ocupar celdas utiles de **su** caja; un icono libre solo puede ocupar
celdas que no pertenezcan a ninguna caja. Antes de repartir los iconos, cada
caja crece lo necesario para que quepan los suyos; si aun asi sobran, se
quedan dentro de la caja, fuera de la ventana visible, y se llega a ellos con
la barra de scroll: un icono de una caja nunca aparece suelto por el
escritorio.

## Limitaciones conocidas

- Las cajas crecen solas pero nunca encogen: si quieres una mas pequeña,
  achicala a mano (o fijala para que conserve el tamaño).
- Con cajas definidas se ignoran *mantener apilados* y *mantener ordenados*:
  esos modos recolocan todo por su cuenta y pelearian con las cajas.
- Las cadenas nuevas estan en español; las heredadas usan el catalogo de
  `zorin-desktop-icons` instalado en el sistema.

## Licencia

GPL-3.0, heredada de Desktop Icons NG (C) 2019 Sergio Costas y del fork de
Zorin OS.
