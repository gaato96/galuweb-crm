import type { NextRequest } from "next/server";
import { COOKIE_SESION, tokenValido } from "@/lib/auth";

// La única puerta del panel a la base. El middleware ya exigió la sesión; acá se
// reenvía la consulta a Supabase con la clave secreta, que nunca sale del servidor.

export const runtime = "edge";
export const dynamic = "force-dynamic";

const TABLAS = new Set([
    "clientes", "proyectos", "tareas", "cotizaciones", "finanzas", "briefs", "recursos", "ideas", "infraestructura",
    "tickets", "logs_proyecto", "scraper_busquedas", "prospectos", "listas_prospeccion", "proyecto_archivos",
    "proyecto_solicitudes", "configuracion", "abonos",
]);
const IDA = ["accept", "content-type", "prefer", "range", "range-unit"];
const VUELTA = ["content-type", "content-range", "preference-applied"];

/**
 * La consulta tal como la armó el navegador. No sirve leerla de la URL: en Vercel
 * viene con el parámetro de la ruta agregado ("?ruta=clientes"), y Supabase lo
 * toma como un filtro y rechaza todo. En local eso no pasa.
 */
function consulta(req: NextRequest): string {
    const exacta = req.headers.get("x-consulta");
    if (exacta !== null) return exacta;
    const partes = req.nextUrl.search.slice(1).split("&").filter((x) => x && !/^(nxtP)?ruta=/.test(x));
    return partes.length ? `?${partes.join("&")}` : "";
}

async function reenviar(req: NextRequest, { params }: { params: { ruta: string[] } }) {
    // El middleware ya lo mira; se repite acá porque detrás de esta ruta está toda la base.
    const secreto = process.env.CRM_PASSWORD;
    if (!secreto || !(await tokenValido(req.cookies.get(COOKIE_SESION)?.value, secreto))) {
        return Response.json({ message: "La sesión venció: volvé a entrar" }, { status: 401, headers: { "x-crm-sesion": "vencida" } });
    }
    if (params.ruta.length !== 1 || !TABLAS.has(params.ruta[0])) {
        return Response.json({ message: "Tabla no permitida" }, { status: 404 });
    }
    // Un pedido que cambia datos tiene que salir del propio CRM, no de otra página.
    const origen = req.headers.get("origin");
    if (req.method !== "GET" && req.method !== "HEAD" && origen && new URL(origen).host !== req.headers.get("host")) {
        return Response.json({ message: "Origen no permitido" }, { status: 403 });
    }

    const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
    const clave = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
    const headers = new Headers({ apikey: clave, authorization: `Bearer ${clave}` });
    for (const h of IDA) {
        const v = req.headers.get(h);
        if (v) headers.set(h, v);
    }

    const conCuerpo = !["GET", "HEAD"].includes(req.method);
    const res = await fetch(`${base}/rest/v1/${params.ruta[0]}${consulta(req)}`, {
        method: req.method,
        headers,
        // Los DELETE llegan sin cuerpo, y reenviar uno vacío ("") hace fallar el pedido.
        body: (conCuerpo && (await req.text())) || undefined,
        cache: "no-store",
    });

    const salida = new Headers({ "cache-control": "private, no-store" });
    for (const h of VUELTA) {
        const v = res.headers.get(h);
        if (v) salida.set(h, v);
    }
    // El cuerpo pasa en streaming: 1.000 prospectos superan el tope de una respuesta armada en memoria.
    return new Response(res.status === 204 ? null : res.body, { status: res.status, headers: salida });
}

export { reenviar as GET, reenviar as POST, reenviar as PATCH, reenviar as DELETE, reenviar as HEAD };
