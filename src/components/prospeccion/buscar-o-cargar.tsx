"use client";

// El buscador de arriba de las pantallas del celular (Alojamientos, VivoMenu,
// Sarvo). Antes buscaba solo entre los que se les escribió, para marcar "Contestó".
// Desde el 2026-12-09 busca entre todos y, si no está, lo cargás ahí mismo:
// viste un alojamiento en una publicidad de Instagram, pegás el link y le
// escribís hoy, sin esperar a que le toque en la cola.

import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { Prospecto } from "@/lib/types";
import { enSeguimiento, noSiguio, MOTIVO_DIJO_NO } from "@/lib/respuestas";
import { buscarProspectos, datosDeLink, estadoCorto, nombreDesdeUsuario, type AltaRapida } from "@/lib/celular-prospeccion";

const yaContactado = (p: Prospecto) => !!(p.fecha_envio || p.prueba_enviada_at || (p.mensaje_enviado || "").trim());

type Accion = { label: string; fn: () => void } | null;

export function BuscarOCargar({
    prospectos, que, onEscribirHoy, onContesto, onAbrir, onCargar,
}: {
    prospectos: Prospecto[];
    /** "alojamiento", "local", "negocio": para los textos. */
    que: string;
    onEscribirHoy: (p: Prospecto) => void;
    onContesto: (p: Prospecto) => void;
    onAbrir: (p: Prospecto) => void;
    /** Devuelve el creado, o null si falló (el error lo avisa quien carga). */
    onCargar: (a: AltaRapida) => Promise<Prospecto | null>;
}) {
    const [q, setQ] = useState("");
    const [alta, setAlta] = useState<AltaRapida | null>(null);
    const [guardando, setGuardando] = useState(false);
    const encontrados = buscarProspectos(prospectos, q);

    const accion = (p: Prospecto): Accion => {
        if (p.estado === "cliente" || p.estado === "acordado") return null;
        if (p.estado === "respondio" || (p.estado === "reunion" && !enSeguimiento(p))) return { label: "Abrir", fn: () => onAbrir(p) };
        if (noSiguio(p) || (p.estado === "descartado" && p.motivo_descarte === MOTIVO_DIJO_NO)) return { label: "Volvió a escribir", fn: () => onContesto(p) };
        if (!yaContactado(p)) return { label: "Escribirle hoy", fn: () => onEscribirHoy(p) };
        return { label: "Contestó", fn: () => onContesto(p) };
    };

    /** Lo que buscaste pasa al formulario: el link al link, el número al número, el resto al nombre. */
    const abrirAlta = () => {
        const t = q.trim();
        const l = datosDeLink(t);
        const esLink = !!(l.instagram_url || l.maps_url || l.otro || l.telefono);
        const esNumero = !esLink && t.replace(/\D/g, "").length >= 8 && /^[\d\s+()-]+$/.test(t);
        setAlta({
            link: esLink ? t : "",
            telefono: esNumero ? t : "",
            negocio: esLink ? nombreDesdeUsuario(l.nombre) : esNumero ? "" : t,
            ciudad: "",
        });
    };

    const cargar = async () => {
        if (!alta) return;
        const l = datosDeLink(alta.link);
        if (!alta.negocio.trim() && !l.nombre) {
            toast.error("Poné el nombre");
            return;
        }
        if (!alta.telefono.trim() && !l.telefono && !l.instagram_url) {
            toast.error("Hace falta un WhatsApp o su Instagram para escribirle");
            return;
        }
        setGuardando(true);
        const creado = await onCargar(alta);
        setGuardando(false);
        if (creado) {
            setAlta(null);
            setQ("");
        }
    };

    const inputCls = "w-full px-3 py-2.5 rounded-lg bg-background border border-border text-sm text-foreground";

    return (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
            <label className="block space-y-1">
                <span className="text-[11px] font-bold text-emerald-200 flex items-center gap-1">
                    <Search className="w-3 h-3" /> Buscar o cargar: si te contestó, si ya está, o uno que viste en redes
                </span>
                <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Nombre, número, @ o link de Instagram"
                    className={inputCls}
                />
            </label>

            {encontrados.map((p) => {
                const a = accion(p);
                return (
                    <div key={p.id} className="flex items-center justify-between gap-2">
                        <span className="text-xs text-foreground [overflow-wrap:anywhere]">
                            {p.negocio}
                            <span className="text-muted-foreground"> · {estadoCorto(p)}</span>
                        </span>
                        {a && (
                            <button
                                onClick={() => {
                                    a.fn();
                                    setQ("");
                                }}
                                className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            >
                                {a.label}
                            </button>
                        )}
                    </div>
                );
            })}

            {q.trim().length >= 2 && !alta && (
                <button onClick={abrirAlta} className="w-full inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-bold text-emerald-300">
                    <Plus className="w-3.5 h-3.5" />
                    {encontrados.length === 0 ? `No está cargado: cargarlo y escribirle hoy` : `No es ninguno: cargar un ${que} nuevo`}
                </button>
            )}

            {alta && (
                <div className="rounded-lg border border-border bg-card p-3 space-y-2">
                    <p className="text-[11px] font-bold text-foreground">Cargar un {que} nuevo</p>
                    <input value={alta.link} onChange={(e) => setAlta({ ...alta, link: e.target.value })} placeholder="Link de Instagram, Facebook, Maps o wa.me" className={inputCls} />
                    <input value={alta.negocio} onChange={(e) => setAlta({ ...alta, negocio: e.target.value })} placeholder="Nombre *" className={inputCls} />
                    <input value={alta.telefono} onChange={(e) => setAlta({ ...alta, telefono: e.target.value })} placeholder="WhatsApp (381…)" inputMode="tel" className={inputCls} />
                    <input value={alta.ciudad} onChange={(e) => setAlta({ ...alta, ciudad: e.target.value })} placeholder="Ciudad (opcional)" className={inputCls} />
                    <div className="grid grid-cols-2 gap-2">
                        <button onClick={() => setAlta(null)} className="py-2 rounded-lg text-xs font-bold border border-border text-muted-foreground">
                            Cancelar
                        </button>
                        <button
                            onClick={cargar}
                            disabled={guardando}
                            className={cn("py-2 rounded-lg text-xs font-bold border border-emerald-500 bg-emerald-600 text-white", guardando && "opacity-50")}
                        >
                            {guardando ? "Cargando…" : "Cargar y escribirle"}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
