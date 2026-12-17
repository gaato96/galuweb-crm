import { createClient } from "@supabase/supabase-js";

// Un solo cliente para todo el CRM, con dos comportamientos (desde el 2026-12-17):
//
//   · En el navegador, las consultas a tablas NO van a Supabase: se desvían a
//     /api/db, que exige la sesión del CRM y usa la clave secreta del servidor.
//     Así la base puede quedar cerrada para la clave pública.
//   · En el servidor (rutas de API, cotización pública, copia semanal) habla
//     directo con la clave secreta.
//
// SUPABASE_SERVICE_ROLE_KEY no lleva NEXT_PUBLIC_: en el navegador no existe.
// Mientras no esté cargada se usa la pública, y todo funciona como antes.

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co").replace(/\/+$/, "");
const claveAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-key";
const enNavegador = typeof window !== "undefined";
const clave = enNavegador ? claveAnon : process.env.SUPABASE_SERVICE_ROLE_KEY || claveAnon;

const PREFIJO_REST = `${supabaseUrl}/rest/v1/`;

const porElServidor: typeof fetch = async (entrada, opciones) => {
    const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    if (!url.startsWith(PREFIJO_REST)) return fetch(entrada, opciones);

    const headers = new Headers(opciones?.headers);
    headers.delete("authorization");
    headers.delete("apikey");
    const i = url.indexOf("?");
    headers.set("x-consulta", i >= 0 ? url.slice(i) : "");
    const res = await fetch(`/api/db/${url.slice(PREFIJO_REST.length)}`, { ...opciones, headers, credentials: "same-origin" });
    // La sesión venció: a la pantalla de ingreso, en vez de un error suelto en cada lista.
    if (res.status === 401 && res.headers.get("x-crm-sesion") === "vencida") {
        window.location.href = `/login?desde=${encodeURIComponent(window.location.pathname)}`;
    }
    return res;
};

export const supabase = createClient(supabaseUrl, clave, {
    auth: { persistSession: false, autoRefreshToken: false },
    // En el servidor, sin caché: Next guarda los GET de fetch y mostraría datos viejos.
    global: { fetch: enNavegador ? porElServidor : (e, o) => fetch(e, { ...o, cache: "no-store" }) },
});
