/* Cajas de Escritorio
 *
 * Retrato de la app tal cual se ve: dibuja la ventana del escritorio sobre el
 * fondo de pantalla real y lo guarda en un PNG. Existe porque GNOME en Wayland
 * no deja hacer capturas de pantalla desde fuera.
 */
/* exported capturar, capturarVentana */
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
 * Retrata una ventana cualquiera (la del escritorio o la de la aplicacion).
 *
 * @param ventana Gtk.Window ya mostrada
 * @param ruta destino del PNG
 * @param pintarFondo si se dibuja antes el fondo de pantalla del usuario
 */
function capturarVentana(ventana, ruta, pintarFondo) {
    const asignacion = ventana.get_allocation();
    const ancho = Math.max(1, asignacion.width);
    const alto = Math.max(1, asignacion.height);
    const superficie = new Cairo.ImageSurface(Cairo.Format.ARGB32, ancho, alto);
    const cr = new Cairo.Context(superficie);
    if (pintarFondo) {
        _pintarFondo(cr, ancho, alto);
    } else {
        cr.setSourceRGB(0.13, 0.13, 0.13);
        cr.paint();
    }
    ventana.draw(cr);
    superficie.flush();
    superficie.writeToPNG(ruta);
    print(`Captura guardada en ${ruta} (${ancho}x${alto})`);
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
    capturarVentana(grid.window, ruta, true);

    // CAJAS_CAPTURA_APP=cajas retrata ademas la ventana de la aplicacion, que
    // es la otra cosa que no se puede ver de fuera en Wayland.
    const seccion = GLib.getenv('CAJAS_CAPTURA_APP');
    if (seccion && desktopManager.ventanaApp) {
        const punto = ruta.lastIndexOf('.');
        const destino = punto > 0
            ? `${ruta.slice(0, punto)}-app${ruta.slice(punto)}`
            : `${ruta}-app.png`;
        capturarVentana(desktopManager.ventanaApp, destino, false);
    }
}
