import { NextResponse } from "next/server";
import { comparacionSegura } from "@/lib/auth";
import { guardarCopia } from "@/lib/copia";

// Los domingos a la mañana (vercel.json) guarda la copia de seguridad en el
// bucket privado. Vercel manda CRON_SECRET en el encabezado.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
    const secreto = process.env.CRON_SECRET;
    if (!secreto || !comparacionSegura(req.headers.get("authorization") || "", `Bearer ${secreto}`)) {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    try {
        return NextResponse.json({ guardada: await guardarCopia() });
    } catch (e) {
        console.error("No se pudo guardar la copia semanal:", e);
        return NextResponse.json({ error: (e as { message?: string })?.message || "No se pudo guardar la copia" }, { status: 500 });
    }
}
