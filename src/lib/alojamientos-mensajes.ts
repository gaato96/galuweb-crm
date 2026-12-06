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

export const ALOJ_REMITENTE = "Gastón";
export const ALOJ_CIUDAD = "Tucumán";

/**
 * La página de ejemplo que va en el día 3. Vacía hasta que exista: mientras
 * tanto el mensaje ofrece mandarla en vez de pegar un link roto.
 */
export const DEMO_ALOJAMIENTO = "";

/** Lo que se dice si preguntan el precio. A confirmar por Gastón. */
export const PRECIO_PAGINA = "$290.000";

export type PasoMensajeAloj = "primer_contacto" | "fu1" | "fu2" | "pedir_datos" | "precio" | "no_interesa";

export const PASO_ALOJ_LABELS: Record<PasoMensajeAloj, string> = {
    primer_contacto: "Primer mensaje",
    fu1: "Día 3",
    fu2: "Día 8 (cierre)",
    pedir_datos: "Pedirle fotos y precios",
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

/** Primero los de prioridad A, después los que tienen más reseñas. */
export function prioridadAloj(p: Prospecto): number {
    const notas = p.notas || "";
    let puntos = /prioridad a\b/i.test(notas) ? 100 : /prioridad b\b/i.test(notas) ? 50 : 0;
    if (enBooking(p)) puntos += 20;
    if (p.telefono_wa) puntos += 10;
    const r = p.reviews_count ?? 0;
    puntos += r >= 300 ? 20 : r >= 100 ? 15 : r >= 50 ? 10 : r >= 10 ? 5 : 0;
    if (NO_ES_CLIENTE.test(p.negocio)) puntos -= 200;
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

export function generarMensajeAloj(paso: PasoMensajeAloj, p: Prospecto): string {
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
            ? `Hola de nuevo! No sé si llegaron a ver el mensaje. Les dejo una de ejemplo para que vean cómo queda: ${DEMO_ALOJAMIENTO}. Cualquier cosa me dicen.`
            : "Hola de nuevo! No sé si llegaron a ver el mensaje. Si quieren les mando una de ejemplo para que vean cómo queda, sin compromiso.";
    }

    if (paso === "fu2") {
        return "Última vez que les escribo por esto, no quiero molestar. Si en algún momento quieren tener su página, me escriben y la armamos. Buena temporada!";
    }

    // Cuando contesta alguien se pasa al vos y se usa su nombre, si Gastón lo cargó.
    const nombre = (p.contacto_nombre || "").trim().split(/\s+/)[0];
    const conNombre = nombre ? `, ${nombre}` : "";

    if (paso === "pedir_datos") {
        return `Buenísimo${conNombre}! Pasame unas fotos, las cabañas o habitaciones con lo que incluye cada una y los precios de temporada, y en un par de días te mando cómo quedaría la tuya.`;
    }

    if (paso === "precio") {
        return `Es un solo pago de ${PRECIO_PAGINA}, la mitad para arrancar y la otra mitad cuando ya está andando. No hay comisión por reserva: lo que te paguen es todo tuyo.`;
    }

    return `Dale${conNombre}, gracias igual por responder. Buena temporada!`;
}
