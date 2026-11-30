#!/usr/bin/env gjs
/* Monta la ventana de la aplicacion con un gestor de mentira y comprueba que
 * todas sus secciones se construyen y se llenan.
 *
 * Necesita un servidor grafico: sin DISPLAY ni WAYLAND_DISPLAY se salta, para
 * que las pruebas sigan corriendo por SSH o en un contenedor.
 */
'use strict';
imports.gi.versions.Gtk = '3.0';
const Gtk = imports.gi.Gtk;
const GLib = imports.gi.GLib;

const codePath = GLib.getenv('CAJAS_APP_PATH') || './app';
imports.searchPath.unshift(codePath);

if (!GLib.getenv('DISPLAY') && !GLib.getenv('WAYLAND_DISPLAY')) {
    print('(omitida: no hay servidor grafico)');
    imports.system.exit(0);
}

const AppWindow = imports.appWindow;
const BoxStore = imports.boxStore;
const BoxLayer = imports.boxLayer;
const Fondos = imports.fondos;
const Clima = imports.clima;
const Prefs = imports.preferences;

let fallos = 0;
/**
 * @param descripcion que se comprueba
 * @param ok resultado
 */
function check(descripcion, ok) {
    if (!ok) {
        fallos++;
    }
    print(`${ok ? 'OK  ' : 'FALLA'} ${descripcion}`);
}

Gtk.init(null);
Prefs.init(codePath);

const metrics = {
    width: 1920, height: 1048, maxColumns: 16, maxRows: 9,
    elementWidth: 120, elementHeight: 116,
};
const tienda = new BoxStore.BoxStore();
// sin tocar el JSON del usuario
tienda._boxes = [];
tienda.save = () => {};
tienda._saveNow = () => {};
tienda.addBox({nombre: 'Proyectos', emoji: '📁', color: 'rojo', col: 0, row: 0, cols: 3, rows: 3, reglas: ['carpetas']});
const reloj = tienda.addBox({nombre: 'Reloj', tipo: 'reloj', col: 5, row: 0, cols: 4, rows: 2});
const clima = tienda.addBox({nombre: 'Clima', tipo: 'clima', col: 10, row: 0, cols: 2, rows: 2,
    conf: {lugar: 'Santiago', lat: -33.45, lon: -70.66}});
const pizarra = tienda.addBox({nombre: 'Pizarra', tipo: 'pizarra', col: 0, row: 4, cols: 5, rows: 4,
    conf: {fondo: 'corcho', notas: [{id: 'n1', texto: 'Probar notas', x: 0.1, y: 0.1,
        w: 0.3, h: 0.25, color: 'amarillo'}]}});

const ventanaFalsa = new Gtk.Window();
ventanaFalsa.realize();
const fondos = new Fondos.Fondos();
fondos.carpeta = GLib.dir_make_tmp('cajas-ventana-XXXXXX');
let creadas = 0;
const manager = {
    boxStore: tienda,
    fondos,
    clima: new Clima.Clima(),
    codePath,
    monitorIndexes: [0],
    relayoutForBoxes: () => {},
    iconosEnCaja: () => 1,
    repintarMonitor: () => {},
    actualizarClima: () => {},
    alCerrarseLaApp: () => {},
    toggleDesktopVisibility: () => {},
    _openAppearanceSettings: () => {},
    crearCajaDesdeApp: props => {
        creadas++;
        return tienda.addBox(Object.assign({col: 13, row: 4, cols: 2, rows: 2}, props));
    },
    crearWidgetDesdeApp: tipo => {
        creadas++;
        return tienda.addBox({nombre: tipo, tipo, col: 13, row: 7, cols: 2, rows: 2});
    },
    gridDeMonitor: () => grid,
};
const grid = {monitorIndex: 0, queue_draw: () => {}, metrics, window: ventanaFalsa};
grid.boxLayer = new BoxLayer.BoxLayer(grid, tienda, manager);

let app = null;
try {
    app = new AppWindow.AppWindow(manager);
    check('la ventana se construye entera', true);
} catch (e) {
    check(`la ventana se construye entera (${e.message})`, false);
    print(`\n${fallos} comprobaciones fallidas`);
    imports.system.exit(1);
}

for (let seccion of AppWindow.SECCIONES) {
    app.present(seccion);
    check(`la seccion "${seccion}" existe y se muestra`,
        app._stack.get_visible_child_name() === seccion);
}

const filasCajas = app._listaCajas.get_children().filter(f => f.box);
const filasWidgets = app._listaWidgets.get_children().filter(f => f.box);
check('las cajas se listan aparte de los widgets', filasCajas.length === 1);
check('y los widgets aparte de las cajas', filasWidgets.length === 3);
check('la fila de una caja apunta a su caja', filasCajas[0].box.nombre === 'Proyectos');

// Los botones de accion solo valen con algo elegido.
check('sin seleccion los botones estan apagados',
    app._botonesCaja.every(b => !b.get_sensitive()));
app._listaCajas.select_row(filasCajas[0]);
check('al elegir una caja se encienden',
    app._botonesCaja.every(b => b.get_sensitive()));

// El panel de ajustes cambia segun el tipo de widget.
const filaReloj = filasWidgets.find(f => f.box.id === reloj.id);
const filaClima = filasWidgets.find(f => f.box.id === clima.id);
const filaPizarra = filasWidgets.find(f => f.box.id === pizarra.id);
app._listaWidgets.select_row(filaReloj);
const ajustesReloj = app._ajustesWidget.get_children();
check('el reloj ofrece sus tres interruptores',
    ajustesReloj.length === 1 && ajustesReloj[0].get_children().length === 3);
app._listaWidgets.select_row(filaClima);
const ajustesClima = app._ajustesWidget.get_children()[0].get_children();
check('el clima ofrece ciudad, unidad y actualizar', ajustesClima.length === 4);
app._listaWidgets.select_row(filaPizarra);
const ajustesPizarra = app._ajustesWidget.get_children()[0].get_children();
check('la pizarra ofrece nueva nota, fondo y contador', ajustesPizarra.length === 3);

// Crear desde la ventana pasa por el gestor, no por el almacen a pelo.
const antes = tienda.boxes.length;
app._nuevoWidget('reloj', 4, 2);
check('crear un widget desde la ventana lo pide al gestor', creadas === 1);
check('y aparece en la lista',
    tienda.boxes.length === antes + 1 &&
    app._listaWidgets.get_children().filter(f => f.box).length === 4);

app.window.destroy();
GLib.spawn_command_line_sync(`rm -rf ${GLib.shell_quote(fondos.carpeta)}`);
print(fallos === 0 ? '\nTodo correcto' : `\n${fallos} comprobaciones fallidas`);
imports.system.exit(fallos === 0 ? 0 : 1);
