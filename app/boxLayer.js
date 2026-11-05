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
        if (box.plegada) {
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
        return wanted && box.id === wanted;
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
        if (box.bloqueada) {
            // Fijada: respeta el tamaño tal cual, aunque sobren iconos.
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
        if (hit.zone === 'header') {
            const [, type] = [event, event.get_event_type()];
            if (type === Gdk.EventType.DOUBLE_BUTTON_PRESS) {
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
        if (action.kind === 'move') {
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

        // borde (mas vivo y grueso si es el destino de un arrastre)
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

        this._drawToggle(cr, box, r, alpha);
        this._drawTitle(cr, box, r, alpha);
        if (!box.plegada) {
            this._drawScrollBar(cr, box, alpha);
            this._drawGrip(cr, r, alpha);
        }
        cr.restore();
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

    showBoxMenu(box, event) {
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
        menu.add(colorItem);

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
        menu.add(brilloItem);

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

        const fijar = new Gtk.CheckMenuItem({label: 'Fijar (no mover ni redimensionar)'});
        fijar.set_active(!!box.bloqueada);
        fijar.connect('toggled', item => {
            this._store.updateBox(box.id, {bloqueada: item.get_active()});
            this._grid.queue_draw();
        });
        menu.add(fijar);

        // Arrastrar entre pantallas funciona, pero con dos monitores de 1920
        // es un viaje largo: desde el menu es un clic.
        const pantallas = (this._desktopManager && this._desktopManager.monitorIndexes) || [];
        if (pantallas.length > 1) {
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
        menu.attach_to_widget(this._grid.window, null);
        menu.popup_at_pointer(event);
    }

    _dialog(title, contentWidget) {
        const dialog = new Gtk.Dialog({
            title,
            modal: true,
            use_header_bar: true,
            transient_for: this._grid.window,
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
