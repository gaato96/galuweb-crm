"use client";

// Métricas de venta — de cada 100 a los que se les escribe, cuántos contestan,
// cuántos se interesan y cuántos compran, por producto, y por qué se cae el resto.

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn, hoyISO } from "@/lib/utils";
import { mensajeError, prospectosStore } from "@/lib/store";
import { PRODUCTOS } from "@/lib/hoy";
import { sumarDias } from "@/lib/proyecto-gestion";
import { respondio } from "@/lib/prospeccion";
import { MOTIVOS_NO_SIGUIO, MOTIVO_DIJO_NO, motivoNoSiguio, noSiguio } from "@/lib/respuestas";
import type { Prospecto, TipoRespuesta } from "@/lib/types";

const PERIODOS = [
    { id: 30, label: "30 días" },
    { id: 90, label: "90 días" },
    { id: 0, label: "Todo" },
];

/** Contestó la recepción o "otra cosa" todavía no es interés. */
const ES_INTERES = new Set<TipoRespuesta>(["interesa", "dueno", "precio", "pensar", "mas_adelante", "llamada", "visita", "carta", "retomar"]);

const seIntereso = (p: Prospecto) =>
    p.estado === "cliente" || p.estado === "reunion" || noSiguio(p) ||
    (p.motivo_descarte !== MOTIVO_DIJO_NO && !!p.escaneo?.seguimiento && ES_INTERES.has(p.escaneo.seguimiento.tipo)) ||
    // Los de antes del 16/12: si se les pasó el precio, interesados estaban.
    (p.estado === "revision_enviada" && !p.escaneo?.seguimiento);

const pct = (n: number, de: number) => (de ? `${Math.round((n / de) * 1000) / 10}%`.replace(".", ",") : "—");

export default function MetricasPage() {
    const [prospectos, setProspectos] = useState<Prospecto[] | null>(null);
    const [error, setError] = useState("");
    const [dias, setDias] = useState(90);

    useEffect(() => {
        prospectosStore.getTrabajados().then(setProspectos).catch((e) => setError(mensajeError(e)));
    }, []);

    const productos = useMemo(() => {
        const desde = dias ? sumarDias(hoyISO(), -dias) : "";
        return PRODUCTOS.map((x) => {
            // Se cuenta por el día del primer mensaje: así cada tanda se compara con su propio resultado.
            const suyos = (prospectos || []).filter((p) => p.sistema === x.sistema && (p.fecha_envio || p.prueba_enviada_at?.slice(0, 10) || "") >= desde);
            const motivos = new Map<string, number>();
            for (const p of suyos) {
                let m = "";
                if (noSiguio(p)) {
                    const principal = motivoNoSiguio(p).split(" · ")[0];
                    m = MOTIVOS_NO_SIGUIO.includes(principal) ? principal : "Otro";
                } else if (p.motivo_descarte === MOTIVO_DIJO_NO) m = "Dijo que no de entrada";
                if (m) motivos.set(m, (motivos.get(m) || 0) + 1);
            }
            return {
                ...x,
                pasos: [
                    { label: "Contactados", n: suyos.length },
                    { label: "Contestaron", n: suyos.filter(respondio).length },
                    { label: "Se interesaron", n: suyos.filter(seIntereso).length },
                    { label: "Compraron", n: suyos.filter((p) => p.estado === "cliente").length },
                ],
                motivos: Array.from(motivos.entries()).sort((a, b) => b[1] - a[1]),
            };
        });
    }, [prospectos, dias]);

    if (error) return <p className="text-sm text-rose-300">{error}</p>;
    if (!prospectos) return <div className="flex justify-center py-20 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>;

    return (
        <div className="max-w-5xl mx-auto space-y-5 pb-16 animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">Métricas de venta</h1>
                    <p className="text-xs text-muted-foreground">Según el día en que se les escribió por primera vez</p>
                </div>
                <div className="flex gap-1.5">
                    {PERIODOS.map((x) => (
                        <button key={x.id} onClick={() => setDias(x.id)} aria-pressed={dias === x.id} className={cn("flex-1 sm:flex-none px-3 py-2 rounded-xl text-xs font-bold border", dias === x.id ? "bg-primary text-primary-foreground border-primary" : "bg-card text-muted-foreground border-border")}>
                            {x.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className="grid lg:grid-cols-3 gap-4 items-start">
                {productos.map((x) => {
                    const total = x.pasos[0].n;
                    return (
                        <section key={x.sistema} className="rounded-2xl border border-border bg-card p-4 space-y-4">
                            <h2 className="text-sm font-bold text-foreground">{x.label}</h2>
                            {total === 0 ? (
                                <p className="text-xs text-muted-foreground">No se le escribió a nadie en este período.</p>
                            ) : (
                                <ol className="space-y-3">
                                    {x.pasos.map((paso, i) => (
                                        <li key={paso.label} className="space-y-1">
                                            <div className="flex items-baseline justify-between gap-2 text-xs">
                                                <span className="text-muted-foreground">{paso.label}</span>
                                                <span className="tabular-nums text-foreground font-bold">
                                                    {paso.n}{i > 0 && <span className="text-muted-foreground font-normal"> · {pct(paso.n, total)}</span>}
                                                </span>
                                            </div>
                                            <div className="h-2 rounded-full bg-secondary overflow-hidden">
                                                <div className="h-full rounded-full bg-primary" style={{ width: `${paso.n ? Math.max(2, (paso.n / total) * 100) : 0}%` }} />
                                            </div>
                                        </li>
                                    ))}
                                </ol>
                            )}
                            {x.motivos.length > 0 && (
                                <div className="pt-3 border-t border-border space-y-1.5">
                                    <p className="text-xs font-bold text-foreground">Por qué no siguieron</p>
                                    {x.motivos.map(([m, n]) => (
                                        <p key={m} className="flex justify-between gap-2 text-xs text-muted-foreground"><span>{m}</span><span className="tabular-nums">{n}</span></p>
                                    ))}
                                </div>
                            )}
                            {total > 0 && total < 30 && <p className="text-[11px] text-muted-foreground">Con menos de 30 contactados, los porcentajes todavía no dicen mucho.</p>}
                        </section>
                    );
                })}
            </div>
        </div>
    );
}
