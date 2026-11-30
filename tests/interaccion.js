#!/usr/bin/env gjs
/* Prueba la interaccion de las cajas (plegar, mover, redimensionar) y las
 * reglas de clasificacion, sin abrir ventanas.
 */
'use strict';
imports.gi.versions.Gtk = '3.0';
imports.gi.versions.Gdk = '3.0';
const Gdk = imports.gi.Gdk;
const GLib = imports.gi.GLib;

const codePath = GLib.getenv('CAJAS_APP_PATH') || './app';
imports.searchPath.unshift(codePath);

const BoxLayer = imports.boxLayer;
const BoxStore = imports.boxStore;

let fallos = 0;
/**
 * @param descripcion
 * @param real
 * @param esperado
 */
function check(descripcion, real, esperado) {
    const ok = JSON.stringify(real) === JSON.stringify(esperado);
    if (!ok) {
        fallos++;
    }
    print(`${ok ? 'OK  ' : 'FALLA'} ${descripcion}${ok ? '' : ` -> ${JSON.stringify(real)} (esperado ${JSON.stringify(esperado)})`}`);
}

const WIDTH = 1920, HEIGHT = 1048, COLUMNS = 16, ROWS = 9;
const metrics = {
    width: WIDTH, height: HEIGHT, maxColumns: COLUMNS, maxRows: ROWS,
    elementWidth: Math.floor(WIDTH / COLUMNS), elementHeight: Math.floor(HEIGHT / ROWS),
};

const box = {id: 'b1', nombre: 'Caja', monitor: 0, col: 2, row: 1, cols: 4, rows: 4, plegada: false, reglas: []};
const cambios = [];
const store = {
    boxesForMonitor: () => [box],
    updateBox: (id, props) => {
        cambios.push(props);
        Object.assign(box, props);
    },
    flush: () => {},
};
let relayouts = 0;
const manager = {relayoutForBoxes: () => relayouts++};
const grid = {monitorIndex: 0, queue_draw: () => {}, metrics};

const layer = new BoxLayer.BoxLayer(grid, store, manager);
// Como en produccion: el grid conoce su capa, que es donde cae la vista previa.
grid.boxLayer = layer;

/**
 * @param button
 * @param type
 */
function fakeEvent(button, type = Gdk.EventType.BUTTON_PRESS) {
    return {
        get_button: () => [true, button],
        get_event_type: () => type,
    };
}

const r = layer.rectFor(box);

// --- plegar con el triangulo ---
check('press en triangulo consume el evento', layer.onButtonPress(r.x + 8, r.y + 14, fakeEvent(1)), true);
check('la caja queda plegada', box.plegada, true);
check('plegar provoca recolocacion', relayouts, 1);
layer.onButtonPress(r.x + 8, r.y + 14, fakeEvent(1));
check('vuelve a desplegarse', box.plegada, false);

// --- doble clic en la cabecera tambien pliega ---
layer.onButtonPress(r.x + 60, r.y + 10, fakeEvent(1, Gdk.EventType.DOUBLE_BUTTON_PRESS));
check('doble clic en cabecera pliega', box.plegada, true);
box.plegada = false;

// --- mover la caja arrastrando la cabecera ---
const antes = [box.col, box.row];
layer.onButtonPress(r.x + 60, r.y + 10, fakeEvent(1));
check('la capa queda ocupada al arrastrar', layer.isBusy, true);
layer.onMotion(r.x + 62, r.y + 12);
check('un temblor por debajo del umbral no mueve nada', [box.col, box.row], antes);
layer.onMotion(r.x + 60 + 3 * metrics.elementWidth, r.y + 10 + 2 * metrics.elementHeight);
layer.onButtonRelease();
check('la caja se mueve 3 columnas y 2 filas', [box.col, box.row], [5, 3]);
check('mover provoca recolocacion', relayouts, 4);
check('la capa deja de estar ocupada', layer.isBusy, false);

// --- redimensionar desde la esquina: la celda bajo el cursor pasa a ser
// la ultima celda de la caja ---
const r2 = layer.rectFor(box);
const agarreX = r2.x + r2.width - 5;
const agarreY = r2.y + r2.height - 5;
layer.onButtonPress(agarreX, agarreY, fakeEvent(1));
layer.onMotion(agarreX + 2 * metrics.elementWidth, agarreY + metrics.elementHeight);
layer.onButtonRelease();
check('la caja crece 2 columnas y 1 fila', [box.cols, box.rows], [6, 5]);

// --- no se puede encoger por debajo del minimo ---
layer.onButtonPress(layer.rectFor(box).x + layer.rectFor(box).width - 5,
    layer.rectFor(box).y + layer.rectFor(box).height - 5, fakeEvent(1));
layer.onMotion(layer.rectFor(box).x + 2, layer.rectFor(box).y + 2);
layer.onButtonRelease();
check('respeta el tamano minimo', [box.cols, box.rows], [BoxStore.MIN_COLS, BoxStore.MIN_ROWS]);

// --- el tamaño dado a mano manda sobre el crecimiento automatico ---
// Sin esto una caja encogida a 1x1 se volvia a estirar sola hasta que cabian
// todos sus iconos, y la barra de scroll no servia para nada.
check('redimensionar a mano fija el tamaño', box.tamanoManual, true);
check('una caja encogida a mano deja 19 de 20 para el scroll',
    layer.ensureCapacity(box, 20), 19);
check('y no ha crecido ni una celda', [box.cols, box.rows], [1, 1]);
layer.setContent(box.id, 20);
check('la caja de 1x1 tiene scroll', layer.hasScroll(box), true);
check('y llega hasta el ultimo icono', layer.maxScroll(box), 19);
layer.setContent(box.id, 0);
box.tamanoManual = false;

// --- la caja no se sale del grid al moverla ---
layer.onButtonPress(layer.rectFor(box).x + 60, layer.rectFor(box).y + 10, fakeEvent(1));
layer.onMotion(WIDTH + 500, HEIGHT + 500);
layer.onButtonRelease();
check('la caja se queda dentro del grid',
    [box.col + box.cols <= COLUMNS, box.row + box.rows <= ROWS], [true, true]);

// --- clic fuera de cualquier caja no se consume ---
box.col = 2; box.row = 1; box.cols = 4; box.rows = 4;
check('clic en escritorio libre no se consume', layer.onButtonPress(WIDTH - 10, HEIGHT - 10, fakeEvent(1)), false);
check('clic dentro del cuerpo no se consume (es para los iconos)',
    layer.onButtonPress(layer.rectFor(box).x + 40, layer.rectFor(box).y + 80, fakeEvent(1)), false);

// --- crecimiento automatico cuando no caben los iconos ---
box.col = 0; box.row = 0; box.cols = 3; box.rows = 3; box.plegada = false;
box.tamanoManual = false;
check('capacidad inicial (la cabecera ya no gasta una fila)', layer.cellsInside(box).length, 9);
let sobran = layer.ensureCapacity(box, 15);
check('crece hasta que caben los 15', layer.cellsInside(box).length >= 15, true);
check('no deja ninguno fuera', sobran, 0);
check('se mantiene dentro del grid',
    [box.col + box.cols <= COLUMNS, box.row + box.rows <= ROWS], [true, true]);
check('crece compacta, no en una tira', box.cols > 1 && box.rows > 1, true);

// no invade una caja vecina
const vecina = {id: 'b2', nombre: 'Vecina', monitor: 0, col: 4, row: 0, cols: 3, rows: 9, plegada: false, reglas: []};
const dos = [box, vecina];
const store2 = {boxesForMonitor: () => dos, updateBox: (id, props) => Object.assign(box, props)};
const layer2 = new BoxLayer.BoxLayer(grid, store2, manager);
box.col = 0; box.row = 0; box.cols = 2; box.rows = 2;
layer2.ensureCapacity(box, 200);
check('no pisa a la caja vecina', box.col + box.cols <= vecina.col, true);
check('lo que no cabe queda para el scroll', layer2.ensureCapacity(box, 200) > 0, true);

// una caja plegada no crece
box.plegada = true;
const antesPlegada = [box.cols, box.rows];
layer2.ensureCapacity(box, 50);
check('una caja plegada no crece', [box.cols, box.rows], antesPlegada);
box.plegada = false;

// --- la cabecera no se come una fila ---
box.col = 1; box.row = 1; box.cols = 3; box.rows = 3; box.plegada = false; box.color = null;
const rc = layer.rectFor(box);
const primero = layer.slotFor(box, box.col, box.row);
check('el primer icono cae justo bajo la cabecera', primero.y, rc.y + BoxLayer.HEADER_HEIGHT);
check('y no deja una fila vacia', primero.y < rc.y + metrics.elementHeight, true);
const ultimo = layer.slotFor(box, box.col + box.cols - 1, box.row + box.rows - 1);
check('el ultimo icono no se sale de la caja',
    [ultimo.x + ultimo.width <= rc.x + rc.width, ultimo.y + ultimo.height <= rc.y + rc.height],
    [true, true]);
check('los huecos reparten todo el interior',
    layer.slotFor(box, box.col, box.row + box.rows - 1).y + ultimo.height >= rc.y + rc.height - 2, true);
check('una celda de fuera no tiene hueco', layer.slotFor(box, 0, 0), null);
check('una caja plegada no da huecos',
    (() => { box.plegada = true; const h = layer.slotFor(box, box.col, box.row); box.plegada = false; return h; })(), null);
check('la fila de la cabecera ya es utilizable', layer.cellAvailableFor({boxId: 'b1'}, box.col, box.row), true);

// --- color ---
check('sin color asignado no hay acento', layer._acento(box), null);
box.color = 'azul';
check('el acento sale de la paleta', layer._acento(box), BoxLayer.COLORES.azul);
box.color = 'inventado';
check('un color desconocido no rompe el dibujo', layer._acento(box), null);
box.color = null;

// --- la forma que le das manda ---
box.col = 0; box.row = 0; box.cols = 3; box.rows = 1; box.plegada = false; box.bloqueada = false;
box.tamanoManual = false;
check('una tira de una fila es una forma valida', layer.cellsInside(box).length, 3);
layer.ensureCapacity(box, 10);
check('la tira crece a lo ancho', box.cols >= 10, true);
check('y nunca gana filas', box.rows, 1);
check('los iconos quedan en una sola linea',
    layer.cellsInside(box).every(([, fila]) => fila === box.row), true);

box.col = 0; box.row = 0; box.cols = 1; box.rows = 2;
layer.ensureCapacity(box, 6);
check('una columna crece a lo alto', box.rows >= 6, true);
check('y nunca gana columnas', box.cols, 1);

// dos columnas siguen siendo dos columnas
box.col = 0; box.row = 0; box.cols = 2; box.rows = 3;
layer.ensureCapacity(box, 12);
check('dos columnas crecen hacia abajo', box.rows >= 6, true);
check('y siguen siendo dos columnas', box.cols, 2);
check('los iconos ocupan solo esas dos columnas',
    layer.cellsInside(box).every(([columna]) => columna < box.col + 2), true);

// dos filas anchas se alargan a lo ancho
box.col = 0; box.row = 0; box.cols = 4; box.rows = 2;
layer.ensureCapacity(box, 20);
check('una caja ancha se alarga a lo ancho', box.cols >= 10, true);
check('y conserva sus dos filas', box.rows, 2);

// la cuadrada sigue creciendo compacta
box.col = 0; box.row = 0; box.cols = 2; box.rows = 2;
layer.ensureCapacity(box, 12);
check('una caja cuadrada crece por ambos lados', box.cols > 2 && box.rows > 2, true);

// una caja fijada conserva su tamaño exacto
box.col = 0; box.row = 0; box.cols = 2; box.rows = 2; box.bloqueada = true;
const sobranFijada = layer.ensureCapacity(box, 12);
check('una caja fijada no crece', [box.cols, box.rows], [2, 2]);
check('y los que no caben quedan para el scroll', sobranFijada, 8);
box.bloqueada = false;

// --- fijar una caja ---
box.col = 2; box.row = 1; box.cols = 3; box.rows = 3; box.bloqueada = true;
const rf = layer.rectFor(box);
const sitio = [box.col, box.row, box.cols, box.rows];
layer.onButtonPress(rf.x + 60, rf.y + 10, fakeEvent(1));
layer.onMotion(rf.x + 60 + 3 * metrics.elementWidth, rf.y + 10);
layer.onButtonRelease();
check('una caja fijada no se mueve', [box.col, box.row, box.cols, box.rows], sitio);
layer.onButtonPress(rf.x + rf.width - 5, rf.y + rf.height - 5, fakeEvent(1));
layer.onMotion(rf.x + rf.width + 3 * metrics.elementWidth, rf.y + rf.height);
layer.onButtonRelease();
check('una caja fijada no se redimensiona', [box.cols, box.rows], [sitio[2], sitio[3]]);
const plegadaAntes = box.plegada;
layer.onButtonPress(rf.x + 8, rf.y + 14, fakeEvent(1));
check('pero si se puede plegar', box.plegada, !plegadaAntes);
box.plegada = plegadaAntes;
box.bloqueada = false;

// --- rueda del raton sobre la cabecera ---
box.plegada = false;
const rr = layer.rectFor(box);
check('la rueda arriba pliega', (() => { layer.onScroll(rr.x + 60, rr.y + 10, Gdk.ScrollDirection.UP); return box.plegada; })(), true);
check('la rueda abajo despliega', (() => { layer.onScroll(rr.x + 60, rr.y + 10, Gdk.ScrollDirection.DOWN); return box.plegada; })(), false);
check('la rueda sobre el cuerpo no hace nada',
    layer.onScroll(rr.x + 40, rr.y + 90, Gdk.ScrollDirection.UP), false);

// --- resaltado del destino de un arrastre ---
check('marcar destino pide repintado', layer.setDropTarget('b1'), true);
check('marcar el mismo destino no repinta de nuevo', layer.setDropTarget('b1'), false);
check('soltar el destino pide repintado', layer.setDropTarget(null), true);

// --- ocultar todo ---
layer.setHidden(true);
check('oculto, la capa no dibuja', (() => {
    let pintado = false;
    layer.draw({save: () => { pintado = true; }});
    return pintado;
})(), false);
layer.setHidden(false);

// --- barra de scroll ---
box.col = 0; box.row = 0; box.cols = 2; box.rows = 2; box.plegada = false; box.bloqueada = true;
layer.setContent('b1', 4);
check('si todo cabe no hay barra', layer.hasScroll(box), false);
layer.setContent('b1', 10);
check('con mas iconos que huecos aparece la barra', layer.hasScroll(box), true);
check('capacidad de la caja', layer.capacityOf(box), 4);
check('filas que se pueden bajar', layer.maxScroll(box), 3);
check('empieza arriba del todo', layer.scrollOf(box), 0);
check('el scroll se guarda en la caja, no en memoria suelta',
    (() => { layer.setScroll(box, 2); return box.scroll; })(), 2);
check('y al releerlo sigue ahi', layer.scrollOf(box), 2);
layer.setScroll(box, 0);

const rs = layer.rectFor(box);
check('la rueda abajo desplaza', (() => { layer.onScroll(rs.x + 20, rs.y + 60, Gdk.ScrollDirection.DOWN); return layer.scrollOf(box); })(), 1);
check('la rueda arriba vuelve', (() => { layer.onScroll(rs.x + 20, rs.y + 60, Gdk.ScrollDirection.UP); return layer.scrollOf(box); })(), 0);
check('no sube por encima del principio', (() => { layer.onScroll(rs.x + 20, rs.y + 60, Gdk.ScrollDirection.UP); return layer.scrollOf(box); })(), 0);
layer.setScroll(box, 99);
check('no baja mas alla del final', layer.scrollOf(box), 3);
layer.setScroll(box, 0);

const barra = layer.scrollBarRect(box);
check('la barra cae dentro de la caja',
    [barra.x >= rs.x, barra.x + barra.width <= rs.x + rs.width, barra.y >= rs.y + BoxLayer.HEADER_HEIGHT],
    [true, true, true]);
check('pinchar la barra se reconoce', layer.hitTest(barra.x + 2, barra.y + 5).zone, 'scroll');
check('arrastrar el pulgar al fondo lleva al final', (() => {
    layer.onButtonPress(barra.x + 2, barra.y + 5, fakeEvent(1));
    layer.onMotion(barra.x + 2, barra.y + barra.height);
    layer.onButtonRelease();
    return layer.scrollOf(box);
})(), 3);
check('y el arrastre no ha tocado el tamaño', [box.cols, box.rows], [2, 2]);
layer.setScroll(box, 0);

check('los iconos dejan sitio a la barra',
    layer.slotFor(box, box.col + 1, box.row).x + layer.slotFor(box, box.col + 1, box.row).width <= barra.x,
    true);
layer.setContent('b1', 0);
box.bloqueada = false;

// --- brillo del cristal (gloss) ---
box.gloss = 0.5;
check('el brillo de siempre es el punto medio', layer._gloss(box), 1);
box.gloss = 1;
check('subido al maximo dobla la opacidad', layer._gloss(box), 2);
box.gloss = 0;
check('bajado del todo es puro cristal', layer._gloss(box), 0);
box.gloss = undefined;
check('sin valor guardado usa el de siempre', layer._gloss(box), 1);

const rg = layer.rectFor(box);
box.gloss = 0.5;
check('ctrl+rueda arriba sube el brillo',
    (() => { layer.onScroll(rg.x + 60, rg.y + 10, Gdk.ScrollDirection.UP, true); return box.gloss; })(), 0.6);
check('ctrl+rueda abajo lo baja',
    (() => { layer.onScroll(rg.x + 60, rg.y + 10, Gdk.ScrollDirection.DOWN, true); return box.gloss; })(), 0.5);
check('y ctrl+rueda no pliega la caja', box.plegada, false);
box.gloss = 1;
layer.onScroll(rg.x + 60, rg.y + 10, Gdk.ScrollDirection.UP, true);
check('no pasa del maximo', box.gloss, 1);
box.gloss = 0;
layer.onScroll(rg.x + 60, rg.y + 10, Gdk.ScrollDirection.DOWN, true);
check('ni del minimo', box.gloss, 0);
box.gloss = 0.5;

// --- lo que se guarda de cada caja ---
const almacen = new BoxStore.BoxStore();
const guardada = almacen._sanitize({id: 'g', nombre: 'G', monitor: 0, col: 0, row: 0, cols: 2, rows: 2,
    emoji: 'ha', gloss: 0.3, iconSize: 'small', scroll: 2});
check('el emoji se guarda', guardada.emoji, 'ha');
check('el brillo se guarda', guardada.gloss, 0.3);
check('el tamaño de icono se guarda', guardada.iconSize, 'small');
check('un brillo fuera de rango se recorta', almacen._sanitize({id: 'g', gloss: 5}).gloss, 1);
check('sin brillo definido, el de siempre', almacen._sanitize({id: 'g'}).gloss, 0.5);
check('un emoji larguisimo se recorta', almacen._sanitize({id: 'g', emoji: 'abcdefgh'}).emoji.length, 4);

// --- reglas de clasificacion ---
const reglas = new BoxStore.BoxStore();
/**
 * @param nombre
 * @param mime
 * @param dir
 */
function item(nombre, mime, dir = false) {
    return {fileName: nombre, uri: `file:///home/juan/Escritorio/${nombre}`, attributeContentType: mime, isDirectory: dir};
}
const caja = {id: 'r', nombre: 'r', monitor: 0, col: 0, row: 0, cols: 2, rows: 2, plegada: false,
    reglas: ['*.pdf', 'informe*', 'mime:image/*', 'carpetas', 'enlaces']};
check('extension', reglas.matchesRules(caja, item('factura.PDF', 'application/pdf')), true);
check('prefijo de nombre', reglas.matchesRules(caja, item('Informe-2026.odt', 'application/vnd.oasis')), true);
check('tipo de contenido', reglas.matchesRules(caja, item('foto.jpeg', 'image/jpeg')), true);
check('carpetas', reglas.matchesRules(caja, item('Proyectos', 'inode/directory', true)), true);
check('lanzadores', reglas.matchesRules(caja, item('VPN.desktop', 'application/x-desktop')), true);
check('lo que no encaja se queda fuera', reglas.matchesRules(caja, item('notas.txt', 'text/plain')), false);

const ahora = Math.floor(Date.now() / 1000);
const porFecha = {id: 'f', nombre: 'f', monitor: 0, col: 0, row: 0, cols: 2, rows: 2, plegada: false, reglas: ['recientes:7']};
check('recientes: entra lo de ayer',
    reglas.matchesRules(porFecha, Object.assign(item('hoy.txt', 'text/plain'), {modifiedTime: ahora - 86400})), true);
check('recientes: queda fuera lo de hace un mes',
    reglas.matchesRules(porFecha, Object.assign(item('viejo.txt', 'text/plain'), {modifiedTime: ahora - 30 * 86400})), false);
const porTamano = {id: 't', nombre: 't', monitor: 0, col: 0, row: 0, cols: 2, rows: 2, plegada: false, reglas: ['mayores:100MB']};
check('mayores: entra un archivo de 200 MB',
    reglas.matchesRules(porTamano, Object.assign(item('a.iso', 'x'), {fileSize: 200 * 1048576})), true);
check('mayores: queda fuera uno de 2 MB',
    reglas.matchesRules(porTamano, Object.assign(item('b.jpg', 'image/jpeg'), {fileSize: 2 * 1048576})), false);
check('un tamaño mal escrito no rompe nada',
    reglas.matchesRules({id: 'z', nombre: 'z', monitor: 0, col: 0, row: 0, cols: 2, rows: 2, plegada: false, reglas: ['mayores:mucho']},
        Object.assign(item('c.bin', 'x'), {fileSize: 999999999})), false);

// --- sacar un icono de una caja manda sobre las reglas ---
const st = new BoxStore.BoxStore();
st._boxes = [{id: 'c1', nombre: 'Carpetas', monitor: 0, col: 0, row: 0, cols: 3, rows: 3, plegada: false, reglas: ['carpetas']}];
st._assignments = {};
const carpeta = {fileName: 'Proyectos', uri: 'file:///x/Proyectos', attributeContentType: 'inode/directory', isDirectory: true};
check('la regla la mete en la caja', st.boxIdFor(carpeta), 'c1');
st.setAssignment(carpeta.uri, BoxStore.LIBRE);
check('arrastrada fuera, se queda fuera', st.boxIdFor(carpeta), null);
st.setAssignment(carpeta.uri, 'c1');
check('arrastrada dentro, vuelve a la caja', st.boxIdFor(carpeta), 'c1');
st.setAssignment(carpeta.uri, null);
check('sin asignacion, mandan las reglas', st.boxIdFor(carpeta), 'c1');
st._saveTimeout && GLib.source_remove(st._saveTimeout);

// --- mover una caja no puede pisar otra ---
const ocupada = {id: 'v1', nombre: 'Ocupada', monitor: 0, col: 8, row: 0, cols: 4, rows: 4, plegada: false, reglas: []};
const movil = {id: 'm1', nombre: 'Movil', monitor: 0, col: 0, row: 0, cols: 3, rows: 3, plegada: false, reglas: []};
const dosCajas = [ocupada, movil];
const store3 = {
    boxesForMonitor: () => dosCajas,
    updateBox: (id, props) => Object.assign(dosCajas.find(b => b.id === id), props),
    flush: () => {},
};
const grid3 = {monitorIndex: 0, queue_draw: () => {}, metrics};
const layer3 = new BoxLayer.BoxLayer(grid3, store3, manager);
grid3.boxLayer = layer3;

const rm = layer3.rectFor(movil);
layer3.onButtonPress(rm.x + 60, rm.y + 10, fakeEvent(1));
// arrastre valido de 2 columnas, y luego encima de la caja ocupada
layer3.onMotion(rm.x + 60 + 2 * metrics.elementWidth, rm.y + 10);
check('la posicion libre vale', layer3._preview.valid, true);
layer3.onMotion(rm.x + 60 + 9 * metrics.elementWidth, rm.y + 10);
check('encima de otra caja no vale', layer3._preview.valid, false);
layer3.onButtonRelease();
check('al soltar sobre otra caja aterriza en la ultima posicion valida',
    [movil.col, movil.row], [2, 0]);
check('y no se queda pisando a la vecina', movil.col + movil.cols <= ocupada.col, true);

// redimensionar tampoco puede comerse a la vecina
movil.col = 0; movil.row = 0; movil.cols = 3; movil.rows = 3;
const rResize = layer3.rectFor(movil);
layer3.onButtonPress(rResize.x + rResize.width - 5, rResize.y + rResize.height - 5, fakeEvent(1));
layer3.onMotion(rResize.x + rResize.width - 5 + 7 * metrics.elementWidth, rResize.y + rResize.height - 5);
check('crecer sobre la vecina no vale', layer3._preview.valid, false);
layer3.onButtonRelease();
check('al redimensionar no invade a la vecina', movil.col + movil.cols <= ocupada.col, true);

// --- llevar una caja a la otra pantalla arrastrandola ---
const cajaA = {id: 'a1', nombre: 'Viajera', monitor: 0, col: 1, row: 1, cols: 3, rows: 3, plegada: false, reglas: []};
const todas = [cajaA];
const store4 = {
    boxesForMonitor: m => todas.filter(b => b.monitor === m),
    updateBox: (id, props) => Object.assign(todas.find(b => b.id === id), props),
    flush: () => {},
};
// dos monitores de 1920 lado a lado, como eDP-1 + HDMI-1
/**
 * @param indice
 * @param offsetX
 */
function fakeGridMonitor(indice, offsetX) {
    const g = {
        monitorIndex: indice,
        metrics,
        queue_draw: () => {},
        coordinatesLocalToGlobal: (x, y) => [x + offsetX, y],
        coordinatesGlobalToLocal: (X, Y) => [X - offsetX, Y],
        containsGlobal: (X, Y) =>
            X >= offsetX && X < offsetX + WIDTH && Y >= 0 && Y < HEIGHT,
    };
    return g;
}
const gridIzq = fakeGridMonitor(0, 0);
const gridDer = fakeGridMonitor(1, WIDTH);
const layerIzq = new BoxLayer.BoxLayer(gridIzq, store4, null);
const layerDer = new BoxLayer.BoxLayer(gridDer, store4, null);
gridIzq.boxLayer = layerIzq;
gridDer.boxLayer = layerDer;
const manager2 = {
    relayoutForBoxes: () => {},
    gridAtGlobal: (X, Y) => [gridIzq, gridDer].find(g => g.containsGlobal(X, Y)) || null,
};
layerIzq._desktopManager = manager2;
layerDer._desktopManager = manager2;

const ra = layerIzq.rectFor(cajaA);
layerIzq.onButtonPress(ra.x + 60, ra.y + 10, fakeEvent(1));
// el puntero cruza al monitor derecho: coordenadas locales mas alla del ancho
layerIzq.onMotion(WIDTH + 60 + 2 * metrics.elementWidth, ra.y + 10);
check('la vista previa pasa al grid de la derecha', layerDer._preview !== null, true);
check('y es una caja forastera', layerDer._preview.foreign, true);
check('la izquierda ya no la previsualiza', layerIzq._preview, null);
layerIzq.onButtonRelease();
check('la caja cambia de monitor', cajaA.monitor, 1);
check('y conserva su tamaño', [cajaA.cols, cajaA.rows], [3, 3]);
check('ya no esta en el monitor izquierdo', store4.boxesForMonitor(0).length, 0);

// volver a la izquierda arrastrando en sentido contrario
const rb = layerDer.rectFor(cajaA);
layerDer.onButtonPress(rb.x + 60, rb.y + 10, fakeEvent(1));
layerDer.onMotion(-WIDTH + rb.x + 60, rb.y + 10);
layerDer.onButtonRelease();
check('y vuelve al monitor izquierdo', cajaA.monitor, 0);

// --- findSpotFor: hueco libre mas cercano ---
const spot = layer3.findSpotFor({id: null, cols: 3, rows: 3, plegada: false}, 8, 0);
check('busca un hueco que no pise nada',
    layer3._fits(spot, null, false), true);
check('no devuelve hueco si no cabe en ninguna parte',
    layer3.findSpotFor({id: null, cols: COLUMNS, rows: ROWS, plegada: false}, 0, 0), null);

// --- widgets: cajas con tipo, que no guardan iconos ---
const tienda = new BoxStore.BoxStore();
// sin tocar el JSON del usuario: se trabaja sobre la lista en memoria
tienda._boxes = [];
tienda.save = () => {};
tienda._saveNow = () => {};
const reloj = tienda.addBox({nombre: 'Reloj', tipo: 'reloj', col: 0, row: 0, cols: 4, rows: 2});
const cajaIconos = tienda.addBox({nombre: 'Caja', col: 5, row: 0, cols: 3, rows: 3, reglas: ['*.pdf']});

check('un widget se reconoce como tal', BoxStore.esWidget(reloj), true);
check('una caja normal no', BoxStore.esWidget(cajaIconos), false);
check('el tipo invalido cae en iconos',
    tienda.addBox({nombre: 'X', tipo: 'inventado'}).tipo, 'iconos');
check('el reloj nace con su configuracion por defecto',
    [reloj.conf.formato24, reloj.conf.segundos, reloj.conf.fecha], [true, false, true]);

// la conf se fusiona: cambiar una clave no borra las otras
tienda.updateBox(reloj.id, {conf: {segundos: true}});
check('updateBox fusiona la conf en vez de reemplazarla',
    [reloj.conf.formato24, reloj.conf.segundos, reloj.conf.fecha], [true, true, true]);

const clima = tienda.addBox({nombre: 'Clima', tipo: 'clima', col: 9, row: 0, cols: 2, rows: 2,
    conf: {lugar: 'Santiago', lat: -33.45, lon: -70.66}});
check('el clima guarda la coordenada', [clima.conf.lat, clima.conf.lon], [-33.45, -70.66]);
check('y la unidad por defecto es celsius', clima.conf.unidad, 'c');
tienda.updateBox(clima.id, {conf: {ultimo: {temp: 14, texto: 'Nublado'}}});
check('la ultima lectura sobrevive a la fusion',
    [clima.conf.lugar, clima.conf.ultimo.temp], ['Santiago', 14]);

const pizarra = tienda.addBox({nombre: 'Ideas', tipo: 'pizarra', col: 0, row: 3, cols: 5, rows: 4,
    conf: {fondo: 'blanco', notas: [
        {id: 'n1', texto: '  Llamar a soporte  ', x: -1, y: 2, w: 0, h: 4,
            color: 'inventado', rotacion: 30, completada: 1},
    ]}});
check('la pizarra conserva su tipo', pizarra.tipo, 'pizarra');
check('la pizarra sanea fondo y notas',
    [pizarra.conf.fondo, pizarra.conf.notas.length, pizarra.conf.notas[0].texto,
        pizarra.conf.notas[0].x, pizarra.conf.notas[0].y,
        pizarra.conf.notas[0].w, pizarra.conf.notas[0].h,
        pizarra.conf.notas[0].color, pizarra.conf.notas[0].rotacion,
        pizarra.conf.notas[0].completada],
    ['blanco', 1, 'Llamar a soporte', 0, 1, 0.12, 0.8, 'amarillo', 3, true]);
const pizarraVacia = tienda.addBox({nombre: 'Pizarra', tipo: 'pizarra'});
check('la pizarra nace con corcho y sin notas',
    [pizarraVacia.conf.fondo, pizarraVacia.conf.notas.length], ['corcho', 0]);

// un PDF del escritorio va a la caja de iconos, nunca a un widget
const pdf = {uri: 'file:///x/informe.pdf', fileName: 'informe.pdf', attributeContentType: 'application/pdf'};
check('las reglas no capturan iconos para un widget', tienda.boxIdFor(pdf), cajaIconos.id);
tienda.updateBox(reloj.id, {reglas: ['*.pdf']});
check('ni aunque el widget tenga reglas escritas a mano', tienda.boxIdFor(pdf), cajaIconos.id);

const gridW = {monitorIndex: 0, queue_draw: () => {}, metrics};
const layerW = new BoxLayer.BoxLayer(gridW, tienda, manager);
gridW.boxLayer = layerW;
const nuevaNota = layerW.addNote(pizarraVacia, 'Preparar reunión', 0.5, 0.6);
check('se puede añadir una nota a la pizarra',
    [pizarraVacia.conf.notas.length, nuevaNota.texto, nuevaNota.x, nuevaNota.y],
    [1, 'Preparar reunión', 0.5, 0.6]);
layerW.moveNote(pizarraVacia, nuevaNota.id, 2, -1);
check('mover una nota conserva coordenadas normalizadas',
    [pizarraVacia.conf.notas[0].x, pizarraVacia.conf.notas[0].y], [1, 0]);
layerW.removeNote(pizarraVacia, nuevaNota.id);
check('se puede eliminar una nota', pizarraVacia.conf.notas.length, 0);
check('un widget no ofrece celdas para iconos', layerW.cellsInside(reloj).length, 0);
check('una caja normal si', layerW.cellsInside(cajaIconos).length, 9);
check('y por eso su capacidad es cero (ni scroll ni crecimiento)',
    [layerW.capacityOf(reloj), layerW.hasScroll(reloj)], [0, false]);
check('pero sigue reservando sus celdas frente a los iconos sueltos',
    layerW.cellAvailableFor({boxId: null}, 1, 1), false);

const rw = layerW.rectFor(reloj);
check('el widget entero es zona de arrastre (no solo la cabecera)',
    layerW.hitTest(rw.x + rw.width / 2, rw.y + rw.height / 2).zone, 'header');
check('salvo la esquina, que redimensiona',
    layerW.hitTest(rw.x + rw.width - 4, rw.y + rw.height - 4).zone, 'resize');
const rn = layerW.noteRect(pizarra, pizarra.conf.notas[0]);
check('la pizarra tiene un render propio', typeof layerW._drawPizarra, 'function');
check('las notas tienen editor y menu propio',
    [typeof layerW._askNote, typeof layerW.showNoteMenu], ['function', 'function']);
const hitNota = layerW.hitTest(rn.x + rn.width / 2, rn.y + rn.height / 2);
check('una nota adhesiva tiene su propia zona interactiva', hitNota.zone, 'note');
check('el hit de una nota devuelve su identificador', hitNota.note.id, 'n1');
const antesNota = [pizarra.conf.notas[0].x, pizarra.conf.notas[0].y];
check('presionar una nota inicia su arrastre',
    layerW.onButtonPress(rn.x + rn.width / 2, rn.y + rn.height / 2, fakeEvent(1)), true);
layerW.onMotion(rn.x + rn.width / 2 + 80, rn.y + rn.height / 2 - 80);
layerW.onButtonRelease();
check('arrastrar una nota cambia su posicion dentro de la pizarra',
    [pizarra.conf.notas[0].x > antesNota[0], pizarra.conf.notas[0].y < antesNota[1]], [true, true]);
const antesW = pizarra.conf.notas[0].w;
const nr = layerW.noteRect(pizarra, pizarra.conf.notas[0]);
layerW.onButtonPress(nr.x + nr.width - 5, nr.y + nr.height - 5, fakeEvent(1));
layerW.onMotion(nr.x + nr.width - 5 + 40, nr.y + nr.height - 5 + 20);
layerW.onButtonRelease();
check('redimensionar una nota cambia su tamaño', pizarra.conf.notas[0].w > antesW, true);
layerW.toggleCollapsed(reloj);
check('un widget no se pliega', reloj.plegada, false);

// --- capas: el orden del array es el orden de dibujo (la ultima va encima) ---
const capas = tienda.addBox({nombre: 'Capas', tipo: 'pizarra', col: 8, row: 5, cols: 5, rows: 4});
const ca = layerW.addNote(capas, 'A', 0.1, 0.1);
const cb = layerW.addNote(capas, 'B', 0.5, 0.5);
const cc = layerW.addNote(capas, 'C', 0.8, 0.8);
const ids = () => capas.conf.notas.map(n => n.texto).join('');
layerW.bringNoteToFront(capas, ca.id);
check('traer al frente deja la nota la ultima', ids(), 'BCA');
layerW.sendNoteToBack(capas, cc.id);
check('enviar atras la deja la primera', ids(), 'CBA');
check('traer al frente la que ya esta delante no cambia nada', (layerW.bringNoteToFront(capas, ca.id), ids()), 'CBA');
layerW.destroy();

print(fallos === 0 ? '\nTodo correcto' : `\n${fallos} comprobaciones fallidas`);
