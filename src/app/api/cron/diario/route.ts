import { NextResponse } from "next/server";
import { comparacionSegura } from "@/lib/auth";
import { guardarCopia } from "@/lib/copia";
import { leerHoy } from "@/lib/hoy-datos";
import { GRUPO_LABELS, ORDEN_GRUPOS, armarHoy, ritmoDelDia } from "@/lib/hoy";
import { aFecha, hoyISO } from "@/lib/utils";

// Todas las mañanas (vercel.json): manda el resumen por mail y, los domingos,
// guarda la copia de seguridad. Vercel manda CRON_SECRET en el encabezado.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const escapar = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const MAXIMO_POR_GRUPO = 8;

async function mandarResumen(hoy: string, diaSemana: number, base: string): Promise<string> {
    const clave = process.env.RESEND_API_KEY;
    const para = process.env.RESUMEN_EMAIL;
    if (!clave || !para) return "sin configurar";

    const { datos, fallaron } = await leerHoy();
    const items = armarHoy(datos, hoy);
    const finde = diaSemana === 0 || diaSemana === 6;
    if (finde && !items.some((i) => i.urgente)) return "fin de semana sin urgentes";

    const grupos = ORDEN_GRUPOS.map((g) => ({ g, suyos: items.filter((i) => i.grupo === g) })).filter((x) => x.suyos.length);
    const urgentes = items.filter((i) => i.urgente).length;
    const ritmo = ritmoDelDia(datos.prospectos, hoy);
    const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#111827">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<h1 style="font-size:20px;margin:0 0 4px">${items.length ? "Lo de hoy" : "Hoy no hay nada pendiente"}</h1>
<p style="margin:0 0 20px;font-size:14px;color:#4b5563">Mensajes nuevos para hoy: ${ritmo.map((r) => `${r.label} ${r.cuota}`).join(", ")}.</p>
${fallaron.length ? `<p style="font-size:14px;color:#b45309">No se pudo leer: ${escapar(fallaron.join(", "))}. El resumen puede estar incompleto.</p>` : ""}
${grupos.map(({ g, suyos }) => `<h2 style="font-size:15px;margin:20px 0 8px">${GRUPO_LABELS[g]} (${suyos.length})</h2>
${suyos.slice(0, MAXIMO_POR_GRUPO).map((i) => `<a href="${base}${i.href}" style="display:block;padding:10px 12px;margin:0 0 6px;background:#fff;border:1px solid ${i.urgente ? "#f59e0b" : "#e5e7eb"};border-radius:8px;text-decoration:none;color:#111827"><strong style="font-size:14px">${escapar(i.titulo)}</strong><br><span style="font-size:13px;color:#4b5563">${escapar(i.detalle)}</span></a>`).join("")}
${suyos.length > MAXIMO_POR_GRUPO ? `<p style="font-size:13px;color:#4b5563;margin:4px 0">y ${suyos.length - MAXIMO_POR_GRUPO} más</p>` : ""}`).join("")}
<p style="margin:24px 0 0"><a href="${base}/" style="display:inline-block;padding:12px 18px;background:#111827;color:#fff;border-radius:8px;text-decoration:none;font-size:14px;font-weight:bold">Abrir el CRM</a></p>
</div></body></html>`;

    const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json", "Idempotency-Key": `resumen-${hoy}` },
        body: JSON.stringify({
            from: process.env.RESUMEN_REMITENTE || "Galu CRM <onboarding@resend.dev>",
            to: [para],
            subject: items.length ? `Hoy: ${urgentes ? `${urgentes} para hacer ya` : `${items.length} pendientes`}` : "Hoy no hay nada pendiente",
            html,
        }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return "enviado";
}

export async function GET(req: Request) {
    const secreto = process.env.CRON_SECRET;
    if (!secreto || !comparacionSegura(req.headers.get("authorization") || "", `Bearer ${secreto}`)) {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    const hoy = hoyISO();
    const diaSemana = aFecha(hoy).getDay();
    const dominio = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const base = dominio ? `https://${dominio}` : new URL(req.url).origin;

    // Separados: si falla el mail, la copia se guarda igual.
    const [mail, copia] = await Promise.allSettled([
        mandarResumen(hoy, diaSemana, base),
        diaSemana === 0 ? guardarCopia() : Promise.resolve("solo los domingos"),
    ]);
    const decir = (r: PromiseSettledResult<string>) => (r.status === "fulfilled" ? r.value : `error: ${(r.reason as { message?: string })?.message || r.reason}`);
    const resultado = { hoy, mail: decir(mail), copia: decir(copia) };
    console.log("Cron diario:", resultado);
    const fallo = mail.status === "rejected" || copia.status === "rejected";
    return NextResponse.json(resultado, { status: fallo ? 500 : 200 });
}
