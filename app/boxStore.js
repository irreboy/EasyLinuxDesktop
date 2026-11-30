/* Cajas de Escritorio
 *
 * Modelo de datos y persistencia de las cajas.
 *
 * Una caja es un rectangulo en coordenadas de celda del grid del escritorio:
 *   {id, nombre, monitor, col, row, cols, rows, plegada, tipo, reglas: []}
 *
 * El `tipo` decide que hay dentro: 'iconos' es la caja de siempre; 'reloj' y
 * 'clima' son widgets, que son cajas en todo lo demas (misma geometria en
 * celdas, mismo mover y redimensionar, mismo JSON) pero no albergan iconos y
 * se dibujan a su manera. Su ajuste propio vive en `conf`.
 *
 * Las asignaciones manuales (uri -> idCaja) tienen prioridad sobre las reglas.
 */
/* exported BoxStore, esWidget, TIPOS */
'use strict';
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

const CONFIG_DIR = 'cajas-escritorio';
const CONFIG_FILE = 'cajas.json';
const SAVE_DELAY = 400;

/* Marca de "este icono va suelto", para que arrastrarlo fuera de una caja
 * mande sobre las reglas que lo capturarian otra vez.
 */
var LIBRE = '__libre__';

/* Una sola celda de ancho o de alto es una forma valida: una tira de iconos. */
var MIN_COLS = 1;
var MIN_ROWS = 1;

var TIPO_ICONOS = 'iconos';
var TIPOS = [TIPO_ICONOS, 'reloj', 'clima', 'pizarra'];
const FONDOS_PIZARRA = ['corcho', 'oscura', 'blanco', 'cristal'];
const COLORES_NOTA = ['amarillo', 'rosa', 'azul', 'verde', 'blanco'];

/* Un widget ocupa celdas y se mueve como una caja, pero no recibe iconos. */
function esWidget(box) {
    return !!box && !!box.tipo && box.tipo !== TIPO_ICONOS;
}

var BoxStore = class {
    constructor() {
        this._boxes = [];
        this._assignments = {};
        this._saveTimeout = 0;
        this._listeners = [];
        this._path = GLib.build_filenamev([GLib.get_user_config_dir(), CONFIG_DIR, CONFIG_FILE]);
        this.load();
    }

    connect(callback) {
        this._listeners.push(callback);
    }

    _notify() {
        for (let callback of this._listeners) {
            callback();
        }
    }

    load() {
        const file = Gio.File.new_for_path(this._path);
        if (!file.query_exists(null)) {
            return;
        }
        try {
            const [ok, contents] = file.load_contents(null);
            if (!ok) {
                return;
            }
            const data = JSON.parse(new TextDecoder().decode(contents));
            this._boxes = (data.boxes || []).map(b => this._sanitize(b)).filter(b => b !== null);
            this._assignments = data.assignments || {};
        } catch (e) {
            print(`Cajas: no se pudo leer ${this._path}: ${e.message}`);
            this._boxes = [];
            this._assignments = {};
        }
    }

    _sanitize(box) {
        if (!box || !box.id) {
            return null;
        }
        const tipo = TIPOS.includes(box.tipo) ? String(box.tipo) : TIPO_ICONOS;
        return {
            id: String(box.id),
            nombre: box.nombre !== undefined ? String(box.nombre) : 'Caja',
            tipo,
            conf: this._sanitizeConf(tipo, box.conf),
            monitor: Number.isInteger(box.monitor) ? box.monitor : 0,
            col: Math.max(0, parseInt(box.col) || 0),
            row: Math.max(0, parseInt(box.row) || 0),
            cols: Math.max(MIN_COLS, parseInt(box.cols) || MIN_COLS),
            rows: Math.max(MIN_ROWS, parseInt(box.rows) || MIN_ROWS),
            plegada: !!box.plegada,
            bloqueada: !!box.bloqueada,
            /* El tamaño lo has dado tu con el tirador: la caja deja de crecer
             * sola y lo que no cabe se alcanza con la barra de scroll. */
            tamanoManual: !!box.tamanoManual,
            color: box.color ? String(box.color) : null,
            orden: box.orden ? String(box.orden) : null,
            scroll: Math.max(0, parseInt(box.scroll) || 0),
            emoji: box.emoji ? String(box.emoji).slice(0, 4) : null,
            gloss: box.gloss === undefined || box.gloss === null
                ? 0.5
                : Math.max(0, Math.min(1, parseFloat(box.gloss))),
            iconSize: box.iconSize ? String(box.iconSize) : null,
            reglas: Array.isArray(box.reglas) ? box.reglas.map(r => String(r)) : [],
        };
    }

    /* Los ajustes propios de cada widget. Se validan igual que la caja para
     * que un JSON editado a mano no pueda dejar el dibujo en NaN.
     */
    _sanitizeConf(tipo, conf) {
        const c = conf && typeof conf === 'object' ? conf : {};
        const bool = (valor, porDefecto) => valor === undefined || valor === null ? porDefecto : !!valor;
        if (tipo === 'reloj') {
            return {
                formato24: bool(c.formato24, true),
                segundos: bool(c.segundos, false),
                fecha: bool(c.fecha, true),
            };
        }
        if (tipo === 'clima') {
            const numero = valor => {
                const n = parseFloat(valor);
                return Number.isFinite(n) ? n : null;
            };
            return {
                lugar: c.lugar ? String(c.lugar) : null,
                lat: numero(c.lat),
                lon: numero(c.lon),
                unidad: c.unidad === 'f' ? 'f' : 'c',
                /* Ultima lectura buena: el widget tiene algo que pintar al
                 * iniciar sesion, antes de que llegue la primera consulta. */
                ultimo: c.ultimo && typeof c.ultimo === 'object' ? c.ultimo : null,
            };
        }
        if (tipo === 'pizarra') {
            const numero = (valor, porDefecto, min, max) => {
                const n = parseFloat(valor);
                return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : porDefecto;
            };
            const notas = Array.isArray(c.notas) ? c.notas.slice(0, 100).map((nota, indice) => {
                const n = nota && typeof nota === 'object' ? nota : {};
                return {
                    id: n.id ? String(n.id).slice(0, 80) : `n${indice + 1}`,
                    texto: n.texto === undefined || n.texto === null
                        ? ''
                        : String(n.texto).trim().slice(0, 2000),
                    x: numero(n.x, 0.08, 0, 1),
                    y: numero(n.y, 0.10, 0, 1),
                    w: numero(n.w, 0.28, 0.12, 0.8),
                    h: numero(n.h, 0.24, 0.12, 0.8),
                    color: COLORES_NOTA.includes(n.color) ? n.color : 'amarillo',
                    rotacion: numero(n.rotacion, 0, -3, 3),
                    completada: !!n.completada,
                };
            }) : [];
            return {
                fondo: FONDOS_PIZARRA.includes(c.fondo) ? c.fondo : 'corcho',
                notas,
            };
        }
        return {};
    }

    save() {
        if (this._saveTimeout) {
            GLib.source_remove(this._saveTimeout);
        }
        this._saveTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SAVE_DELAY, () => {
            this._saveTimeout = 0;
            this._saveNow();
            return GLib.SOURCE_REMOVE;
        });
    }

    _saveNow() {
        const dir = Gio.File.new_for_path(GLib.path_get_dirname(this._path));
        try {
            if (!dir.query_exists(null)) {
                dir.make_directory_with_parents(null);
            }
            const data = JSON.stringify({
                version: 1,
                boxes: this._boxes,
                assignments: this._assignments,
            }, null, 2);
            Gio.File.new_for_path(this._path).replace_contents(
                new TextEncoder().encode(data), null, false,
                Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) {
            print(`Cajas: no se pudo guardar ${this._path}: ${e.message}`);
        }
    }

    flush() {
        if (this._saveTimeout) {
            GLib.source_remove(this._saveTimeout);
            this._saveTimeout = 0;
            this._saveNow();
        }
    }

    get boxes() {
        return this._boxes;
    }

    get hasBoxes() {
        return this._boxes.length > 0;
    }

    boxesForMonitor(monitorIndex) {
        return this._boxes.filter(b => b.monitor === monitorIndex);
    }

    /* Los monitores a los que apuntan las cajas guardadas. */
    get monitorsUsed() {
        return [...new Set(this._boxes.map(b => b.monitor))];
    }

    getBox(id) {
        return this._boxes.find(b => b.id === id) || null;
    }

    addBox(props) {
        const box = this._sanitize(Object.assign({
            id: `b${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
            nombre: 'Caja nueva',
        }, props));
        this._boxes.push(box);
        this.save();
        this._notify();
        return box;
    }

    updateBox(id, props) {
        const box = this.getBox(id);
        if (!box) {
            return null;
        }
        // La conf se fusiona: quien cambia una sola clave no borra el resto.
        const mezcla = Object.assign({}, box, props);
        if (props.conf) {
            mezcla.conf = Object.assign({}, box.conf, props.conf);
        }
        Object.assign(box, this._sanitize(mezcla));
        this.save();
        this._notify();
        return box;
    }

    removeBox(id) {
        this._boxes = this._boxes.filter(b => b.id !== id);
        for (let uri of Object.keys(this._assignments)) {
            if (this._assignments[uri] === id) {
                delete this._assignments[uri];
            }
        }
        this.save();
        this._notify();
    }

    setAssignment(uri, boxId) {
        if (boxId) {
            this._assignments[uri] = boxId;
        } else {
            delete this._assignments[uri];
        }
        this.save();
    }

    getAssignment(uri) {
        const boxId = this._assignments[uri];
        if (boxId && boxId !== LIBRE && !this.getBox(boxId)) {
            delete this._assignments[boxId];
            return null;
        }
        return boxId || null;
    }

    /* Devuelve el id de caja que le corresponde a un fileItem:
     * la asignacion manual si existe, si no la primera caja cuyas reglas encajen.
     */
    boxIdFor(fileItem) {
        const manual = this.getAssignment(fileItem.uri);
        if (manual === LIBRE) {
            return null;
        }
        if (manual) {
            return manual;
        }
        for (let box of this._boxes) {
            if (esWidget(box)) {
                continue;
            }
            if (this.matchesRules(box, fileItem)) {
                return box.id;
            }
        }
        return null;
    }

    /* Sintaxis de regla:
     *   *.pdf          glob sobre el nombre del archivo (sin distinguir mayusculas)
     *   mime:image/*   glob sobre el tipo de contenido
     *   carpetas       cualquier directorio
     *   enlaces        archivos .desktop (lanzadores)
     *   recientes:7    modificado en los ultimos 7 dias
     *   mayores:100MB  a partir de ese tamaño (KB, MB o GB)
     */
    matchesRules(box, fileItem) {
        if (esWidget(box)) {
            return false;
        }
        for (let rule of box.reglas) {
            if (this._matchRule(rule.trim(), fileItem)) {
                return true;
            }
        }
        return false;
    }

    /* "100mb", "2 gb", "500k" -> bytes */
    _parseTamano(texto) {
        const m = texto.trim().match(/^([0-9]+(?:[.,][0-9]+)?)\s*(k|kb|m|mb|g|gb|b)?$/);
        if (!m) {
            return null;
        }
        const valor = parseFloat(m[1].replace(',', '.'));
        const unidades = {b: 1, k: 1024, kb: 1024, m: 1048576, mb: 1048576, g: 1073741824, gb: 1073741824};
        return valor * (unidades[m[2] || 'b'] || 1);
    }

    _matchRule(rule, fileItem) {
        if (!rule) {
            return false;
        }
        const lower = rule.toLowerCase();
        if (lower === 'carpetas' || lower === 'folders') {
            return !!fileItem.isDirectory;
        }
        if (lower === 'enlaces' || lower === 'launchers') {
            return fileItem.attributeContentType === 'application/x-desktop';
        }
        if (lower.startsWith('recientes:')) {
            const dias = parseFloat(lower.slice(10));
            if (!(dias > 0) || !fileItem.modifiedTime) {
                return false;
            }
            const ahora = Math.floor(Date.now() / 1000);
            return (ahora - fileItem.modifiedTime) <= dias * 86400;
        }
        if (lower.startsWith('mayores:')) {
            const limite = this._parseTamano(lower.slice(8));
            return limite !== null && fileItem.fileSize >= limite;
        }
        if (lower.startsWith('mime:')) {
            const pattern = lower.slice(5);
            const mime = (fileItem.attributeContentType || '').toLowerCase();
            return GLib.pattern_match_simple(pattern, mime);
        }
        const name = (fileItem.fileName || '').toLowerCase();
        return GLib.pattern_match_simple(lower, name);
    }
};
