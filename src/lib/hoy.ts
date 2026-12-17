// ============================================================
// Qué hay que hacer hoy — la misma lista para la pantalla de inicio y la
// campana. Pura: recibe los datos ya leídos.
// ============================================================

import type {
    Abono, ArchivoProyecto, Cliente, Cotizacion, Finanza, Infraestructura, Prospecto, Proyecto, Sistema, Tarea, TicketSoporte,
} from "./types";
import { enSeguimiento, esperaTuRespuesta, seguimientoDe, tocaSeguimiento, TIPO_RESPUESTA_LABELS } from "./respuestas";
import { diasDesde, proximaAccion } from "./prospeccion";
import { calcularRampaVivoMenu } from "./vivomenu-mensajes";
import { CUOTA_DIARIA, nombreCorto } from "./turnos";
import { SERVICIO_LABELS, cobrosPendientes, monedaDe } from "./finanzas";
import { diasEntre, respuestasSinContexto } from "./proyecto-gestion";
import { proximoToque } from "./posventa";
import { idsEnPausa } from "./proyectos-estado";
import { aFecha, formatCurrency } from "./utils";

/** Los tres productos que se venden hoy. Los sistemas archivados no molestan acá. */
export const PRODUCTOS: { sistema: Sistema; label: string; href: string }[] = [
    { sistema: "alojamientos", label: "Alojamientos", href: "/prospeccion/alojamientos" },
    { sistema: "vivomenu", label: "VivoMenu", href: "/prospeccion/vivomenu" },
    { sistema: "odontologia", label: "Sarvo", href: "/prospeccion/turnos" },
];

export type GrupoHoy = "responder" | "seguir" | "cobrar" | "cliente" | "entregas" | "tareas" | "vencen";

export const GRUPO_LABELS: Record<GrupoHoy, string> = {
    responder: "Contestarles",
    seguir: "Volver a escribirles",
    cobrar: "Cobrar",
    cliente: "Novedades de clientes",
    entregas: "Entregas",
    tareas: "Tareas",
    vencen: "Vencimientos",
};
export const ORDEN_GRUPOS: GrupoHoy[] = ["responder", "cobrar", "seguir", "cliente", "entregas", "tareas", "vencen"];

export interface ItemHoy {
    id: string;
    grupo: GrupoHoy;
    titulo: string;
    detalle: string;
    href: string;
    /** Vencido, o de hoy y con plata o un cliente esperando. */
    urgente: boolean;
}

export interface DatosHoy {
    prospectos: Prospecto[];
    finanzas: Finanza[];
    abonos: Abono[];
    proyectos: Proyecto[];
    tareas: Tarea[];
    cotizaciones: Cotizacion[];
    infraestructura: Infraestructura[];
    tickets: TicketSoporte[];
    archivos: ArchivoProyecto[];
    clientes: Cliente[];
}

const RAMPA_ALOJ = [15, 25];
const TECHO_ALOJ = 30;

/** Cuántos alojamientos nuevos por día: sube de a poco para no quemar el número de WhatsApp. */
export function cuotaAlojamientos(alojamientos: Prospecto[], hoy = new Date()): { porDia: number; semana: number } {
    const fechas = alojamientos.map((p) => p.fecha_envio).filter((f): f is string => !!f).sort();
    if (fechas.length === 0) return { porDia: RAMPA_ALOJ[0], semana: 1 };
    const semana = Math.floor(diasDesde(fechas[0], hoy) / 7);
    return { porDia: RAMPA_ALOJ[semana] ?? TECHO_ALOJ, semana: semana + 1 };
}

/** Cómo viene el día de mensajes nuevos, por producto. */
export function ritmoDelDia(prospectos: Prospecto[], hoy: string) {
    return PRODUCTOS.map((x) => {
        const suyos = prospectos.filter((p) => p.sistema === x.sistema);
        const cuota =
            x.sistema === "alojamientos" ? cuotaAlojamientos(suyos).porDia
            : x.sistema === "vivomenu" ? calcularRampaVivoMenu(suyos).porDia
            : CUOTA_DIARIA;
        return { ...x, enviados: suyos.filter((p) => p.fecha_envio === hoy).length, cuota };
    });
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const cuando = (dias: number) =>
    dias < 0 ? `venció hace ${plural(-dias, "día", "días")}` : dias === 0 ? "es hoy" : `en ${plural(dias, "día", "días")}`;

export function armarHoy(d: DatosHoy, hoy: string): ItemHoy[] {
    const items: ItemHoy[] = [];
    const clienteDe = (id: string | null) => d.clientes.find((c) => c.id === id);

    // ── Prospección ──
    for (const x of PRODUCTOS) {
        const suyos = d.prospectos.filter((p) => p.sistema === x.sistema);
        for (const p of suyos.filter(esperaTuRespuesta)) {
            const dias = p.fecha_respuesta ? diasEntre(p.fecha_respuesta, hoy) : 0;
            items.push({
                id: `responder_${p.id}_${p.fecha_respuesta}`, grupo: "responder", titulo: nombreCorto(p.negocio),
                detalle: `${x.label} · contestó ${dias <= 0 ? "hoy" : `hace ${plural(dias, "día", "días")}`}`,
                href: `${x.href}?ver=contestaron`, urgente: true,
            });
        }
        for (const p of suyos.filter((q) => tocaSeguimiento(q, hoy))) {
            const s = seguimientoDe(p)!;
            items.push({
                id: `seguir_${p.id}_${s.fecha}`, grupo: "seguir", titulo: nombreCorto(p.negocio),
                detalle: `${x.label} · ${TIPO_RESPUESTA_LABELS[s.tipo]}${s.motivo ? `: ${s.motivo}` : ""}`,
                href: `${x.href}?ver=seguir`, urgente: s.fecha < hoy,
            });
        }
        // Los del día 3 y el día 8 son muchos e iguales: van juntos.
        const frio = suyos.filter((p) => {
            if (enSeguimiento(p)) return false;
            const a = proximaAccion(p, aFecha(hoy));
            return a?.vencido && (a.paso === "fu1" || a.paso === "fu2");
        });
        if (frio.length) {
            items.push({
                id: `frio_${x.sistema}_${hoy}`, grupo: "seguir", titulo: `${x.label}: ${plural(frio.length, "recordatorio", "recordatorios")}`,
                detalle: "Del día 3 y del día 8, a los que no contestaron", href: `${x.href}?ver=seguir`, urgente: false,
            });
        }
    }

    // ── Plata ──
    for (const f of cobrosPendientes(d.finanzas)) {
        const dias = diasEntre(hoy, f.fecha_cobro);
        if (dias > 4) break;
        items.push({
            id: `cobro_${f.id}_${f.fecha_cobro}_${dias <= 0}`, grupo: "cobrar", titulo: f.descripcion,
            detalle: `${formatCurrency(Number(f.monto), monedaDe(f))} · ${cuando(dias)}`, href: "/finanzas", urgente: dias <= 0,
        });
    }
    for (const a of d.abonos.filter((x) => x.estado === "activo")) {
        const dias = diasEntre(hoy, a.proximo_cobro);
        if (dias > 3) continue;
        items.push({
            id: `abono_${a.id}_${a.proximo_cobro}_${dias <= 0}`, grupo: "cobrar", titulo: `${a.nombre} · ${SERVICIO_LABELS[a.servicio]}`,
            detalle: `${formatCurrency(Number(a.monto), a.moneda)} · ${cuando(dias)}`, href: "/abonos", urgente: dias <= 0,
        });
    }

    // ── Lo que hicieron los clientes ──
    for (const q of d.cotizaciones) {
        const c = clienteDe(q.cliente_id);
        const quien = c?.negocio || c?.nombre || "El cliente";
        if (q.aceptada_at && diasEntre(q.aceptada_at.slice(0, 10), hoy) <= 7) {
            items.push({
                id: `acepto_${q.id}`, grupo: "cliente", titulo: `${quien} aceptó la cotización`,
                detalle: formatCurrency(Number(q.total), monedaDe(q)), href: "/cotizaciones", urgente: true,
            });
        } else if (q.estado === "enviada" && q.respuesta_cliente) {
            items.push({
                id: `consulta_${q.id}_${q.respuesta_cliente.length}`, grupo: "cliente", titulo: `${quien} te hizo una consulta`,
                detalle: `Por la cotización: ${q.respuesta_cliente.split("\n").pop()!.slice(0, 120)}`, href: "/cotizaciones", urgente: true,
            });
        } else if (q.estado === "enviada" && q.vista_at && diasEntre(q.vista_at.slice(0, 10), hoy) <= 14) {
            items.push({
                id: `vista_${q.id}`, grupo: "cliente", titulo: `${quien} abrió la cotización`,
                detalle: `${plural(q.vistas || 1, "vez", "veces")} · todavía no contestó`, href: "/cotizaciones", urgente: false,
            });
        }
    }
    for (const t of d.tickets.filter((x) => x.estado === "abierto")) {
        items.push({
            id: `ticket_${t.id}`, grupo: "cliente", titulo: t.asunto,
            detalle: `Consulta de ${t.cliente?.negocio || t.cliente?.nombre || "un cliente"}`, href: "/tickets", urgente: true,
        });
    }
    for (const p of d.proyectos) {
        const href = p.es_interno ? `/mis-proyectos/${p.id}` : `/proyectos/${p.id}`;
        if (p.brief?.estado === "completado" && p.brief.completado_at && !(p.documentos || []).some((x) => x.id === "doc_contexto")) {
            items.push({
                id: `brief_${p.id}_${p.brief.completado_at}`, grupo: "cliente", titulo: `${p.nombre}: completó el brief`,
                detalle: "Generá el CONTEXTO.md", href, urgente: false,
            });
        }
        for (const f of respuestasSinContexto(p).formularios) {
            items.push({
                id: `form_${p.id}_${f.id}_${f.completado_at}`, grupo: "cliente", titulo: `${p.nombre}: completó "${f.titulo}"`,
                detalle: "Sumalo al CONTEXTO.md", href, urgente: false,
            });
        }
        const subidos = d.archivos.filter((a) => a.proyecto_id === p.id);
        if (subidos.length) {
            items.push({
                id: `archivos_${p.id}_${subidos[0].created_at}`, grupo: "cliente", titulo: `${p.nombre}: subió ${plural(subidos.length, "archivo", "archivos")}`,
                detalle: "En los últimos 7 días", href, urgente: false,
            });
        }
        // ── Entregas y posventa ──
        if (p.estado === "activo" && p.fecha_entrega) {
            const dias = diasEntre(hoy, p.fecha_entrega);
            if (dias <= 5) {
                items.push({ id: `entrega_${p.id}_${p.fecha_entrega}`, grupo: "entregas", titulo: p.nombre, detalle: `La entrega ${cuando(dias)}`, href, urgente: dias <= 1 });
            }
        }
        const toque = proximoToque(p, hoy);
        if (toque?.toca) {
            items.push({ id: `posventa_${p.id}_${toque.paso}`, grupo: "seguir", titulo: p.nombre, detalle: `Posventa · ${toque.label}`, href: "/posventa", urgente: false });
        }
    }

    // ── Tareas y vencimientos ──
    const enPausa = idsEnPausa(d.proyectos);
    for (const t of d.tareas) {
        if (t.proyecto_id && enPausa.has(t.proyecto_id)) continue;
        if (t.estado === "completada" || !t.fecha_vencimiento || t.tipo_tarea === "recurrente") continue;
        const dias = diasEntre(hoy, t.fecha_vencimiento);
        if (dias > 0) continue;
        items.push({
            id: `tarea_${t.id}_${t.fecha_vencimiento}`, grupo: "tareas", titulo: t.titulo,
            detalle: dias === 0 ? "Para hoy" : `Atrasada ${plural(-dias, "día", "días")}`, href: "/tareas", urgente: dias < 0,
        });
    }
    for (const i of d.infraestructura) {
        if (!i.fecha_vencimiento) continue;
        const dias = diasEntre(hoy, i.fecha_vencimiento);
        if (dias > 30) continue;
        items.push({
            id: `infra_${i.id}_${i.fecha_vencimiento}_${dias <= 7}`, grupo: "vencen", titulo: i.nombre,
            detalle: `${i.tipo === "dominio" ? "Dominio" : "Hosting"} de ${i.cliente?.negocio || i.cliente?.nombre || "un cliente"} · ${cuando(dias)}`,
            href: "/infraestructura", urgente: dias <= 7,
        });
    }

    return items.sort((a, b) => ORDEN_GRUPOS.indexOf(a.grupo) - ORDEN_GRUPOS.indexOf(b.grupo) || Number(b.urgente) - Number(a.urgente));
}
