"use client";

// Abonos — quién paga todos los meses (mantenimiento, VivoMenu, Sarvo, hosting),
// cuánto y cuándo vence. "Cobrado" lo pasa a Finanzas y corre la fecha sola.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Loader2, MessageCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { cn, formatCurrency, hoyISO } from "@/lib/utils";
import { abonosStore, clientesStore, mensajeError } from "@/lib/store";
import { SERVICIO_LABELS, ingresoMensual, mensajeCobro, siguienteCobro, sumar, textoMontos } from "@/lib/finanzas";
import { diasEntre, sumarDias } from "@/lib/proyecto-gestion";
import { telefonoAWhatsapp } from "@/lib/prospeccion";
import { fechaCorta } from "@/lib/respuestas";
import type { Abono, Cliente, Moneda } from "@/lib/types";

type Borrador = Omit<Abono, "id" | "created_at">;

const vacio = (): Borrador => ({
    cliente_id: null, nombre: "", tel: "", servicio: "mantenimiento", monto: 0, moneda: "ARS", frecuencia: "mensual",
    proximo_cobro: hoyISO(), dia_cobro: null, estado: "activo", notas: "",
});

const ESTADO: Record<Abono["estado"], string> = { activo: "Activo", pausado: "Pausado", cancelado: "Dado de baja" };
const inputCls = "w-full px-3 py-2.5 rounded-lg bg-background border border-border text-sm text-foreground";
const btnCls = "inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl border text-xs font-bold disabled:opacity-50";

function Campo({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
    return (
        <label className={cn("block space-y-1 text-[11px] text-muted-foreground", className)}>
            <span>{label}</span>
            {children}
        </label>
    );
}

export default function AbonosPage() {
    const [abonos, setAbonos] = useState<Abono[]>([]);
    const [clientes, setClientes] = useState<Cliente[]>([]);
    const [estado, setEstado] = useState<"cargando" | "ok" | string>("cargando");
    const [form, setForm] = useState<{ id: string | null; datos: Borrador } | null>(null);
    const [ocupado, setOcupado] = useState<string | null>(null);
    const hoy = hoyISO();

    const cargar = useCallback(async () => {
        try {
            const [a, c] = await Promise.all([abonosStore.getAll(), clientesStore.getAll()]);
            setAbonos(a);
            setClientes(c);
            setEstado("ok");
        } catch (e) {
            setEstado(mensajeError(e));
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const activos = useMemo(() => abonos.filter((a) => a.estado === "activo"), [abonos]);
    const otros = abonos.filter((a) => a.estado !== "activo");
    const vencidos = activos.filter((a) => a.proximo_cobro < hoy);
    const semana = activos.filter((a) => a.proximo_cobro >= hoy && a.proximo_cobro <= sumarDias(hoy, 7));
    /** Tenían tildado "Abona mantenimiento" en Clientes, que no guardaba monto ni fecha. */
    const sinAbono = clientes.filter((c) => c.mantenimiento_mensual && !abonos.some((a) => a.cliente_id === c.id));

    const guardar = async () => {
        if (!form) return;
        const d = form.datos;
        if (!d.nombre.trim()) { toast.error("Poné a quién se le cobra"); return; }
        if (!(d.monto > 0)) { toast.error("Poné el monto"); return; }
        if (!d.proximo_cobro) { toast.error("Poné cuándo vence"); return; }
        const datos = { ...d, nombre: d.nombre.trim(), dia_cobro: Number(d.proximo_cobro.slice(8)) };
        setOcupado("form");
        try {
            if (form.id) await abonosStore.update(form.id, datos);
            else await abonosStore.create(datos);
            toast.success(form.id ? "Abono actualizado" : "Abono cargado");
            setForm(null);
            await cargar();
        } catch (e) {
            toast.error(mensajeError(e));
        } finally {
            setOcupado(null);
        }
    };

    const cobrar = async (a: Abono) => {
        setOcupado(a.id);
        try {
            const nuevo = await abonosStore.cobrar(a);
            setAbonos((l) => l.map((x) => (x.id === a.id ? nuevo : x)));
            toast.success(`${a.nombre}: cobrado y anotado en Finanzas. El próximo es el ${fechaCorta(nuevo.proximo_cobro)}`);
        } catch (e) {
            toast.error(mensajeError(e));
        } finally {
            setOcupado(null);
        }
    };

    const avisar = (a: Abono) => {
        const texto = mensajeCobro(a, hoy);
        const tel = telefonoAWhatsapp(a.tel);
        if (tel) window.open(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
        else {
            navigator.clipboard.writeText(texto).catch(() => {});
            toast.info("No tiene teléfono cargado: el mensaje quedó copiado");
        }
    };

    const borrar = async (a: Abono) => {
        if (!confirm(`¿Eliminar el abono de ${a.nombre}? Lo ya cobrado queda en Finanzas. Si dejó de pagar, es mejor marcarlo como "Dado de baja".`)) return;
        try {
            await abonosStore.delete(a.id);
            setAbonos((l) => l.filter((x) => x.id !== a.id));
            setForm(null);
            toast.success("Abono eliminado");
        } catch (e) {
            toast.error(mensajeError(e));
        }
    };

    const abrirNuevo = (c?: Cliente) => setForm({ id: null, datos: { ...vacio(), ...(c ? { cliente_id: c.id, nombre: c.nombre, tel: c.tel, notas: c.negocio } : {}) } });
    const cambiar = (x: Partial<Borrador>) => setForm((f) => f && { ...f, datos: { ...f.datos, ...x } });

    if (estado === "cargando") return <div className="flex justify-center py-20 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>;
    if (estado !== "ok") {
        return (
            <div className="max-w-xl mx-auto rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 space-y-2 text-sm text-amber-100">
                <p className="font-bold">Falta un paso para usar Abonos</p>
                <p>Hay que correr <code className="text-xs">supabase/migrations/20261217_1_modulos_nuevos.sql</code> en Supabase.</p>
                <p className="text-xs opacity-70">{estado}</p>
            </div>
        );
    }

    const tarjeta = (a: Abono) => {
        const dias = diasEntre(hoy, a.proximo_cobro);
        const activo = a.estado === "activo";
        return (
            <li key={a.id} className={cn("rounded-2xl border bg-card p-4 space-y-3", activo && dias < 0 ? "border-rose-500/40" : "border-border", !activo && "opacity-70")}>
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-sm font-bold text-foreground [overflow-wrap:anywhere]">{a.nombre}</p>
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{SERVICIO_LABELS[a.servicio]}{a.notas ? ` · ${a.notas}` : ""}</p>
                    </div>
                    <div className="text-right shrink-0">
                        <p className="text-sm font-extrabold text-foreground tabular-nums">{formatCurrency(Number(a.monto), a.moneda)}</p>
                        <p className="text-[11px] text-muted-foreground">{a.frecuencia === "anual" ? "por año" : "por mes"}</p>
                    </div>
                </div>
                <p className={cn("text-xs", activo && dias < 0 ? "text-rose-300 font-bold" : activo && dias <= 3 ? "text-amber-300" : "text-muted-foreground")}>
                    {!activo ? ESTADO[a.estado]
                        : dias < 0 ? `Venció el ${fechaCorta(a.proximo_cobro)}, hace ${-dias} día${dias === -1 ? "" : "s"}`
                        : dias === 0 ? "Vence hoy" : `Vence el ${fechaCorta(a.proximo_cobro)}, en ${dias} día${dias === 1 ? "" : "s"}`}
                </p>
                <div className="flex flex-wrap gap-2">
                    {activo && (
                        <>
                            <button onClick={() => cobrar(a)} disabled={ocupado === a.id} className={cn(btnCls, "flex-1 bg-emerald-600 border-emerald-500 text-white")}>
                                {ocupado === a.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Cobrado
                            </button>
                            <button onClick={() => avisar(a)} className={cn(btnCls, "flex-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-300")}>
                                <MessageCircle className="w-4 h-4" /> Avisarle
                            </button>
                        </>
                    )}
                    <button onClick={() => setForm({ id: a.id, datos: { ...a } })} aria-label={`Editar el abono de ${a.nombre}`} className={cn(btnCls, "border-border text-muted-foreground")}>
                        <Pencil className="w-4 h-4" />
                    </button>
                </div>
            </li>
        );
    };

    return (
        <div className="max-w-5xl mx-auto space-y-5 pb-20 animate-fade-in">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">Abonos</h1>
                    <p className="text-xs text-muted-foreground">Lo que entra todos los meses</p>
                </div>
                <button onClick={() => abrirNuevo()} className={cn(btnCls, "bg-primary border-primary text-primary-foreground")}>
                    <Plus className="w-4 h-4" /> Nuevo abono
                </button>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {[
                    ["Por mes", textoMontos(ingresoMensual(abonos), "ARS"), `${activos.length} activo${activos.length === 1 ? "" : "s"}`],
                    ["Vencido", textoMontos(sumar(vencidos), "ARS"), `${vencidos.length} sin cobrar`],
                    ["Próximos 7 días", textoMontos(sumar(semana), "ARS"), `${semana.length} por vencer`],
                ].map(([l, v, d]) => (
                    <div key={l} className="rounded-2xl border border-border bg-card p-3 sm:p-4 min-w-0">
                        <p className="text-[11px] text-muted-foreground">{l}</p>
                        <p className="text-sm sm:text-xl font-extrabold text-foreground tabular-nums [overflow-wrap:anywhere]">{v}</p>
                        <p className="text-[11px] text-muted-foreground">{d}</p>
                    </div>
                ))}
            </div>

            {sinAbono.length > 0 && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
                    <p className="text-xs text-amber-200">Tienen tildado &ldquo;Abona mantenimiento&rdquo; pero falta cargar cuánto y cuándo:</p>
                    <div className="flex flex-wrap gap-2">
                        {sinAbono.map((c) => (
                            <button key={c.id} onClick={() => abrirNuevo(c)} className={cn(btnCls, "border-amber-500/40 text-amber-200")}>
                                <Plus className="w-3.5 h-3.5" /> {c.negocio || c.nombre}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {abonos.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
                    Todavía no hay abonos. Cuando un prospecto pase a cliente de VivoMenu o Sarvo se cargan solos.
                </div>
            ) : (
                <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">{activos.map(tarjeta)}</ul>
            )}
            {otros.length > 0 && (
                <details>
                    <summary className="text-xs text-muted-foreground cursor-pointer py-2">Pausados y dados de baja ({otros.length})</summary>
                    <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-2">{otros.map(tarjeta)}</ul>
                </details>
            )}

            {form && (
                <div className="fixed inset-0 z-50 !m-0 flex items-end sm:items-center justify-center bg-black/70 sm:p-4" onClick={() => setForm(null)}>
                    <div role="dialog" aria-modal="true" aria-label={form.id ? "Editar abono" : "Nuevo abono"} onClick={(e) => e.stopPropagation()} className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-border bg-card p-4 space-y-3">
                        <div className="flex items-center justify-between">
                            <p className="text-base font-extrabold text-foreground">{form.id ? "Editar abono" : "Nuevo abono"}</p>
                            <button onClick={() => setForm(null)} aria-label="Cerrar" className="p-2 text-muted-foreground"><X className="w-5 h-5" /></button>
                        </div>
                        <Campo label="Cliente">
                            <select
                                value={form.datos.cliente_id || ""}
                                onChange={(e) => {
                                    const c = clientes.find((x) => x.id === e.target.value);
                                    cambiar(c ? { cliente_id: c.id, nombre: c.nombre, tel: c.tel, notas: form.datos.notas || c.negocio } : { cliente_id: null });
                                }}
                                className={inputCls}
                            >
                                <option value="">No está en Clientes</option>
                                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.negocio ? ` — ${c.negocio}` : ""}</option>)}
                            </select>
                        </Campo>
                        <div className="grid grid-cols-2 gap-2">
                            <Campo label="Nombre"><input value={form.datos.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} className={inputCls} /></Campo>
                            <Campo label="WhatsApp"><input value={form.datos.tel} inputMode="tel" onChange={(e) => cambiar({ tel: e.target.value })} className={inputCls} /></Campo>
                            <Campo label="Servicio">
                                <select value={form.datos.servicio} onChange={(e) => cambiar({ servicio: e.target.value as Abono["servicio"] })} className={inputCls}>
                                    {Object.entries(SERVICIO_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                            </Campo>
                            <Campo label="Se cobra">
                                <select value={form.datos.frecuencia} onChange={(e) => cambiar({ frecuencia: e.target.value as Abono["frecuencia"] })} className={inputCls}>
                                    <option value="mensual">Todos los meses</option>
                                    <option value="anual">Una vez por año</option>
                                </select>
                            </Campo>
                            <Campo label="Monto"><input type="number" inputMode="decimal" min={0} value={form.datos.monto || ""} onChange={(e) => cambiar({ monto: Number(e.target.value) })} className={inputCls} /></Campo>
                            <Campo label="Moneda">
                                <select value={form.datos.moneda} onChange={(e) => cambiar({ moneda: e.target.value as Moneda })} className={inputCls}>
                                    <option value="ARS">Pesos</option>
                                    <option value="USD">Dólares</option>
                                </select>
                            </Campo>
                            <Campo label="Próximo cobro"><input type="date" value={form.datos.proximo_cobro} onChange={(e) => cambiar({ proximo_cobro: e.target.value })} className={inputCls} /></Campo>
                            <Campo label="Estado">
                                <select value={form.datos.estado} onChange={(e) => cambiar({ estado: e.target.value as Abono["estado"] })} className={inputCls}>
                                    {Object.entries(ESTADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                            </Campo>
                        </div>
                        <Campo label="Nota"><input value={form.datos.notas} onChange={(e) => cambiar({ notas: e.target.value })} placeholder="Ej: el nombre del negocio" className={inputCls} /></Campo>
                        {form.datos.proximo_cobro && (
                            <p className="text-[11px] text-muted-foreground">
                                Después de ese, el siguiente vence el {fechaCorta(siguienteCobro({ ...form.datos, dia_cobro: Number(form.datos.proximo_cobro.slice(8)) }))}.
                            </p>
                        )}
                        <div className="flex gap-2 pt-1">
                            {form.id && (
                                <button onClick={() => borrar(abonos.find((a) => a.id === form.id)!)} aria-label="Eliminar" className={cn(btnCls, "border-border text-rose-300")}>
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            )}
                            <button onClick={guardar} disabled={ocupado === "form"} className={cn(btnCls, "flex-1 bg-primary border-primary text-primary-foreground")}>
                                {ocupado === "form" ? "Guardando…" : "Guardar"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
