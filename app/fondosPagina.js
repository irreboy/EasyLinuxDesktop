/* Cajas de Escritorio
 *
 * La pagina de fondos de pantalla de la ventana de la aplicacion: la carpeta
 * propia en una pestaña, la busqueda en wallhaven.cc en la otra.
 *
 * Las miniaturas se cargan de una en una desde el bucle ocioso: una carpeta
 * con cincuenta fotos de 4K congelaria la ventana si se abrieran todas de
 * golpe al construirla.
 */
/* exported FondosPagina */
'use strict';
const Gtk = imports.gi.Gtk;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const GdkPixbuf = imports.gi.GdkPixbuf;

const MINI_ANCHO = 240;
const MINI_ALTO = 135;

const ROTACIONES = [
    ['No rotar', 0],
    ['Cada 15 minutos', 15],
    ['Cada hora', 60],
    ['Cada 6 horas', 360],
    ['Cada día', 1440],
];

var FondosPagina = class {
    constructor(fondos, obtenerVentana) {
        this._fondos = fondos;
        this._ventana = obtenerVentana || (() => null);
        this._pendientes = [];
        this._idleID = 0;
        this._cacheMiniaturas = GLib.build_filenamev(
            [GLib.get_user_cache_dir(), 'cajas-escritorio', 'wallhaven']);

        this.widget = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 0});

        // Un fondo animado reescribe la clave por su cuenta: mejor avisar que
        // dejar al usuario preguntandose por que no se queda lo que elige.
        if (this._fondos.gestionadoPorOtro()) {
            const aviso = new Gtk.InfoBar({
                message_type: Gtk.MessageType.WARNING,
                show_close_button: true,
            });
            aviso.get_content_area().add(new Gtk.Label({
                label: 'Ahora mismo el fondo lo lleva otro programa (Hidamari o similar).\n' +
                       'Lo que elijas aquí puede durar poco: ciérralo antes si quieres un fondo fijo.',
                wrap: true,
                xalign: 0,
            }));
            aviso.connect('response', self => self.hide());
            this.widget.pack_start(aviso, false, false, 0);
        }

        const pestanas = new Gtk.StackSwitcher({halign: Gtk.Align.CENTER, margin: 10});
        this._stack = new Gtk.Stack({transition_type: Gtk.StackTransitionType.SLIDE_LEFT_RIGHT});
        pestanas.set_stack(this._stack);
        this.widget.pack_start(pestanas, false, false, 0);
        this.widget.pack_start(this._stack, true, true, 0);

        this._stack.add_titled(this._paginaCarpeta(), 'carpeta', 'Mi carpeta');
        this._stack.add_titled(this._paginaInternet(), 'internet', 'Buscar en internet');
        this._stack.set_visible_child_name('carpeta');

        this.widget.pack_start(this._barraInferior(), false, false, 0);
        this.widget.show_all();
        this._stack.set_visible_child_name('carpeta');
        this._recargarCarpeta();
    }

    /* ---------------------------- la carpeta ---------------------------- */

    _paginaCarpeta() {
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin: 12});
        const botones = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});

        const anadir = new Gtk.Button({label: 'Añadir imagen…'});
        anadir.connect('clicked', () => this._anadirImagen());
        const abrir = new Gtk.Button({label: 'Abrir carpeta'});
        abrir.connect('clicked', () => {
            this._fondos.asegurarCarpeta();
            Gio.AppInfo.launch_default_for_uri(
                Gio.File.new_for_path(this._fondos.carpeta).get_uri(), null);
        });
        const cambiar = new Gtk.Button({label: 'Cambiar de carpeta…'});
        cambiar.connect('clicked', () => this._elegirCarpeta());
        botones.pack_start(anadir, false, false, 0);
        botones.pack_start(abrir, false, false, 0);
        botones.pack_end(cambiar, false, false, 0);

        this._galeria = new Gtk.FlowBox({
            valign: Gtk.Align.START,
            max_children_per_line: 4,
            min_children_per_line: 2,
            selection_mode: Gtk.SelectionMode.NONE,
            homogeneous: true,
            row_spacing: 12,
            column_spacing: 12,
        });
        const scroll = new Gtk.ScrolledWindow();
        scroll.add(this._galeria);

        caja.pack_start(botones, false, false, 0);
        caja.pack_start(scroll, true, true, 0);
        return caja;
    }

    _recargarCarpeta() {
        for (let hijo of this._galeria.get_children()) {
            this._galeria.remove(hijo);
        }
        this._fondos.asegurarCarpeta();
        const rutas = this._fondos.listar();
        if (!rutas.length) {
            const vacio = new Gtk.Label({
                label: `No hay ninguna imagen en ${this._fondos.carpeta}.\n` +
                       'Añade una con el botón de arriba, o tráete alguna de internet.',
                wrap: true,
                margin: 24,
            });
            vacio.get_style_context().add_class('dim-label');
            this._galeria.add(vacio);
            this._galeria.show_all();
            this._estado(this._fondos.carpeta);
            return;
        }
        const actual = this._fondos.actual();
        for (let ruta of rutas) {
            const boton = this._tarjeta(GLib.path_get_basename(ruta), ruta === actual);
            boton.connect('clicked', () => {
                if (this._fondos.ponerFondo(ruta)) {
                    this._estado(`Fondo puesto: ${GLib.path_get_basename(ruta)}`);
                    this._recargarCarpeta();
                } else {
                    this._estado('No se pudo poner ese fondo.');
                }
            });
            this._galeria.add(boton);
            this._encolarMiniatura(ruta, boton.imagen);
        }
        this._galeria.show_all();
    }

    /* Un boton con su miniatura y su pie. */
    _tarjeta(titulo, marcada) {
        const boton = new Gtk.Button({relief: Gtk.ReliefStyle.NONE});
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
        const imagen = new Gtk.Image({
            width_request: MINI_ANCHO,
            height_request: MINI_ALTO,
            icon_name: 'image-x-generic-symbolic',
        });
        const etiqueta = new Gtk.Label({
            label: marcada ? `${titulo}   (puesto)` : titulo,
            ellipsize: Pango.EllipsizeMode.MIDDLE,
            max_width_chars: 24,
        });
        if (marcada) {
            etiqueta.get_style_context().add_class('suggested-action');
        }
        caja.add(imagen);
        caja.add(etiqueta);
        boton.add(caja);
        boton.imagen = imagen;
        return boton;
    }

    /* Las miniaturas se cargan de una en una sin bloquear la ventana. */
    _encolarMiniatura(ruta, imagen) {
        this._pendientes.push([ruta, imagen]);
        if (this._idleID) {
            return;
        }
        this._idleID = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            const siguiente = this._pendientes.shift();
            if (!siguiente) {
                this._idleID = 0;
                return GLib.SOURCE_REMOVE;
            }
            const [archivo, destino] = siguiente;
            try {
                const pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_scale(
                    archivo, MINI_ANCHO, MINI_ALTO, true);
                destino.set_from_pixbuf(pixbuf);
            } catch (e) {
                destino.set_from_icon_name('image-missing', Gtk.IconSize.DIALOG);
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _anadirImagen() {
        const dialogo = new Gtk.FileChooserDialog({
            title: 'Elige una imagen',
            action: Gtk.FileChooserAction.OPEN,
            transient_for: this._ventana(),
            modal: true,
            select_multiple: true,
        });
        dialogo.add_button('Cancelar', Gtk.ResponseType.CANCEL);
        dialogo.add_button('Añadir', Gtk.ResponseType.OK);
        const filtro = new Gtk.FileFilter();
        filtro.set_name('Imágenes');
        filtro.add_mime_type('image/*');
        dialogo.add_filter(filtro);
        dialogo.connect('response', (self, respuesta) => {
            if (respuesta === Gtk.ResponseType.OK) {
                let ultima = null;
                for (let file of self.get_files()) {
                    const copiada = this._fondos.importar(file.get_path());
                    if (copiada) {
                        ultima = copiada;
                    }
                }
                if (ultima) {
                    this._fondos.ponerFondo(ultima);
                    this._estado(`Añadida y puesta: ${GLib.path_get_basename(ultima)}`);
                    this._recargarCarpeta();
                } else {
                    this._estado('No se pudo copiar la imagen a la carpeta.');
                }
            }
            self.destroy();
        });
        dialogo.show_all();
    }

    _elegirCarpeta() {
        const dialogo = new Gtk.FileChooserDialog({
            title: 'Carpeta de fondos',
            action: Gtk.FileChooserAction.SELECT_FOLDER,
            transient_for: this._ventana(),
            modal: true,
        });
        dialogo.add_button('Cancelar', Gtk.ResponseType.CANCEL);
        dialogo.add_button('Usar esta carpeta', Gtk.ResponseType.OK);
        dialogo.connect('response', (self, respuesta) => {
            if (respuesta === Gtk.ResponseType.OK) {
                const elegida = self.get_filename();
                if (elegida) {
                    this._fondos.carpeta = elegida;
                    this._recargarCarpeta();
                }
            }
            self.destroy();
        });
        dialogo.show_all();
    }

    /* ---------------------------- internet ------------------------------ */

    _paginaInternet() {
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin: 12});
        const fila = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        this._busqueda = new Gtk.Entry({
            placeholder_text: 'montañas, minimal, nasa, atardecer…',
        });
        const boton = new Gtk.Button({label: 'Buscar'});
        fila.pack_start(this._busqueda, true, true, 0);
        fila.pack_start(boton, false, false, 0);

        const aviso = new Gtk.Label({
            label: 'Busca en wallhaven.cc (sin cuenta, solo contenido apto y de 1920x1080 para\n' +
                   'arriba). Al pulsar Buscar se envía tu texto a ese sitio; al elegir una, se\n' +
                   'descarga a tu carpeta de fondos y se pone.',
            xalign: 0,
            wrap: true,
        });
        aviso.get_style_context().add_class('dim-label');

        this._resultados = new Gtk.FlowBox({
            valign: Gtk.Align.START,
            max_children_per_line: 4,
            min_children_per_line: 2,
            selection_mode: Gtk.SelectionMode.NONE,
            homogeneous: true,
            row_spacing: 12,
            column_spacing: 12,
        });
        const scroll = new Gtk.ScrolledWindow();
        scroll.add(this._resultados);

        const buscar = () => this._buscarInternet(this._busqueda.get_text());
        boton.connect('clicked', buscar);
        this._busqueda.connect('activate', buscar);

        caja.pack_start(aviso, false, false, 0);
        caja.pack_start(fila, false, false, 0);
        caja.pack_start(scroll, true, true, 0);
        return caja;
    }

    _buscarInternet(texto) {
        for (let hijo of this._resultados.get_children()) {
            this._resultados.remove(hijo);
        }
        this._estado('Buscando en wallhaven.cc…');
        this._fondos.buscarWallhaven(texto, 1, (error, encontrados) => {
            if (error) {
                this._estado(`No se pudo buscar: ${error}`);
                return;
            }
            if (!encontrados.length) {
                this._estado('Ningún fondo con esa búsqueda.');
                return;
            }
            this._estado(`${encontrados.length} fondos. Pulsa uno para traerlo.`);
            GLib.mkdir_with_parents(this._cacheMiniaturas, 0o755);
            for (let fondo of encontrados) {
                const boton = this._tarjeta(fondo.resolucion || fondo.id, false);
                boton.connect('clicked', () => this._traerDeInternet(fondo, boton));
                this._resultados.add(boton);
                // La miniatura tambien viaja por red: a cache y de ahi al widget.
                const mini = GLib.build_filenamev([this._cacheMiniaturas, `${fondo.id}.jpg`]);
                if (Gio.File.new_for_path(mini).query_exists(null)) {
                    this._encolarMiniatura(mini, boton.imagen);
                } else if (fondo.miniatura) {
                    this._fondos.descargar(fondo.miniatura, mini, (err, ruta) => {
                        if (!err) {
                            this._encolarMiniatura(ruta, boton.imagen);
                        }
                    });
                }
            }
            this._resultados.show_all();
        });
    }

    _traerDeInternet(fondo, boton) {
        if (!this._fondos.asegurarCarpeta()) {
            this._estado('No se pudo crear la carpeta de fondos.');
            return;
        }
        boton.set_sensitive(false);
        this._estado(`Descargando ${fondo.resolucion}…`);
        const nombre = GLib.path_get_basename(fondo.imagen) || `${fondo.id}.jpg`;
        const destino = GLib.build_filenamev([this._fondos.carpeta, `wallhaven-${nombre}`]);
        this._fondos.descargar(fondo.imagen, destino, (error, ruta) => {
            boton.set_sensitive(true);
            if (error) {
                this._estado(`No se pudo descargar: ${error}`);
                return;
            }
            if (this._fondos.ponerFondo(ruta)) {
                this._estado(`Descargado y puesto: ${GLib.path_get_basename(ruta)}`);
                this._recargarCarpeta();
            } else {
                this._estado('Descargado, pero no se pudo poner como fondo.');
            }
        });
    }

    /* ------------------------------ abajo ------------------------------- */

    _barraInferior() {
        const barra = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8, margin: 10});
        this._etiquetaEstado = new Gtk.Label({
            label: this._fondos.carpeta,
            xalign: 0,
            ellipsize: Pango.EllipsizeMode.MIDDLE,
        });
        this._etiquetaEstado.get_style_context().add_class('dim-label');

        const combo = new Gtk.ComboBoxText();
        for (let [etiqueta] of ROTACIONES) {
            combo.append_text(etiqueta);
        }
        const actual = ROTACIONES.findIndex(([, minutos]) => minutos === this._fondos.rotacion);
        combo.set_active(actual >= 0 ? actual : 0);
        combo.connect('changed', self => {
            const indice = self.get_active();
            if (indice < 0) {
                return;
            }
            this._fondos.rotacion = ROTACIONES[indice][1];
            this._estado(ROTACIONES[indice][1]
                ? `El fondo cambiará solo: ${ROTACIONES[indice][0].toLowerCase()}.`
                : 'El fondo ya no cambia solo.');
        });

        barra.pack_start(this._etiquetaEstado, true, true, 0);
        barra.pack_end(combo, false, false, 0);
        barra.pack_end(new Gtk.Label({label: 'Cambiar solo:'}), false, false, 0);
        return barra;
    }

    _estado(texto) {
        if (this._etiquetaEstado) {
            this._etiquetaEstado.set_label(texto);
        }
    }

    destroy() {
        if (this._idleID) {
            GLib.source_remove(this._idleID);
            this._idleID = 0;
        }
        this._pendientes = [];
    }
};
