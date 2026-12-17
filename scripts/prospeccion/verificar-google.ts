// ============================================================
// Verificar contra Google los listados importados del scrapeo
// ============================================================
//
// Desde el 2026-12-07. El scrapeo del 6/12 (alojamientos del NOA y deliverys
// de Tucumán) se equivocó en dos cosas que arruinaban la cola:
//   · marcó "sin web" a lugares que en Maps tienen web (Hotel Marilian);
//   · marcó "tel celular?" a teléfonos fijos (0387 421-6700).
// Este script lee la ficha de Google de cada prospecto sin contactar, una sola
// vez, y corrige el CRM:
//   · web propia            → descartado ("Tiene web propia según Google").
//                             En VivoMenu, una web propia es casi siempre un
//                             sistema de pedidos o un menú online: también fuera;
//   · cerrado               → descartado;
//   · teléfono              → la nota dice "tel celular" o "tel fijo", sin "?";
//   · VivoMenu              → delivery, para llevar, salón, categoría y precio
//                             quedan en escaneo.vivo, que ordena la cola.
// El place_id sale del link de Maps: no se paga ninguna búsqueda.
//
// Uso:
//   npx tsx scripts/prospeccion/verificar-google.ts alojamientos --max 20   (muestra, no guarda)
//   npx tsx scripts/prospeccion/verificar-google.ts vivomenu --aplicar
// ============================================================

import fs from "fs";
import { createClient } from "@supabase/supabase-js";
import { extraerPlaceId } from "../../src/lib/places-url";
import type { Prospecto, EscaneoVivo } from "../../src/lib/types";

const env = Object.fromEntries(
    fs.readFileSync(".env.local", "utf8").split(/\r?\n/)
        .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
        .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; })
);
const KEY = env.GOOGLE_PLACES_API_KEY;
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

const sistema = process.argv[2];
const aplicar = process.argv.includes("--aplicar");
const maxArg = process.argv.indexOf("--max");
const max = maxArg > 0 ? Number(process.argv[maxArg + 1]) : Infinity;
if (sistema !== "alojamientos" && sistema !== "vivomenu") {
    console.error("Uso: verificar-google.ts <alojamientos|vivomenu> [--max N] [--aplicar]");
    process.exit(1);
}

const CAMPOS_BASE = ["id", "nationalPhoneNumber", "internationalPhoneNumber", "websiteUri", "businessStatus", "rating", "userRatingCount", "primaryTypeDisplayName"];
const CAMPOS_VIVO = ["delivery", "takeout", "dineIn", "priceLevel"];
const FIELD_MASK = (sistema === "vivomenu" ? [...CAMPOS_BASE, ...CAMPOS_VIVO] : CAMPOS_BASE).join(",");

/** Lo que no es una web propia: redes, plataformas y agregadores. */
const NO_ES_WEB_PROPIA = /instagram\.com|facebook\.com|fb\.com|wa\.me|whatsapp\.com|linktr\.ee|booking\.com|airbnb\.|despegar\.|tripadvisor\.|hostelworld\.|expedia\.|hotels\.com|trivago\.|pedidosya\.|rappi\.|google\.com|goo\.gl|g\.page|tiktok\.com|youtube\.com|mercadolibre\.|negocio\.site|\.tur\.ar|termasderiohondo\.com|bedsandhotels\.|roomiehotels\./i;

/**
 * El tipo de teléfono. Google muestra con el 15 (o +54 9) solo los celulares que
 * reconoce; muchos aparecen sin el 15 aunque lo sean ("0381 659-5555"). Lo que sí
 * es firme en Argentina: el número local de un fijo empieza con 4 ("0388 433-4857").
 */
function tipoTelefono(nacional: string, internacional: string): "celular" | "fijo" | "celular?" {
    if (/^\+54\s*9/.test(internacional)) return "celular";
    if (/^0?\d{2,4}\s*15[\s-]?\d/.test(nacional)) return "celular";
    const local = nacional.trim().split(/\s+/).slice(1).join("").replace(/\D/g, "");
    if (local.startsWith("4")) return "fijo";
    return "celular?";
}

async function placeIdPorNombre(p: Prospecto): Promise<string | null> {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": "places.id" },
        body: JSON.stringify({ textQuery: `${p.negocio} ${p.ciudad || "Tucumán"}`, languageCode: "es" }),
    });
    if (!res.ok) return null;
    return (await res.json()).places?.[0]?.id || null;
}

const PRECIO: Record<string, number> = {
    PRICE_LEVEL_FREE: 0, PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

async function main() {
    let todos: Prospecto[] = [];
    for (let desde = 0; ; desde += 1000) {
        const { data, error } = await sb.from("prospectos").select("*").eq("sistema", sistema).range(desde, desde + 999);
        if (error) throw error;
        todos = todos.concat(data as Prospecto[]);
        if (data.length < 1000) break;
    }
    const pendientes = todos
        .filter((p) => ["sin_calificar", "calificado"].includes(p.estado) && !p.fecha_envio)
        .filter((p) => !(p.escaneo as { google?: unknown } | null)?.google)
        .slice(0, max);
    console.log(`${sistema}: ${pendientes.length} por verificar${aplicar ? "" : " (muestra: no se guarda nada)"}`);

    const cuenta = { web: 0, cerrado: 0, fijo: 0, celular: 0, quizas: 0, sinFicha: 0, ok: 0 };
    for (const p of pendientes) {
        const id = extraerPlaceId(p.maps_url || "") || (await placeIdPorNombre(p));
        if (!id) { cuenta.sinFicha++; continue; }
        const res = await fetch(`https://places.googleapis.com/v1/places/${id}?languageCode=es`, {
            headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": FIELD_MASK },
        });
        if (!res.ok) {
            console.error(`Google respondió ${res.status} en ${p.negocio}: ${(await res.text()).slice(0, 200)}`);
            if (res.status === 403 || res.status === 429) break;
            cuenta.sinFicha++;
            continue;
        }
        const d = await res.json();
        const web: string = d.websiteUri || "";
        const webPropia = !!web && !NO_ES_WEB_PROPIA.test(web);
        const cerrado = d.businessStatus === "CLOSED_PERMANENTLY";
        const nacional: string = d.nationalPhoneNumber || p.telefono || "";
        const tel = tipoTelefono(nacional, d.internationalPhoneNumber || "");
        if (tel === "celular") cuenta.celular++; else if (tel === "fijo") cuenta.fijo++; else cuenta.quizas++;

        const notas = (p.notas || "").replace(/tel (celular|fijo)\??/i, "").replace(/\s·\s*$/, "").trim();
        const google = { verificado_at: new Date().toISOString(), web, precio: d.priceLevel ? PRECIO[d.priceLevel] ?? null : null };
        const escaneo: Record<string, unknown> = { ...(p.escaneo as object || {}), google };
        if (sistema === "vivomenu") {
            const vivo: EscaneoVivo = {
                escaneado_at: google.verificado_at,
                delivery: typeof d.delivery === "boolean" ? d.delivery : null,
                para_llevar: typeof d.takeout === "boolean" ? d.takeout : null,
                salon: typeof d.dineIn === "boolean" ? d.dineIn : null,
                categoria: d.primaryTypeDisplayName?.text || "",
                cerrado,
            };
            escaneo.vivo = vivo;
        }
        const cambios: Partial<Prospecto> = {
            notas: `${notas} · tel ${tel}`,
            telefono: nacional || p.telefono,
            rating: typeof d.rating === "number" ? d.rating : p.rating,
            reviews_count: typeof d.userRatingCount === "number" ? d.userRatingCount : p.reviews_count,
            escaneo: escaneo as unknown as Prospecto["escaneo"],
            escaneado_at: google.verificado_at,
            ...(web && /instagram\.com/i.test(web) && !p.instagram_url ? { instagram_url: web } : {}),
            ...(webPropia ? { sitio_web_url: web, clasificacion_web: "web_buena" as Prospecto["clasificacion_web"] } : {}),
        };
        if (cerrado) {
            cuenta.cerrado++;
            Object.assign(cambios, { estado: "descartado", motivo_descarte: "Cerrado (según Google)" });
        } else if (webPropia) {
            cuenta.web++;
            Object.assign(cambios, {
                estado: "descartado",
                motivo_descarte: sistema === "vivomenu" ? "Ya tiene web o sistema propio (según Google)" : "Tiene web propia (según Google)",
            });
        } else cuenta.ok++;

        if (!aplicar) {
            console.log(`  ${p.negocio} · ${cerrado ? "CERRADO" : webPropia ? `WEB ${web}` : "sin web"} · ${tel} ${nacional}${sistema === "vivomenu" ? ` · delivery ${d.delivery} salón ${d.dineIn} precio ${d.priceLevel || "-"} · ${d.userRatingCount} reseñas` : ""}`);
            continue;
        }
        const { error } = await sb.from("prospectos").update(cambios).eq("id", p.id);
        if (error) console.error(`No se guardó ${p.negocio}: ${error.message}`);
    }
    console.log(JSON.stringify(cuenta));
}

main().catch((e) => { console.error(e); process.exit(1); });
