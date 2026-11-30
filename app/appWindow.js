/* Cajas de Escritorio
 *
 * La aplicacion: una ventana normal, con su lanzador en la rejilla de
 * aplicaciones, desde la que se ve y se configura todo sin tener que buscar
 * el clic derecho en el sitio justo del escritorio.
 *
 * Vive dentro del proceso del escritorio (el mismo que dibuja las cajas), asi
 * que lo que se toca aqui se ve al instante: no hay copia de los datos ni
 * sincronizacion que pueda quedarse vieja. El lanzador no abre otro proceso,
 * le pide a este que muestre la ventana (accion "configurar" en ding.js).
 */
/* exported AppWindow, SECCIONES */
'use strict';
const Gtk = imports.gi.Gtk;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const GdkPixbuf = imports.gi.GdkPixbuf;

const BoxLayer = imports.boxLayer;
const BoxStore = imports.boxStore;
const FondosPagina = imports.fondosPagina;
const Prefs = imports.preferences;
const PrefsWindow = imports.prefswindow;

var SECCIONES = ['cajas', 'widgets', 'fondos', 'escritorio', 'acerca'];

const TITULOS = {
    cajas: 'Cajas',
    widgets: 'Widgets',
    fondos: 'Fondos de pantalla',
    escritorio: 'Escritorio',
    acerca: 'Acerca de',
};

const TIPOS_WIDGET = {
    reloj: ['🕒', 'Reloj'],
    clima: ['⛅', 'Clima'],
    pizarra: ['🗒', 'Pizarra'],
};

var AppWindow = class {
    constructor(desktopManager) {
        this._dm = desktopManager;
        this._store = desktopManager.boxStore;

        this._window = new Gtk.Window({
            title: 'Cajas de Escritorio',
            default_width: 1000,
            default_height: 680,
            icon_name: 'cajas-escritorio',
        });
        try {
            this._window.set_icon(GdkPixbuf.Pixbuf.new_from_file_at_size(
                GLib.build_filenamev([this._dm.codePath, '..', 'recursos', 'cajas-escritorio.svg']),
                128, 128));
        } catch (e) {
            // sin icono propio: GTK usa el del tema o el generico
        }
        this._window.connect('destroy', () => this._alCerrar());

        this._cabecera = new Gtk.HeaderBar({title: 'Cajas de Escritorio', show_close_button: true});
        this._window.set_titlebar(this._cabecera);

        this._stack = new Gtk.Stack({transition_type: Gtk.StackTransitionType.CROSSFADE});
        const barraLateral = new Gtk.StackSidebar({stack: this._stack, width_request: 180});

        this._fondos = new FondosPagina.FondosPagina(
            this._dm.fondos, () => this._window);

        this._stack.add_titled(this._paginaCajas(), 'cajas', TITULOS.cajas);
        this._stack.add_titled(this._paginaWidgets(), 'widgets', TITULOS.widgets);
        this._stack.add_titled(this._fondos.widget, 'fondos', TITULOS.fondos);
        this._stack.add_titled(this._paginaEscritorio(), 'escritorio', TITULOS.escritorio);
        this._stack.add_titled(this._paginaAcerca(), 'acerca', TITULOS.acerca);
        this._stack.connect('notify::visible-child-name', () => this._alCambiarSeccion());

        const caja = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 0});
        caja.pack_start(barraLateral, false, false, 0);
        caja.pack_start(new Gtk.Separator({orientation: Gtk.Orientation.VERTICAL}), false, false, 0);
        caja.pack_start(this._stack, true, true, 0);
        this._window.add(caja);

        // Mover una caja en el escritorio tiene que notarse en la lista.
        this._store.connect(() => this._refrescar());
        this._window.show_all();
    }

    present(seccion) {
        if (seccion && SECCIONES.includes(seccion)) {
            this._stack.set_visible_child_name(seccion);
        }
        this._refrescar();
        this._window.present();
    }

    get window() {
        return this._window;
    }

    _alCambiarSeccion() {
        const nombre = this._stack.get_visible_child_name();
        this._cabecera.set_subtitle(TITULOS[nombre] || null);
    }

    /* La capa de dibujo del monitor donde vive la caja: de ahi salen los
     * dialogos (renombrar, reglas, ciudad) y su menu completo.
     */
    _capaDe(box) {
        const grid = this._dm.gridDeMonitor(box ? box.monitor : 0);
        return grid ? grid.boxLayer : null;
    }

    _refrescar() {
        if (this._refrescando) {
            return;
        }
        this._refrescando = true;
        this._listarCajas();
        this._listarWidgets();
        this._refrescando = false;
    }

    /* ------------------------- piezas comunes --------------------------- */

    /**
     * Una fila de lista con titulo, subtitulo y una marca de color.
     *
     * @param {string} emoji o null
     * @param {string} titulo en negrita
     * @param {string} subtitulo en gris
     * @param {Array} color terna rgb de BoxLayer.COLORES, o null
     * @returns {object} la fila
     */
    _fila(emoji, titulo, subtitulo, color) {
        const fila = new Gtk.ListBoxRow();
        const caja = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
            margin: 8,
        });
        if (color) {
            const marca = new Gtk.DrawingArea({width_request: 6, height_request: 34});
            marca.connect('draw', (self, cr) => {
                cr.setSourceRGBA(color[0], color[1], color[2], 1);
                cr.rectangle(0, 0, 6, self.get_allocated_height());
                cr.fill();
                cr.$dispose();
                return false;
            });
            caja.pack_start(marca, false, false, 0);
        }
        if (emoji) {
            caja.pack_start(new Gtk.Label({label: emoji}), false, false, 0);
        }
        const textos = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 2});
        const etiqueta = new Gtk.Label({
            label: `<b>${GLib.markup_escape_text(titulo, -1)}</b>`,
            use_markup: true,
            xalign: 0,
            ellipsize: Pango.EllipsizeMode.END,
        });
        const detalle = new Gtk.Label({
            label: subtitulo,
            xalign: 0,
            ellipsize: Pango.EllipsizeMode.END,
        });
        detalle.get_style_context().add_class('dim-label');
        textos.pack_start(etiqueta, false, false, 0);
        textos.pack_start(detalle, false, false, 0);
        caja.pack_start(textos, true, true, 0);
        fila.add(caja);
        return fila;
    }

    _boton(etiqueta, callback, sugerido = false) {
        const boton = new Gtk.Button({label: etiqueta});
        boton.connect('clicked', callback);
        if (sugerido) {
            boton.get_style_context().add_class('suggested-action');
        }
        return boton;
    }

    _pantallaDe(box) {
        return this._dm.monitorIndexes.length > 1
            ? `Pantalla ${box.monitor + 1} · `
            : '';
    }

    /* ---------------------------- las cajas ----------------------------- */

    _paginaCajas() {
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin: 14});

        const arriba = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        arriba.pack_start(this._boton('Nueva caja', () => {
            const box = this._dm.crearCajaDesdeApp({nombre: 'Caja nueva'}, 4, 4);
            if (box) {
                const capa = this._capaDe(box);
                if (capa) {
                    capa._askName(box);
                }
                this._refrescar();
            }
        }, true), false, false, 0);
        const ayuda = new Gtk.Label({
            label: 'Las cajas también se crean con el clic derecho en el escritorio.',
            xalign: 1,
        });
        ayuda.get_style_context().add_class('dim-label');
        arriba.pack_end(ayuda, false, false, 0);

        this._listaCajas = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.SINGLE});
        this._listaCajas.connect('row-selected', () => this._actualizarBotonesCaja());
        this._listaCajas.connect('row-activated', (self, fila) => {
            const capa = this._capaDe(fila.box);
            if (capa) {
                capa._askName(fila.box);
            }
        });
        const scroll = new Gtk.ScrolledWindow();
        scroll.add(this._listaCajas);

        const abajo = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        this._botonesCaja = [];
        const conSeleccion = (etiqueta, callback, aLaDerecha = false) => {
            const boton = this._boton(etiqueta, () => {
                const fila = this._listaCajas.get_selected_row();
                if (fila) {
                    callback(fila.box, boton);
                }
            });
            this._botonesCaja.push(boton);
            if (aLaDerecha) {
                abajo.pack_end(boton, false, false, 0);
            } else {
                abajo.pack_start(boton, false, false, 0);
            }
            return boton;
        };
        conSeleccion('Renombrar…', box => this._capaDe(box)._askName(box));
        conSeleccion('Reglas…', box => this._capaDe(box)._askRules(box));
        // El menu completo de la caja es el mismo que en el escritorio: asi no
        // hay dos sitios donde mantener las mismas opciones.
        conSeleccion('Más opciones…', (box, boton) =>
            this._capaDe(box).showBoxMenu(box, null, boton));
        const borrar = conSeleccion('Eliminar', box => this._eliminar(box, 'la caja'), true);
        borrar.get_style_context().add_class('destructive-action');

        caja.pack_start(arriba, false, false, 0);
        caja.pack_start(scroll, true, true, 0);
        caja.pack_start(abajo, false, false, 0);
        return caja;
    }

    _listarCajas() {
        if (!this._listaCajas) {
            return;
        }
        const seleccionada = this._listaCajas.get_selected_row();
        const idPrevio = seleccionada ? seleccionada.box.id : null;
        for (let hijo of this._listaCajas.get_children()) {
            this._listaCajas.remove(hijo);
        }
        const cajas = this._store.boxes.filter(b => !BoxStore.esWidget(b));
        if (!cajas.length) {
            this._listaCajas.add(this._filaVacia(
                'Todavía no hay ninguna caja.',
                'Pulsa «Nueva caja» o usa el clic derecho en el escritorio.'));
        }
        for (let box of cajas) {
            const cuantos = this._dm.iconosEnCaja(box.id);
            const partes = [
                `${this._pantallaDe(box)}${box.cols}×${box.rows} celdas`,
                `${cuantos} ${cuantos === 1 ? 'icono' : 'iconos'}`,
            ];
            if (box.reglas.length) {
                partes.push(`reglas: ${box.reglas.join(', ')}`);
            }
            if (box.plegada) {
                partes.push('plegada');
            }
            if (box.bloqueada) {
                partes.push('fijada');
            }
            const fila = this._fila(box.emoji, box.nombre, partes.join(' · '),
                BoxLayer.COLORES[box.color] || null);
            fila.box = box;
            this._listaCajas.add(fila);
        }
        this._listaCajas.show_all();
        if (idPrevio) {
            for (let fila of this._listaCajas.get_children()) {
                if (fila.box && fila.box.id === idPrevio) {
                    this._listaCajas.select_row(fila);
                }
            }
        }
        this._actualizarBotonesCaja();
    }

    _filaVacia(titulo, pista) {
        const fila = new Gtk.ListBoxRow({selectable: false, activatable: false});
        const texto = new Gtk.Label({
            label: `${titulo}\n${pista}`,
            justify: Gtk.Justification.CENTER,
            margin: 24,
            wrap: true,
        });
        texto.get_style_context().add_class('dim-label');
        fila.add(texto);
        return fila;
    }

    _actualizarBotonesCaja() {
        const hay = !!this._listaCajas.get_selected_row();
        for (let boton of this._botonesCaja) {
            boton.set_sensitive(hay);
        }
    }

    _eliminar(box, que) {
        const dialogo = new Gtk.MessageDialog({
            transient_for: this._window,
            modal: true,
            message_type: Gtk.MessageType.QUESTION,
            buttons: Gtk.ButtonsType.NONE,
            text: `¿Eliminar ${que} «${box.nombre}»?`,
            secondary_text: BoxStore.esWidget(box)
                ? 'El widget desaparece del escritorio. No afecta a ningún archivo.'
                : 'Los iconos que tenga dentro vuelven al escritorio. No se borra ningún archivo.',
        });
        dialogo.add_button('Cancelar', Gtk.ResponseType.CANCEL);
        const si = dialogo.add_button('Eliminar', Gtk.ResponseType.OK);
        si.get_style_context().add_class('destructive-action');
        dialogo.connect('response', (self, respuesta) => {
            if (respuesta === Gtk.ResponseType.OK) {
                this._store.removeBox(box.id);
                const capa = this._capaDe(box);
                if (capa) {
                    capa._armarTick();
                }
                this._dm.relayoutForBoxes();
                this._refrescar();
            }
            self.destroy();
        });
        dialogo.show_all();
    }

    /* ----------------------------- widgets ------------------------------ */

    _paginaWidgets() {
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin: 14});

        const arriba = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        arriba.pack_start(this._boton('Nuevo reloj', () => this._nuevoWidget('reloj', 4, 2), true),
            false, false, 0);
        arriba.pack_start(this._boton('Nuevo clima', () => this._nuevoWidget('clima', 2, 2)),
            false, false, 0);
        arriba.pack_start(this._boton('Nueva pizarra', () => this._nuevoWidget('pizarra', 5, 4)),
            false, false, 0);
        const ayuda = new Gtk.Label({
            label: 'Un widget se mueve y se redimensiona como una caja, pero no guarda iconos.',
            xalign: 1,
        });
        ayuda.get_style_context().add_class('dim-label');
        arriba.pack_end(ayuda, false, false, 0);

        this._listaWidgets = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.SINGLE});
        this._listaWidgets.connect('row-selected', () => this._mostrarAjustesWidget());
        const scroll = new Gtk.ScrolledWindow();
        scroll.add(this._listaWidgets);

        this._ajustesWidget = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 8,
            margin_top: 4,
        });

        const abajo = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        this._botonesWidget = [];
        const conSeleccion = (etiqueta, callback, aLaDerecha = false) => {
            const boton = this._boton(etiqueta, () => {
                const fila = this._listaWidgets.get_selected_row();
                if (fila) {
                    callback(fila.box, boton);
                }
            });
            this._botonesWidget.push(boton);
            if (aLaDerecha) {
                abajo.pack_end(boton, false, false, 0);
            } else {
                abajo.pack_start(boton, false, false, 0);
            }
            return boton;
        };
        conSeleccion('Más opciones…', (box, boton) =>
            this._capaDe(box).showWidgetMenu(box, null, boton));
        const borrar = conSeleccion('Eliminar', box => this._eliminar(box, 'el widget'), true);
        borrar.get_style_context().add_class('destructive-action');

        caja.pack_start(arriba, false, false, 0);
        caja.pack_start(scroll, true, true, 0);
        caja.pack_start(this._ajustesWidget, false, false, 0);
        caja.pack_start(abajo, false, false, 0);
        return caja;
    }

    _nuevoWidget(tipo, cols, rows) {
        const box = this._dm.crearWidgetDesdeApp(tipo, cols, rows);
        if (!box) {
            return;
        }
        this._refrescar();
        if (tipo === 'clima') {
            const capa = this._capaDe(box);
            if (capa) {
                capa._askCiudad(box);
            }
        }
    }

    _listarWidgets() {
        if (!this._listaWidgets) {
            return;
        }
        const seleccionada = this._listaWidgets.get_selected_row();
        const idPrevio = seleccionada ? seleccionada.box.id : null;
        for (let hijo of this._listaWidgets.get_children()) {
            this._listaWidgets.remove(hijo);
        }
        const widgets = this._store.boxes.filter(b => BoxStore.esWidget(b));
        if (!widgets.length) {
            this._listaWidgets.add(this._filaVacia(
                'Todavía no hay ningún widget.',
                'Un reloj grande sobre el fondo, o el tiempo que hace: pruébalos.'));
        }
        for (let box of widgets) {
            const [emoji, nombreTipo] = TIPOS_WIDGET[box.tipo] || ['', box.tipo];
            const partes = [nombreTipo, `${this._pantallaDe(box)}${box.cols}×${box.rows} celdas`];
            if (box.tipo === 'clima') {
                partes.push(box.conf.lugar || 'sin ciudad');
            } else if (box.tipo === 'reloj') {
                partes.push(box.conf.formato24 ? '24 h' : '12 h');
            } else if (box.tipo === 'pizarra') {
                partes.push(`${(box.conf.notas || []).length} notas`);
            }
            if (box.bloqueada) {
                partes.push('fijado');
            }
            const fila = this._fila(emoji, box.nombre, partes.join(' · '),
                BoxLayer.COLORES[box.color] || null);
            fila.box = box;
            this._listaWidgets.add(fila);
        }
        this._listaWidgets.show_all();
        if (idPrevio) {
            for (let fila of this._listaWidgets.get_children()) {
                if (fila.box && fila.box.id === idPrevio) {
                    this._listaWidgets.select_row(fila);
                }
            }
        }
        this._mostrarAjustesWidget();
    }

    /* Los ajustes del widget elegido, debajo de la lista. */
    _mostrarAjustesWidget() {
        if (!this._ajustesWidget) {
            return;
        }
        for (let hijo of this._ajustesWidget.get_children()) {
            this._ajustesWidget.remove(hijo);
        }
        const fila = this._listaWidgets.get_selected_row();
        const hay = !!(fila && fila.box);
        for (let boton of this._botonesWidget) {
            boton.set_sensitive(hay);
        }
        if (!hay) {
            this._ajustesWidget.show_all();
            return;
        }
        const box = fila.box;
        const guardar = props => {
            this._store.updateBox(box.id, {conf: props});
            const capa = this._capaDe(box);
            if (capa) {
                capa._armarTick();
            }
            this._dm.repintarMonitor(box.monitor);
            this._listarWidgets();
        };
        const linea = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 12});

        if (box.tipo === 'reloj') {
            const check = (etiqueta, activo, clave) => {
                const boton = new Gtk.CheckButton({label: etiqueta, active: !!activo});
                boton.connect('toggled', self => guardar({[clave]: self.get_active()}));
                linea.pack_start(boton, false, false, 0);
            };
            check('Reloj de 24 horas', box.conf.formato24, 'formato24');
            check('Mostrar los segundos', box.conf.segundos, 'segundos');
            check('Mostrar la fecha', box.conf.fecha, 'fecha');
        } else if (box.tipo === 'clima') {
            linea.pack_start(new Gtk.Label({
                label: box.conf.lugar ? `Ciudad: ${box.conf.lugar}` : 'Sin ciudad elegida',
            }), false, false, 0);
            linea.pack_start(this._boton('Cambiar ciudad…',
                () => this._capaDe(box)._askCiudad(box)), false, false, 0);
            const fahrenheit = new Gtk.CheckButton({
                label: 'Grados Fahrenheit',
                active: box.conf.unidad === 'f',
            });
            fahrenheit.connect('toggled', self => guardar({unidad: self.get_active() ? 'f' : 'c'}));
            linea.pack_start(fahrenheit, false, false, 0);
            const actualizar = this._boton('Actualizar ahora',
                () => this._dm.actualizarClima(box.id));
            actualizar.set_sensitive(!!(box.conf.lat && box.conf.lon));
            linea.pack_end(actualizar, false, false, 0);
        } else if (box.tipo === 'pizarra') {
            linea.pack_start(this._boton('Nueva nota…',
                () => this._capaDe(box)._askNote(box)), false, false, 0);
            const fondo = new Gtk.ComboBoxText();
            fondo.append('corcho', 'Corcho');
            fondo.append('oscura', 'Pizarra oscura');
            fondo.append('blanco', 'Tablero blanco');
            fondo.append('cristal', 'Cristal');
            fondo.set_active_id(box.conf.fondo || 'corcho');
            fondo.connect('changed', self => guardar({fondo: self.get_active_id()}));
            linea.pack_start(fondo, false, false, 0);
            linea.pack_end(new Gtk.Label({
                label: `${(box.conf.notas || []).length} notas`,
            }), false, false, 0);
        }
        this._ajustesWidget.pack_start(linea, false, false, 0);
        this._ajustesWidget.show_all();
    }

    /* ---------------------------- escritorio ---------------------------- */

    _paginaEscritorio() {
        const caja = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin: 14});
        const scroll = new Gtk.ScrolledWindow();

        // Los ajustes de iconos del escritorio son los heredados del fork: se
        // reaprovecha su cuadro entero en vez de rehacerlo.
        let ajustes;
        try {
            ajustes = PrefsWindow.preferencesFrame(Gtk, Prefs.desktopSettings,
                Prefs.nautilusSettings, Prefs.gtkSettings);
        } catch (e) {
            ajustes = new Gtk.Label({
                label: `No se pudieron cargar los ajustes de iconos: ${e.message}`,
                wrap: true,
            });
        }
        scroll.add(ajustes);

        const accesos = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        accesos.pack_start(this._boton('Aspecto del sistema…',
            () => this._dm._openAppearanceSettings()), false, false, 0);
        accesos.pack_start(this._boton('Ocultar o mostrar el escritorio',
            () => this._dm.toggleDesktopVisibility()), false, false, 0);
        accesos.pack_end(this._boton('Abrir la configuración…', () => {
            const dir = GLib.build_filenamev([GLib.get_user_config_dir(), 'cajas-escritorio']);
            GLib.mkdir_with_parents(dir, 0o755);
            Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(dir).get_uri(), null);
        }), false, false, 0);

        caja.pack_start(scroll, true, true, 0);
        caja.pack_start(new Gtk.Separator({orientation: Gtk.Orientation.HORIZONTAL}), false, false, 0);
        caja.pack_start(accesos, false, false, 0);
        return caja;
    }

    /* ------------------------------ acerca ------------------------------ */

    _paginaAcerca() {
        const caja = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 10,
            margin: 24,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.START,
        });
        caja.pack_start(this._logo(96), false, false, 0);
        const titulo = new Gtk.Label({label: '<b><big>Cajas de Escritorio</big></b>', use_markup: true});
        caja.pack_start(titulo, false, false, 0);

        let version = '';
        try {
            const [ok, datos] = Gio.File.new_for_path(
                GLib.build_filenamev([this._dm.codePath, '..', 'metadata.json'])).load_contents(null);
            if (ok) {
                version = `Versión ${JSON.parse(new TextDecoder().decode(datos)).version}`;
            }
        } catch (e) {
            version = '';
        }
        const subtitulo = new Gtk.Label({
            label: `${version}${version ? ' · ' : ''}Fork de Zorin Desktop Icons (Desktop Icons NG)`,
        });
        subtitulo.get_style_context().add_class('dim-label');
        caja.pack_start(subtitulo, false, false, 0);

        const texto = new Gtk.Label({
            label: 'Organiza el escritorio en cajas con título, plegables, que se llenan\n' +
                   'solas según reglas; añade widgets de reloj, clima y pizarra, y gestiona los\n' +
                   'fondos de pantalla.\n\n' +
                   'En el escritorio:\n' +
                   '  · clic derecho en el fondo → nueva caja, nuevo widget, fondos\n' +
                   '  · arrastra la cabecera para mover, la esquina para redimensionar\n' +
                   '  · rueda del ratón sobre la cabecera para plegar; Ctrl + rueda, brillo\n' +
                   '  · doble clic en el fondo oculta o muestra todo',
            xalign: 0,
            justify: Gtk.Justification.LEFT,
        });
        caja.pack_start(texto, false, false, 0);

        const rutas = new Gtk.Label({
            label: `Configuración: ${GLib.build_filenamev([GLib.get_user_config_dir(), 'cajas-escritorio'])}\n` +
                   'Licencia: GPL-3.0',
            xalign: 0,
        });
        rutas.get_style_context().add_class('dim-label');
        caja.pack_start(rutas, false, false, 0);
        return caja;
    }

    /* El icono sale del archivo del proyecto, no del tema: asi se ve tambien
     * antes de instalar (dev.sh) y no depende de la cache de iconos.
     */
    _logo(tamano) {
        const ruta = GLib.build_filenamev([this._dm.codePath, '..', 'recursos', 'cajas-escritorio.svg']);
        try {
            return Gtk.Image.new_from_pixbuf(
                GdkPixbuf.Pixbuf.new_from_file_at_size(ruta, tamano, tamano));
        } catch (e) {
            return new Gtk.Image({icon_name: 'cajas-escritorio', pixel_size: tamano});
        }
    }

    _alCerrar() {
        this._fondos.destroy();
        this._dm.alCerrarseLaApp();
    }
};
