// ============================================================
// Qué contestó y qué sigue — común a Alojamientos, VivoMenu y Sarvo
// ============================================================
//
// Desde el 2026-12-16. "Contestaron" es solo la bandeja de los que esperan que
// les respondas: elegir CUALQUIER opción guarda qué dijo y saca la tarjeta de
// ahí. Después hay dos caminos:
//
//   · Sigue en conversación: vuelve en "Seguir" el día que corresponde (a los
//     dos días si preguntó el precio, o en la fecha que te dijo).
//   · No siguió: se cierra con el motivo anotado (precio, ya tiene, etc.).
//
// Qué dijo y cuándo volver vive en escaneo.seguimiento (jsonb), para no pedir
// una migración. El estado es "revision_enviada" (o "reunion" si se propuso una
// visita), fecha_revision = el día que le respondiste y fecha_revision_fu1 = el
// día que salió el seguimiento.

import type { Prospecto, SeguimientoRespuesta, TipoRespuesta } from "./types";
import { diasDesde, normalizarEscaneo } from "./prospeccion";
import { conTexto, editable, type MensajeEditable, type SistemaConfig, type Variables } from "./config-mensajes";
import { hoyISO } from "./utils";

/** A los cuántos días del seguimiento, sin respuesta, se cierra. */
export const DIAS_CERRAR_SEGUIMIENTO = 4;

export const MOTIVO_DIJO_NO = "Dijo que no";
const PREFIJO_NO_SIGUIO = "Le interesó, no siguió";

export const TIPO_RESPUESTA_LABELS: Record<TipoRespuesta, string> = {
    interesa: "Le interesa",
    dueno: "Contestó el dueño",
    precio: "Preguntó el precio",
    recepcion: "Contestó otra persona",
    pensar: "Lo va a pensar",
    mas_adelante: "Más adelante",
    llamada: "Le propuse una llamada",
    visita: "Le propuse una visita",
    carta: "Le mandé su carta",
    referido: "Le pedí colegas",
    retomar: "No siguió, retomar",
    otra: "Otra respuesta",
};

export interface OpcionRespuesta {
    id: TipoRespuesta | "no_siguio" | "no_interesa";
    label: string;
    /** A los cuántos días vuelve en Seguir. */
    dias?: number;
    /** Lo que hay que completar antes de guardar. Sin panel, se guarda de un toque. */
    panel?: "fecha" | "motivo" | "nota";
}

/** Las que son iguales en los tres sistemas. */
export const OPCIONES_COMUNES: OpcionRespuesta[] = [
    { id: "pensar", label: "Lo va a pensar / lo consulta", dias: 4 },
    { id: "mas_adelante", label: "Más adelante: elegir fecha", panel: "fecha" },
    { id: "otra", label: "Otra cosa: anotarla", panel: "nota" },
    { id: "no_siguio", label: "Le interesó pero no siguió", panel: "motivo" },
    { id: "no_interesa", label: "No le interesa" },
];

export const MOTIVOS_NO_SIGUIO = [
    "Precio", "Ya tiene algo parecido", "Se lo hace un conocido", "No es el momento", "No le ve la utilidad", "Dejó de contestar", "Otro",
];

// ─── Fechas ──────────────────────────────────────────────────

export function sumarDias(iso: string, dias: number): string {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() + dias);
    return d.toLocaleDateString("en-CA");
}

/** "18/12", y con el año si no es el de ahora: "15/03/27". */
export function fechaCorta(iso: string, hoy = hoyISO()): string {
    const [a, m, d] = iso.slice(0, 10).split("-");
    return a === hoy.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a.slice(2)}`;
}

/** Como se le dice a una persona: "el lunes 21" si es cerca, "en marzo" si falta. */
export function fechaHablada(iso: string, hoy = hoyISO()): string {
    const d = new Date(`${iso}T12:00:00`);
    const faltan = Math.round((d.getTime() - new Date(`${hoy}T12:00:00`).getTime()) / 86_400_000);
    const mes = d.toLocaleDateString("es-AR", { month: "long" });
    if (faltan > 45) return `en ${mes}`;
    const dia = `el ${d.toLocaleDateString("es-AR", { weekday: "long" })} ${d.getDate()}`;
    return faltan > 14 ? `${dia} de ${mes}` : dia;
}

// ─── En qué está ─────────────────────────────────────────────

/** Le respondiste y tiene una fecha para volver a hablarle. */
export function enSeguimiento(p: Prospecto): boolean {
    return p.estado === "revision_enviada" || (p.estado === "reunion" && !!p.escaneo?.seguimiento);
}

/** Contestó y todavía no elegiste qué dijo: lo único que va en Contestaron. */
export const esperaTuRespuesta = (p: Prospecto) => p.estado === "respondio" || (p.estado === "reunion" && !enSeguimiento(p));

/** Qué dijo y cuándo toca. Los de antes del 2026-12-16 no lo tienen guardado: se deduce. */
export function seguimientoDe(p: Prospecto): SeguimientoRespuesta | null {
    if (!enSeguimiento(p)) return null;
    const guardado = p.escaneo?.seguimiento;
    if (guardado?.fecha) return guardado;
    return {
        tipo: p.sistema === "vivomenu" ? "interesa" : "precio",
        fecha: p.fecha_revision ? sumarDias(p.fecha_revision, 2) : hoyISO(),
        motivo: "",
    };
}

/** El seguimiento toca hoy (o quedó atrasado). */
export function tocaSeguimiento(p: Prospecto, hoy = hoyISO()): boolean {
    const s = seguimientoDe(p);
    return !!s && !p.fecha_revision_fu1 && s.fecha <= hoy;
}

/** Salió el seguimiento y pasaron los días sin respuesta: lo que se guarda al cerrarlo. */
export function cierreSeguimiento(p: Prospecto, hoy = new Date()): Partial<Prospecto> | null {
    const s = seguimientoDe(p);
    if (!s || !p.fecha_revision_fu1 || diasDesde(p.fecha_revision_fu1, hoy) < DIAS_CERRAR_SEGUIMIENTO) return null;
    // Al recepcionista que no contestó más no le había interesado: no se anota eso.
    if (s.tipo === "recepcion") return { estado: "sin_respuesta" };
    return { estado: "sin_respuesta", motivo_descarte: `${PREFIJO_NO_SIGUIO}: ${s.tipo === "retomar" && s.motivo ? s.motivo : "Dejó de contestar"}` };
}

/** Se interesó y quedó en la nada, con el motivo. */
export const noSiguio = (p: Prospecto) =>
    (p.estado === "descartado" || p.estado === "sin_respuesta") && (p.motivo_descarte || "").startsWith(PREFIJO_NO_SIGUIO);

/** "Le interesó, no siguió: Precio · dice que es caro" → "Precio · dice que es caro". */
export const motivoNoSiguio = (p: Prospecto) => p.motivo_descarte.slice(PREFIJO_NO_SIGUIO.length).replace(/^:\s*/, "");

/** Lo que se fue anotando con fecha ("16/12: preguntó el precio"), sin lo que trajo la importación. */
export function historial(p: Prospecto, max = 4): string[] {
    return (p.notas || "").split("\n").filter((l) => /^\d{2}\/\d{2}(\/\d{2})?: /.test(l)).slice(-max);
}

// ─── Lo que se guarda ────────────────────────────────────────

function conNota(p: Prospecto, texto: string): string {
    const nota = `${fechaCorta(hoyISO())}: ${texto.replace(/\s+/g, " ").trim()}`;
    return p.notas?.trim() ? `${p.notas.trim()}\n${nota}` : nota;
}

/** Contestó algo y la conversación sigue: sale de Contestaron y vuelve en Seguir ese día. */
export function cambiosSeguimiento(p: Prospecto, s: SeguimientoRespuesta): Partial<Prospecto> {
    const hoy = hoyISO();
    return {
        estado: s.tipo === "visita" ? "reunion" : "revision_enviada",
        fecha_respuesta: p.fecha_respuesta || hoy,
        fecha_revision: hoy,
        fecha_revision_fu1: null,
        motivo_descarte: "",
        escaneo: { ...normalizarEscaneo(p.escaneo), seguimiento: s },
        notas: conNota(p, `${TIPO_RESPUESTA_LABELS[s.tipo]}${s.motivo ? ` (${s.motivo})` : ""}. Volver el ${fechaCorta(s.fecha)}`),
    };
}

/** Se termina acá. Con motivo = le había interesado; sin motivo = dijo que no de entrada. */
export function cambiosCierre(p: Prospecto, motivo?: string): Partial<Prospecto> {
    const texto = motivo ? `${PREFIJO_NO_SIGUIO}: ${motivo}` : MOTIVO_DIJO_NO;
    return {
        estado: "descartado",
        fecha_respuesta: p.fecha_respuesta || hoyISO(),
        motivo_descarte: texto,
        notas: conNota(p, texto),
    };
}

/** Cambiar la fecha sin escribirle. */
export function cambiosPosponer(p: Prospecto, fecha: string): Partial<Prospecto> {
    const s = seguimientoDe(p);
    return {
        fecha_revision_fu1: null,
        escaneo: { ...normalizarEscaneo(p.escaneo), seguimiento: { tipo: s?.tipo ?? "otra", motivo: s?.motivo ?? "", fecha } },
        notas: conNota(p, `Pasado para el ${fechaCorta(fecha)}`),
    };
}

/** Volvió a escribir: entra en Contestaron, sin el motivo de cierre viejo. */
export const cambiosContesto = (): Partial<Prospecto> => ({ estado: "respondio", fecha_respuesta: hoyISO(), motivo_descarte: "" });

// ─── Los mensajes que son iguales en los tres ────────────────

export interface TextosSistema {
    sistema: SistemaConfig;
    /** "la página de reservas", "el menú online", "la página de turnos". */
    que: string;
    /** El link de ejemplo (o el suyo, si ya está armado). Vacío = no se nombra. */
    demo: string;
    /** Lo que se le ofrece para destrabar, en una oración. */
    oferta: string;
    /** El seguimiento del que dijo que sí y quedó en mandar algo. */
    fuInteresa: string;
}

const nombreDe = (p: Prospecto) => (p.contacto_nombre || "").trim().split(/\s+/)[0];

/** Lo que se le responde en el momento. Los pasos propios de cada sistema los escribe su módulo. */
export function mensajeComun(id: OpcionRespuesta["id"], p: Prospecto, t: TextosSistema, fecha?: string): string {
    return conTexto(`${t.sistema}.${id}`, variablesComunes(p, t, fecha), () => mensajeComunBase(id, p, t, fecha));
}

function variablesComunes(p: Prospecto, t: TextosSistema, fecha?: string): Variables {
    return { nombre: nombreDe(p), demo: t.demo, producto: t.que, fecha: fecha ? fechaHablada(fecha) : "más adelante" };
}

function mensajeComunBase(id: OpcionRespuesta["id"], p: Prospecto, t: TextosSistema, fecha?: string): string {
    const n = nombreDe(p);
    const conNombre = n ? `, ${n}` : "";
    const demo = t.demo ? `\n\nTe dejo el ejemplo para que lo tengas a mano: ${t.demo}` : "";
    if (id === "pensar") return `Dale${conNombre}, miralo tranquilo y cualquier duda me preguntás por acá.${demo}`;
    if (id === "mas_adelante") return `Dale${conNombre}, no hay problema! Te escribo ${fecha ? fechaHablada(fecha) : "más adelante"} y lo vemos.${demo}`;
    if (id === "no_siguio") return `Dale${conNombre}, gracias por avisarme! Si más adelante lo querés retomar, me escribís por acá.`;
    return "";
}

/** El mensaje del día que vuelve a aparecer en Seguir, según lo que había dicho. */
export function mensajeSeguimiento(p: Prospecto, t: TextosSistema): string {
    const tipo = seguimientoDe(p)?.tipo ?? "precio";
    return conTexto(`${t.sistema}.seguir.${tipo}`, variablesComunes(p, t), () => mensajeSeguimientoBase(tipo, p, t));
}

function mensajeSeguimientoBase(tipo: TipoRespuesta, p: Prospecto, t: TextosSistema): string {
    const n = nombreDe(p);
    const hola = n ? `Hola ${n}! Cómo va?` : "Hola! Cómo va?";
    const demo = t.demo ? `\n\nTe dejo de nuevo el ejemplo: ${t.demo}` : "";
    switch (tipo) {
        case "interesa":
        case "dueno":
            return `${hola} ${t.fuInteresa}`;
        case "recepcion":
            return `${hola} Pudiste pasarle el mensaje a quien se encarga? Si me pasás su número le escribo yo directo, así no te molesto a vos.${demo}`;
        case "mas_adelante":
            return `${hola} Te escribo como habíamos quedado, por ${t.que}. ¿Te parece si lo vemos ahora?${demo}`;
        case "retomar":
            return `${hola} Hace un tiempo hablamos por ${t.que}. ¿Cómo lo ves ahora? ${t.oferta}`;
        case "llamada":
            return `${hola} Quedamos en hablar 15 minutos por ${t.que}. ¿Qué día te queda bien?`;
        case "visita":
            return `${hola} Quedamos en que pasaba por ahí para mostrarte ${t.que}. ¿Qué día te queda bien?`;
        case "carta":
            return `${hola} Pudiste ver el menú que te armé? Si hay que cambiar algún precio o una foto, me decís y lo corrijo.`;
        case "referido":
            return `${hola} Te acordaste de algún colega al que le pueda servir ${t.que}? Pasame el contacto y le digo que voy de tu parte.`;
        case "otra":
            return `${hola} Te escribo por ${t.que}, que habíamos quedado en hablarlo. ¿Querés que avancemos?`;
        default:
            return `${hola} Te escribo por ${t.que}, ¿pudiste pensarlo? ${t.oferta}`;
    }
}

/** Los mensajes compartidos de un sistema, para editarlos en Configuración. */
export function COMUNES_EDITABLES(p: Prospecto, t: TextosSistema): MensajeEditable[] {
    const fecha = sumarDias(hoyISO(), 90);
    const vars = variablesComunes(p, t, fecha);
    const comun = (id: OpcionRespuesta["id"], label: string) => editable(`${t.sistema}.${id}`, label, mensajeComunBase(id, p, t, fecha), vars);
    const seguir = (tipo: TipoRespuesta, label: string) =>
        editable(`${t.sistema}.seguir.${tipo}`, `Seguimiento: ${label}`, mensajeSeguimientoBase(tipo, p, t), { ...vars, fecha: "" });
    return [
        comun("pensar", "Lo va a pensar"),
        comun("mas_adelante", "Más adelante"),
        comun("no_siguio", "Le interesó pero no siguió"),
        seguir("interesa", "dijo que le interesa"),
        seguir("precio", "preguntó el precio"),
        seguir("pensar", "lo iba a pensar"),
        seguir("recepcion", "contestó otra persona"),
        seguir("mas_adelante", "pidió que le escribas más adelante"),
        seguir("retomar", "no había seguido"),
    ];
}
