/* Cajas de Escritorio
 *
 * Fondos de pantalla: poner uno, guardarlos en una carpeta propia, rotarlos
 * cada cierto tiempo y traerlos de wallhaven.cc.
 *
 * El fondo de GNOME son dos claves de gsettings (clara y oscura). Se escriben
 * las dos a la vez: con el tema automatico de Zorin, escribir solo una deja el
 * fondo cambiando al pasar de dia a noche.
 *
 * Ojo: si hay un fondo animado (Hidamari, Variety...) el que manda es ese
 * programa, que reescribe la clave cuando quiere. `gestionadoPorOtro()` lo
 * detecta para poder avisar en vez de pelearse con el.
 */
/* exported Fondos, EXTENSIONES */
'use strict';
imports.gi.versions.Soup = '3.0';
const Soup = imports.gi.Soup;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;

const CONFIG_DIR = 'cajas-escritorio';
const CONFIG_FILE = 'fondos.json';
const ESQUEMA = 'org.gnome.desktop.background';

var EXTENSIONES = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'jxl', 'bmp'];

/* Programas de fondo animado que reescriben la clave por su cuenta. */
const OTROS_GESTORES = ['/hidamari/', '/variety/', '/komorebi/'];

const WALLHAVEN = 'https://wallhaven.cc/api/v1/search';

var Fondos = class {
    constructor() {
        this._path = GLib.build_filenamev([GLib.get_user_config_dir(), CONFIG_DIR, CONFIG_FILE]);
        this._session = null;
        this._conf = {
            carpeta: null,
            rotacion: 0,
            ultimoCambio: 0,
        };
        this._cargar();
    }

    _cargar() {
        try {
            const file = Gio.File.new_for_path(this._path);
            if (!file.query_exists(null)) {
                return;
            }
            const [ok, contents] = file.load_contents(null);
            if (!ok) {
                return;
            }
            const datos = JSON.parse(new TextDecoder().decode(contents));
            this._conf.carpeta = datos.carpeta ? String(datos.carpeta) : null;
            this._conf.rotacion = Math.max(0, parseInt(datos.rotacion) || 0);
            this._conf.ultimoCambio = Math.max(0, parseInt(datos.ultimoCambio) || 0);
        } catch (e) {
            print(`Cajas: no se pudo leer ${this._path}: ${e.message}`);
        }
    }

    _guardar() {
        try {
            const dir = Gio.File.new_for_path(GLib.path_get_dirname(this._path));
            if (!dir.query_exists(null)) {
                dir.make_directory_with_parents(null);
            }
            Gio.File.new_for_path(this._path).replace_contents(
                new TextEncoder().encode(JSON.stringify(this._conf, null, 2)),
                null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) {
            print(`Cajas: no se pudo guardar ${this._path}: ${e.message}`);
        }
    }

    /* ---------------------------- la carpeta ---------------------------- */

    get carpeta() {
        if (this._conf.carpeta) {
            return this._conf.carpeta;
        }
        const imagenes = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ||
            GLib.build_filenamev([GLib.get_home_dir(), 'Imagenes']);
        return GLib.build_filenamev([imagenes, 'Fondos']);
    }

    set carpeta(ruta) {
        this._conf.carpeta = ruta || null;
        this._guardar();
    }

    asegurarCarpeta() {
        const dir = Gio.File.new_for_path(this.carpeta);
        try {
            if (!dir.query_exists(null)) {
                dir.make_directory_with_parents(null);
            }
            return true;
        } catch (e) {
            print(`Cajas: no se pudo crear ${this.carpeta}: ${e.message}`);
            return false;
        }
    }

    static esImagen(nombre) {
        const punto = nombre.lastIndexOf('.');
        if (punto < 0) {
            return false;
        }
        return EXTENSIONES.includes(nombre.slice(punto + 1).toLowerCase());
    }

    /* Las imagenes de la carpeta, por nombre. */
    listar() {
        const rutas = [];
        try {
            const dir = Gio.File.new_for_path(this.carpeta);
            if (!dir.query_exists(null)) {
                return rutas;
            }
            const enumerador = dir.enumerate_children(
                'standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = enumerador.next_file(null)) !== null) {
                if (info.get_file_type() === Gio.FileType.DIRECTORY) {
                    continue;
                }
                const nombre = info.get_name();
                if (Fondos.esImagen(nombre)) {
                    rutas.push(GLib.build_filenamev([this.carpeta, nombre]));
                }
            }
            enumerador.close(null);
        } catch (e) {
            print(`Cajas: no se pudo listar ${this.carpeta}: ${e.message}`);
        }
        return rutas.sort((a, b) => a.localeCompare(b));
    }

    /* Copia una imagen de fuera a la carpeta de fondos. Devuelve el destino. */
    importar(rutaOrigen) {
        if (!this.asegurarCarpeta()) {
            return null;
        }
        const origen = Gio.File.new_for_path(rutaOrigen);
        let nombre = origen.get_basename();
        let destino = Gio.File.new_for_path(GLib.build_filenamev([this.carpeta, nombre]));
        // Sin sobrescribir: si ya hay uno con ese nombre, se numera.
        let n = 2;
        const punto = nombre.lastIndexOf('.');
        const base = punto > 0 ? nombre.slice(0, punto) : nombre;
        const ext = punto > 0 ? nombre.slice(punto) : '';
        while (destino.query_exists(null)) {
            destino = Gio.File.new_for_path(
                GLib.build_filenamev([this.carpeta, `${base}-${n}${ext}`]));
            n++;
        }
        try {
            origen.copy(destino, Gio.FileCopyFlags.NONE, null, null);
            return destino.get_path();
        } catch (e) {
            print(`Cajas: no se pudo copiar ${rutaOrigen}: ${e.message}`);
            return null;
        }
    }

    /* ----------------------------- ponerlo ------------------------------ */

    _ajustes() {
        return new Gio.Settings({schema_id: ESQUEMA});
    }

    actual() {
        try {
            const ajustes = this._ajustes();
            const uri = ajustes.get_string('picture-uri');
            return uri ? Gio.File.new_for_uri(uri).get_path() : null;
        } catch (e) {
            return null;
        }
    }

    /* Hay otro programa llevando el fondo? */
    gestionadoPorOtro() {
        const actual = this.actual() || '';
        return OTROS_GESTORES.some(marca => actual.includes(marca));
    }

    /**
     * Pone una imagen como fondo de pantalla.
     *
     * @param {string} ruta archivo de imagen
     * @param {string} ajuste zoom, scaled, centered, stretched, wallpaper o spanned
     * @returns {boolean} si se pudo
     */
    ponerFondo(ruta, ajuste = 'zoom') {
        const file = Gio.File.new_for_path(ruta);
        if (!file.query_exists(null)) {
            return false;
        }
        try {
            const uri = file.get_uri();
            const ajustes = this._ajustes();
            ajustes.set_string('picture-uri', uri);
            ajustes.set_string('picture-uri-dark', uri);
            ajustes.set_string('picture-options', ajuste);
            Gio.Settings.sync();
            this._conf.ultimoCambio = Math.floor(Date.now() / 1000);
            this._guardar();
            return true;
        } catch (e) {
            print(`Cajas: no se pudo poner el fondo: ${e.message}`);
            return false;
        }
    }

    /* ----------------------------- rotacion ----------------------------- */

    get rotacion() {
        return this._conf.rotacion;
    }

    set rotacion(minutos) {
        this._conf.rotacion = Math.max(0, parseInt(minutos) || 0);
        this._conf.ultimoCambio = Math.floor(Date.now() / 1000);
        this._guardar();
    }

    /* Toca cambiar ya? Se mira contra el reloj, no contra un contador, para
     * que apagar el equipo no reinicie la cuenta.
     */
    tocaRotar() {
        if (!this._conf.rotacion) {
            return false;
        }
        const pasado = Math.floor(Date.now() / 1000) - this._conf.ultimoCambio;
        return pasado >= this._conf.rotacion * 60;
    }

    /* Otro fondo de la carpeta al azar, nunca el que ya esta puesto. */
    rotar() {
        const fondos = this.listar();
        if (!fondos.length) {
            return null;
        }
        const actual = this.actual();
        const candidatos = fondos.filter(f => f !== actual);
        const elegido = candidatos.length
            ? candidatos[Math.floor(Math.random() * candidatos.length)]
            : fondos[0];
        return this.ponerFondo(elegido) ? elegido : null;
    }

    /* ---------------------------- wallhaven ----------------------------- */

    _sesion() {
        if (!this._session) {
            this._session = new Soup.Session({
                timeout: 30,
                user_agent: 'CajasEscritorio (GNOME Shell extension)',
            });
        }
        return this._session;
    }

    /**
     * Busca fondos en wallhaven.cc. Solo categoria "general" y contenido apto;
     * la API publica no pide clave para eso.
     *
     * @param {string} texto que buscar (vacio: los mejor valorados)
     * @param {number} pagina desde 1
     * @param {Function} callback (error, [{id, miniatura, imagen, resolucion}])
     */
    buscarWallhaven(texto, pagina, callback) {
        const consulta = [
            `q=${encodeURIComponent((texto || '').trim())}`,
            'categories=100',
            'purity=100',
            'atleast=1920x1080',
            `sorting=${(texto || '').trim() ? 'relevance' : 'toplist'}`,
            `page=${Math.max(1, parseInt(pagina) || 1)}`,
        ].join('&');
        const mensaje = Soup.Message.new('GET', `${WALLHAVEN}?${consulta}`);
        if (!mensaje) {
            callback('No se pudo formar la consulta', null);
            return;
        }
        this._sesion().send_and_read_async(mensaje, GLib.PRIORITY_DEFAULT, null,
            (sesion, resultado) => {
                try {
                    const bytes = sesion.send_and_read_finish(resultado);
                    const estado = mensaje.get_status();
                    if (estado !== Soup.Status.OK) {
                        callback(`respuesta ${estado}`, null);
                        return;
                    }
                    const datos = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                    callback(null, (datos.data || []).map(w => ({
                        id: w.id,
                        miniatura: w.thumbs ? w.thumbs.small : null,
                        imagen: w.path,
                        resolucion: w.resolution,
                    })));
                } catch (e) {
                    callback(e.message, null);
                }
            });
    }

    /**
     * Descarga un archivo. callback(error, ruta).
     *
     * @param {string} url de origen
     * @param {string} destino ruta local
     * @param {Function} callback (error, ruta)
     */
    descargar(url, destino, callback) {
        const mensaje = Soup.Message.new('GET', url);
        if (!mensaje) {
            callback('URL inválida', null);
            return;
        }
        this._sesion().send_and_read_async(mensaje, GLib.PRIORITY_DEFAULT, null,
            (sesion, resultado) => {
                try {
                    const bytes = sesion.send_and_read_finish(resultado);
                    const estado = mensaje.get_status();
                    if (estado !== Soup.Status.OK) {
                        callback(`respuesta ${estado}`, null);
                        return;
                    }
                    Gio.File.new_for_path(destino).replace_contents(
                        bytes.get_data(), null, false,
                        Gio.FileCreateFlags.REPLACE_DESTINATION, null);
                    callback(null, destino);
                } catch (e) {
                    callback(e.message, null);
                }
            });
    }

    destroy() {
        if (this._session) {
            this._session.abort();
            this._session = null;
        }
    }
};
