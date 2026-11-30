#!/usr/bin/env gjs
/* Render de la capa de cajas a PNG, sin ventanas: valida geometria y dibujo. */
'use strict';
imports.gi.versions.Gtk = '3.0';
const Cairo = imports.cairo;
const GLib = imports.gi.GLib;

const codePath = GLib.getenv('CAJAS_APP_PATH') || './app';
imports.searchPath.unshift(codePath);

const BoxLayer = imports.boxLayer;

const WIDTH = 1920;
const HEIGHT = 1048;
const COLUMNS = 16;
const ROWS = 9;

const boxes = [
    {id: 'b1', nombre: 'Proyectos Vzion', monitor: 0, col: 0, row: 0, cols: 4, rows: 5, plegada: false, color: 'azul', reglas: []},
    {id: 'b2', nombre: 'Accesos rapidos', monitor: 0, col: 5, row: 0, cols: 3, rows: 3, plegada: false, color: 'verde', reglas: []},
    {id: 'b3', nombre: 'Descargas (plegada)', monitor: 0, col: 5, row: 4, cols: 5, rows: 3, plegada: true, color: 'ambar', reglas: []},
    {id: 'b4', nombre: 'Pizarra', tipo: 'pizarra', monitor: 0, col: 11, row: 1, cols: 4, rows: 4, plegada: false, color: 'ambar', reglas: [],
        conf: {fondo: 'corcho', notas: [
            {id: 'n1', texto: 'Revisar Proxmox', x: 0.06, y: 0.08, w: 0.34, h: 0.25, color: 'amarillo', rotacion: -2},
            {id: 'n2', texto: 'Preparar propuesta para Vzion', x: 0.53, y: 0.18, w: 0.38, h: 0.28, color: 'rosa', rotacion: 1.5},
            {id: 'n3', texto: 'Actualizar respaldos', x: 0.22, y: 0.66, w: 0.36, h: 0.22, color: 'verde', rotacion: 1, completada: true},
        ]}},
    {id: 'b5', nombre: 'Rojo', monitor: 0, col: 0, row: 6, cols: 2, rows: 3, plegada: false, color: 'rojo', reglas: []},
    {id: 'b6', nombre: 'Violeta', monitor: 0, col: 3, row: 6, cols: 2, rows: 3, plegada: false, color: 'violeta', reglas: []},
    {id: 'b7', nombre: 'Turquesa', monitor: 0, col: 6, row: 7, cols: 3, rows: 2, plegada: false, color: 'turquesa', reglas: []},
    /* widgets: cajas con tipo. No llevan cabecera ni admiten iconos. */
    {id: 'w1', nombre: 'Reloj', tipo: 'reloj', monitor: 0, col: 11, row: 6, cols: 4, rows: 2, plegada: false, color: null, reglas: [],
        conf: {formato24: true, segundos: false, fecha: true}},
    {id: 'w2', nombre: 'Reloj 12h', tipo: 'reloj', monitor: 0, col: 9, row: 0, cols: 2, rows: 1, plegada: false, color: 'violeta', reglas: [],
        conf: {formato24: false, segundos: false, fecha: true}},
    {id: 'w3', nombre: 'Clima', tipo: 'clima', monitor: 0, col: 15, row: 0, cols: 1, rows: 3, plegada: false, color: 'turquesa', reglas: [],
        conf: {lugar: 'Santiago', lat: -33.45, lon: -70.66, unidad: 'c',
            ultimo: {temp: 14.3, min: 7.1, max: 21.8, texto: 'Parcialmente nublado', icono: '\u26c5'}}},
    {id: 'w4', nombre: 'Clima sin ciudad', tipo: 'clima', monitor: 0, col: 2, row: 6, cols: 1, rows: 3, plegada: false, color: null, reglas: [],
        conf: {lugar: null, lat: null, lon: null, unidad: 'c', ultimo: null}},
    {id: 'w5', nombre: 'Clima 2x2', tipo: 'clima', monitor: 0, col: 9, row: 2, cols: 2, rows: 2, plegada: false, color: null, reglas: [],
        conf: {lugar: 'Santiago de Chile', lat: -33.45, lon: -70.66, unidad: 'c',
            ultimo: {temp: 23.4, min: 11.2, max: 24.8, texto: 'Casi despejado', icono: '\ud83c\udf24\ufe0f'}}},
];

const fakeStore = {
    boxesForMonitor: () => boxes,
    getBox: id => boxes.find(b => b.id === id) || null,
    updateBox: (id, props) => {
        const box = boxes.find(b => b.id === id);
        if (box) {
            Object.assign(box, props);
        }
        return box;
    },
    flush: () => {},
};
const fakeGrid = {
    monitorIndex: 0,
    queue_draw: () => {},
    metrics: {
        width: WIDTH,
        height: HEIGHT,
        maxColumns: COLUMNS,
        maxRows: ROWS,
        elementWidth: Math.floor(WIDTH / COLUMNS),
        elementHeight: Math.floor(HEIGHT / ROWS),
    },
};

const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, WIDTH, HEIGHT);
const cr = new Cairo.Context(surface);

// fondo tipo fondo de escritorio, para juzgar la transparencia
const gradient = new Cairo.LinearGradient(0, 0, WIDTH, HEIGHT);
gradient.addColorStopRGB(0, 0.18, 0.26, 0.36);
gradient.addColorStopRGB(1, 0.42, 0.33, 0.30);
cr.setSource(gradient);
cr.paint();

const layer = new BoxLayer.BoxLayer(fakeGrid, fakeStore, null);
// cabeceras informativas, caja fijada y destino de un arrastre
layer.setCount('b1', 14);
layer.setCount('b2', 6);
layer.setCount('b3', 23);
layer.setCount('b4', 9);
boxes[4].bloqueada = true;
layer.setCount('b5', 2);
// cajas con mas iconos de los que caben: barra de scroll
layer.setContent('b1', 40);
layer.setCount('b1', 40);
layer.setContent('b2', 20);
layer.setCount('b2', 20);
layer.setScroll(boxes[1], 2);
layer.setContent('b5', 9);
layer.setCount('b5', 9);
layer.setDropTarget('b2');
layer.draw(cr);

// huecos interiores de las cajas: donde van realmente los iconos
cr.setSourceRGBA(1, 1, 1, 0.30);
cr.setLineWidth(1);
for (let b of boxes) {
    for (let [col, row] of layer.cellsInside(b)) {
        const h = layer.slotFor(b, col, row);
        if (h) {
            cr.rectangle(h.x + 1.5, h.y + 1.5, h.width - 3, h.height - 3);
        }
    }
}
cr.stroke();

// marcas de celda para comprobar el encaje con el grid
cr.setSourceRGBA(1, 1, 0, 0.25);
cr.setLineWidth(1);
for (let c = 0; c <= COLUMNS; c++) {
    const x = Math.floor(WIDTH * c / COLUMNS) + 0.5;
    cr.moveTo(x, 0);
    cr.lineTo(x, HEIGHT);
}
for (let r = 0; r <= ROWS; r++) {
    const y = Math.floor(HEIGHT * r / ROWS) + 0.5;
    cr.moveTo(0, y);
    cr.lineTo(WIDTH, y);
}
cr.stroke();

const out = GLib.getenv('CAJAS_OUT') || '/tmp/cajas-render.png';
surface.writeToPNG(out);

// comprobaciones de geometria y de ocupacion de celdas
const r1 = layer.rectFor(boxes[0]);
const r3 = layer.rectFor(boxes[2]);
print(`caja 1: x=${r1.x} y=${r1.y} w=${r1.width} h=${r1.height}`);
print(`caja 3 plegada: h=${r3.height} (cabecera=${BoxLayer.HEADER_HEIGHT})`);
print(`celdas utiles caja 1: ${layer.cellsInside(boxes[0]).length} (4x5=20, la cabecera ya no gasta fila)`);
print(`celdas utiles caja 3 (plegada): ${layer.cellsInside(boxes[2]).length}`);
print(`boxAtCell(1,2) -> ${layer.boxAtCell(1, 2) ? layer.boxAtCell(1, 2).nombre : 'libre'}`);
print(`boxAtCell(9,8) -> ${layer.boxAtCell(9, 8) ? layer.boxAtCell(9, 8).nombre : 'libre'}`);
const libre = {boxId: null};
const deCaja1 = {boxId: 'b1'};
print(`libre en celda de caja1 (1,2): ${layer.cellAvailableFor(libre, 1, 2)} (debe ser false)`);
print(`libre en celda vacia (9,8): ${layer.cellAvailableFor(libre, 9, 8)} (debe ser true)`);
print(`item de caja1 en (1,2): ${layer.cellAvailableFor(deCaja1, 1, 2)} (debe ser true)`);
print(`item de caja1 en su primera fila (1,0): ${layer.cellAvailableFor(deCaja1, 1, 0)} (debe ser true)`);
print(`item de caja1 fuera de su caja (9,8): ${layer.cellAvailableFor(deCaja1, 9, 8)} (debe ser false)`);
const hit = layer.hitTest(r1.x + 60, r1.y + 10);
print(`hitTest cabecera -> ${hit ? hit.zone : 'nada'} (debe ser header)`);
const hitToggle = layer.hitTest(r1.x + 8, r1.y + 14);
print(`hitTest triangulo -> ${hitToggle ? hitToggle.zone : 'nada'} (debe ser toggle)`);
const hitGrip = layer.hitTest(r1.x + r1.width - 5, r1.y + r1.height - 5);
print(`hitTest esquina -> ${hitGrip ? hitGrip.zone : 'nada'} (debe ser resize)`);
const w1 = boxes.find(b => b.id === 'w1');
print(`widget reloj: celdas utiles=${layer.cellsInside(w1).length} (debe ser 0: no admite iconos)`);
const hitW = layer.hitTest(layer.rectFor(w1).x + 40, layer.rectFor(w1).y + 60);
print(`hitTest centro del widget -> ${hitW ? hitW.zone : 'nada'} (debe ser header: se arrastra desde cualquier punto)`);
const libreEnWidget = layer.cellAvailableFor({boxId: null}, w1.col + 1, w1.row);
print(`icono libre sobre el widget: ${libreEnWidget} (debe ser false: el widget reserva sus celdas)`);
print(`PNG: ${out}`);
