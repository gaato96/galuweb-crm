"use client";

// "Pasó a cliente": crea el cliente y, en el mismo paso, lo que compró — el
// proyecto con su plan de cobro y sus tareas, el abono, o las dos cosas.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { cn, formatCurrency, hoyISO } from "@/lib/utils";
import { abonosStore, mensajeError, prospectosStore } from "@/lib/store";
import { crearProyectoCompleto } from "@/lib/proyecto-acciones";
import { sumarDias } from "@/lib/proyecto-gestion";
import { precioAloj } from "@/lib/alojamientos-mensajes";
import { configVentas } from "@/lib/config-mensajes";
import { nombreCorto } from "@/lib/turnos";
import { TIPO_PROYECTO_LABELS, type Abono, type Moneda, type Prospecto, type TipoProyecto } from "@/lib/types";
import { Boton } from "./celular";

/** "$290.000" → 290000. Es una ayuda para arrancar: el número queda editable. */
const aNumero = (precio: string) => Number((precio.match(/\d[\d.]*/)?.[0] || "").replace(/\./g, "")) || 0;
const aMoneda = (precio: string): Moneda => (/us[d$]|d[oó]lar/i.test(precio) ? "USD" : "ARS");

const inputCls = "w-full px-3 py-2.5 rounded-lg bg-background border border-border text-sm text-foreground";

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <label className="block space-y-1 text-[11px] text-muted-foreground">
            <span>{label}</span>
            {children}
        </label>
    );
}

function SelectMoneda({ valor, onCambio }: { valor: Moneda; onCambio: (m: Moneda) => void }) {
    return (
        <Campo label="Moneda">
            <select value={valor} onChange={(e) => onCambio(e.target.value as Moneda)} className={inputCls}>
                <option value="ARS">Pesos</option>
                <option value="USD">Dólares</option>
            </select>
        </Campo>
    );
}

export function CierreVenta({ p, onCerrar, onListo }: { p: Prospecto; onCerrar: () => void; onListo: () => void }) {
    const router = useRouter();
    const hoy = hoyISO();
    const esVivo = p.sistema === "vivomenu";
    const esSarvo = p.sistema === "odontologia";
    const esWeb = !esVivo && !esSarvo;
    const precio = p.sistema === "alojamientos" ? precioAloj() : esVivo ? configVentas().precios.vivomenu : esSarvo ? configVentas().precios.turnos : "";
    const [guardando, setGuardando] = useState(false);
    /** Lo que ya quedó guardado, para que un reintento no lo duplique. */
    const [hecho, setHecho] = useState({ proyecto: "", abono: false });
    const [nombre, setNombre] = useState(p.contacto_nombre || nombreCorto(p.negocio));

    const [conProyecto, setConProyecto] = useState(esWeb);
    const [proy, setProy] = useState({
        tipo: "landing" as TipoProyecto, monto: esWeb ? aNumero(precio) : 0, moneda: aMoneda(precio),
        anticipo: 50, cuotas: 1, cobrado: false, entrega: sumarDias(hoy, 21),
    });

    const [conAbono, setConAbono] = useState(!esWeb);
    const [abono, setAbono] = useState({
        servicio: (esVivo ? "vivomenu" : esSarvo ? "sarvo" : "mantenimiento") as Abono["servicio"],
        monto: esWeb ? 0 : aNumero(precio), moneda: aMoneda(precio),
        // VivoMenu: 15 días de prueba. Sarvo: el primer mes es gratis.
        primero: sumarDias(hoy, esVivo ? 15 : 30),
    });

    const guardar = async () => {
        if (!nombre.trim()) { toast.error("Poné el nombre del cliente"); return; }
        if (conProyecto && !(proy.monto > 0)) { toast.error("Poné cuánto le cobrás por la página"); return; }
        if (conAbono && !(abono.monto > 0)) { toast.error("Poné cuánto paga por mes"); return; }
        setGuardando(true);
        const ya = { ...hecho };
        try {
            const cliente = await prospectosStore.convertirACliente({ ...p, contacto_nombre: nombre.trim() });
            if (conProyecto && !ya.proyecto) {
                const r = await crearProyectoCompleto({
                    nombre: `${nombreCorto(p.negocio)} - Web`, tipo_proyecto: proy.tipo, cliente, descripcion: "",
                    fecha_inicio: hoy, fecha_entrega: proy.entrega || null, monto_total: proy.monto, moneda: proy.moneda, cotizacion_id: null,
                    plan: { anticipoPct: proy.anticipo, cuotas: proy.cuotas, fechaPrimerCobro: hoy, anticipoCobrado: proy.cobrado },
                    cargarChecklist: true,
                });
                ya.proyecto = r.proyecto.id;
                r.avisos.forEach((a) => toast.warning(a));
            }
            if (conAbono && !ya.abono) {
                await abonosStore.create({
                    cliente_id: cliente.id, nombre: nombre.trim(), tel: p.telefono_wa || p.telefono, servicio: abono.servicio,
                    monto: abono.monto, moneda: abono.moneda, frecuencia: "mensual", proximo_cobro: abono.primero,
                    dia_cobro: Number(abono.primero.slice(8)), estado: "activo", notas: nombreCorto(p.negocio),
                });
                ya.abono = true;
            }
            toast.success(
                `${nombreCorto(p.negocio)} ya es cliente`,
                ya.proyecto ? { action: { label: "Ver proyecto", onClick: () => router.push(`/proyectos/${ya.proyecto}`) }, duration: 10000 } : undefined
            );
            onListo();
            onCerrar();
        } catch (e) {
            setHecho(ya);
            toast.error(`Quedó a medias. Tocá Guardar de nuevo y sigue donde estaba: ${mensajeError(e)}`, { duration: 12000 });
        } finally {
            setGuardando(false);
        }
    };

    const anticipo = (proy.monto * proy.anticipo) / 100;

    return (
        <div className="fixed inset-0 z-[60] !m-0 flex items-end sm:items-center justify-center bg-black/70 sm:p-4" onClick={() => !guardando && onCerrar()}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Pasó a cliente"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-border bg-card p-4 space-y-4"
            >
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <p className="text-base font-extrabold text-foreground">Pasó a cliente</p>
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{nombreCorto(p.negocio)}</p>
                    </div>
                    <button onClick={onCerrar} disabled={guardando} aria-label="Cerrar" className="p-2 text-muted-foreground">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <Campo label="Nombre del cliente">
                    <input value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputCls} />
                </Campo>

                <section className={cn("rounded-xl border p-3 space-y-3", conProyecto ? "border-primary/40" : "border-border")}>
                    <label className="flex items-center gap-2 text-sm font-bold text-foreground">
                        <input type="checkbox" checked={conProyecto} disabled={!!hecho.proyecto} onChange={(e) => setConProyecto(e.target.checked)} className="w-4 h-4" />
                        Compró una página
                    </label>
                    {conProyecto && (
                        <>
                            <div className="grid grid-cols-[1fr_auto] gap-2">
                                <Campo label="Precio total">
                                    <input type="number" inputMode="decimal" min={0} value={proy.monto || ""} onChange={(e) => setProy({ ...proy, monto: Number(e.target.value) })} className={inputCls} />
                                </Campo>
                                <SelectMoneda valor={proy.moneda} onCambio={(moneda) => setProy({ ...proy, moneda })} />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <Campo label="Anticipo %">
                                    <input type="number" inputMode="numeric" min={0} max={100} value={proy.anticipo} onChange={(e) => setProy({ ...proy, anticipo: Math.min(100, Math.max(0, Number(e.target.value))) })} className={inputCls} />
                                </Campo>
                                <Campo label="El resto, en cuotas">
                                    <input type="number" inputMode="numeric" min={1} max={12} value={proy.cuotas} onChange={(e) => setProy({ ...proy, cuotas: Math.max(1, Number(e.target.value)) })} className={inputCls} />
                                </Campo>
                                <Campo label="Tipo">
                                    <select value={proy.tipo} onChange={(e) => setProy({ ...proy, tipo: e.target.value as TipoProyecto })} className={inputCls}>
                                        {Object.entries(TIPO_PROYECTO_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </Campo>
                                <Campo label="Entrega">
                                    <input type="date" min={hoy} value={proy.entrega} onChange={(e) => setProy({ ...proy, entrega: e.target.value })} className={inputCls} />
                                </Campo>
                            </div>
                            {anticipo > 0 && (
                                <label className="flex items-center gap-2 text-xs text-foreground">
                                    <input type="checkbox" checked={proy.cobrado} onChange={(e) => setProy({ ...proy, cobrado: e.target.checked })} className="w-4 h-4" />
                                    Ya me pagó el anticipo de {formatCurrency(anticipo, proy.moneda)}
                                </label>
                            )}
                        </>
                    )}
                </section>

                <section className={cn("rounded-xl border p-3 space-y-3", conAbono ? "border-primary/40" : "border-border")}>
                    <label className="flex items-center gap-2 text-sm font-bold text-foreground">
                        <input type="checkbox" checked={conAbono} disabled={hecho.abono} onChange={(e) => setConAbono(e.target.checked)} className="w-4 h-4" />
                        Paga todos los meses
                    </label>
                    {conAbono && (
                        <>
                            <div className="grid grid-cols-[1fr_auto] gap-2">
                                <Campo label="Por mes">
                                    <input type="number" inputMode="decimal" min={0} value={abono.monto || ""} onChange={(e) => setAbono({ ...abono, monto: Number(e.target.value) })} className={inputCls} />
                                </Campo>
                                <SelectMoneda valor={abono.moneda} onCambio={(moneda) => setAbono({ ...abono, moneda })} />
                            </div>
                            <Campo label={`Primer cobro${esVivo ? " (después de los 15 días de prueba)" : esSarvo ? " (después del mes gratis)" : ""}`}>
                                <input type="date" value={abono.primero} onChange={(e) => e.target.value && setAbono({ ...abono, primero: e.target.value })} className={inputCls} />
                            </Campo>
                        </>
                    )}
                </section>

                <p className="text-[11px] text-muted-foreground">
                    Se crea el cliente con todo lo que hablaron
                    {conProyecto ? ", el proyecto con sus tareas y los cobros en Finanzas" : ""}
                    {conAbono ? ", y el abono con su próximo vencimiento" : ""}.
                </p>
                <Boton onClick={guardar} tono="business" disabled={guardando}>
                    {guardando ? <><Loader2 className="w-4 h-4 animate-spin" /> Guardando…</> : "Guardar"}
                </Boton>
            </div>
        </div>
    );
}
