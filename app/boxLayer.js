/* Cajas de Escritorio
 *
 * Capa de cajas de un grid (un monitor): geometria, dibujo e interaccion.
 *
 * El contenedor del grid es un Gtk.Fixed; las cajas se pintan en el handler
 * 'draw' del contenedor, que corre antes de que GTK dibuje los hijos, asi que
 * quedan por debajo de los iconos.
 */
/* exported BoxLayer, HEADER_HEIGHT */
'use strict';
const Gtk = imports.gi.Gtk;
const Gdk = imports.gi.Gdk;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const PangoCairo = imports.gi.PangoCairo;

const BoxStore = imports.boxStore;

var HEADER_HEIGHT = 30;

/* Acentos de caja. El gris es el de siempre: sin color asignado. */
var COLORES = {
    gris: null,
    azul: [0.35, 0.60, 0.95],
    verde: [0.38, 0.78, 0.46],
    ambar: [0.95, 0.72, 0.25],
    rojo: [0.92, 0.45, 0.42],
    violeta: [0.70, 0.55, 0.95],
    turquesa: [0.28, 0.78, 0.76],
};
/* Una lectura de clima mas vieja que esto ya no es el tiempo que hace: se
 * sigue mostrando, pero avisando. Igual que CADUCA en clima.js.
 */
const CLIMA_CADUCA = 2 * 3600;
const RESIZE_GRIP = 18;
const SCROLLBAR_WIDTH = 10;
const TOGGLE_WIDTH = 26;
const CORNER_RADIUS = 12;
const DRAG_THRESHOLD = 4;

var BoxLayer = class {
    constructor(grid, store, desktopManager) {
        this._grid = grid;
        this._store = store;
        this._desktopManager = desktopManager;
        this._hoverId = null;
        this._action = null;
        this._preview = null;
        this._counts = {};
        this._dropTargetId = null;
        this._tickID = 0;
        this._armarTick();
    }

    /* El reloj se repinta solo. Se rearma en cada disparo en vez de usar un
     * intervalo fijo: asi el cambio de minuto cae en el segundo exacto aunque
     * el proceso se haya dormido, y sin segundos solo hay un repintado por
     * minuto en vez de sesenta.
     */
    _armarTick() {
        if (this._tickID) {
            GLib.source_remove(this._tickID);
            this._tickID = 0;
        }
        const relojes = this.boxes.filter(b => b.tipo === 'reloj');
        if (!relojes.length) {
            return;
        }
        const conSegundos = relojes.some(b => b.conf && b.conf.segundos);
        const ahora = GLib.DateTime.new_now_local();
        const resto = ahora.get_seconds() % 1;
        const espera = conSegundos
            ? Math.max(100, Math.round((1 - resto) * 1000))
            : Math.max(100, Math.round((60 - ahora.get_second() - resto) * 1000));
        this._tickID = GLib.timeout_add(GLib.PRIORITY_DEFAULT, espera, () => {
            this._tickID = 0;
            for (let box of this.boxes) {
                if (box.tipo === 'reloj') {
                    this._repintar(box);
                }
            }
            this._armarTick();
            return GLib.SOURCE_REMOVE;
        });
    }

    /* Repinta solo el area de una caja, no todo el escritorio. */
    _repintar(box) {
        const r = this.rectFor(box);
        if (this._grid.queueDrawArea) {
            this._grid.queueDrawArea(r.x, r.y, r.width, r.height);
        } else {
            this._grid.queue_draw();
        }
    }

    destroy() {
        if (this._tickID) {
            GLib.source_remove(this._tickID);
            this._tickID = 0;
        }
    }

    setCount(boxId, cuantos) {
        this._counts[boxId] = cuantos;
    }

    /* --------------------------- scroll --------------------------------- */

    /* Cuantos iconos quiere mostrar la caja en total (quepan o no). */
    setContent(boxId, total) {
        if (!this._content) {
            this._content = {};
        }
        this._content[boxId] = total;
    }

    _contentOf(box) {
        return (this._content && this._content[box.id]) || 0;
    }

    capacityOf(box) {
        return this.cellsInside(box).length;
    }

    hasScroll(box) {
        return !box.plegada && this._contentOf(box) > this.capacityOf(box);
    }

    /* Ultima fila a la que se puede bajar. */
    maxScroll(box) {
        if (!this.hasScroll(box)) {
            return 0;
        }
        const filasTotales = Math.ceil(this._contentOf(box) / Math.max(1, box.cols));
        return Math.max(0, filasTotales - box.rows);
    }

    /* El scroll vive en el JSON, como el resto de la caja: al volver a entrar
     * cada caja sigue mostrando el tramo que estabas viendo. El recorte se
     * hace al leer, no al guardar, para no perder la posicion mientras el
     * contenido aun no esta contado.
     */
    scrollOf(box) {
        return Math.max(0, Math.min(box.scroll || 0, this.maxScroll(box)));
    }

    setScroll(box, filas) {
        const nuevo = Math.max(0, Math.min(Math.round(filas), this.maxScroll(box)));
        if (nuevo === this.scrollOf(box)) {
            return false;
        }
        this._store.updateBox(box.id, {scroll: nuevo});
        return true;
    }

    scrollBy(box, filas) {
        if (!this.setScroll(box, this.scrollOf(box) + filas)) {
            return false;
        }
        this._desktopManager.relayoutForBoxes();
        return true;
    }

    /* Franja de la barra, en pixeles locales. */
    scrollBarRect(box) {
        const r = this.rectFor(box);
        return {
            x: r.x + r.width - SCROLLBAR_WIDTH - 2,
            y: r.y + HEADER_HEIGHT + 4,
            width: SCROLLBAR_WIDTH,
            height: Math.max(0, r.height - HEADER_HEIGHT - 8),
        };
    }

    /* Caja resaltada mientras se arrastran iconos sobre ella. */
    setDropTarget(boxId) {
        if (this._dropTargetId === boxId) {
            return false;
        }
        this._dropTargetId = boxId;
        return true;
    }

    get boxes() {
        return this._store.boxesForMonitor(this._grid.monitorIndex);
    }

    /* ----------------------------- geometria ----------------------------- */

    /* Rectangulo en pixeles locales del contenedor para una caja. */
    rectFor(box, overrideGeometry = null) {
        const geometry = overrideGeometry || box;
        const m = this._grid.metrics;
        const col = Math.min(geometry.col, Math.max(0, m.maxColumns - 1));
        const row = Math.min(geometry.row, Math.max(0, m.maxRows - 1));
        const cols = Math.min(geometry.cols, m.maxColumns - col);
        const rows = Math.min(geometry.rows, m.maxRows - row);
        const x = Math.floor(m.width * col / m.maxColumns);
        const y = Math.floor(m.height * row / m.maxRows);
        const x2 = Math.floor(m.width * (col + cols) / m.maxColumns);
        const y2 = Math.floor(m.height * (row + rows) / m.maxRows);
        return {
            x, y,
            width: x2 - x,
            height: box.plegada ? HEADER_HEIGHT : y2 - y,
            col, row, cols, rows,
        };
    }

    noteRect(box, note) {
        const r = this.rectFor(box);
        const pad = Math.max(8, Math.min(18, Math.floor(Math.min(r.width, r.height) * 0.04)));
        const width = Math.max(24, (r.width - pad * 2) * note.w);
        const height = Math.max(24, (r.height - pad * 2) * note.h);
        const disponibleX = Math.max(0, r.width - pad * 2 - width);
        const disponibleY = Math.max(0, r.height - pad * 2 - height);
        return {
            x: r.x + pad + disponibleX * note.x,
            y: r.y + pad + disponibleY * note.y,
            width,
            height,
        };
    }

    addNote(box, texto, x = 0.08, y = 0.10) {
        const notas = ((box.conf && box.conf.notas) || []).slice();
        const note = {
            id: `n${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
            texto,
            x,
            y,
            w: 0.28,
            h: 0.24,
            color: 'amarillo',
            rotacion: 0,
            completada: false,
        };
        notas.push(note);
        this._store.updateBox(box.id, {conf: {notas}});
        this._grid.queue_draw();
        return box.conf.notas.find(n => n.id === note.id);
    }

    updateNote(box, noteId, props) {
        const notas = ((box.conf && box.conf.notas) || []).map(note =>
            note.id === noteId ? Object.assign({}, note, props) : note);
        this._store.updateBox(box.id, {conf: {notas}});
        this._grid.queue_draw();
        return box.conf.notas.find(n => n.id === noteId) || null;
    }

    moveNote(box, noteId, x, y) {
        return this.updateNote(box, noteId, {
            x: Math.max(0, Math.min(1, x)),
            y: Math.max(0, Math.min(1, y)),
        });
    }

    removeNote(box, noteId) {
        const notas = ((box.conf && box.conf.notas) || []).filter(note => note.id !== noteId);
        this._store.updateBox(box.id, {conf: {notas}});
        this._grid.queue_draw();
    }

    /* El orden del array es el orden de dibujo: la ultima nota va encima. */
    _reorderNote(box, noteId, alFrente) {
        const notas = ((box.conf && box.conf.notas) || []).slice();
        const i = notas.findIndex(n => n.id === noteId);
        if (i < 0 || (alFrente ? i === notas.length - 1 : i === 0)) {
            return;
        }
        const [nota] = notas.splice(i, 1);
        if (alFrente) {
            notas.push(nota);
        } else {
            notas.unshift(nota);
        }
        this._store.updateBox(box.id, {conf: {notas}});
        this._grid.queue_draw();
    }

    bringNoteToFront(box, noteId) {
        this._reorderNote(box, noteId, true);
    }

    sendNoteToBack(box, noteId) {
        this._reorderNote(box, noteId, false);
    }

    /* Celda del grid que contiene un punto local, sin salirse del grid. */
    cellAt(localX, localY) {
        const m = this._grid.metrics;
        const col = Math.max(0, Math.min(m.maxColumns - 1, Math.floor(localX / m.elementWidth)));
        const row = Math.max(0, Math.min(m.maxRows - 1, Math.floor(localY / m.elementHeight)));
        return [col, row];
    }

    /* Cuantas filas de celdas ocupa la cabecera. */
    _headerRows() {
        const m = this._grid.metrics;
        return Math.max(1, Math.ceil(HEADER_HEIGHT / m.elementHeight));
    }

    /* Caja a la que pertenece una celda, o null. */
    boxAtCell(col, row) {
        for (let box of this.boxes) {
            const r = this.rectFor(box);
            if (box.plegada) {
                if (col >= r.col && col < r.col + r.cols &&
                    row >= r.row && row < r.row + this._headerRows()) {
                    return box;
                }
                continue;
            }
            if (col >= r.col && col < r.col + r.cols &&
                row >= r.row && row < r.row + r.rows) {
                return box;
            }
        }
        return null;
    }

    /* Celdas utiles de una caja, en orden de lectura. La cabecera no gasta
     * una fila: los iconos se reparten en el hueco que queda bajo ella.
     */
    cellsInside(box) {
        const r = this.rectFor(box);
        const cells = [];
        // Un widget ocupa sus celdas pero no admite iconos dentro: sin celdas
        // utiles no hay reparto, ni barra de scroll, ni crecimiento automatico.
        if (box.plegada || BoxStore.esWidget(box)) {
            return cells;
        }
        for (let row = r.row; row < r.row + r.rows; row++) {
            for (let col = r.col; col < r.col + r.cols; col++) {
                cells.push([col, row]);
            }
        }
        return cells;
    }

    /* Hueco en pixeles donde va el icono de una celda que cae dentro de una
     * caja. La caja reparte su area interior entre sus propias filas, asi que
     * la cabecera solo cuesta sus 30 px, no una celda entera.
     */
    slotFor(box, column, row) {
        const r = this.rectFor(box);
        if (box.plegada ||
            column < r.col || column >= r.col + r.cols ||
            row < r.row || row >= r.row + r.rows) {
            return null;
        }
        const fila = row - r.row;
        const columna = column - r.col;
        const interior = Math.max(1, r.height - HEADER_HEIGHT);
        const ancho = this.hasScroll(box) ? Math.max(1, r.width - SCROLLBAR_WIDTH - 4) : r.width;
        const y0 = r.y + HEADER_HEIGHT + Math.floor(interior * fila / r.rows);
        const y1 = r.y + HEADER_HEIGHT + Math.floor(interior * (fila + 1) / r.rows);
        const x0 = r.x + Math.floor(ancho * columna / r.cols);
        const x1 = r.x + Math.floor(ancho * (columna + 1) / r.cols);
        return {x: x0, y: y0, width: x1 - x0, height: y1 - y0};
    }

    /* Puede un fileItem ocupar esta celda?
     * - item de una caja: solo celdas utiles de SU caja
     * - item libre: solo celdas que no pertenezcan a ninguna caja
     */
    cellAvailableFor(fileItem, col, row) {
        const box = this.boxAtCell(col, row);
        const wanted = fileItem ? fileItem.boxId : null;
        if (!box) {
            return !wanted;
        }
        return !!wanted && box.id === wanted;
    }

    /* Rectangulo logico que ocupa una caja (plegada: solo la cabecera). */
    _occupiedRect(box) {
        const r = this.rectFor(box);
        return {
            col: r.col,
            row: r.row,
            cols: r.cols,
            rows: box.plegada ? this._headerRows() : r.rows,
        };
    }

    /* Cabe esta geometria en el grid sin pisar otra caja?
     * "plegada" es la de la caja que se esta colocando: plegada solo ocupa su
     * cabecera, asi que puede quedar sobre celdas que al desplegarse pisarian
     * otra caja, igual que ya hacen las cajas plegadas ya colocadas.
     */
    _fits(geometry, exceptId, plegada = false) {
        const m = this._grid.metrics;
        if (geometry.col < 0 || geometry.row < 0 ||
            geometry.col + geometry.cols > m.maxColumns ||
            geometry.row + geometry.rows > m.maxRows) {
            return false;
        }
        const propias = plegada
            ? Math.min(geometry.rows, this._headerRows())
            : geometry.rows;
        for (let other of this.boxes) {
            if (other.id === exceptId) {
                continue;
            }
            const o = this._occupiedRect(other);
            const solapan = geometry.col < o.col + o.cols &&
                            o.col < geometry.col + geometry.cols &&
                            geometry.row < o.row + o.rows &&
                            o.row < geometry.row + propias;
            if (solapan) {
                return false;
            }
        }
        return true;
    }

    /* Crece una celda. La forma que le has dado manda:
     *   mas ancha que alta -> se alarga a lo ancho y conserva sus filas
     *   mas alta que ancha -> crece hacia abajo y conserva sus columnas
     *   cuadrada           -> crece compacta, por donde haya sitio
     * Asi una tira de una fila sigue siendo una linea, y una de dos columnas
     * sigue teniendo dos columnas por muchos iconos que le toquen. Si no cabe
     * crecer en su direccion, no se deforma: lo sobrante se avisa en la
     * cabecera.
     */
    _tryGrow(box, direccion) {
        let candidatos;
        if (direccion === 'ancho') {
            candidatos = [{cols: 1, rows: 0}];
        } else if (direccion === 'alto') {
            candidatos = [{cols: 0, rows: 1}];
        } else {
            // compacta: por el lado mas corto, para no desfigurarla
            candidatos = box.cols <= box.rows
                ? [{cols: 1, rows: 0}, {cols: 0, rows: 1}]
                : [{cols: 0, rows: 1}, {cols: 1, rows: 0}];
        }
        for (let delta of candidatos) {
            const geometry = {
                col: box.col,
                row: box.row,
                cols: box.cols + delta.cols,
                rows: box.rows + delta.rows,
            };
            if (this._fits(geometry, box.id, box.plegada)) {
                this._store.updateBox(box.id, geometry);
                return true;
            }
        }
        return false;
    }

    /* Agranda la caja hasta que quepan "necesarias" celdas utiles, mientras
     * haya sitio libre a su alrededor. Devuelve cuantas se quedan fuera.
     */
    ensureCapacity(box, necesarias) {
        if (box.plegada) {
            return 0;
        }
        if (box.bloqueada || box.tamanoManual) {
            // Fijada, o con un tamaño dado a mano con el tirador: respeta ese
            // tamaño tal cual, aunque sobren iconos. Para eso esta el scroll:
            // si aqui creciese, una caja de 1x1 volveria a estirarse sola y no
            // habria forma de tener una caja mas pequeña que su contenido.
            return Math.max(0, necesarias - this.cellsInside(box).length);
        }
        // La direccion se decide una sola vez, con la forma que tiene ahora:
        // si se recalculase en cada paso, el primer crecimiento desempataria
        // una caja cuadrada y acabaria convirtiendola en una tira.
        let direccion = 'compacta';
        if (box.cols > box.rows) {
            direccion = 'ancho';
        } else if (box.rows > box.cols) {
            direccion = 'alto';
        }
        let guard = 0;
        while (this.cellsInside(box).length < necesarias && guard++ < 256) {
            if (!this._tryGrow(box, direccion)) {
                break;
            }
        }
        return Math.max(0, necesarias - this.cellsInside(box).length);
    }

    /* Primer hueco libre para esta caja en este monitor, lo mas cerca que se
     * pueda de (preferCol, preferRow). Devuelve la geometria o null si no cabe
     * en ninguna parte. Se usa al llevar una caja a otra pantalla y al crear.
     */
    findSpotFor(box, preferCol = 0, preferRow = 0) {
        const m = this._grid.metrics;
        const cols = Math.max(BoxStore.MIN_COLS, Math.min(box.cols, m.maxColumns));
        const rows = Math.max(BoxStore.MIN_ROWS, Math.min(box.rows, m.maxRows));
        const candidatos = [];
        for (let row = 0; row <= m.maxRows - rows; row++) {
            for (let col = 0; col <= m.maxColumns - cols; col++) {
                candidatos.push([col, row]);
            }
        }
        const distancia = c => Math.abs(c[0] - preferCol) + Math.abs(c[1] - preferRow);
        candidatos.sort((a, b) => distancia(a) - distancia(b));
        for (let [col, row] of candidatos) {
            const geometry = {col, row, cols, rows};
            if (this._fits(geometry, box.id, box.plegada)) {
                return geometry;
            }
        }
        return null;
    }

    /* --------------------------- hit testing ---------------------------- */

    hitTest(localX, localY) {
        // de la ultima a la primera: las de arriba en el dibujo mandan
        const boxes = this.boxes.slice().reverse();
        for (let box of boxes) {
            const r = this.rectFor(box);
            if (localX < r.x || localX > r.x + r.width ||
                localY < r.y || localY > r.y + r.height) {
                continue;
            }
            // La pizarra conserva el fondo como zona para mover el widget, pero
            // sus notas tienen interacción propia y mandan sobre ese fondo.
            if (box.tipo === 'pizarra') {
                const notas = (box.conf && box.conf.notas) || [];
                for (let note of notas.slice().reverse()) {
                    const nr = this.noteRect(box, note);
                    if (localX >= nr.x && localX <= nr.x + nr.width &&
                        localY >= nr.y && localY <= nr.y + nr.height) {
                        return {box, note, zone: 'note'};
                    }
                }
            }
            // Un widget no lleva cabecera (estropearia el dibujo): se arrastra
            // desde cualquier punto y el clic derecho abre su menu ahi mismo.
            if (BoxStore.esWidget(box)) {
                if (!box.bloqueada &&
                    localX >= r.x + r.width - RESIZE_GRIP &&
                    localY >= r.y + r.height - RESIZE_GRIP) {
                    return {box, zone: 'resize'};
                }
                return {box, zone: 'header'};
            }
            if (localY <= r.y + HEADER_HEIGHT) {
                if (localX <= r.x + TOGGLE_WIDTH) {
                    return {box, zone: 'toggle'};
                }
                return {box, zone: 'header'};
            }
            if (!box.plegada &&
                localX >= r.x + r.width - RESIZE_GRIP &&
                localY >= r.y + r.height - RESIZE_GRIP) {
                return {box, zone: 'resize'};
            }
            if (this.hasScroll(box)) {
                const barra = this.scrollBarRect(box);
                if (localX >= barra.x && localX <= barra.x + barra.width &&
                    localY >= barra.y && localY <= barra.y + barra.height) {
                    return {box, zone: 'scroll'};
                }
            }
            return {box, zone: 'body'};
        }
        return null;
    }

    /* --------------------------- interaccion ---------------------------- */

    onButtonPress(localX, localY, event) {
        const [, button] = event.get_button();
        const hit = this.hitTest(localX, localY);
        if (!hit) {
            return false;
        }
        if (button === 3) {
            if (hit.zone === 'note') {
                this.showNoteMenu(hit.box, hit.note, event);
                return true;
            }
            if (hit.zone === 'header' || hit.zone === 'toggle') {
                this.showBoxMenu(hit.box, event);
                return true;
            }
            return false;
        }
        if (button !== 1) {
            return false;
        }
        if (hit.zone === 'toggle') {
            this.toggleCollapsed(hit.box);
            return true;
        }
        if (hit.zone === 'note') {
            const nr = this.noteRect(hit.box, hit.note);
            const resizeHit = localX >= nr.x + nr.width - 20 && localY >= nr.y + nr.height - 20;
            const type = event.get_event_type();
            if (type === Gdk.EventType.DOUBLE_BUTTON_PRESS) {
                this._askNote(hit.box, hit.note);
                return true;
            }
            const br = this.rectFor(hit.box);
            // Tocar una nota la pone encima; el almacen regenera los objetos,
            // asi que se vuelve a buscar la nota por id.
            this.bringNoteToFront(hit.box, hit.note.id);
            const viva = hit.box.conf.notas.find(n => n.id === hit.note.id) || hit.note;
            this._action = {
                kind: resizeHit ? 'resizeNote' : 'note',
                box: hit.box,
                note: viva,
                startX: localX,
                startY: localY,
                noteX: viva.x,
                noteY: viva.y,
                noteW: viva.w,
                noteH: viva.h,
                availableX: Math.max(1, br.width - nr.width - 16),
                availableY: Math.max(1, br.height - nr.height - 16),
                moved: false,
            };
            return true;
        }
        if (hit.zone === 'header') {
            const type = event.get_event_type();
            if (type === Gdk.EventType.DOUBLE_BUTTON_PRESS && hit.box.tipo === 'pizarra') {
                const r = this.rectFor(hit.box);
                this._askNote(hit.box, null, {
                    x: Math.max(0, Math.min(1, (localX - r.x) / Math.max(1, r.width))),
                    y: Math.max(0, Math.min(1, (localY - r.y) / Math.max(1, r.height))),
                });
                return true;
            }
            if (type === Gdk.EventType.DOUBLE_BUTTON_PRESS && !BoxStore.esWidget(hit.box)) {
                this.toggleCollapsed(hit.box);
                return true;
            }
            if (hit.box.bloqueada) {
                return true;
            }
            const r = this.rectFor(hit.box);
            this._action = {
                kind: 'move',
                box: hit.box,
                grabCol: hit.box.col,
                grabRow: hit.box.row,
                offsetX: localX - r.x,
                offsetY: localY - r.y,
                startX: localX,
                startY: localY,
                moved: false,
            };
            return true;
        }
        if (hit.zone === 'scroll') {
            this._action = {
                kind: 'scroll',
                box: hit.box,
                startX: localX,
                startY: localY,
                moved: false,
            };
            this._scrollTo(hit.box, localY);
            return true;
        }
        if (hit.zone === 'resize') {
            if (hit.box.bloqueada) {
                return true;
            }
            this._action = {
                kind: 'resize',
                box: hit.box,
                startX: localX,
                startY: localY,
                moved: false,
            };
            return true;
        }
        return false;
    }

    onScroll(localX, localY, direction, ctrl = false) {
        const hit = this.hitTest(localX, localY);
        if (!hit) {
            return false;
        }
        if (ctrl) {
            const paso = direction === Gdk.ScrollDirection.UP ? 0.1 : -0.1;
            const actual = hit.box.gloss === undefined || hit.box.gloss === null ? 0.5 : hit.box.gloss;
            const nuevo = Math.max(0, Math.min(1, Math.round((actual + paso) * 10) / 10));
            if (nuevo !== actual) {
                this._store.updateBox(hit.box.id, {gloss: nuevo});
                this._grid.queue_draw();
            }
            return true;
        }
        if (BoxStore.esWidget(hit.box)) {
            return true;
        }
        if (hit.zone === 'header' || hit.zone === 'toggle') {
            const plegar = direction === Gdk.ScrollDirection.UP;
            if (hit.box.plegada !== plegar) {
                this.toggleCollapsed(hit.box);
            }
            return true;
        }
        // dentro de la caja: desplaza su contenido
        if (!this.hasScroll(hit.box)) {
            return false;
        }
        const paso = direction === Gdk.ScrollDirection.UP ? -1 : 1;
        this.scrollBy(hit.box, paso);
        return true;
    }

    /* Lleva el pulgar a la altura del puntero. */
    _scrollTo(box, localY) {
        const barra = this.scrollBarRect(box);
        const proporcion = barra.height > 0
            ? (localY - barra.y) / barra.height
            : 0;
        if (this.setScroll(box, Math.round(proporcion * this.maxScroll(box)))) {
            this._desktopManager.relayoutForBoxes();
        }
    }

    onMotion(localX, localY) {
        if (!this._action) {
            return false;
        }
        const action = this._action;
        if (action.kind === 'scroll') {
            action.moved = true;
            this._scrollTo(action.box, localY);
            return true;
        }
        if (!action.moved &&
            Math.abs(localX - action.startX) < DRAG_THRESHOLD &&
            Math.abs(localY - action.startY) < DRAG_THRESHOLD) {
            return true;
        }
        action.moved = true;
        if (action.kind === 'note') {
            action.note.x = Math.max(0, Math.min(1,
                action.noteX + (localX - action.startX) / action.availableX));
            action.note.y = Math.max(0, Math.min(1,
                action.noteY + (localY - action.startY) / action.availableY));
            this._grid.queue_draw();
        } else if (action.kind === 'resizeNote') {
            action.note.w = Math.max(0.12, Math.min(0.8,
                action.noteW + (localX - action.startX) / action.availableX));
            action.note.h = Math.max(0.12, Math.min(0.8,
                action.noteH + (localY - action.startY) / action.availableY));
            this._grid.queue_draw();
        } else if (action.kind === 'move') {
            // Arrastrar fuera del monitor sigue mandando los eventos a esta
            // ventana, con coordenadas fuera de rango: de ahi se saca si la
            // caja va a parar a la otra pantalla.
            const destino = this._gridAt(localX, localY) || this._grid;
            const layer = destino.boxLayer;
            let col, row;
            if (destino === this._grid) {
                [col, row] = this.cellAt(localX - action.offsetX, localY - action.offsetY);
            } else {
                const [X, Y] = this._grid.coordinatesLocalToGlobal(
                    localX - action.offsetX, localY - action.offsetY);
                const [lx, ly] = destino.coordinatesGlobalToLocal(X, Y);
                [col, row] = layer.cellAt(lx, ly);
            }
            const m = destino.metrics;
            const cols = Math.max(BoxStore.MIN_COLS, Math.min(action.box.cols, m.maxColumns));
            const rows = Math.max(BoxStore.MIN_ROWS, Math.min(action.box.rows, m.maxRows));
            this._setPreview(destino, {
                col: Math.min(col, Math.max(0, m.maxColumns - cols)),
                row: Math.min(row, Math.max(0, m.maxRows - rows)),
                cols,
                rows,
            });
        } else {
            const [col, row] = this.cellAt(localX, localY);
            this._setPreview(this._grid, {
                col: action.box.col,
                row: action.box.row,
                cols: Math.max(BoxStore.MIN_COLS, col - action.box.col + 1),
                rows: Math.max(BoxStore.MIN_ROWS, row - action.box.row + 1),
            });
        }
        return true;
    }

    /* El monitor cuyo grid contiene un punto local de ESTE grid, que durante
     * un arrastre puede caer fuera de el. null si no es ninguno.
     */
    _gridAt(localX, localY) {
        if (!this._desktopManager || !this._desktopManager.gridAtGlobal) {
            return null;
        }
        const [X, Y] = this._grid.coordinatesLocalToGlobal(localX, localY);
        return this._desktopManager.gridAtGlobal(X, Y);
    }

    /* Deja la vista previa en el grid de destino (que puede no ser el nuestro)
     * y la quita del anterior. Guarda la ultima posicion valida: si se suelta
     * sobre otra caja, la caja aterriza ahi en vez de no moverse.
     */
    _setPreview(destino, geometry) {
        const action = this._action;
        const anterior = action.destino;
        if (anterior && anterior !== destino) {
            anterior.boxLayer._preview = null;
            anterior.queue_draw();
        }
        action.destino = destino;
        const layer = destino.boxLayer;
        const valid = layer._fits(geometry, action.box.id, action.box.plegada);
        const previo = layer._preview;
        layer._preview = {
            box: action.box,
            geometry,
            valid,
            foreign: destino !== this._grid,
            lastValid: valid ? geometry : (previo && previo.lastValid) || null,
        };
        destino.queue_draw();
    }

    onButtonRelease() {
        if (!this._action) {
            return false;
        }
        if (this._action.kind === 'scroll') {
            this._action = null;
            return true;
        }
        if (this._action.kind === 'note' || this._action.kind === 'resizeNote') {
            const action = this._action;
            this.updateNote(action.box, action.note.id, {
                x: action.note.x,
                y: action.note.y,
                w: action.note.w,
                h: action.note.h,
            });
            this._store.flush();
            this._action = null;
            this._grid.queue_draw();
            return true;
        }
        const {box, moved, kind} = this._action;
        const destino = this._action.destino || this._grid;
        this._action = null;
        const layer = destino.boxLayer;
        const preview = layer._preview;
        layer._preview = null;
        this._preview = null;
        const geometry = preview ? preview.lastValid : null;
        if (moved && geometry) {
            const props = Object.assign({}, geometry);
            if (kind === 'move' && destino.monitorIndex !== box.monitor) {
                props.monitor = destino.monitorIndex;
            }
            if (kind === 'resize') {
                // Redimensionar a mano fija el tamaño: a partir de ahora esta
                // caja no crece sola. Se vuelve atras desde su menu.
                props.tamanoManual = true;
            }
            this._store.updateBox(box.id, props);
            // Sin esto un corte de corriente en los 400 ms siguientes se lleva
            // por delante el movimiento recien hecho.
            this._store.flush();
            this._desktopManager.relayoutForBoxes();
        } else {
            this._grid.queue_draw();
            destino.queue_draw();
        }
        return true;
    }

    get isBusy() {
        return this._action !== null;
    }

    toggleCollapsed(box) {
        if (BoxStore.esWidget(box)) {
            return;
        }
        this._store.updateBox(box.id, {plegada: !box.plegada});
        this._desktopManager.relayoutForBoxes();
    }

    /* ------------------------------ dibujo ------------------------------ */

    setHidden(oculto) {
        this._hidden = oculto;
    }

    draw(cr) {
        if (this._hidden) {
            return;
        }
        const preview = this._preview;
        for (let box of this.boxes) {
            if (preview && !preview.foreign && preview.box.id === box.id) {
                this._drawBox(cr, box, this.rectFor(box), 0.35);
                this._drawPreview(cr, preview);
            } else {
                this._drawBox(cr, box, this.rectFor(box), 1.0);
            }
            if (box.tipo === 'pizarra' && this._action && this._action.box.id === box.id &&
                (this._action.kind === 'note' || this._action.kind === 'resizeNote')) {
                this._drawNota(cr, box, this._action.note, 1.0, true);
            }
        }
        // Caja que viene arrastrada desde la otra pantalla: no esta en
        // this.boxes todavia, asi que se pinta aparte y por encima.
        if (preview && preview.foreign) {
            this._drawPreview(cr, preview);
        }
    }

    /* La caja en la posicion a la que iria, con aviso si ahi no cabe. */
    _drawPreview(cr, preview) {
        const r = this.rectFor(preview.box, preview.geometry);
        this._drawBox(cr, preview.box, r, preview.valid ? 1.0 : 0.5);
        if (preview.valid) {
            return;
        }
        this._roundedRect(cr, r.x + 1.5, r.y + 1.5,
            Math.max(0, r.width - 3), Math.max(0, r.height - 3), CORNER_RADIUS);
        cr.setSourceRGBA(0.92, 0.45, 0.42, 0.95);
        cr.setLineWidth(2);
        cr.stroke();
    }

    _roundedRect(cr, x, y, width, height, radius) {
        const degrees = Math.PI / 180;
        cr.newSubPath();
        cr.arc(x + width - radius, y + radius, radius, -90 * degrees, 0);
        cr.arc(x + width - radius, y + height - radius, radius, 0, 90 * degrees);
        cr.arc(x + radius, y + height - radius, radius, 90 * degrees, 180 * degrees);
        cr.arc(x + radius, y + radius, radius, 180 * degrees, 270 * degrees);
        cr.closePath();
    }

    _acento(box) {
        return (box.color && COLORES[box.color]) || null;
    }

    /* 0 = puro cristal, 1 = casi solido. 0.5 es el aspecto de siempre. */
    _gloss(box) {
        const valor = box.gloss === undefined || box.gloss === null ? 0.5 : box.gloss;
        return Math.max(0, Math.min(1, valor)) / 0.5;
    }

    _drawBox(cr, box, r, alpha) {
        if (r.width <= 0 || r.height <= 0) {
            return;
        }
        const acento = this._acento(box);
        const gloss = this._gloss(box);
        cr.save();

        // cuerpo
        this._roundedRect(cr, r.x, r.y, r.width, r.height, CORNER_RADIUS);
        cr.setSourceRGBA(0, 0, 0, 0.30 * gloss * alpha);
        cr.fill();
        if (acento) {
            this._roundedRect(cr, r.x, r.y, r.width, r.height, CORNER_RADIUS);
            cr.setSourceRGBA(acento[0], acento[1], acento[2], 0.12 * gloss * alpha);
            cr.fill();
        }

        if (BoxStore.esWidget(box)) {
            this._drawBorde(cr, box, r, alpha);
            this._drawWidget(cr, box, r, alpha);
            if (!box.bloqueada) {
                this._drawGrip(cr, r, alpha);
            }
            cr.restore();
            return;
        }

        // cabecera
        cr.save();
        this._roundedRect(cr, r.x, r.y, r.width, r.height, CORNER_RADIUS);
        cr.clip();
        cr.rectangle(r.x, r.y, r.width, Math.min(HEADER_HEIGHT, r.height));
        if (acento) {
            cr.setSourceRGBA(acento[0], acento[1], acento[2], Math.max(0.20, 0.42 * gloss) * alpha);
        } else {
            cr.setSourceRGBA(1, 1, 1, Math.max(0.07, 0.10 * gloss) * alpha);
        }
        cr.fill();
        cr.restore();

        this._drawBorde(cr, box, r, alpha);

        this._drawToggle(cr, box, r, alpha);
        this._drawTitle(cr, box, r, alpha);
        if (!box.plegada) {
            this._drawScrollBar(cr, box, alpha);
            this._drawGrip(cr, r, alpha);
        }
        cr.restore();
    }

    /* Borde del cristal, mas vivo y grueso si es el destino de un arrastre. */
    _drawBorde(cr, box, r, alpha) {
        const acento = this._acento(box);
        const gloss = this._gloss(box);
        const esDestino = this._dropTargetId === box.id;
        if (esDestino) {
            this._roundedRect(cr, r.x, r.y, r.width, r.height, CORNER_RADIUS);
            cr.setSourceRGBA(1, 1, 1, 0.10 * alpha);
            cr.fill();
        }
        this._roundedRect(cr, r.x + 1, r.y + 1, r.width - 2, r.height - 2, CORNER_RADIUS);
        if (esDestino) {
            const c = acento || [1, 1, 1];
            cr.setSourceRGBA(c[0], c[1], c[2], 0.95 * alpha);
            cr.setLineWidth(2.5);
        } else if (acento) {
            cr.setSourceRGBA(acento[0], acento[1], acento[2], Math.max(0.30, 0.55 * gloss) * alpha);
            cr.setLineWidth(1);
        } else {
            cr.setSourceRGBA(1, 1, 1, Math.max(0.15, 0.22 * gloss) * alpha);
            cr.setLineWidth(1);
        }
        cr.stroke();
    }

    /* --------------------------- widgets -------------------------------- */

    _drawWidget(cr, box, r, alpha) {
        if (box.tipo === 'reloj') {
            this._drawReloj(cr, box, r, alpha);
        } else if (box.tipo === 'clima') {
            this._drawClima(cr, box, r, alpha);
        } else if (box.tipo === 'pizarra') {
            this._drawPizarra(cr, box, r, alpha);
        }
    }

    _drawPizarra(cr, box, r, alpha) {
        const conf = box.conf || {};
        const fondo = conf.fondo || 'corcho';
        cr.save();
        this._roundedRect(cr, r.x + 3, r.y + 3, r.width - 6, r.height - 6,
            Math.max(2, CORNER_RADIUS - 2));
        cr.clip();
        const fondos = {
            corcho: [0.47, 0.29, 0.14, 0.96],
            oscura: [0.055, 0.075, 0.07, 0.96],
            blanco: [0.88, 0.88, 0.84, 0.96],
            cristal: [0.06, 0.07, 0.08, 0.34],
        };
        const c = fondos[fondo] || fondos.corcho;
        cr.setSourceRGBA(c[0], c[1], c[2], c[3] * alpha);
        cr.paint();

        if (fondo === 'corcho') {
            cr.setLineWidth(1);
            for (let y = r.y + 8; y < r.y + r.height; y += 11) {
                const desplazamiento = (Math.floor((y - r.y) / 11) % 2) * 7;
                for (let x = r.x + 8 + desplazamiento; x < r.x + r.width; x += 17) {
                    cr.setSourceRGBA(0.25, 0.12, 0.05, 0.16 * alpha);
                    cr.arc(x, y, 1.1, 0, Math.PI * 2);
                    cr.fill();
                }
            }
        } else if (fondo === 'oscura') {
            cr.setSourceRGBA(1, 1, 1, 0.035 * alpha);
            cr.setLineWidth(1);
            for (let y = r.y + 14; y < r.y + r.height; y += 18) {
                cr.moveTo(r.x + 6, y);
                cr.lineTo(r.x + r.width - 6, y + 2);
            }
            cr.stroke();
        }
        cr.restore();

        const notas = conf.notas || [];
        for (let note of notas) {
            if (this._action && (this._action.kind === 'note' || this._action.kind === 'resizeNote')
                && this._action.note.id === note.id) {
                continue;
            }
            this._drawNota(cr, box, note, alpha);
        }
        if (!notas.length && r.width > 120 && r.height > 70) {
            const vacio = this._layoutAjustado(cr, 'Doble clic para añadir una nota',
                'Sans', Math.min(15, r.height * 0.10), r.width - 30, 10);
            this._pintarTexto(cr, vacio,
                r.x + Math.floor((r.width - vacio.width) / 2),
                r.y + Math.floor((r.height - vacio.height) / 2), alpha, 0.55);
        }
    }

    _drawNota(cr, box, note, alpha, esResize = false) {
        const nr = this.noteRect(box, note);
        const colores = {
            amarillo: [1.0, 0.91, 0.42],
            rosa: [1.0, 0.64, 0.72],
            azul: [0.55, 0.82, 1.0],
            verde: [0.62, 0.88, 0.61],
            blanco: [0.95, 0.94, 0.88],
        };
        const c = colores[note.color] || colores.amarillo;
        const rad = (note.rotacion || 0) * Math.PI / 180;
        cr.save();
        cr.translate(nr.x + nr.width / 2, nr.y + nr.height / 2);
        cr.rotate(rad);
        const x = -nr.width / 2;
        const y = -nr.height / 2;

        cr.setSourceRGBA(0, 0, 0, 0.24 * alpha);
        this._roundedRect(cr, x + 3, y + 5, nr.width, nr.height, 3);
        cr.fill();
        cr.setSourceRGBA(c[0], c[1], c[2], (note.completada ? 0.68 : 0.96) * alpha);
        this._roundedRect(cr, x, y, nr.width, nr.height, 3);
        cr.fill();

        const cintaW = Math.min(44, nr.width * 0.34);
        cr.setSourceRGBA(1, 1, 1, 0.34 * alpha);
        cr.rectangle(-cintaW / 2, y - 3, cintaW, Math.max(6, nr.height * 0.07));
        cr.fill();

        const pad = Math.max(7, Math.min(14, nr.width * 0.08));
        const layout = PangoCairo.create_layout(cr);
        const fd = Pango.FontDescription.from_string('Sans');
        const px = Math.max(9, Math.min(17, Math.min(nr.width, nr.height) * 0.13));
        fd.set_absolute_size(px * Pango.SCALE);
        layout.set_font_description(fd);
        layout.set_width(Math.max(1, nr.width - pad * 2) * Pango.SCALE);
        layout.set_height(Math.max(1, nr.height - pad * 2) * Pango.SCALE);
        layout.set_wrap(Pango.WrapMode.WORD_CHAR);
        layout.set_ellipsize(Pango.EllipsizeMode.END);
        layout.set_text(note.texto || 'Nota', -1);
        cr.moveTo(x + pad, y + pad);
        cr.setSourceRGBA(0.12, 0.11, 0.09, (note.completada ? 0.55 : 0.90) * alpha);
        PangoCairo.show_layout(cr, layout);

        if (note.completada) {
            cr.setSourceRGBA(0.10, 0.32, 0.15, 0.85 * alpha);
            cr.setLineWidth(Math.max(2, px * 0.16));
            cr.moveTo(x + nr.width - 24, y + 10);
            cr.lineTo(x + nr.width - 18, y + 16);
            cr.lineTo(x + nr.width - 9, y + 6);
            cr.stroke();
        }
        cr.restore();

        if (esResize) {
            cr.setSourceRGBA(0.4, 0.4, 0.4, 0.8 * alpha);
            cr.arc(nr.x + nr.width, nr.y + nr.height, 6, 0, Math.PI * 2);
            cr.fill();
        }
    }

    /* Tamaños en pixeles, no en puntos: el widget se mide contra su caja. */
    _layoutPx(cr, texto, familia, px) {
        const fd = Pango.FontDescription.from_string(familia);
        fd.set_absolute_size(Math.max(7, px) * Pango.SCALE);
        const layout = PangoCairo.create_layout(cr);
        layout.set_font_description(fd);
        layout.set_text(texto, -1);
        const [, logical] = layout.get_pixel_extents();
        return {layout, width: logical.width, height: logical.height, px};
    }

    /* Lo mismo, encogiendo la letra hasta que el texto quepa a lo ancho. Por
     * debajo de minPx no se encoge mas: se corta con puntos suspensivos, que
     * se lee mejor que una linea entera de letra microscopica.
     */
    _layoutAjustado(cr, texto, familia, px, maxWidth, minPx = 0) {
        let medida = this._layoutPx(cr, texto, familia, px);
        if (medida.width > maxWidth && medida.width > 0 && maxWidth > 0) {
            const encogido = Math.floor(px * maxWidth / medida.width);
            medida = this._layoutPx(cr, texto, familia, Math.max(minPx, encogido));
            if (medida.width > maxWidth) {
                medida.layout.set_width(Math.floor(maxWidth) * Pango.SCALE);
                medida.layout.set_ellipsize(Pango.EllipsizeMode.END);
                const [, logical] = medida.layout.get_pixel_extents();
                medida.width = Math.min(logical.width, maxWidth);
                medida.height = logical.height;
            }
        }
        return medida;
    }

    /* Texto con contorno oscuro: legible sobre cualquier fondo de pantalla. */
    _pintarTexto(cr, medida, x, y, alpha, opacidad = 0.95) {
        cr.save();
        cr.moveTo(x, y);
        cr.setSourceRGBA(0, 0, 0, 0.5 * alpha);
        PangoCairo.layout_path(cr, medida.layout);
        cr.setLineWidth(Math.max(2, medida.px * 0.045));
        cr.stroke();
        cr.moveTo(x, y);
        cr.setSourceRGBA(1, 1, 1, opacidad * alpha);
        PangoCairo.show_layout(cr, medida.layout);
        cr.restore();
    }

    _nombreDia(fecha) {
        const dias = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
        return dias[(fecha.get_day_of_week() - 1) % 7];
    }

    _nombreMes(fecha) {
        const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
            'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        return meses[fecha.get_month() - 1];
    }

    /* En español y sin depender del locale del proceso. */
    _fechaLarga(fecha, corta) {
        const dia = this._nombreDia(fecha);
        const mes = this._nombreMes(fecha);
        return corta
            ? `${dia.slice(0, 3)} ${fecha.get_day_of_month()} ${mes.slice(0, 3)}`
            : `${dia} ${fecha.get_day_of_month()} de ${mes}`;
    }

    _drawReloj(cr, box, r, alpha) {
        const conf = box.conf || {};
        const pad = Math.max(6, Math.min(20, Math.floor(Math.min(r.width, r.height) * 0.08)));
        const maxW = r.width - pad * 2;
        const alto = r.height - pad * 2;
        if (maxW < 30 || alto < 20) {
            return;
        }
        const ahora = GLib.DateTime.new_now_local();
        const dosDigitos = n => (n < 10 ? `0${n}` : String(n));
        const h24 = ahora.get_hour();
        const h = conf.formato24 ? dosDigitos(h24) : String(h24 % 12 === 0 ? 12 : h24 % 12);
        let horaTxt = `${h}:${dosDigitos(ahora.get_minute())}`;
        if (conf.segundos) {
            horaTxt += `:${dosDigitos(ahora.get_second())}`;
        }
        const sufijo = conf.formato24 ? null : (h24 < 12 ? 'a.m.' : 'p.m.');
        // La fecha solo cabe si la caja tiene algo de alto: en una tira de una
        // fila manda la hora y la fecha se calla.
        const conFecha = conf.fecha && alto >= 54;

        let px = Math.min(alto * (conFecha ? 0.60 : 0.80), maxW * 0.46);
        const hora = this._layoutAjustado(cr, horaTxt, 'Sans Light', px,
            maxW * (sufijo ? 0.84 : 1));
        const suf = sufijo
            ? this._layoutPx(cr, sufijo, 'Sans', Math.max(9, hora.px * 0.24))
            : null;
        const hueco = suf ? Math.max(4, hora.px * 0.08) : 0;
        const anchoHora = hora.width + hueco + (suf ? suf.width : 0);

        const fecha = conFecha
            ? this._layoutAjustado(cr, this._fechaLarga(ahora, maxW < 230),
                'Sans', Math.max(11, hora.px * 0.20), maxW, 10)
            : null;
        const separacion = fecha ? Math.max(2, hora.px * 0.04) : 0;
        const total = hora.height + separacion + (fecha ? fecha.height : 0);

        const y = r.y + Math.floor((r.height - total) / 2);
        const x = r.x + Math.floor((r.width - anchoHora) / 2);
        this._pintarTexto(cr, hora, x, y, alpha);
        if (suf) {
            // El sufijo se apoya en la linea de base de la hora.
            this._pintarTexto(cr, suf, x + hora.width + hueco,
                y + hora.height - suf.height * 1.15, alpha, 0.8);
        }
        if (fecha) {
            this._pintarTexto(cr, fecha,
                r.x + Math.floor((r.width - fecha.width) / 2),
                y + hora.height + separacion, alpha, 0.72);
        }
    }

    _drawClima(cr, box, r, alpha) {
        const conf = box.conf || {};
        const pad = Math.max(8, Math.min(18, Math.floor(Math.min(r.width, r.height) * 0.07)));
        const maxW = r.width - pad * 2;
        const alto = r.height - pad * 2;
        if (maxW < 30 || alto < 20) {
            return;
        }
        const dato = conf.ultimo;
        if (!conf.lat || !conf.lon) {
            const aviso = this._layoutAjustado(cr, 'Elige tu ciudad', 'Sans', Math.min(alto * 0.26, 20), maxW);
            const pista = this._layoutAjustado(cr, 'clic derecho en el widget', 'Sans',
                Math.min(alto * 0.18, 13), maxW);
            const total = aviso.height + 6 + pista.height;
            const y = r.y + Math.floor((r.height - total) / 2);
            this._pintarTexto(cr, aviso, r.x + (r.width - aviso.width) / 2, y, alpha, 0.85);
            this._pintarTexto(cr, pista, r.x + (r.width - pista.width) / 2,
                y + aviso.height + 6, alpha, 0.6);
            return;
        }
        if (!dato) {
            const aviso = this._layoutAjustado(cr, 'Consultando...', 'Sans',
                Math.min(alto * 0.24, 18), maxW);
            this._pintarTexto(cr, aviso, r.x + (r.width - aviso.width) / 2,
                r.y + (r.height - aviso.height) / 2, alpha, 0.7);
            return;
        }

        const aLaUnidad = c => conf.unidad === 'f' ? c * 9 / 5 + 32 : c;
        const grados = valor => `${Math.round(aLaUnidad(valor))}\u00b0`;

        // Fila principal: simbolo y temperatura. Si la caja es estrecha se
        // apilan en vez de encoger la cifra hasta no verse.
        let px = Math.min(alto * 0.42, maxW * 0.44);
        let temp = this._layoutAjustado(cr, grados(dato.temp), 'Sans Light', px, maxW);
        let icono = this._layoutPx(cr, dato.icono || '\u2601', 'Sans', temp.px * 0.62);
        const hueco = Math.max(5, temp.px * 0.10);
        const apilado = icono.width + hueco + temp.width > maxW;
        if (apilado) {
            px = Math.min(alto * 0.30, maxW * 0.62);
            temp = this._layoutAjustado(cr, grados(dato.temp), 'Sans Light', px, maxW);
            icono = this._layoutPx(cr, dato.icono || '\u2601', 'Sans', Math.min(temp.px, maxW * 0.55));
        }
        const anchoFila = apilado
            ? Math.max(icono.width, temp.width)
            : icono.width + hueco + temp.width;
        const altoFila = apilado
            ? icono.height + temp.height
            : Math.max(icono.height, temp.height);

        // De menos a mas prescindible: la ultima en caerse es la descripcion.
        const candidatas = [];
        if (dato.texto) {
            candidatas.push([dato.texto, 0.82]);
        }
        if (dato.min !== undefined && dato.min !== null && dato.max !== undefined && dato.max !== null) {
            candidatas.push([`\u2191${grados(dato.max)}  \u2193${grados(dato.min)}`, 0.7]);
        }
        if (conf.lugar) {
            candidatas.push([conf.lugar, 0.6]);
        }
        const pxLinea = Math.max(10, Math.min(temp.px * 0.30, alto * 0.14));
        const medidas = [];
        let disponible = alto - altoFila;
        for (let [texto, opacidad] of candidatas) {
            const medida = this._layoutAjustado(cr, texto, 'Sans', pxLinea, maxW, 10);
            if (medida.height + 2 > disponible) {
                break;
            }
            disponible -= medida.height + 2;
            medidas.push([medida, opacidad]);
        }
        const altoLineas = medidas.reduce((suma, [m]) => suma + m.height + 2, 0);

        let y = r.y + Math.floor((r.height - altoFila - altoLineas) / 2);
        if (apilado) {
            this._pintarTexto(cr, icono, r.x + Math.floor((r.width - icono.width) / 2), y, alpha);
            this._pintarTexto(cr, temp, r.x + Math.floor((r.width - temp.width) / 2),
                y + icono.height, alpha);
        } else {
            const x = r.x + Math.floor((r.width - anchoFila) / 2);
            this._pintarTexto(cr, icono, x, y + (temp.height - icono.height) / 2, alpha);
            this._pintarTexto(cr, temp, x + icono.width + hueco, y, alpha);
        }
        y += altoFila;
        for (let [medida, opacidad] of medidas) {
            this._pintarTexto(cr, medida, r.x + Math.floor((r.width - medida.width) / 2),
                y, alpha, opacidad);
            y += medida.height + 2;
        }
        const viejo = dato.caducado ||
            (dato.ts && Math.floor(Date.now() / 1000) - dato.ts > CLIMA_CADUCA);
        if (viejo) {
            const sello = this._layoutPx(cr, 'sin conexión', 'Sans', 10);
            this._pintarTexto(cr, sello, r.x + r.width - sello.width - 8, r.y + 5, alpha, 0.55);
        }
    }

    _drawToggle(cr, box, r, alpha) {
        const cx = r.x + TOGGLE_WIDTH / 2;
        const cy = r.y + HEADER_HEIGHT / 2;
        const s = 4;
        cr.save();
        cr.setSourceRGBA(1, 1, 1, 0.75 * alpha);
        if (box.plegada) {
            cr.moveTo(cx - s / 2, cy - s);
            cr.lineTo(cx + s, cy);
            cr.lineTo(cx - s / 2, cy + s);
        } else {
            cr.moveTo(cx - s, cy - s / 2);
            cr.lineTo(cx + s, cy - s / 2);
            cr.lineTo(cx, cy + s);
        }
        cr.closePath();
        cr.fill();
        cr.restore();
    }

    _drawTitle(cr, box, r, alpha) {
        const available = r.width - TOGGLE_WIDTH - 10;
        if (available < 20) {
            return;
        }
        const cuantos = this._counts[box.id];
        let titulo = box.emoji ? `${box.emoji} ${box.nombre}` : box.nombre;
        if (cuantos !== undefined && cuantos > 0) {
            titulo += `   ${cuantos}`;
        }
        if (box.bloqueada) {
            titulo += '   fijada';
        }
        if (this.hasScroll(box) && !box.plegada) {
            const desde = this.scrollOf(box) * Math.max(1, box.cols) + 1;
            const hasta = Math.min(cuantos, desde + this.capacityOf(box) - 1);
            titulo += `   viendo ${desde}-${hasta}`;
        }
        const layout = PangoCairo.create_layout(cr);
        layout.set_font_description(Pango.FontDescription.from_string('Sans Bold 10'));
        layout.set_text(titulo, -1);
        layout.set_ellipsize(Pango.EllipsizeMode.END);
        layout.set_width(available * Pango.SCALE);
        const [, logical] = layout.get_pixel_extents();
        cr.save();
        cr.moveTo(r.x + TOGGLE_WIDTH, r.y + (HEADER_HEIGHT - logical.height) / 2);
        cr.setSourceRGBA(0, 0, 0, 0.55 * alpha);
        PangoCairo.layout_path(cr, layout);
        cr.setLineWidth(2.5);
        cr.stroke();
        cr.moveTo(r.x + TOGGLE_WIDTH, r.y + (HEADER_HEIGHT - logical.height) / 2);
        cr.setSourceRGBA(1, 1, 1, 0.95 * alpha);
        PangoCairo.show_layout(cr, layout);
        cr.restore();
    }

    _drawScrollBar(cr, box, alpha) {
        if (!this.hasScroll(box)) {
            return;
        }
        const barra = this.scrollBarRect(box);
        if (barra.height <= 10) {
            return;
        }
        const acento = this._acento(box) || [1, 1, 1];
        const filasTotales = Math.ceil(this._contentOf(box) / Math.max(1, box.cols));
        const proporcion = Math.min(1, box.rows / filasTotales);
        const altoPulgar = Math.max(24, Math.floor(barra.height * proporcion));
        const recorrido = barra.height - altoPulgar;
        const maximo = this.maxScroll(box);
        const posicion = maximo > 0 ? this.scrollOf(box) / maximo : 0;

        cr.save();
        // pista
        this._roundedRect(cr, barra.x, barra.y, barra.width, barra.height, barra.width / 2);
        cr.setSourceRGBA(0, 0, 0, 0.28 * alpha);
        cr.fill();
        // pulgar
        this._roundedRect(cr, barra.x + 1, barra.y + Math.floor(recorrido * posicion),
            barra.width - 2, altoPulgar, (barra.width - 2) / 2);
        cr.setSourceRGBA(acento[0], acento[1], acento[2], 0.85 * alpha);
        cr.fill();
        cr.restore();
    }

    _drawGrip(cr, r, alpha) {
        cr.save();
        cr.setSourceRGBA(1, 1, 1, 0.35 * alpha);
        cr.setLineWidth(1.5);
        for (let i = 1; i <= 3; i++) {
            const offset = i * 4;
            cr.moveTo(r.x + r.width - offset - 2, r.y + r.height - 3);
            cr.lineTo(r.x + r.width - 3, r.y + r.height - offset - 2);
        }
        cr.stroke();
        cr.restore();
    }

    /* ------------------------------- menus ------------------------------ */

    /* Los trozos de menu que comparten cajas y widgets. */
    _menuColor(box) {
        const colorItem = new Gtk.MenuItem({label: 'Color'});
        const colorMenu = new Gtk.Menu();
        let grupo = null;
        for (let nombre of Object.keys(COLORES)) {
            const opcion = new Gtk.RadioMenuItem({label: nombre[0].toUpperCase() + nombre.slice(1)});
            if (grupo) {
                opcion.join_group(grupo);
            } else {
                grupo = opcion;
            }
            opcion.set_active((box.color || 'gris') === nombre);
            opcion.connect('toggled', item => {
                if (!item.get_active()) {
                    return;
                }
                this._store.updateBox(box.id, {color: nombre === 'gris' ? null : nombre});
                this._grid.queue_draw();
            });
            colorMenu.add(opcion);
        }
        colorItem.set_submenu(colorMenu);
        return colorItem;
    }

    _menuBrillo(box) {
        const brillos = [
            ['Cristal', 0.1],
            ['Suave', 0.3],
            ['Medio', 0.5],
            ['Oscuro', 0.7],
            ['Solido', 0.9],
        ];
        const brilloItem = new Gtk.MenuItem({label: 'Brillo del cristal'});
        const brilloMenu = new Gtk.Menu();
        let grupoBrillo = null;
        for (let [etiqueta, valor] of brillos) {
            const opcion = new Gtk.RadioMenuItem({label: etiqueta});
            if (grupoBrillo) {
                opcion.join_group(grupoBrillo);
            } else {
                grupoBrillo = opcion;
            }
            opcion.set_active(Math.abs((box.gloss === undefined ? 0.5 : box.gloss) - valor) < 0.05);
            opcion.connect('toggled', item => {
                if (!item.get_active()) {
                    return;
                }
                this._store.updateBox(box.id, {gloss: valor});
                this._grid.queue_draw();
            });
            brilloMenu.add(opcion);
        }
        brilloItem.set_submenu(brilloMenu);
        return brilloItem;
    }

    _menuFijar(box) {
        const fijar = new Gtk.CheckMenuItem({label: 'Fijar (no mover ni redimensionar)'});
        fijar.set_active(!!box.bloqueada);
        fijar.connect('toggled', item => {
            this._store.updateBox(box.id, {bloqueada: item.get_active()});
            this._grid.queue_draw();
        });
        return fijar;
    }

    /* Arrastrar entre pantallas funciona, pero con dos monitores de 1920 es
     * un viaje largo: desde el menu es un clic. Null si solo hay una.
     */
    _menuPantallas(box) {
        const pantallas = (this._desktopManager && this._desktopManager.monitorIndexes) || [];
        if (pantallas.length < 2) {
            return null;
        }
        const pantallaItem = new Gtk.MenuItem({label: 'Llevar a la pantalla'});
        const pantallaMenu = new Gtk.Menu();
        for (let indice of pantallas) {
            const actual = indice === box.monitor;
            const opcion = new Gtk.MenuItem({
                label: `Pantalla ${indice + 1}${actual ? ' (esta)' : ''}`,
            });
            opcion.set_sensitive(!actual);
            opcion.connect('activate', () => {
                this._desktopManager.moveBoxToMonitor(box.id, indice);
            });
            pantallaMenu.add(opcion);
        }
        pantallaItem.set_submenu(pantallaMenu);
        return pantallaItem;
    }

    showNoteMenu(box, note, event, anclaje = null) {
        const menu = new Gtk.Menu();
        const add = (label, callback) => {
            const item = new Gtk.MenuItem({label});
            item.connect('activate', callback);
            menu.add(item);
            return item;
        };
        add('Editar nota…', () => this._askNote(box, note));
        const completar = new Gtk.CheckMenuItem({label: 'Completada'});
        completar.set_active(!!note.completada);
        completar.connect('toggled', item =>
            this.updateNote(box, note.id, {completada: item.get_active()}));
        menu.add(completar);

        const colorItem = new Gtk.MenuItem({label: 'Color de la nota'});
        const colorMenu = new Gtk.Menu();
        let grupo = null;
        for (let color of ['amarillo', 'rosa', 'azul', 'verde', 'blanco']) {
            const opcion = new Gtk.RadioMenuItem({label: color[0].toUpperCase() + color.slice(1)});
            if (grupo) {
                opcion.join_group(grupo);
            } else {
                grupo = opcion;
            }
            opcion.set_active(note.color === color);
            opcion.connect('toggled', item => {
                if (item.get_active()) {
                    this.updateNote(box, note.id, {color});
                }
            });
            colorMenu.add(opcion);
        }
        colorItem.set_submenu(colorMenu);
        menu.add(colorItem);
        add('Duplicar nota', () => {
            const copia = this.addNote(box, note.texto,
                Math.min(1, note.x + 0.08), Math.min(1, note.y + 0.08));
            this.updateNote(box, copia.id, {
                w: note.w,
                h: note.h,
                color: note.color,
                rotacion: note.rotacion,
                completada: false,
            });
        });
        menu.add(new Gtk.SeparatorMenuItem());
        add('Traer al frente', () => this.bringNoteToFront(box, note.id));
        add('Enviar atrás', () => this.sendNoteToBack(box, note.id));
        menu.add(new Gtk.SeparatorMenuItem());
        add('Eliminar nota', () => this.removeNote(box, note.id));
        menu.show_all();
        this._abrirMenu(menu, event, anclaje);
    }

    /* Menu del reloj, clima y pizarra. No comparte nada con el de las cajas salvo
     * color, brillo, fijar y pantalla: un widget no tiene iconos que ordenar.
     */
    showWidgetMenu(box, event, anclaje = null) {
        const menu = new Gtk.Menu();
        const add = (label, callback) => {
            const item = new Gtk.MenuItem({label});
            item.connect('activate', callback);
            menu.add(item);
            return item;
        };
        const check = (label, activo, callback) => {
            const item = new Gtk.CheckMenuItem({label});
            item.set_active(!!activo);
            item.connect('toggled', i => callback(i.get_active()));
            menu.add(item);
            return item;
        };
        const conf = box.conf || {};
        const guardar = props => {
            this._store.updateBox(box.id, {conf: props});
            this._armarTick();
            this._grid.queue_draw();
        };

        if (box.tipo === 'reloj') {
            check('Reloj de 24 horas', conf.formato24, valor => guardar({formato24: valor}));
            check('Mostrar los segundos', conf.segundos, valor => guardar({segundos: valor}));
            check('Mostrar la fecha', conf.fecha, valor => guardar({fecha: valor}));
        } else if (box.tipo === 'clima') {
            add('Elegir ciudad...', () => this._askCiudad(box));
            check('Grados Fahrenheit', conf.unidad === 'f',
                valor => guardar({unidad: valor ? 'f' : 'c'}));
            const actualizar = add('Actualizar ahora', () => {
                this._desktopManager.actualizarClima(box.id);
            });
            actualizar.set_sensitive(!!(conf.lat && conf.lon));
        } else if (box.tipo === 'pizarra') {
            add('Nueva nota…', () => this._askNote(box));
            const fondoItem = new Gtk.MenuItem({label: 'Fondo de la pizarra'});
            const fondoMenu = new Gtk.Menu();
            let grupoFondo = null;
            for (let [etiqueta, valor] of [
                ['Corcho', 'corcho'],
                ['Pizarra oscura', 'oscura'],
                ['Tablero blanco', 'blanco'],
                ['Cristal', 'cristal'],
            ]) {
                const opcion = new Gtk.RadioMenuItem({label: etiqueta});
                if (grupoFondo) {
                    opcion.join_group(grupoFondo);
                } else {
                    grupoFondo = opcion;
                }
                opcion.set_active((conf.fondo || 'corcho') === valor);
                opcion.connect('toggled', item => {
                    if (item.get_active()) {
                        guardar({fondo: valor});
                    }
                });
                fondoMenu.add(opcion);
            }
            fondoItem.set_submenu(fondoMenu);
            menu.add(fondoItem);
            const limpiar = add('Eliminar notas completadas', () => {
                guardar({notas: (conf.notas || []).filter(note => !note.completada)});
            });
            limpiar.set_sensitive((conf.notas || []).some(note => note.completada));
        }

        menu.add(new Gtk.SeparatorMenuItem());
        menu.add(this._menuColor(box));
        menu.add(this._menuBrillo(box));
        menu.add(this._menuFijar(box));
        const pantallaItem = this._menuPantallas(box);
        if (pantallaItem) {
            menu.add(pantallaItem);
        }
        menu.add(new Gtk.SeparatorMenuItem());
        add('Eliminar widget', () => {
            this._store.removeBox(box.id);
            this._armarTick();
            this._desktopManager.relayoutForBoxes();
        });
        menu.show_all();
        this._abrirMenu(menu, event, anclaje);
    }

    showBoxMenu(box, event, anclaje = null) {
        if (BoxStore.esWidget(box)) {
            this.showWidgetMenu(box, event, anclaje);
            return;
        }
        const menu = new Gtk.Menu();
        const add = (label, callback) => {
            const item = new Gtk.MenuItem({label});
            item.connect('activate', callback);
            menu.add(item);
            return item;
        };
        add(box.plegada ? 'Desplegar' : 'Plegar', () => this.toggleCollapsed(box));
        add('Renombrar caja...', () => this._askName(box));
        add('Reglas de clasificacion...', () => this._askRules(box));

        menu.add(this._menuColor(box));

        const ordenes = [
            ['Manual', null],
            ['Por nombre', 'nombre'],
            ['Por tipo', 'tipo'],
            ['Por fecha', 'fecha'],
            ['Por tamaño', 'tamano'],
        ];
        const ordenItem = new Gtk.MenuItem({label: 'Ordenar'});
        const ordenMenu = new Gtk.Menu();
        let grupoOrden = null;
        for (let [etiqueta, valor] of ordenes) {
            const opcion = new Gtk.RadioMenuItem({label: etiqueta});
            if (grupoOrden) {
                opcion.join_group(grupoOrden);
            } else {
                grupoOrden = opcion;
            }
            opcion.set_active((box.orden || null) === valor);
            opcion.connect('toggled', item => {
                if (!item.get_active() || (box.orden || null) === valor) {
                    return;
                }
                this._store.updateBox(box.id, {orden: valor});
                this._desktopManager.relayoutForBoxes();
            });
            ordenMenu.add(opcion);
        }
        ordenItem.set_submenu(ordenMenu);
        menu.add(ordenItem);

        menu.add(this._menuBrillo(box));

        const tamanos = [
            ['Como el escritorio', null],
            ['Diminutos', 'tiny'],
            ['Pequeños', 'small'],
            ['Normales', 'standard'],
            ['Grandes', 'large'],
        ];
        const tamanoItem = new Gtk.MenuItem({label: 'Tamaño de los iconos'});
        const tamanoMenu = new Gtk.Menu();
        let grupoTamano = null;
        for (let [etiqueta, valor] of tamanos) {
            const opcion = new Gtk.RadioMenuItem({label: etiqueta});
            if (grupoTamano) {
                opcion.join_group(grupoTamano);
            } else {
                grupoTamano = opcion;
            }
            opcion.set_active((box.iconSize || null) === valor);
            opcion.connect('toggled', item => {
                if (!item.get_active() || (box.iconSize || null) === valor) {
                    return;
                }
                this._store.updateBox(box.id, {iconSize: valor});
                this._desktopManager.relayoutForBoxes();
            });
            tamanoMenu.add(opcion);
        }
        tamanoItem.set_submenu(tamanoMenu);
        menu.add(tamanoItem);

        add('Emoji de la caja...', () => this._askEmoji(box));

        menu.add(this._menuFijar(box));

        const crecer = new Gtk.CheckMenuItem({label: 'Crecer sola con los iconos'});
        crecer.set_active(!box.tamanoManual);
        crecer.connect('toggled', item => {
            this._store.updateBox(box.id, {tamanoManual: !item.get_active()});
            this._desktopManager.relayoutForBoxes();
        });
        menu.add(crecer);

        // Arrastrar entre pantallas funciona, pero con dos monitores de 1920
        // es un viaje largo: desde el menu es un clic.
        const pantallaItem = this._menuPantallas(box);
        if (pantallaItem) {
            menu.add(pantallaItem);
        }

        menu.add(new Gtk.SeparatorMenuItem());
        add('Soltar iconos de la caja', () => {
            this._desktopManager.releaseIconsFromBox(box.id);
        });
        add('Eliminar caja', () => {
            this._store.removeBox(box.id);
            this._desktopManager.relayoutForBoxes();
        });
        menu.show_all();
        this._abrirMenu(menu, event, anclaje);
    }

    /* En el escritorio el menu sale bajo el puntero; invocado desde un boton
     * de la ventana de la aplicacion, bajo el boton.
     */
    _abrirMenu(menu, event, anclaje) {
        if (anclaje) {
            menu.attach_to_widget(anclaje, null);
            menu.popup_at_widget(anclaje, Gdk.Gravity.SOUTH_WEST, Gdk.Gravity.NORTH_WEST, null);
            return;
        }
        menu.attach_to_widget(this._grid.window, null);
        menu.popup_at_pointer(event);
    }

    _dialog(title, contentWidget) {
        const dialog = new Gtk.Dialog({
            title,
            modal: true,
            use_header_bar: true,
            // Si la ventana de la aplicacion esta abierta, el dialogo es suyo:
            // puesto sobre el escritorio quedaria detras y pareceria colgado.
            transient_for: (this._desktopManager && this._desktopManager.ventanaApp) ||
                this._grid.window,
        });
        dialog.add_button('Cancelar', Gtk.ResponseType.CANCEL);
        const okButton = dialog.add_button('Guardar', Gtk.ResponseType.OK);
        okButton.get_style_context().add_class('suggested-action');
        dialog.set_default_response(Gtk.ResponseType.OK);
        const content = dialog.get_content_area();
        content.margin = 18;
        content.spacing = 10;
        content.add(contentWidget);
        dialog.show_all();
        return dialog;
    }

    _askNote(box, note = null, position = null) {
        const contenido = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 10});
        const scroll = new Gtk.ScrolledWindow({
            min_content_width: 360,
            min_content_height: 150,
            shadow_type: Gtk.ShadowType.IN,
        });
        const texto = new Gtk.TextView({wrap_mode: Gtk.WrapMode.WORD_CHAR});
        texto.get_buffer().set_text(note ? note.texto : '', -1);
        scroll.add(texto);
        contenido.pack_start(scroll, true, true, 0);

        const opciones = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 12});
        opciones.pack_start(new Gtk.Label({label: 'Color', xalign: 0}), false, false, 0);
        const colores = new Gtk.ComboBoxText();
        for (let color of ['amarillo', 'rosa', 'azul', 'verde', 'blanco']) {
            colores.append(color, color[0].toUpperCase() + color.slice(1));
        }
        colores.set_active_id(note ? note.color : 'amarillo');
        opciones.pack_start(colores, false, false, 0);
        const completada = new Gtk.CheckButton({
            label: 'Completada',
            active: note ? !!note.completada : false,
        });
        opciones.pack_end(completada, false, false, 0);
        contenido.pack_start(opciones, false, false, 0);

        const dialog = this._dialog(note ? 'Editar nota' : 'Nueva nota', contenido);
        dialog.connect('response', (self, response) => {
            if (response === Gtk.ResponseType.OK) {
                const buffer = texto.get_buffer();
                const [inicio, fin] = buffer.get_bounds();
                const valor = buffer.get_text(inicio, fin, false).trim();
                if (note) {
                    this.updateNote(box, note.id, {
                        texto: valor,
                        color: colores.get_active_id(),
                        completada: completada.get_active(),
                    });
                } else {
                    const creada = this.addNote(box, valor || 'Nota',
                        position ? position.x : 0.08,
                        position ? position.y : 0.10);
                    this.updateNote(box, creada.id, {
                        color: colores.get_active_id(),
                        completada: completada.get_active(),
                    });
                }
                this._store.flush();
            }
            self.destroy();
        });
        texto.grab_focus();
    }

    _askName(box) {
        const entry = new Gtk.Entry({text: box.nombre, activates_default: true, width_chars: 28});
        const dialog = this._dialog('Nombre de la caja', entry);
        dialog.connect('response', (self, response) => {
            if (response === Gtk.ResponseType.OK) {
                const nombre = entry.get_text().trim();
                this._store.updateBox(box.id, {nombre: nombre || 'Caja'});
                this._grid.queue_draw();
            }
            self.destroy();
        });
    }

    /* Buscador de ciudad del widget de clima. Escribes, pulsas Buscar y
     * eliges de la lista: lo que se guarda es la coordenada, no el nombre.
     */
    _askCiudad(box) {
        const conf = box.conf || {};
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8});
        const ayuda = new Gtk.Label({
            label: 'Escribe tu ciudad y elige de la lista. Se consulta\n' +
                   'open-meteo.com, que no pide cuenta ni clave: solo\n' +
                   'viaja el nombre que escribas y luego la coordenada.',
            xalign: 0,
            wrap: true,
        });
        ayuda.get_style_context().add_class('dim-label');

        const fila = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        const entry = new Gtk.Entry({
            text: conf.lugar || '',
            activates_default: false,
            width_chars: 24,
            placeholder_text: 'Santiago, Valparaiso, Madrid...',
        });
        const boton = new Gtk.Button({label: 'Buscar'});
        fila.pack_start(entry, true, true, 0);
        fila.pack_start(boton, false, false, 0);

        const lista = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.SINGLE});
        const scroll = new Gtk.ScrolledWindow({min_content_height: 170});
        scroll.add(lista);
        const estado = new Gtk.Label({label: '', xalign: 0, wrap: true});
        estado.get_style_context().add_class('dim-label');

        caja.add(ayuda);
        caja.add(fila);
        caja.add(scroll);
        caja.add(estado);

        let elegida = conf.lat && conf.lon
            ? {nombre: conf.lugar, lat: conf.lat, lon: conf.lon}
            : null;

        const buscar = () => {
            const texto = entry.get_text();
            estado.set_label('Buscando...');
            for (let hijo of lista.get_children()) {
                lista.remove(hijo);
            }
            this._desktopManager.clima.buscarCiudad(texto, (error, resultados) => {
                if (error) {
                    estado.set_label(`No se pudo buscar: ${error}`);
                    return;
                }
                if (!resultados.length) {
                    estado.set_label('Ninguna ciudad con ese nombre.');
                    return;
                }
                estado.set_label('Elige una y pulsa Guardar.');
                for (let r of resultados) {
                    // Sin recortar, un "Region Metropolitana de..." se sale
                    // del dialogo en vez de ensancharlo.
                    const etiqueta = new Gtk.Label({
                        label: r.detalle ? `${r.nombre}  —  ${r.detalle}` : r.nombre,
                        xalign: 0,
                        margin: 6,
                        ellipsize: Pango.EllipsizeMode.END,
                        max_width_chars: 42,
                    });
                    const filaLista = new Gtk.ListBoxRow();
                    filaLista.add(etiqueta);
                    filaLista.ciudad = r;
                    lista.add(filaLista);
                }
                lista.show_all();
                const primera = lista.get_row_at_index(0);
                if (primera) {
                    lista.select_row(primera);
                }
            });
        };
        boton.connect('clicked', buscar);
        entry.connect('activate', buscar);
        lista.connect('row-activated', (self, fila2) => {
            elegida = fila2.ciudad;
        });

        const dialog = this._dialog('Ciudad del widget de clima', caja);
        dialog.connect('response', (self, response) => {
            if (response === Gtk.ResponseType.OK) {
                const fila2 = lista.get_selected_row();
                if (fila2 && fila2.ciudad) {
                    elegida = fila2.ciudad;
                }
                if (elegida && Number.isFinite(elegida.lat)) {
                    this._store.updateBox(box.id, {conf: {
                        lugar: elegida.nombre,
                        lat: elegida.lat,
                        lon: elegida.lon,
                        ultimo: null,
                    }});
                    this._store.flush();
                    this._grid.queue_draw();
                    this._desktopManager.actualizarClima(box.id);
                }
            }
            self.destroy();
        });
    }

    _askEmoji(box) {
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8});
        const ayuda = new Gtk.Label({
            label: 'Un emoji o un par de letras delante del nombre.\n' +
                   'Dejalo vacio para quitarlo. Con Ctrl+. abres el\n' +
                   'selector de emoji de GNOME.',
            xalign: 0,
            wrap: true,
        });
        ayuda.get_style_context().add_class('dim-label');
        const entry = new Gtk.Entry({
            text: box.emoji || '',
            activates_default: true,
            width_chars: 8,
            max_length: 4,
            input_hints: Gtk.InputHints.EMOJI,
        });
        caja.add(ayuda);
        caja.add(entry);
        const dialog = this._dialog(`Emoji de "${box.nombre}"`, caja);
        dialog.connect('response', (self, response) => {
            if (response === Gtk.ResponseType.OK) {
                const texto = entry.get_text().trim();
                this._store.updateBox(box.id, {emoji: texto || null});
                this._grid.queue_draw();
            }
            self.destroy();
        });
    }

    _askRules(box) {
        const grid = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8});
        const help = new Gtk.Label({
            label: 'Una regla por linea. Los archivos del escritorio que encajen\n' +
                   'entran en esta caja automaticamente.\n\n' +
                   '    *.pdf            por extension o nombre (glob)\n' +
                   '    informe*         por inicio de nombre\n' +
                   '    mime:image/*     por tipo de contenido\n' +
                   '    carpetas         cualquier directorio\n' +
                   '    enlaces          lanzadores .desktop',
            xalign: 0,
            wrap: true,
        });
        help.get_style_context().add_class('dim-label');
        const textView = new Gtk.TextView({monospace: true});
        textView.get_buffer().set_text(box.reglas.join('\n'), -1);
        const scrolled = new Gtk.ScrolledWindow({
            min_content_height: 120,
            min_content_width: 340,
            shadow_type: Gtk.ShadowType.IN,
        });
        scrolled.add(textView);
        grid.add(help);
        grid.add(scrolled);
        const resumen = new Gtk.Label({xalign: 0});
        resumen.get_style_context().add_class('dim-label');
        grid.add(resumen);
        const recuento = () => {
            const buffer = textView.get_buffer();
            const text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false);
            const reglas = text.split('\n').map(r => r.trim()).filter(r => r.length > 0);
            if (!reglas.length) {
                resumen.set_text('Sin reglas: solo entran los iconos que arrastres.');
                return;
            }
            const cuantos = this._desktopManager.countMatchingRules(reglas, box.id);
            resumen.set_text(cuantos === 1
                ? 'Ahora mismo encaja 1 elemento del escritorio.'
                : `Ahora mismo encajan ${cuantos} elementos del escritorio.`);
        };
        textView.get_buffer().connect('changed', recuento);
        recuento();

        const dialog = this._dialog(`Reglas de "${box.nombre}"`, grid);
        dialog.connect('response', (self, response) => {
            if (response === Gtk.ResponseType.OK) {
                const buffer = textView.get_buffer();
                const text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false);
                const reglas = text.split('\n').map(r => r.trim()).filter(r => r.length > 0);
                this._store.updateBox(box.id, {reglas});
                this._desktopManager.relayoutForBoxes();
            }
            self.destroy();
        });
    }
};
