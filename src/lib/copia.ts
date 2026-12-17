import { supabase } from "./supabase";
import { hoyISO } from "./utils";

// La copia de seguridad: todas las tablas en un solo JSON. Solo se usa en el servidor.

const TABLAS = [
    "clientes", "proyectos", "tareas", "cotizaciones", "finanzas", "abonos", "configuracion", "ideas", "infraestructura", "tickets",
    "recursos", "briefs", "logs_proyecto", "proyecto_archivos", "proyecto_solicitudes", "listas_prospeccion", "prospectos",
];
const PAGINA = 1000;
const COPIAS_A_GUARDAR = 8;

export async function armarCopia() {
    const tablas: Record<string, unknown[]> = {};
    const fallaron: string[] = [];
    for (const t of TABLAS) {
        const filas: unknown[] = [];
        const orden = t === "configuracion" ? "clave" : "id";
        for (let desde = 0; ; desde += PAGINA) {
            const { data, error } = await supabase.from(t).select("*").order(orden).range(desde, desde + PAGINA - 1);
            if (error) { fallaron.push(`${t}: ${error.message}`); break; }
            filas.push(...(data || []));
            if (!data || data.length < PAGINA) break;
        }
        tablas[t] = filas;
    }
    return { fecha: new Date().toISOString(), fallaron, tablas };
}

/** La deja en el bucket privado y borra las más viejas. Devuelve el nombre del archivo. */
export async function guardarCopia(): Promise<string> {
    const copia = await armarCopia();
    if (copia.fallaron.length) console.error("Copia incompleta:", copia.fallaron);
    const nombre = `crm-${hoyISO()}.json`;
    const { error } = await supabase.storage.from("copias").upload(nombre, JSON.stringify(copia), { upsert: true, contentType: "application/json" });
    if (error) throw error;
    const { data } = await supabase.storage.from("copias").list("", { limit: 100, sortBy: { column: "name", order: "desc" } });
    const viejas = (data || []).filter((f) => /^crm-.*\.json$/.test(f.name)).slice(COPIAS_A_GUARDAR).map((f) => f.name);
    if (viejas.length) await supabase.storage.from("copias").remove(viejas);
    return nombre;
}
