import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_SESION, tokenValido } from "@/lib/auth";
import { clientesStore, finanzasStore, mensajeError } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { crearProyectoCompleto, registrarLog } from "@/lib/proyecto-acciones";
import { sumarMeses } from "@/lib/proyecto-gestion";
import { cotizacionPublica, estaVencida, TOKEN_VALIDO } from "@/lib/cotizacion-publica";
import { hoyISO } from "@/lib/utils";
import type { Cotizacion } from "@/lib/types";

// Lo que hace el cliente desde el link de su cotización: abrirla, consultar o
// aceptarla. Es público; el permiso es el token, que no se puede adivinar.

export const dynamic = "force-dynamic";

const error = (mensaje: string, status = 400) => NextResponse.json({ error: mensaje }, { status });

/** El proyecto y los cobros, con el plan de pago que el cliente vio y aceptó. */
async function armarProyecto(q: Cotizacion) {
    const { data: ya } = await supabase.from("proyectos").select("id").eq("cotizacion_id", q.id).limit(1);
    if (ya?.length) return;

    const cliente = await clientesStore.getById(q.cliente_id);
    const hoy = hoyISO();
    const total = Number(q.total) || 0;
    const tramos = (q.plan_pago || []).filter((t) => Number(t.monto) > 0);
    const suman = Math.abs(tramos.reduce((s, t) => s + Number(t.monto), 0) - total) < 0.01;
    const conTramos = tramos.length > 0 && suman;

    const { proyecto } = await crearProyectoCompleto({
        nombre: `${cliente?.negocio || cliente?.nombre || "Cliente"} - Web`,
        tipo_proyecto: q.tipo_cotizacion === "webapp" ? "webapp" : "landing",
        cliente,
        descripcion: "",
        fecha_inicio: hoy,
        fecha_entrega: null,
        monto_total: total,
        moneda: q.moneda || "USD",
        cotizacion_id: q.id,
        plan: conTramos ? null : { anticipoPct: 50, cuotas: 1, fechaPrimerCobro: hoy, anticipoCobrado: false },
        cargarChecklist: true,
    });
    if (conTramos) {
        await finanzasStore.createBulk(tramos.map((t, i) => ({
            proyecto_id: proyecto.id, monto: Number(t.monto), moneda: q.moneda || "USD", tipo: "ingreso" as const,
            descripcion: `${proyecto.nombre} — ${t.cuando}`, cuotas_totales: tramos.length, cuota_actual: i + 1,
            // "Contra entrega" no tiene fecha: se pone un mes por tramo y se corrige en el proyecto.
            fecha_cobro: sumarMeses(hoy, i), cobrado: false, fecha_cobrado: null, es_recurrente: false, grupo_cuota: q.id,
        })));
    }
    await registrarLog(proyecto.id, "El cliente aceptó la cotización desde el link", "Revisá el tipo de proyecto, la fecha de entrega y las fechas de cobro.");
}

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
    try {
        if (!TOKEN_VALIDO.test(params.token)) return error("No existe esa cotización", 404);
        const b = await req.json();
        const q = await cotizacionPublica(params.token);
        if (!q) return error("No existe esa cotización", 404);

        if (b.accion === "vista") {
            // Cuando la abrís vos desde el CRM no cuenta.
            const secreto = process.env.CRM_PASSWORD;
            if (secreto && (await tokenValido(req.cookies.get(COOKIE_SESION)?.value, secreto))) return NextResponse.json({ ok: true });
            await supabase.from("cotizaciones").update({ vistas: (q.vistas || 0) + 1, vista_at: new Date().toISOString() }).eq("id", q.id);
            return NextResponse.json({ ok: true });
        }

        if (b.accion === "consultar") {
            const texto = String(b.texto || "").trim().slice(0, 2000);
            if (!texto) return error("Escribí tu consulta");
            const previo = (q.respuesta_cliente || "").slice(-8000);
            const { error: e } = await supabase
                .from("cotizaciones")
                .update({ respuesta_cliente: `${previo ? `${previo}\n` : ""}${hoyISO().split("-").reverse().slice(0, 2).join("/")}: ${texto.replace(/\s+/g, " ")}` })
                .eq("id", q.id);
            if (e) throw e;
            return NextResponse.json({ ok: true });
        }

        if (b.accion === "aceptar") {
            const nombre = String(b.nombre || "").trim().slice(0, 120);
            if (!nombre) return error("Poné tu nombre");
            if (q.estado === "aceptada") return NextResponse.json({ ok: true });
            if (estaVencida(q)) return error("Esta cotización venció. Escribinos y la actualizamos.", 409);
            // La condición del estado hace que dos toques seguidos no la acepten dos veces.
            const { data, error: e } = await supabase
                .from("cotizaciones")
                .update({ estado: "aceptada", aceptada_at: new Date().toISOString(), aceptada_por: nombre })
                .eq("id", q.id).eq("estado", "enviada")
                .select();
            if (e) throw e;
            if (data?.length) {
                // La aceptación ya quedó guardada: si falla el armado, no se le muestra un error al cliente.
                await armarProyecto(data[0] as Cotizacion).catch((x) => console.error("Cotización aceptada, pero no se armó el proyecto:", mensajeError(x)));
            }
            return NextResponse.json({ ok: true });
        }
        return error("Acción desconocida");
    } catch (e) {
        console.error("Cotización pública:", e);
        return error("No se pudo guardar. Probá de nuevo.", 500);
    }
}
