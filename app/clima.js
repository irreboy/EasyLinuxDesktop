/* Cajas de Escritorio
 *
 * Datos del widget de clima: Open-Meteo (gratis y sin clave ni cuenta).
 *
 * Se consultan dos endpoints y nada mas:
 *   - geocoding-api.open-meteo.com  solo cuando buscas una ciudad a mano
 *   - api.open-meteo.com            la prevision, con la coordenada guardada
 *
 * No se envia nada del usuario: solo la latitud y longitud que el mismo
 * eligio. Si no hay red, el widget sigue mostrando la ultima lectura buena
 * marcada como caducada (ver `caducado` en boxLayer).
 */
/* exported Clima, descripcion, CADUCA */
'use strict';
imports.gi.versions.Soup = '3.0';
const Soup = imports.gi.Soup;
const GLib = imports.gi.GLib;

const TIEMPO_ESPERA = 15;

/* Una lectura mas vieja que esto ya no es el tiempo que hace. */
var CADUCA = 2 * 3600;

/* Codigos WMO que devuelve Open-Meteo. El simbolo de noche solo cambia donde
 * tiene sentido: con el cielo despejado o casi.
 */
const CODIGOS = {
    0: ['Despejado', '☀️', '🌑'],
    1: ['Casi despejado', '🌤️', '🌒'],
    2: ['Parcialmente nublado', '⛅', '☁️'],
    3: ['Nublado', '☁️'],
    45: ['Niebla', '🌫️'],
    48: ['Niebla helada', '🌫️'],
    51: ['Llovizna débil', '🌦️'],
    53: ['Llovizna', '🌦️'],
    55: ['Llovizna fuerte', '🌦️'],
    56: ['Llovizna helada', '🌧️'],
    57: ['Llovizna helada fuerte', '🌧️'],
    61: ['Lluvia débil', '🌦️'],
    63: ['Lluvia', '🌧️'],
    65: ['Lluvia fuerte', '🌧️'],
    66: ['Lluvia helada', '🌧️'],
    67: ['Lluvia helada fuerte', '🌧️'],
    71: ['Nieve débil', '🌨️'],
    73: ['Nieve', '❄️'],
    75: ['Nieve fuerte', '❄️'],
    77: ['Granizo de nieve', '🌨️'],
    80: ['Chubascos', '🌦️'],
    81: ['Chubascos fuertes', '🌧️'],
    82: ['Chubascos torrenciales', '🌧️'],
    85: ['Chubascos de nieve', '🌨️'],
    86: ['Chubascos de nieve fuertes', '❄️'],
    95: ['Tormenta', '⛈️'],
    96: ['Tormenta con granizo', '⛈️'],
    99: ['Tormenta con granizo fuerte', '⛈️'],
};

function descripcion(codigo, esDeDia = true) {
    const entrada = CODIGOS[codigo];
    if (!entrada) {
        return {texto: 'Sin datos', icono: '☁️'};
    }
    const icono = (!esDeDia && entrada[2]) ? entrada[2] : entrada[1];
    return {texto: entrada[0], icono};
}

var Clima = class {
    constructor() {
        this._session = null;
        this._pendientes = [];
    }

    _sesion() {
        if (!this._session) {
            this._session = new Soup.Session({
                timeout: TIEMPO_ESPERA,
                user_agent: 'CajasEscritorio (GNOME Shell extension)',
            });
        }
        return this._session;
    }

    /* GET + JSON. callback(error, datos). Nunca lanza: el widget no puede
     * tumbar el proceso del escritorio por quedarse sin red.
     */
    _pedirJson(url, callback) {
        let mensaje;
        try {
            mensaje = Soup.Message.new('GET', url);
            if (!mensaje) {
                throw new Error(`URL inválida: ${url}`);
            }
        } catch (e) {
            callback(e.message, null);
            return;
        }
        const cancelable = new imports.gi.Gio.Cancellable();
        this._pendientes.push(cancelable);
        const quitar = () => {
            const i = this._pendientes.indexOf(cancelable);
            if (i >= 0) {
                this._pendientes.splice(i, 1);
            }
        };
        this._sesion().send_and_read_async(mensaje, GLib.PRIORITY_DEFAULT, cancelable,
            (sesion, resultado) => {
                quitar();
                try {
                    const bytes = sesion.send_and_read_finish(resultado);
                    const estado = mensaje.get_status();
                    if (estado !== Soup.Status.OK) {
                        callback(`respuesta ${estado}`, null);
                        return;
                    }
                    const texto = new TextDecoder().decode(bytes.get_data());
                    callback(null, JSON.parse(texto));
                } catch (e) {
                    callback(e.message, null);
                }
            });
    }

    /* Busca una ciudad por nombre. callback(error, [{nombre, detalle, lat, lon}]) */
    buscarCiudad(texto, callback) {
        const nombre = (texto || '').trim();
        if (nombre.length < 2) {
            callback('Escribe al menos dos letras', null);
            return;
        }
        const url = 'https://geocoding-api.open-meteo.com/v1/search' +
            `?name=${encodeURIComponent(nombre)}&count=8&language=es&format=json`;
        this._pedirJson(url, (error, datos) => {
            if (error) {
                callback(error, null);
                return;
            }
            const resultados = (datos && datos.results) || [];
            callback(null, resultados.map(r => ({
                nombre: r.name,
                detalle: [r.admin1, r.country].filter(x => x).join(', '),
                lat: r.latitude,
                lon: r.longitude,
            })));
        });
    }

    /* Prevision de hoy para una coordenada.
     * callback(error, {temp, min, max, texto, icono, codigo, ts})
     */
    consultar(lat, lon, callback) {
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            callback('Sin coordenadas', null);
            return;
        }
        const url = 'https://api.open-meteo.com/v1/forecast' +
            `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
            '&current=temperature_2m,weather_code,is_day' +
            '&daily=temperature_2m_max,temperature_2m_min' +
            '&timezone=auto&forecast_days=1';
        this._pedirJson(url, (error, datos) => {
            if (error) {
                callback(error, null);
                return;
            }
            const actual = datos && datos.current;
            if (!actual || actual.temperature_2m === undefined) {
                callback('respuesta sin datos', null);
                return;
            }
            const diario = (datos && datos.daily) || {};
            const primero = lista => Array.isArray(lista) && lista.length ? lista[0] : null;
            const {texto, icono} = descripcion(actual.weather_code, actual.is_day !== 0);
            callback(null, {
                temp: actual.temperature_2m,
                min: primero(diario.temperature_2m_min),
                max: primero(diario.temperature_2m_max),
                codigo: actual.weather_code,
                texto,
                icono,
                ts: Math.floor(Date.now() / 1000),
            });
        });
    }

    destroy() {
        for (let cancelable of this._pendientes.slice()) {
            cancelable.cancel();
        }
        this._pendientes = [];
        if (this._session) {
            this._session.abort();
            this._session = null;
        }
    }
};
