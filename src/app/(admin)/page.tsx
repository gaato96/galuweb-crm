"use client";

// Hoy — la pantalla de inicio: qué hay que hacer, en orden. Reemplaza al
// Dashboard, que sumaba los ingresos de toda la historia como "del mes" y no
// mostraba nada de prospección. La lista sale de lib/hoy.ts, igual que la campana
// y el mail de la mañana.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Briefcase, CheckCircle2, CheckSquare, ChevronRight, UserPlus } from "lucide-react";
import { cn, hoyISO } from "@/lib/utils";
import { leerHoy } from "@/lib/hoy-datos";
import { GRUPO_LABELS, ORDEN_GRUPOS, armarHoy, ritmoDelDia, type DatosHoy, type ItemHoy } from "@/lib/hoy";
import { cobrosPendientes, ingresoMensual, resumenMes, sumar, textoMontos } from "@/lib/finanzas";

const VISIBLES = 5;

const ACCIONES = [
    { href: "/tareas?new=true", label: "Nueva tarea", icon: CheckSquare },
    { href: "/clientes?new=true", label: "Nuevo cliente", icon: UserPlus },
    { href: "/proyectos?new=true", label: "Nuevo proyecto", icon: Briefcase },
];

function Grupo({ titulo, items }: { titulo: string; items: ItemHoy[] }) {
    const [todos, setTodos] = useState(false);
    const lista = todos ? items : items.slice(0, VISIBLES);
    return (
        <section className="rounded-2xl border border-border bg-card p-4 space-y-2">
            <h2 className="text-sm font-bold text-foreground flex items-center justify-between">
                {titulo}
                <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
            </h2>
            <ul className="divide-y divide-border">
                {lista.map((i) => (
                    <li key={i.id}>
                        <Link href={i.href} className="flex items-center gap-3 py-2.5 min-h-[48px] group">
                            <span className={cn("w-2 h-2 rounded-full shrink-0", i.urgente ? "bg-amber-400" : "bg-border")} aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold text-foreground line-clamp-2 [overflow-wrap:anywhere] group-hover:text-primary">{i.titulo}</span>
                                <span className="block text-xs text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]">{i.detalle}</span>
                            </span>
                            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                        </Link>
                    </li>
                ))}
            </ul>
            {items.length > VISIBLES && (
                <button onClick={() => setTodos(!todos)} className="w-full py-2 text-xs font-bold text-primary">
                    {todos ? "Ver menos" : `Ver los ${items.length}`}
                </button>
            )}
        </section>
    );
}

function Numero({ label, valor, detalle, href }: { label: string; valor: string; detalle: string; href: string }) {
    return (
        <Link href={href} className="rounded-2xl border border-border bg-card p-4 hover:border-primary/40 transition-colors min-w-0">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-lg sm:text-xl font-extrabold text-foreground tabular-nums [overflow-wrap:anywhere]">{valor}</p>
            <p className="text-[11px] text-muted-foreground">{detalle}</p>
        </Link>
    );
}

export default function HoyPage() {
    const [datos, setDatos] = useState<DatosHoy | null>(null);
    const [fallaron, setFallaron] = useState<string[]>([]);
    const hoy = hoyISO();

    useEffect(() => {
        leerHoy().then((r) => {
            setDatos(r.datos);
            setFallaron(r.fallaron);
        });
    }, []);

    const items = useMemo(() => (datos ? armarHoy(datos, hoy) : []), [datos, hoy]);

    if (!datos) {
        return (
            <div className="max-w-5xl mx-auto space-y-4 animate-pulse" aria-label="Cargando">
                <div className="h-16 rounded-2xl skeleton" />
                <div className="grid lg:grid-cols-2 gap-4">
                    {[0, 1, 2, 3].map((i) => <div key={i} className="h-48 rounded-2xl skeleton" />)}
                </div>
            </div>
        );
    }

    const ritmo = ritmoDelDia(datos.prospectos, hoy);
    const mes = resumenMes(datos.finanzas, hoy.slice(0, 7));
    const pendientes = cobrosPendientes(datos.finanzas);
    const vencidos = pendientes.filter((f) => f.fecha_cobro < hoy).length;
    const activos = datos.abonos.filter((a) => a.estado === "activo").length;
    const enCurso = datos.proyectos.filter((p) => p.estado === "activo" && !p.es_interno).length;
    const urgentes = items.filter((i) => i.urgente).length;
    const fecha = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });

    return (
        <div className="max-w-5xl mx-auto space-y-5 animate-fade-in pb-16">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                    <p className="text-xs text-muted-foreground first-letter:uppercase">{fecha}</p>
                    <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">
                        {items.length === 0 ? "No hay nada pendiente" : urgentes > 0 ? `${urgentes} ${urgentes === 1 ? "cosa" : "cosas"} para hacer ya` : "Lo de hoy"}
                    </h1>
                </div>
                <div className="flex gap-2">
                    {ACCIONES.map((a) => (
                        <Link key={a.href} href={a.href} className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-border bg-card text-xs font-semibold text-foreground hover:border-primary/40">
                            <a.icon className="w-3.5 h-3.5 shrink-0" /> {a.label}
                        </Link>
                    ))}
                </div>
            </div>

            {fallaron.length > 0 && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>No se pudo leer: {fallaron.join(", ")}. Lo demás está completo. <Link href="/configuracion" className="underline">Ver qué falta configurar</Link></span>
                </p>
            )}

            {/* Mensajes nuevos: cuántos van de los que tocan hoy */}
            <section className="grid grid-cols-3 gap-2 sm:gap-3">
                {ritmo.map((r) => (
                    <Link key={r.sistema} href={r.href} className="rounded-2xl border border-border bg-card p-3 sm:p-4 hover:border-primary/40 transition-colors space-y-2 min-w-0">
                        <p className="text-xs font-semibold text-muted-foreground truncate">{r.label}</p>
                        <p className="text-lg font-extrabold text-foreground tabular-nums">
                            {r.enviados}<span className="text-sm text-muted-foreground font-semibold"> / {r.cuota}</span>
                        </p>
                        <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (r.enviados / r.cuota) * 100)}%` }} />
                        </div>
                        <p className="text-[10px] sm:text-[11px] text-muted-foreground">{r.enviados >= r.cuota ? "Listo por hoy" : "mensajes nuevos"}</p>
                    </Link>
                ))}
            </section>

            {items.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center space-y-2">
                    <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-400" />
                    <p className="text-sm text-muted-foreground">Nadie espera respuesta y no hay cobros ni entregas para hoy.</p>
                </div>
            ) : (
                <div className="grid lg:grid-cols-2 gap-4 items-start">
                    {ORDEN_GRUPOS.map((g) => {
                        const suyos = items.filter((i) => i.grupo === g);
                        return suyos.length > 0 && <Grupo key={g} titulo={GRUPO_LABELS[g]} items={suyos} />;
                    })}
                </div>
            )}

            <section className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
                <Numero label="Cobrado este mes" valor={textoMontos(mes.cobrado)} detalle={`Gastos: ${textoMontos(mes.gastos)}`} href="/finanzas" />
                <Numero label="Por cobrar" valor={textoMontos(sumar(pendientes))} detalle={vencidos ? `${vencidos} vencido${vencidos > 1 ? "s" : ""}` : "Nada vencido"} href="/finanzas" />
                <Numero label="Abonos por mes" valor={textoMontos(ingresoMensual(datos.abonos), "ARS")} detalle={`${activos} activo${activos === 1 ? "" : "s"}`} href="/abonos" />
                <Numero label="Proyectos en curso" valor={String(enCurso)} detalle="de clientes" href="/proyectos" />
            </section>
        </div>
    );
}
