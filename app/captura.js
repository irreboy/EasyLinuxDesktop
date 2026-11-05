/* Cajas de Escritorio
 *
 * Retrato de la app tal cual se ve: dibuja la ventana del escritorio sobre el
 * fondo de pantalla real y lo guarda en un PNG. Existe porque GNOME en Wayland
 * no deja hacer capturas de pantalla desde fuera.
 */
/* exported capturar */
'use strict';
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const GdkPixbuf = imports.gi.GdkPixbuf;
const Gdk = imports.gi.Gdk;
const Cairo = imports.cairo;

/**
 * Pinta el fondo de escritorio del usuario, recortado para cubrir el lienzo.
 *
 * @param cr contexto cairo
 * @param ancho del lienzo
 * @param alto del lienzo
 */
function _pintarFondo(cr, ancho, alto) {
    let uri = null;
    try {
        const ajustes = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        const oscuro = ajustes.get_string('picture-uri-dark');
        uri = oscuro && oscuro !== '' ? oscuro : ajustes.get_string('picture-uri');
    } catch (e) {
        uri = null;
    }
    if (uri) {
        try {
            const ruta = Gio.File.new_for_uri(uri).get_path();
            const imagen = GdkPixbuf.Pixbuf.new_from_file(ruta);
            const escala = Math.max(ancho / imagen.get_width(), alto / imagen.get_height());
            const escalada = imagen.scale_simple(
                Math.ceil(imagen.get_width() * escala),
                Math.ceil(imagen.get_height() * escala),
                GdkPixbuf.InterpType.BILINEAR);
            cr.save();
            Gdk.cairo_set_source_pixbuf(cr, escalada,
                (ancho - escalada.get_width()) / 2,
                (alto - escalada.get_height()) / 2);
            cr.paint();
            cr.restore();
            return;
        } catch (e) {
            print(`Captura: no se pudo usar el fondo (${e.message}), uso un color plano`);
        }
    }
    cr.setSourceRGB(0.18, 0.22, 0.28);
    cr.paint();
}

/**
 * @param desktopManager gestor con los grids ya montados
 * @param ruta destino del PNG
 */
function capturar(desktopManager, ruta) {
    const grid = desktopManager._desktops[0];
    if (!grid) {
        print('Captura: no hay ningun escritorio que retratar');
        return;
    }
    const ventana = grid.window;
    const asignacion = ventana.get_allocation();
    const ancho = Math.max(1, asignacion.width);
    const alto = Math.max(1, asignacion.height);

    const superficie = new Cairo.ImageSurface(Cairo.Format.ARGB32, ancho, alto);
    const cr = new Cairo.Context(superficie);
    _pintarFondo(cr, ancho, alto);
    ventana.draw(cr);
    superficie.flush();
    superficie.writeToPNG(ruta);
    print(`Captura guardada en ${ruta} (${ancho}x${alto})`);
}
