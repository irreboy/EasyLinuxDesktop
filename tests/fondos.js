#!/usr/bin/env gjs
/* Prueba los fondos de pantalla: carpeta, puesta, rotacion y wallhaven.
 *
 * Poner un fondo escribe en dconf, y dconf NO respeta XDG_CONFIG_HOME: las
 * escrituras van al demonio del bus de sesion, que usa el entorno real. Si se
 * lanza esta prueba a pelo te cambia el fondo de verdad. Por eso solo corre
 * dentro de `dbus-run-session`, que le da un bus (y un dconf) propios, y se
 * planta si no lo detecta. Lo lanza tests/ejecutar.sh.
 *
 * La parte de red (wallhaven.cc) solo se prueba con CAJAS_RED=1.
 */
'use strict';
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;

const codePath = GLib.getenv('CAJAS_APP_PATH') || './app';
imports.searchPath.unshift(codePath);
const Fondos = imports.fondos;

/* El seguro: sin bus propio no se toca nada. */
if (GLib.getenv('CAJAS_BUS_AISLADO') !== '1') {
    print('FALLA esta prueba escribe en dconf: lanzala con tests/ejecutar.sh');
    imports.system.exit(1);
}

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

const temporal = GLib.dir_make_tmp('cajas-fondos-XXXXXX');
const imagen = nombre => {
    // Un PNG de 1x1 vale: aqui se prueba la logica, no el dibujo.
    const ruta = GLib.build_filenamev([temporal, nombre]);
    const datos = GLib.base64_decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    Gio.File.new_for_path(ruta).replace_contents(datos, null, false,
        Gio.FileCreateFlags.REPLACE_DESTINATION, null);
    return ruta;
};
const uno = imagen('uno.png');
const dos = imagen('dos.jpg');
GLib.file_set_contents(GLib.build_filenamev([temporal, 'apunte.txt']), 'no soy una imagen');

const fondos = new Fondos.Fondos();
fondos.carpeta = temporal;

check('esImagen acepta mayusculas y webp',
    Fondos.Fondos.esImagen('FOTO.JPG') && Fondos.Fondos.esImagen('a.webp'));
check('esImagen rechaza lo que no es imagen',
    !Fondos.Fondos.esImagen('apunte.txt') && !Fondos.Fondos.esImagen('sinextension'));
check('listar deja fuera lo que no es imagen', fondos.listar().length === 2);

check('ponerFondo acepta una imagen real', fondos.ponerFondo(uno));
check('y el fondo actual pasa a ser esa', fondos.actual() === uno);
check('ponerFondo rechaza una ruta que no existe', !fondos.ponerFondo('/no/existe.png'));
check('el fondo sigue siendo el bueno tras el intento fallido', fondos.actual() === uno);
check('escribe tambien la variante oscura (tema automatico de Zorin)',
    new Gio.Settings({schema_id: 'org.gnome.desktop.background'})
        .get_string('picture-uri-dark') === Gio.File.new_for_path(uno).get_uri());
check('no cree que haya otro gestor con un fondo propio', !fondos.gestionadoPorOtro());

fondos.rotacion = 0;
check('sin rotacion no toca rotar nunca', !fondos.tocaRotar());
fondos.rotacion = 15;
check('recien cambiado todavia no toca', !fondos.tocaRotar());
fondos._conf.ultimoCambio -= 16 * 60;
check('pasados los minutos, toca', fondos.tocaRotar());
const rotado = fondos.rotar();
check('rotar elige otra distinta de la puesta',
    rotado === dos && fondos.actual() === dos);
check('y reinicia la cuenta', !fondos.tocaRotar());

const traida = fondos.importar(GLib.build_filenamev([temporal, 'apunte.txt']));
check('importar copia el archivo a la carpeta',
    traida && GLib.file_test(traida, GLib.FileTest.EXISTS));
const repetida = fondos.importar(uno);
check('importar no sobrescribe: numera el repetido',
    repetida && GLib.path_get_basename(repetida) === 'uno-2.png');

/**
 * Borra el temporal y cuenta el resultado.
 */
function terminar() {
    GLib.spawn_command_line_sync(`rm -rf ${GLib.shell_quote(temporal)}`);
    print(fallos === 0 ? '\nTodo correcto' : `\n${fallos} comprobaciones fallidas`);
    imports.system.exit(fallos === 0 ? 0 : 1);
}

if (GLib.getenv('CAJAS_RED') !== '1') {
    print('(wallhaven.cc no se prueba: lanzalo con CAJAS_RED=1 para incluirlo)');
    terminar();
}

const bucle = GLib.MainLoop.new(null, false);
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 40, () => {
    check('wallhaven responde antes de 40 segundos', false);
    bucle.quit();
    return GLib.SOURCE_REMOVE;
});
fondos.buscarWallhaven('mountains', 1, (error, encontrados) => {
    check(`wallhaven responde (${error || `${encontrados.length} fondos`})`,
        !error && encontrados.length > 0);
    if (error || !encontrados.length) {
        bucle.quit();
        return;
    }
    const primero = encontrados[0];
    check('cada resultado trae imagen, miniatura y resolucion',
        !!primero.imagen && !!primero.miniatura && !!primero.resolucion);
    fondos.descargar(primero.miniatura, GLib.build_filenamev([temporal, 'mini.jpg']),
        (fallo, ruta) => {
            check('descargar guarda el archivo',
                !fallo && GLib.file_test(ruta, GLib.FileTest.EXISTS));
            bucle.quit();
        });
});
bucle.run();
terminar();
