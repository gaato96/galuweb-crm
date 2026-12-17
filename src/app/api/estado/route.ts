import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/** Qué falta configurar. Nunca devuelve las claves, solo si están. */
export async function GET() {
    const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
    const [modulos, publica] = await Promise.all([
        supabase.from("abonos").select("id").limit(1),
        // La prueba de verdad: pedir clientes con la clave que ve cualquiera.
        fetch(`${base}/rest/v1/clientes?select=id&limit=1`, { headers: { apikey: anon, authorization: `Bearer ${anon}` }, cache: "no-store" })
            .then(async (r) => (r.ok ? ((await r.json()) as unknown[]).length === 0 : true))
            .catch(() => false),
    ]);
    return NextResponse.json({
        claveSecreta: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
        modulos: !modulos.error,
        baseCerrada: publica,
        cron: !!process.env.CRON_SECRET,
        mail: !!process.env.RESEND_API_KEY && !!process.env.RESUMEN_EMAIL,
    }, { headers: { "cache-control": "no-store" } });
}
