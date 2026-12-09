// ============================================================
// Lo que comparten las pantallas del celular (Alojamientos, VivoMenu, Sarvo)
// ============================================================
//
// Desde el 2026-12-09:
//   · Buscar a cualquiera, esté como esté (sin contactar, esperando, contestó,
//     cerrado), y cargar uno nuevo pegando el link que viste en Instagram o en
//     una publicidad, para escribirle hoy sin esperar a que le toque.
//   · "Preguntó el precio" ya no deja la tarjeta clavada en Contestaron: pasa a
//     esperar su respuesta (estado revision_enviada, fecha_revision = el día que
//     se le pasó el precio) y vuelve en Seguir a los dos días.

import type { Prospecto, EstadoProspecto } from "./types";
import { diasDesde, telefonoAWhatsapp } from "./prospeccion";
import { hoyISO } from "./utils";

/** A los cuántos días de pasarle el precio se le escribe de nuevo. */
export const DIAS_SEGUIR_PRECIO = 2;
/** A los cuántos días del seguimiento del precio, sin respuesta, se cierra. */
export const DIAS_CERRAR_PRECIO = 4;

const ddmm = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

/** Preguntó el precio, se lo pasaste y estás esperando que conteste. */
export const esperaPorPrecio = (p: Prospecto) => p.estado === "revision_enviada";

/** Lo que se guarda al mandarle el precio: sale de Contestaron y queda anotado cuándo. */
export function cambiosAlPasarPrecio(p: Prospecto): Partial<Prospecto> {
    const hoy = hoyISO();
    const nota = `${ddmm(hoy)}: preguntó el precio`;
    return {
        estado: "revision_enviada",
        fecha_revision: hoy,
        fecha_revision_fu1: null,
        notas: p.notas?.trim() ? `${p.notas.trim()}\n${nota}` : nota,
    };
}

/** El seguimiento del precio que toca hoy, o null. */
export function seguimientoPrecio(p: Prospecto, hoy = new Date()): { dias: number } | null {
    if (!esperaPorPrecio(p) || !p.fecha_revision || p.fecha_revision_fu1) return null;
    const dias = diasDesde(p.fecha_revision, hoy);
    return dias >= DIAS_SEGUIR_PRECIO ? { dias } : null;
}

/** Ya se le hizo el seguimiento del precio y pasaron los días sin respuesta. */
export function precioParaCerrar(p: Prospecto, hoy = new Date()): boolean {
    return esperaPorPrecio(p) && !!p.fecha_revision_fu1 && diasDesde(p.fecha_revision_fu1, hoy) >= DIAS_CERRAR_PRECIO;
}

/** Cómo está, en pocas palabras, para la lista del buscador. */
export function estadoCorto(p: Prospecto): string {
    const e: Partial<Record<EstadoProspecto, string>> = {
        sin_calificar: "sin contactar",
        calificado: "sin contactar",
        enviado: "mensaje 1",
        fu1: "día 3",
        fu2: "día 8",
        fu3: "recontacto",
        sin_respuesta: "cerrado sin respuesta",
        respondio: "contestó",
        reunion: "contestó",
        revision_enviada: p.fecha_revision ? `le pasaste el precio el ${ddmm(p.fecha_revision)}` : "le pasaste el precio",
        descartado: p.motivo_descarte === "Dijo que no" ? "dijo que no" : "descartado",
        cliente: "cliente",
        acordado: "acordado",
    };
    return e[p.estado] || p.estado;
}

// ─── El link que viste en Instagram o en una publicidad ─────

export interface DatosDeLink {
    instagram_url: string;
    telefono: string;
    maps_url: string;
    /** Facebook, Booking, una web: va a las notas, no se inventa un campo. */
    otro: string;
    /** El nombre que se puede sacar del link (el @ de Instagram). */
    nombre: string;
}

const RESERVADAS_IG = new Set(["p", "reel", "reels", "stories", "explore", "tv", "share"]);

export function datosDeLink(texto: string): DatosDeLink {
    const t = texto.trim();
    const vacio: DatosDeLink = { instagram_url: "", telefono: "", maps_url: "", otro: "", nombre: "" };
    if (!t) return vacio;

    // @usuario suelto
    const arroba = t.match(/^@([\w.]{2,30})$/);
    if (arroba) return { ...vacio, instagram_url: `https://instagram.com/${arroba[1]}`, nombre: arroba[1] };

    const ig = t.match(/instagram\.com\/([\w.]+)/i);
    if (ig) {
        // Un link a un posteo o a una publicidad no trae el usuario: se guarda igual
        // y el nombre lo ponés vos.
        if (RESERVADAS_IG.has(ig[1].toLowerCase())) return { ...vacio, instagram_url: t };
        return { ...vacio, instagram_url: `https://instagram.com/${ig[1]}`, nombre: ig[1] };
    }

    const wa = t.match(/wa\.me\/(\+?\d{8,15})/i) || t.match(/[?&]phone=(\+?\d{8,15})/i);
    if (wa) return { ...vacio, telefono: wa[1] };

    if (/maps\.app\.goo\.gl|google\.[a-z.]+\/maps|goo\.gl\/maps/i.test(t)) return { ...vacio, maps_url: t };

    if (/^https?:\/\/|^www\.|\.[a-z]{2,}(\/|$)/i.test(t)) return { ...vacio, otro: t };

    return vacio;
}

/** Un usuario de Instagram como nombre: "cabanas.losalisos" → "Cabanas Losalisos". */
export function nombreDesdeUsuario(u: string): string {
    return u
        .replace(/[._]+/g, " ")
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface AltaRapida {
    negocio: string;
    link: string;
    telefono: string;
    ciudad: string;
}

/** Los campos comunes de un prospecto cargado a mano desde el celular. */
export function camposAltaRapida(a: AltaRapida): Partial<Prospecto> {
    const l = datosDeLink(a.link);
    const tel = a.telefono.trim() || l.telefono;
    const wa = telefonoAWhatsapp(tel);
    const notas = [`${ddmm(hoyISO())}: cargado desde el celular`, l.otro ? `Link: ${l.otro}` : ""].filter(Boolean).join("\n");
    return {
        negocio: a.negocio.trim() || nombreDesdeUsuario(l.nombre),
        ciudad: a.ciudad.trim(),
        pais: "Argentina",
        telefono: tel,
        telefono_wa: wa,
        whatsapp_publicado: !!wa,
        instagram_url: l.instagram_url,
        maps_url: l.maps_url,
        canal: wa ? "whatsapp" : "instagram",
        estado: "calificado",
        origen: "manual",
        notas,
    };
}

// ─── El buscador ────────────────────────────────────────────

/** Lo que sirve para buscar del texto pegado: el @ de un link, o el texto tal cual. */
function claveDeBusqueda(q: string): string {
    const l = datosDeLink(q);
    if (l.nombre) return l.nombre.toLowerCase();
    return q.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "");
}

/** Busca entre todos los del sistema, estén como estén. Los más trabajados, primero. */
export function buscarProspectos(prospectos: Prospecto[], q: string, max = 8): Prospecto[] {
    const texto = q.trim();
    if (texto.length < 2) return [];
    const clave = claveDeBusqueda(texto);
    const digitos = texto.replace(/\D/g, "");
    const porTel = digitos.length >= 6 && digitos.length >= texto.replace(/[\s+()-]/g, "").length - 1;
    return prospectos
        .filter((p) => {
            if (porTel) {
                const d = (p.telefono_wa || p.telefono || "").replace(/\D/g, "");
                return d.includes(digitos.slice(-8));
            }
            const hay = `${p.negocio} ${p.contacto_nombre} ${p.ciudad} ${p.instagram_url} ${p.sitio_web_url} ${p.maps_url} ${p.notas}`.toLowerCase();
            return hay.includes(clave);
        })
        .sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""))
        .slice(0, max);
}
