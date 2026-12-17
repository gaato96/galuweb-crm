// ============================================================
// Posventa — qué pedirle a un cliente después de entregarle
// ============================================================
// Tres toques desde la entrega: a los 7 días la reseña, a los 30 un referido y
// a los 90 el mantenimiento. Lo hecho queda en proyectos.posventa.

import type { Cliente, PasoPosventa, Proyecto } from "./types";
import { sumarDias } from "./proyecto-gestion";

export const PASOS_POSVENTA: { id: PasoPosventa; dias: number; label: string }[] = [
    { id: "resena", dias: 7, label: "Pedirle una reseña" },
    { id: "referido", dias: 30, label: "Pedirle un referido" },
    { id: "mantenimiento", dias: 90, label: "Ofrecerle mantenimiento" },
];

/** Pasado este tiempo, escribir ya queda fuera de lugar y deja de avisar. */
const DIAS_DE_GRACIA = 60;

export const fechaEntregado = (p: Proyecto) => p.fecha_cierre || p.fecha_entrega || null;

export interface ToquePosventa { paso: PasoPosventa; label: string; fecha: string; toca: boolean }

/** El próximo toque pendiente: el que toca hoy, o el que viene. null = terminó. */
export function proximoToque(p: Proyecto, hoy: string): ToquePosventa | null {
    const entregado = fechaEntregado(p);
    if (p.es_interno || p.estado !== "finalizado" || !entregado) return null;
    for (const x of PASOS_POSVENTA) {
        if (p.posventa?.[x.id]) continue;
        const fecha = sumarDias(entregado.slice(0, 10), x.dias);
        if (sumarDias(fecha, DIAS_DE_GRACIA) < hoy) continue;
        return { paso: x.id, label: x.label, fecha, toca: fecha <= hoy };
    }
    return null;
}

export function mensajePosventa(paso: PasoPosventa, p: Proyecto, c: Pick<Cliente, "nombre"> | null, linkResena = ""): string {
    const nombre = (c?.nombre || "").trim().split(/\s+/)[0];
    const hola = nombre ? `Hola ${nombre}! Cómo va?` : "Hola! Cómo va?";
    if (paso === "resena") {
        return `${hola} Ya hace unos días que ${p.nombre} está andando. Cómo te está yendo? Si quedaste conforme, me ayudás un montón con una reseña${linkResena ? `, es un minuto: ${linkResena}` : " en Google, es un minuto."}`;
    }
    if (paso === "referido") {
        return `${hola} Quería saber cómo venís con ${p.nombre}, si hay algo para ajustar me decís. Y te hago una consulta: conocés a alguien con un negocio que necesite algo así? Si me pasás el contacto le escribo yo y le digo que voy de tu parte.`;
    }
    return `${hola} Ya pasaron unos meses desde que publicamos ${p.nombre}. Si querés me ocupo yo de tenerla al día: actualizaciones, copias de seguridad y los cambios que necesites, por un abono mensual. Te cuento cómo sería?`;
}
