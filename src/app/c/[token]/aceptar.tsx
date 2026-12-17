"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { toast } from "sonner";

const WHATSAPP = "5493815976357";
const inputCls = "w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-base text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400";

export default function AceptarCotizacion({ token, aceptada, vencida, nombre, total }: { token: string; aceptada: boolean; vencida: boolean; nombre: string; total: string }) {
    const [lista, setLista] = useState(aceptada);
    const [quien, setQuien] = useState(nombre);
    const [enviando, setEnviando] = useState(false);
    const [consulta, setConsulta] = useState("");
    const [preguntando, setPreguntando] = useState(false);
    const avisado = useRef(false);

    const accion = async (cuerpo: Record<string, unknown>) => {
        const res = await fetch(`/api/cotizacion/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "No se pudo enviar. Probá de nuevo.");
    };

    // Se avisa desde el navegador: la vista previa que arma WhatsApp no cuenta como abierta.
    useEffect(() => {
        if (avisado.current) return;
        avisado.current = true;
        accion({ accion: "vista" }).catch(() => {});
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const enviar = async (cuerpo: Record<string, unknown>, alTerminar: () => void) => {
        setEnviando(true);
        try {
            await accion(cuerpo);
            alTerminar();
        } catch (e) {
            toast.error((e as Error).message);
        } finally {
            setEnviando(false);
        }
    };

    const whatsapp = (
        <a href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent("Hola Gastón! Te escribo por la propuesta.")}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-800">
            <MessageCircle className="w-4 h-4" /> Escribir por WhatsApp
        </a>
    );

    if (lista) {
        return (
            <section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-6 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-600" />
                <h2 className="text-lg font-extrabold">Propuesta aceptada. ¡Gracias!</h2>
                <p className="text-sm text-slate-700">Te escribo para coordinar el anticipo y arrancar.</p>
                {whatsapp}
            </section>
        );
    }

    if (vencida) {
        return (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
                <h2 className="text-lg font-extrabold">Esta propuesta venció</h2>
                <p className="text-sm text-slate-700">Si te sigue interesando, escribime y la actualizamos.</p>
                {whatsapp}
            </section>
        );
    }

    return (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-lg font-extrabold">¿Avanzamos?</h2>
            <label className="block space-y-1 text-sm text-slate-700">
                <span>Tu nombre</span>
                <input value={quien} onChange={(e) => setQuien(e.target.value)} autoComplete="name" className={inputCls} />
            </label>
            <button
                onClick={() => (quien.trim() ? enviar({ accion: "aceptar", nombre: quien }, () => setLista(true)) : toast.error("Poné tu nombre"))}
                disabled={enviando}
                className="w-full py-4 rounded-xl bg-[#FBC02D] text-slate-950 text-base font-extrabold disabled:opacity-60"
            >
                {enviando ? "Enviando…" : `Aceptar la propuesta por ${total}`}
            </button>
            <p className="text-xs text-slate-500">Al aceptar no se cobra nada: te escribo para coordinar el pago y empezar.</p>

            {preguntando ? (
                <div className="space-y-2">
                    <label className="block space-y-1 text-sm text-slate-700">
                        <span>Tu consulta</span>
                        <textarea value={consulta} onChange={(e) => setConsulta(e.target.value)} rows={3} maxLength={2000} className={inputCls} />
                    </label>
                    <button
                        onClick={() => enviar({ accion: "consultar", texto: consulta }, () => { toast.success("Recibido. Te respondo a la brevedad."); setConsulta(""); setPreguntando(false); })}
                        disabled={enviando || !consulta.trim()}
                        className="w-full py-3 rounded-xl bg-slate-900 text-white text-sm font-bold disabled:opacity-50"
                    >
                        Enviar consulta
                    </button>
                </div>
            ) : (
                <div className="grid sm:grid-cols-2 gap-2">
                    <button onClick={() => setPreguntando(true)} className="w-full py-3 rounded-xl border border-slate-300 text-sm font-bold text-slate-800">Tengo una consulta</button>
                    {whatsapp}
                </div>
            )}
        </section>
    );
}
