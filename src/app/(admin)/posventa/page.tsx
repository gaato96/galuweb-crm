"use client";

// Posventa — a los 7 días de entregar, la reseña; a los 30, un referido; a los
// 90, el mantenimiento. Los pasos y los mensajes están en lib/posventa.ts.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { cn, hoyISO } from "@/lib/utils";
import { clientesStore, mensajeError, proyectosStore } from "@/lib/store";
import { PASOS_POSVENTA, fechaEntregado, mensajePosventa, proximoToque, type ToquePosventa } from "@/lib/posventa";
import { telefonoAWhatsapp } from "@/lib/prospeccion";
import { fechaCorta } from "@/lib/respuestas";
import { useConfigVentas } from "@/components/prospeccion/use-config-ventas";
import type { Cliente, PasoPosventa, Proyecto } from "@/lib/types";

const btnCls = "inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl border text-xs font-bold";

export default function PosventaPage() {
    const [proyectos, setProyectos] = useState<Proyecto[]>([]);
    const [clientes, setClientes] = useState<Cliente[]>([]);
    const [cargando, setCargando] = useState(true);
    const { config } = useConfigVentas();
    const hoy = hoyISO();

    useEffect(() => {
        Promise.all([proyectosStore.getAll(), clientesStore.getAll()])
            .then(([p, c]) => { setProyectos(p); setClientes(c); })
            .catch((e) => toast.error(mensajeError(e)))
            .finally(() => setCargando(false));
    }, []);

    const filas = useMemo(
        () => proyectos
            .map((p) => ({ p, toque: proximoToque(p, hoy), c: clientes.find((x) => x.id === p.cliente_id) || null }))
            .filter((x): x is { p: Proyecto; toque: ToquePosventa; c: Cliente | null } => !!x.toque)
            .sort((a, b) => a.toque.fecha.localeCompare(b.toque.fecha)),
        [proyectos, clientes, hoy]
    );
    const tocan = filas.filter((f) => f.toque.toca);
    const proximos = filas.filter((f) => !f.toque.toca);

    const marcar = async (p: Proyecto, paso: PasoPosventa) => {
        const posventa = { ...(p.posventa || {}), [paso]: hoy };
        setProyectos((l) => l.map((x) => (x.id === p.id ? { ...x, posventa } : x)));
        try {
            const r = await proyectosStore.update(p.id, { posventa });
            // Sin la migración el dato no se guarda: hay que decirlo, o mañana vuelve a aparecer.
            if (!r.posventa?.[paso]) toast.warning("No quedó guardado: falta correr la migración de los módulos nuevos (Configuración)");
        } catch (e) {
            setProyectos((l) => l.map((x) => (x.id === p.id ? p : x)));
            toast.error(mensajeError(e));
        }
    };

    const enviar = (p: Proyecto, c: Cliente | null, paso: PasoPosventa) => {
        const texto = mensajePosventa(paso, p, c, config.link_resena);
        const tel = telefonoAWhatsapp(c?.tel || "");
        if (tel) window.open(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
        else {
            navigator.clipboard.writeText(texto).catch(() => {});
            toast.info("No tiene teléfono cargado: el mensaje quedó copiado");
        }
        marcar(p, paso);
    };

    if (cargando) return <div className="flex justify-center py-20 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>;

    return (
        <div className="max-w-2xl mx-auto space-y-5 pb-20 animate-fade-in">
            <div>
                <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">Posventa</h1>
                <p className="text-xs text-muted-foreground">
                    Desde que marcás un proyecto como finalizado: {PASOS_POSVENTA.map((x) => `a los ${x.dias} días, ${x.label.charAt(0).toLowerCase()}${x.label.slice(1)}`).join("; ")}.
                </p>
            </div>

            {!config.link_resena && (
                <p className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
                    Cargá en <Link href="/configuracion" className="text-primary font-bold">Configuración</Link> el link para dejarte una reseña en Google, así el mensaje lo lleva.
                </p>
            )}

            {tocan.length === 0 && (
                <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No hay nadie a quien escribirle hoy.</div>
            )}
            {tocan.map(({ p, toque, c }) => (
                <article key={p.id} className="rounded-2xl border border-border bg-card p-4 space-y-3">
                    <div>
                        <p className="text-sm font-bold text-foreground">{toque.label}</p>
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                            {p.nombre}{c ? ` · ${c.nombre}` : ""} · entregado el {fechaCorta(fechaEntregado(p)!)}
                        </p>
                    </div>
                    <p className="text-xs leading-relaxed text-foreground/90 whitespace-pre-line [overflow-wrap:anywhere]">{mensajePosventa(toque.paso, p, c, config.link_resena)}</p>
                    <div className="grid grid-cols-2 gap-2">
                        <button onClick={() => enviar(p, c, toque.paso)} className={cn(btnCls, "bg-emerald-600 border-emerald-500 text-white")}>
                            <MessageCircle className="w-4 h-4" /> Enviar
                        </button>
                        <button onClick={() => marcar(p, toque.paso)} className={cn(btnCls, "border-border text-muted-foreground")}>
                            <Check className="w-4 h-4" /> Ya está, saltear
                        </button>
                    </div>
                </article>
            ))}

            {proximos.length > 0 && (
                <section className="rounded-2xl border border-border bg-card/40 p-4 space-y-3">
                    <h2 className="text-xs font-bold text-muted-foreground">Los que vienen</h2>
                    {proximos.map(({ p, toque }) => (
                        <div key={p.id} className="flex items-center justify-between gap-3 text-xs">
                            <span className="text-foreground [overflow-wrap:anywhere]">{p.nombre}<span className="block text-muted-foreground">{toque.label}</span></span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">{fechaCorta(toque.fecha)}</span>
                        </div>
                    ))}
                </section>
            )}
        </div>
    );
}
