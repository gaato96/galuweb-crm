import { armarCopia } from "@/lib/copia";
import { hoyISO } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Descarga la copia completa. Exige sesión (middleware). */
export async function GET() {
    const bytes = new TextEncoder().encode(JSON.stringify(await armarCopia()));
    // En streaming, para no chocar con el tope de tamaño de Vercel.
    let i = 0;
    const cuerpo = new ReadableStream({
        pull(c) {
            if (i >= bytes.length) return c.close();
            c.enqueue(bytes.slice(i, (i += 500_000)));
        },
    });
    return new Response(cuerpo, {
        headers: {
            "content-type": "application/json; charset=utf-8",
            "content-disposition": `attachment; filename="copia-crm-${hoyISO()}.json"`,
            "cache-control": "no-store",
        },
    });
}
