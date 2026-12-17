// Lo que usa el portal del cliente, que no tiene sesión del CRM: todo pasa por
// /api/portal/[slug], que solo deja tocar ese proyecto.

import { subirFirmado } from "./store";
import type { ArchivoProyecto, BriefProyecto, CategoriaArchivo, LogProyecto, Proyecto, SolicitudProyecto } from "./types";

export interface DatosPortal {
    proyecto: Proyecto;
    cliente: { id: string; nombre: string; negocio: string } | null;
    archivos: ArchivoProyecto[];
    solicitudes: SolicitudProyecto[];
    logs: LogProyecto[];
}

const ruta = (slug: string) => `/api/portal/${encodeURIComponent(slug)}`;

async function accion<T = { ok: true }>(slug: string, cuerpo: Record<string, unknown>): Promise<T> {
    const res = await fetch(ruta(slug), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "No se pudo guardar");
    return json as T;
}

export const portalApi = {
    /** null = no existe ese proyecto. */
    cargar: async (slug: string): Promise<DatosPortal | null> => {
        const res = await fetch(ruta(slug), { cache: "no-store" });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error("No se pudo cargar el portal");
        return res.json();
    },
    /** Sube el archivo y lo deja registrado. Devuelve su URL. */
    subir: async (slug: string, file: File, categoria: CategoriaArchivo, solicitud_id: string | null = null): Promise<string> => {
        const firma = await accion<{ ruta: string; token: string; url: string }>(slug, { accion: "firmar", nombre: file.name });
        await subirFirmado(firma, file);
        await accion(slug, { accion: "archivo", nombre: file.name, url: firma.url, categoria, solicitud_id, mime: file.type, tamano: file.size });
        return firma.url;
    },
    avisarSubida: (slug: string, cantidad: number, categoria: string) => accion(slug, { accion: "subidos", cantidad, categoria }),
    entregar: (slug: string, solicitud_id: string, comentario: string, archivos: number) => accion(slug, { accion: "entregar", solicitud_id, comentario, archivos }),
    guardarFormulario: (slug: string, id: string, local: BriefProyecto, enviado = false, resumen = "") =>
        accion(slug, { accion: "formulario", id, local, enviado, resumen }),
    figma: (slug: string, aprobado: boolean, comentarios: string) => accion<{ comentarios: string }>(slug, { accion: "figma", aprobado, comentarios }),
    ticket: (slug: string, asunto: string, descripcion: string) => accion(slug, { accion: "ticket", asunto, descripcion }),
};
