// ============================================================
// Cuentas de Finanzas — un solo lugar, para que el panel de Hoy, la pantalla
// de Finanzas y el resumen diario den siempre el mismo número.
//
// Reglas (2026-12-17):
//   · Pesos y dólares nunca se suman entre sí: se muestran por separado.
//   · Lo cobrado cuenta en el mes en que entró la plata; lo pendiente, en el
//     mes en que vence.
//   · Un gasto fijo se carga una vez y cuenta todos los meses hasta darlo de baja.
// ============================================================

import type { Abono, Finanza, Moneda } from "./types";
import { sumarMeses } from "./proyecto-gestion";
import { formatCurrency } from "./utils";

export type Montos = Partial<Record<Moneda, number>>;

const redondear = (n: number) => Math.round(n * 100) / 100;

export const monedaDe = (x: { moneda?: Moneda | null }): Moneda => (x.moneda === "ARS" ? "ARS" : "USD");
export const estaCobrado = (f: Finanza) => f.cobrado ?? true;

export function sumar(items: { monto: number; moneda?: Moneda | null }[]): Montos {
    const m: Montos = {};
    for (const i of items) m[monedaDe(i)] = redondear((m[monedaDe(i)] || 0) + Number(i.monto));
    return m;
}

export function restar(a: Montos, b: Montos): Montos {
    const m: Montos = {};
    for (const k of ["USD", "ARS"] as const) if (a[k] !== undefined || b[k] !== undefined) m[k] = redondear((a[k] || 0) - (b[k] || 0));
    return m;
}

/** "US$ 250 + $ 290.000". Sin nada, "US$ 0" en la moneda que se pida. */
export function textoMontos(m: Montos, vacio: Moneda = "USD"): string {
    const partes = (["USD", "ARS"] as const).filter((k) => m[k]).map((k) => formatCurrency(m[k]!, k));
    return partes.join(" · ") || formatCurrency(0, vacio);
}

export const algunoNegativo = (m: Montos) => Object.values(m).some((n) => (n || 0) < 0);

/** La fecha que decide en qué mes cuenta. */
export function fechaContable(f: Finanza): string {
    return ((f.tipo === "ingreso" && estaCobrado(f) && f.fecha_cobrado) || f.fecha_cobro || f.created_at).slice(0, 10);
}

/** "2026-12" */
export const claveMes = (anio: number, mes0: number) => `${anio}-${String(mes0 + 1).padStart(2, "0")}`;

export interface Movimiento extends Finanza {
    /** Es la repetición de un gasto fijo: no existe como fila, se edita el original. */
    repetido?: boolean;
}

const mismoGasto = (f: Finanza) => `${f.tipo}|${monedaDe(f)}|${f.descripcion.trim().toLowerCase()}`;

/** Los gastos fijos que siguen vigentes, uno por gasto aunque se haya cargado varias veces. */
export function gastosFijos(finanzas: Finanza[], mes: string): Finanza[] {
    const porGasto = new Map<string, Finanza>();
    for (const f of finanzas) {
        if (!f.es_recurrente || f.tipo === "ingreso") continue;
        if (f.fecha_cobro.slice(0, 7) > mes) continue;
        const previo = porGasto.get(mismoGasto(f));
        if (!previo || previo.fecha_cobro < f.fecha_cobro) porGasto.set(mismoGasto(f), f);
    }
    return Array.from(porGasto.values()).filter((f) => !f.recurrente_hasta || f.recurrente_hasta.slice(0, 7) >= mes);
}

export function movimientosDelMes(finanzas: Finanza[], mes: string): Movimiento[] {
    const propios = finanzas.filter((f) => fechaContable(f).slice(0, 7) === mes);
    const yaCargados = new Set(propios.map(mismoGasto));
    const [a, m] = mes.split("-").map(Number);
    const repetidos: Movimiento[] = gastosFijos(finanzas, mes)
        .filter((f) => !yaCargados.has(mismoGasto(f)))
        .map((f) => {
            const [a0, m0] = f.fecha_cobro.split("-").map(Number);
            return { ...f, id: `${f.id}:${mes}`, fecha_cobro: sumarMeses(f.fecha_cobro.slice(0, 10), (a - a0) * 12 + (m - m0)), repetido: true };
        })
        // Dado de baja a mitad de mes: si todavía no tocaba, ese mes ya no se paga.
        .filter((f) => !f.recurrente_hasta || f.fecha_cobro <= f.recurrente_hasta);
    return [...propios, ...repetidos].sort((x, y) => fechaContable(y).localeCompare(fechaContable(x)));
}

export function resumenMes(finanzas: Finanza[], mes: string) {
    const movimientos = movimientosDelMes(finanzas, mes);
    const ingresos = movimientos.filter((f) => f.tipo === "ingreso");
    const cobrado = sumar(ingresos.filter(estaCobrado));
    const porCobrar = sumar(ingresos.filter((f) => !estaCobrado(f)));
    const gastos = sumar(movimientos.filter((f) => f.tipo !== "ingreso"));
    return { movimientos, cobrado, porCobrar, gastos, balance: restar(cobrado, gastos) };
}

/** Todo lo que falta cobrar, lo más viejo primero. */
export const cobrosPendientes = (finanzas: Finanza[]) =>
    finanzas.filter((f) => f.tipo === "ingreso" && !estaCobrado(f)).sort((a, b) => a.fecha_cobro.localeCompare(b.fecha_cobro));

// ─── Abonos ──────────────────────────────────────────────────

export const SERVICIO_LABELS: Record<Abono["servicio"], string> = {
    mantenimiento: "Mantenimiento web",
    vivomenu: "VivoMenu",
    sarvo: "Sarvo",
    hosting: "Hosting y dominio",
    otro: "Otro",
};

/** El cobro que sigue. El 31 pasa a 28 en febrero y vuelve a ser 31 en marzo. */
export function siguienteCobro(a: Pick<Abono, "proximo_cobro" | "frecuencia" | "dia_cobro">): string {
    const salto = sumarMeses(a.proximo_cobro, a.frecuencia === "anual" ? 12 : 1);
    if (!a.dia_cobro) return salto;
    const [y, m] = salto.split("-").map(Number);
    const ultimo = new Date(y, m, 0).getDate();
    return `${salto.slice(0, 8)}${String(Math.min(a.dia_cobro, ultimo)).padStart(2, "0")}`;
}

/** Lo que entra por mes con los abonos activos. Los anuales, divididos por doce. */
export const ingresoMensual = (abonos: Abono[]): Montos =>
    sumar(abonos.filter((a) => a.estado === "activo").map((a) => ({ moneda: a.moneda, monto: a.frecuencia === "anual" ? Number(a.monto) / 12 : Number(a.monto) })));

/** Los abonos que se cobran en un mes futuro, para la proyección. */
export function abonosDelMes(abonos: Abono[], mes: string): Abono[] {
    return abonos.filter((a) => {
        if (a.estado !== "activo" || a.proximo_cobro.slice(0, 7) > mes) return false;
        return a.frecuencia === "mensual" || a.proximo_cobro.slice(5, 7) === mes.slice(5, 7);
    });
}

export function mensajeCobro(a: Abono, hoy: string): string {
    const nombre = a.nombre.trim().split(/\s+/)[0];
    const que = a.servicio === "otro" ? "el abono" : `el abono de ${SERVICIO_LABELS[a.servicio]}`;
    const monto = formatCurrency(Number(a.monto), a.moneda);
    const [, m, d] = a.proximo_cobro.split("-");
    if (a.proximo_cobro < hoy) return `Hola ${nombre}! Cómo va? Te escribo porque el ${d}/${m} venció ${que}, son ${monto}. Cuando puedas me pasás el comprobante. Gracias!`;
    if (a.proximo_cobro === hoy) return `Hola ${nombre}! Cómo va? Hoy toca ${que}, son ${monto}. Cuando puedas me pasás el comprobante. Gracias!`;
    return `Hola ${nombre}! Cómo va? Te recuerdo que el ${d}/${m} vence ${que}, son ${monto}. Gracias!`;
}
