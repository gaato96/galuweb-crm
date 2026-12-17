import { NextResponse } from "next/server";
import { proyectosStore, clientesStore, archivosProyectoStore, solicitudesStore, logsProyectoStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { BUCKET, firmarSubida } from "@/lib/archivos-servidor";
import { aplicarRespuestas, esLogInterno } from "@/lib/proyecto-gestion";
import { hoyISO } from "@/lib/utils";
import { CATEGORIA_ARCHIVO_LABELS, type BriefProyecto, type CategoriaArchivo } from "@/lib/types";

// Todo lo que puede hacer el cliente desde su portal. Es público: el permiso es
// el link. Por eso cada acción parte del slug y solo toca ESE proyecto, y nunca
// se devuelven columnas privadas (accesos, notas internas, montos).

export const dynamic = "force-dynamic";

const texto = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const error = (mensaje: string, status = 400) => NextResponse.json({ error: mensaje }, { status });

const log = (proyecto_id: string, titulo: string, descripcion = "") =>
    logsProyectoStore.create({ proyecto_id, titulo, descripcion, fecha: hoyISO() }).catch(() => null);

export async function GET(_: Request, { params }: { params: { slug: string } }) {
    try {
        const proyecto = await proyectosStore.getPortal(params.slug);
        if (!proyecto || proyecto.es_interno) return error("no_existe", 404);
        const [cliente, archivos, solicitudes, logs] = await Promise.all([
            proyecto.cliente_id ? clientesStore.getPublico(proyecto.cliente_id) : null,
            archivosProyectoStore.getByProyecto(proyecto.id, true).catch(() => []),
            solicitudesStore.getByProyecto(proyecto.id).catch(() => []),
            logsProyectoStore.getByProyecto(proyecto.id).catch(() => []),
        ]);
        return NextResponse.json({
            proyecto: {
                ...proyecto,
                links: (proyecto.links || []).filter((l) => l.visible_cliente),
                brief: proyecto.brief?.estado === "borrador" ? null : proyecto.brief,
                formularios: (proyecto.formularios || []).filter((f) => f.estado !== "borrador"),
            },
            cliente,
            archivos,
            solicitudes,
            logs: logs.filter((l) => !esLogInterno(l.titulo)),
        }, { headers: { "cache-control": "private, no-store" } });
    } catch (e) {
        console.error("Portal:", e);
        return error("No se pudo cargar el portal", 500);
    }
}

export async function POST(req: Request, { params }: { params: { slug: string } }) {
    try {
        const b = await req.json();
        const proyecto = await proyectosStore.getPortal(params.slug);
        if (!proyecto || proyecto.es_interno) return error("no_existe", 404);

        switch (b.accion) {
            case "firmar":
                return NextResponse.json(await firmarSubida(`proyectos/${proyecto.id}`, texto(b.nombre, 200)));

            case "archivo": {
                // Solo se registra lo que se subió a la carpeta de este proyecto.
                const base = supabase.storage.from(BUCKET).getPublicUrl(`proyectos/${proyecto.id}/`).data.publicUrl;
                const url = texto(b.url, 600);
                if (!url.startsWith(base)) return error("Archivo no válido");
                const categoria = (b.categoria in CATEGORIA_ARCHIVO_LABELS ? b.categoria : "otro") as CategoriaArchivo;
                let solicitud_id: string | null = null;
                if (b.solicitud_id) {
                    const s = (await solicitudesStore.getByProyecto(proyecto.id)).find((x) => x.id === b.solicitud_id);
                    solicitud_id = s?.id ?? null;
                }
                await archivosProyectoStore.create({
                    proyecto_id: proyecto.id, nombre: texto(b.nombre, 200), url, categoria, solicitud_id,
                    subido_por: "cliente", visible_cliente: true, mime: texto(b.mime, 100), tamano: Number(b.tamano) || 0,
                });
                return NextResponse.json({ ok: true });
            }

            case "subidos":
                await log(proyecto.id, `El cliente subió ${Math.max(1, Number(b.cantidad) || 1)} archivo(s)`, texto(b.categoria, 60));
                return NextResponse.json({ ok: true });

            case "entregar": {
                const s = (await solicitudesStore.getByProyecto(proyecto.id)).find((x) => x.id === b.solicitud_id);
                if (!s) return error("Ese pedido ya no está disponible", 404);
                const comentario = texto(b.comentario, 4000);
                await solicitudesStore.update(s.id, { estado: "entregada", entregada_at: new Date().toISOString(), respuesta_cliente: comentario });
                await log(proyecto.id, `El cliente entregó: ${s.titulo}`, `${Number(b.archivos) || 0} archivo(s). ${comentario}`);
                return NextResponse.json({ ok: true });
            }

            case "formulario": {
                const local = b.local as BriefProyecto;
                if (!Array.isArray(local?.secciones)) return error("Respuestas no válidas");
                if (!["enviado", "completado"].includes(local.estado)) return error("Estado no válido");
                const esBrief = b.id === "brief";
                if (esBrief) {
                    if (!proyecto.brief || proyecto.brief.estado === "borrador") return error("El formulario ya no está disponible", 404);
                    await proyectosStore.updateSinRetorno(proyecto.id, { brief: aplicarRespuestas(proyecto.brief, local) });
                } else {
                    const lista = proyecto.formularios || [];
                    const f = lista.find((x) => x.id === b.id);
                    if (!f || f.estado === "borrador") return error("El formulario ya no está disponible", 404);
                    await proyectosStore.updateSinRetorno(proyecto.id, { formularios: lista.map((x) => (x.id === f.id ? aplicarRespuestas(x, local) : x)) });
                }
                if (b.enviado) {
                    const titulo = (proyecto.formularios || []).find((x) => x.id === b.id)?.titulo || "";
                    await log(proyecto.id, esBrief ? "El cliente completó el brief" : `El cliente completó el formulario: ${titulo}`, texto(b.resumen, 200));
                }
                return NextResponse.json({ ok: true });
            }

            case "figma": {
                const aprobado = b.aprobado === true;
                const comentarios = aprobado ? "Aprobado desde el portal." : texto(b.comentarios, 4000);
                if (!comentarios) return error("Contanos qué te gustaría cambiar");
                await proyectosStore.updateSinRetorno(proyecto.id, { figma_aprobado: aprobado, figma_comentarios: comentarios });
                await log(proyecto.id, aprobado ? "El cliente aprobó el diseño" : "El cliente pidió cambios en el diseño", comentarios);
                return NextResponse.json({ ok: true, comentarios });
            }

            case "ticket": {
                const asunto = texto(b.asunto, 200);
                if (!asunto || !proyecto.cliente_id) return error("Falta el asunto");
                const { error: e } = await supabase.from("tickets").insert({
                    cliente_id: proyecto.cliente_id, proyecto_id: proyecto.id, asunto, descripcion: texto(b.descripcion, 4000), prioridad: "media",
                });
                if (e) throw e;
                return NextResponse.json({ ok: true });
            }
        }
        return error("Acción desconocida");
    } catch (e) {
        console.error("Portal:", e);
        return error("No se pudo guardar. Probá de nuevo.", 500);
    }
}
