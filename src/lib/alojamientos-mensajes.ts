// ============================================================
// Motor de mensajes — Alojamientos (página de reserva directa)
// ============================================================
// Desde el 2026-12-06. Cabañas, posadas y hostels del NOA (Tucumán, Salta,
// Jujuy, Catamarca y Termas) que no tienen web propia. El dolor:
//   · el que está en Booking le paga comisión por huéspedes que ya lo conocían,
//     porque cuando alguien toca "Sitio web" en Google no hay nada y para
//     reservar Google lo manda a Booking;
//   · el que no está en Booking obliga a escribirle para saber precio y lugar.
// Lo que se vende: su página de reservas con fotos, precios y la seña, pago
// único. No se arma una página por prospecto: se manda una de ejemplo el día 3.
//
// Los textos salen de los borradores de Gastón, pasados por el humanizador.
// Tres mensajes (el primero, el día 3 y el día 8) y se cierra.
// ============================================================

import type { Prospecto } from "./types";
import { prospectoVacio } from "./prospeccion";
import { conTexto, configVentas, editable, type MensajeEditable, type Variables } from "./config-mensajes";
import { COMUNES_EDITABLES, OPCIONES_COMUNES, mensajeComun, type OpcionRespuesta, type TextosSistema } from "./respuestas";

export const ALOJ_REMITENTE = "Gastón";
export const ALOJ_CIUDAD = "Tucumán";

/**
 * La página de ejemplo que va en el día 3. Vacía hasta que exista: mientras
 * tanto el mensaje ofrece mandarla en vez de pegar un link roto.
 */
export const DEMO_ALOJAMIENTO = "https://galuweb.com/niebla-alta";

/** El precio si no se cargó otro en Configuración. */
export const PRECIO_PAGINA = "$290.000";

export const precioAloj = () => configVentas().precios.alojamientos || PRECIO_PAGINA;

export type PasoMensajeAloj = "primer_contacto" | "fu1" | "fu2" | "recepcion" | "pedir_datos" | "precio" | "no_interesa";

export const PASO_ALOJ_LABELS: Record<PasoMensajeAloj, string> = {
    primer_contacto: "Primer mensaje",
    fu1: "Día 3",
    fu2: "Día 8 (cierre)",
    recepcion: "Contestó la recepción",
    pedir_datos: "Le interesa: demo y pedirle fotos",
    precio: "Preguntó el precio",
    no_interesa: "No le interesa",
};

/** Si está en Booking u otra plataforma. Lo deja en las notas la importación. */
export function enBooking(p: Prospecto): boolean {
    return /en booking|en plataformas/i.test(p.notas || "");
}

/**
 * Booking confirmado (el link de Booking está en su ficha) o solo "en
 * plataformas" (Google muestra su precio, que puede venir de Booking, Despegar
 * u otra). Cambia cómo se dice en el mensaje: no se le afirma Booking a quien
 * puede estar en otra.
 */
function bookingConfirmado(p: Prospecto): boolean {
    return /en booking/i.test(p.notas || "");
}

/**
 * El nombre para el mensaje. No usa nombreCorto de turnos.ts porque corta en
 * el guion: "Cabañas - Los Pinos" quedaba "Cabañas".
 */
export function nombreAloj(negocio: string): string {
    const corto = (negocio || "").split(/\s\|\s?|\s[·–—]\s/)[0].trim();
    return (corto || negocio).slice(0, 60).replace(/[\s.,;:]+$/, "");
}

/** Lo que no es el cliente: el municipal, el sindical, el del ACA. */
const NO_ES_CLIENTE = /municipal|sindicato|gremi|\bA\.?C\.?A\b|provincial|universidad|obra social/i;

/** La provincia, que la importación deja en las notas ("Prioridad A · Jujuy · …"). */
export function provinciaDe(p: Prospecto): string {
    const m = (p.notas || "").match(/(Tucumán|Salta|Jujuy|Catamarca|Santiago del Estero)/);
    return m ? m[1] : "";
}

export type TipoAloj = "chico" | "hostel" | "hotel";

/**
 * Quién contesta el WhatsApp, más o menos (decisión del 2026-12-06). En una
 * cabaña, una posada o una casa contesta el dueño o alguien de la familia; en
 * un hotel, la recepción, que no decide. El tipo sale primero del nombre:
 * Google le pone "Hotel" a casi todo (303 de 1.094), así que su categoría solo
 * cuenta cuando no hay duda (con estrellas o "complejo hotelero").
 */
export function tipoAloj(p: Prospecto): TipoAloj {
    const n = p.negocio || "";
    if (/caba[ñn]a|casa|chalet|bungal|dpto|departamento|loft|quinta|posada|hoster[ií]a|residencial|hospedaje|refugio|finca|estancia|b&b|bed/i.test(n)) return "chico";
    if (/hostel|hostal|albergue/i.test(n)) return "hostel";
    if (/hotel|apart|resort|suites?|spa/i.test(n)) return "hotel";
    const r = p.rubro || "";
    if (/estrellas|complejo hotelero|resort/i.test(r)) return "hotel";
    if (/hostal|albergue/i.test(r)) return "hostel";
    return "chico";
}

/**
 * El teléfono que dejó la importación en las notas: "tel celular", "tel
 * fijo" y, cuando no estaba segura, con signo de pregunta. A un fijo el
 * WhatsApp solo le llega si lo registraron en WhatsApp Business.
 */
export function telefonoFijo(p: Prospecto): "si" | "quizas" | "no" {
    const m = (p.notas || "").match(/tel (celular|fijo)(\?)?/i);
    if (!m || m[1].toLowerCase() === "celular") return "no";
    return m[2] ? "quizas" : "si";
}

/**
 * El orden de la cola (decisión del 2026-12-06):
 *   1. cabañas, posadas y casas con celular: contesta el dueño;
 *   2. hostels;
 *   3. hoteles y apart: contesta la recepción, hay que pedir por el dueño;
 *   4. los de teléfono fijo, al final.
 * Dentro de cada grupo, el celular confirmado por Google, prioridad A, Booking
 * y reseñas. Desde el 2026-12-07 los teléfonos y las webs los confirmó Google
 * (scripts/prospeccion/verificar-google.ts): el scrapeo había marcado "sin web"
 * a lugares con web y "celular?" a fijos.
 */
export function prioridadAloj(p: Prospecto): number {
    const notas = p.notas || "";
    let puntos = /prioridad a/i.test(notas) ? 100 : /prioridad b/i.test(notas) ? 50 : 0;
    if (enBooking(p)) puntos += 20;
    if (p.telefono_wa) puntos += 10;
    const r = p.reviews_count ?? 0;
    // Miles de reseñas es un lugar grande: tiene recepción y casi siempre web.
    puntos += r > 1500 ? -25 : r >= 300 ? 20 : r >= 100 ? 15 : r >= 50 ? 10 : r >= 10 ? 5 : 0;
    // El celular confirmado por Google (verificar-google.ts) va antes que el "celular?".
    if (/tel celular(?!\?)/i.test(notas)) puntos += 15;
    const tipo = tipoAloj(p);
    if (tipo === "hostel") puntos -= 15;
    if (tipo === "hotel") puntos -= 60;
    const fijo = telefonoFijo(p);
    if (fijo === "si") puntos -= 200;
    if (fijo === "quizas") puntos -= 150;
    if (NO_ES_CLIENTE.test(p.negocio)) puntos -= 400;
    return puntos;
}

const rating = (n: number | null) => (n ? n.toFixed(1).replace(".", ",") : "");

/** "Vi Cabañas X en Google, tienen 312 reseñas y un 4,8" — sin números si son pocas. */
function lineaGoogle(p: Prospecto): string {
    const nombre = nombreAloj(p.negocio);
    const r = p.reviews_count ?? 0;
    if (r < 10) return `Vi ${nombre} en Google`;
    // La calificación se nombra solo si es buena: "un 3,9" no le suma a nadie.
    return p.rating && p.rating >= 4.3
        ? `Vi ${nombre} en Google, tienen ${r.toLocaleString("es-AR")} reseñas y un ${rating(p.rating)}`
        : `Vi ${nombre} en Google, tienen ${r.toLocaleString("es-AR")} reseñas`;
}

function variablesAloj(p: Prospecto): Variables {
    return {
        google: lineaGoogle(p),
        negocio: nombreAloj(p.negocio),
        nombre: (p.contacto_nombre || "").trim().split(/\s+/)[0],
        demo: DEMO_ALOJAMIENTO,
        precio: precioAloj(),
    };
}

/** El primer mensaje cambia según cómo lo encuentran en Google: cada versión se edita aparte. */
function claveAloj(paso: PasoMensajeAloj, p: Prospecto): string {
    if (paso !== "primer_contacto") return `alojamientos.${paso}`;
    return `alojamientos.primer_contacto.${bookingConfirmado(p) ? "booking" : enBooking(p) ? "plataformas" : "directo"}`;
}

/** El texto editado en Configuración, o el que trae el código. */
export function generarMensajeAloj(paso: PasoMensajeAloj, p: Prospecto): string {
    return conTexto(claveAloj(paso, p), variablesAloj(p), () => mensajeBaseAloj(paso, p));
}

function mensajeBaseAloj(paso: PasoMensajeAloj, p: Prospecto): string {
    if (paso === "primer_contacto") {
        const problema = bookingConfirmado(p)
            ? `pero si alguien toca "Sitio web" no encuentra nada, y para reservar Google lo manda a Booking.`
            : enBooking(p)
            ? `pero si alguien toca "Sitio web" no encuentra nada, y para reservar Google lo manda a otras páginas que les cobran comisión.`
            : `pero si alguien toca "Sitio web" no encuentra nada, y para saber el precio o si hay lugar tiene que escribirles sí o sí.`;
        return [
            `Hola! Cómo están? Me llamo ${ALOJ_REMITENTE}, soy de ${ALOJ_CIUDAD}. Estoy armando páginas de reservas para alojamientos acá en el Norte, y ahora que se viene la temporada alta les puede servir para recibir las reservas directo y tenerlas ordenadas.`,
            "",
            `${lineaGoogle(p)}, ${problema}`,
            "",
            "Si les parece, les armo cómo se vería una página propia con sus fotos, sus precios y la seña si es que cobran. Avísenme y se la dejo andando ahora, así antes de enero ya tienen todo funcionando.",
        ].join("\n");
    }

    if (paso === "fu1") {
        return DEMO_ALOJAMIENTO
            ? `Hola de nuevo! No sé si llegaron a ver el mensaje. Les dejo una de ejemplo para que vean cómo queda:
${DEMO_ALOJAMIENTO}

Cualquier cosa me dicen.`
            : "Hola de nuevo! No sé si llegaron a ver el mensaje. Si quieren les mando una de ejemplo para que vean cómo queda, sin compromiso.";
    }

    if (paso === "fu2") {
        return "Última vez que les escribo por esto, no quiero molestar. Si en algún momento quieren tener su página, me escriben y la armamos. Buena temporada!";
    }

    // Cuando contesta alguien se pasa al vos y se usa su nombre, si Gastón lo cargó.
    const nombre = (p.contacto_nombre || "").trim().split(/\s+/)[0];
    const conNombre = nombre ? `, ${nombre}` : "";

    if (paso === "recepcion") {
        const para = bookingConfirmado(p)
            ? "para que lo que hoy les llega por Booking les entre directo, sin comisión"
            : "con sus precios y la seña, para que les escriban directo";
        // Con la demo: el recepcionista le pasa al dueño algo concreto, no "te escribió uno".
        // El link al final y solo: pegado a un punto, algunos celulares lo cortan mal.
        const demo = DEMO_ALOJAMIENTO ? `

Así queda una de ejemplo: ${DEMO_ALOJAMIENTO}` : "";
        return `Gracias${conNombre}! ¿Me podrás pasar el contacto del dueño o de quien se encarga de las reservas? Es para mostrarle una página de reservas propia, ${para}. Si preferís, pasale este mensaje y que me escriba cuando pueda.${demo}`;
    }

    if (paso === "pedir_datos") {
        // Primero que vea cómo queda, después se le piden las fotos.
        const demo = DEMO_ALOJAMIENTO ? ` Mirá cómo queda una de ejemplo: ${DEMO_ALOJAMIENTO}` : "";
        return `Buenísimo${conNombre}!${demo}

Para armar la tuya pasame unas fotos, las cabañas o habitaciones con lo que incluye cada una y los precios de temporada, y en un par de días te mando cómo quedaría.`;
    }

    if (paso === "precio") {
        // Muchos preguntan el precio de entrada, sin haber visto nada: va con la demo.
        const demo = DEMO_ALOJAMIENTO ? `

Mirá cómo queda una de ejemplo: ${DEMO_ALOJAMIENTO}` : "";
        return `Es un solo pago de ${precioAloj()}, la mitad para arrancar y la otra mitad cuando ya está andando. No hay comisión por reserva: lo que te paguen es todo tuyo.${demo}`;
    }

    // Sin presión, pero con la demo: si un día le interesa, ya sabe cómo queda.
    return DEMO_ALOJAMIENTO
        ? `Dale${conNombre}, gracias por responder! Si en algún momento les interesa, les dejo una de ejemplo de cómo quedan las páginas de reservas que armo: ${DEMO_ALOJAMIENTO}
Buena temporada!`
        : `Dale${conNombre}, gracias igual por responder. Buena temporada!`;
}

// ─── Cuando contestan (respuestas.ts) ────────────────────────

export const OPCIONES_ALOJ: OpcionRespuesta[] = [
    { id: "interesa", label: "Le interesa: demo y pedirle fotos", dias: 2 },
    { id: "precio", label: "Preguntó el precio: precio y demo", dias: 2 },
    { id: "recepcion", label: "Contestó la recepción", dias: 3 },
    ...OPCIONES_COMUNES,
];

export const TEXTOS_ALOJ: TextosSistema = {
    sistema: "alojamientos",
    que: "la página de reservas",
    demo: DEMO_ALOJAMIENTO,
    oferta: "Si querés te armo una con sus fotos, así la ven funcionando antes de decidir.",
    fuInteresa: "Me faltan las fotos y los precios para armarles la página. Si te resulta más fácil, saco las fotos de su Instagram o de Google y después me corregís lo que haga falta.",
};

const PASO_DE_OPCION: Partial<Record<OpcionRespuesta["id"], PasoMensajeAloj>> = {
    interesa: "pedir_datos", precio: "precio", recepcion: "recepcion", no_interesa: "no_interesa",
};

export function responderAloj(id: OpcionRespuesta["id"], p: Prospecto, fecha?: string): string {
    const paso = PASO_DE_OPCION[id];
    return paso ? generarMensajeAloj(paso, p) : mensajeComun(id, p, TEXTOS_ALOJ, fecha);
}

/** Todos los mensajes, para editarlos en Configuración. */
export function editablesAloj(): MensajeEditable[] {
    const p = { ...prospectoVacio("alojamientos"), negocio: "Cabañas Los Pinos", contacto_nombre: "Marta", reviews_count: 312, rating: 4.8 } as Prospecto;
    const vars = variablesAloj(p);
    const uno = (paso: PasoMensajeAloj, label = PASO_ALOJ_LABELS[paso], notas = "") => {
        const x = { ...p, notas };
        return editable(claveAloj(paso, x), label, mensajeBaseAloj(paso, x), vars);
    };
    return [
        uno("primer_contacto", "Primer mensaje: está en Booking", "En Booking"),
        uno("primer_contacto", "Primer mensaje: está en otras plataformas", "En plataformas"),
        uno("primer_contacto", "Primer mensaje: no está en ninguna"),
        uno("fu1"), uno("fu2"), uno("pedir_datos"), uno("precio"), uno("recepcion"), uno("no_interesa"),
        ...COMUNES_EDITABLES(p, TEXTOS_ALOJ),
    ];
}
