import { supabase } from "./supabase";
import { sumarDias } from "./proyecto-gestion";
import { hoyISO } from "./utils";
import type { Cotizacion } from "./types";

// La cotización que se abre desde /c/<token>. Se usa solo en el servidor.

export const TOKEN_VALIDO = /^[a-f0-9]{32}$/;

/** Solo las enviadas y las aceptadas: un borrador o una archivada no se ven. */
export async function cotizacionPublica(token: string): Promise<Cotizacion | null> {
    if (!TOKEN_VALIDO.test(token)) return null;
    const { data, error } = await supabase.from("cotizaciones").select("*").eq("token_publico", token).maybeSingle();
    if (error) throw error;
    return data && ["enviada", "aceptada"].includes(data.estado) ? (data as Cotizacion) : null;
}

export const venceEl = (q: Cotizacion) => sumarDias((q.fecha_emision || q.created_at).slice(0, 10), q.validez_dias ?? 15);
export const estaVencida = (q: Cotizacion) => q.estado !== "aceptada" && venceEl(q) < hoyISO();
