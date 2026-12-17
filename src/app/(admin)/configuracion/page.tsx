"use client";

// Configuración — qué falta conectar, los precios y mensajes de venta, y la
// copia de seguridad.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, Download, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useConfigVentas } from "@/components/prospeccion/use-config-ventas";
import type { ConfigVentas, MensajeEditable, SistemaConfig } from "@/lib/config-mensajes";
import { PRECIO_PAGINA, editablesAloj } from "@/lib/alojamientos-mensajes";
import { editablesVivo } from "@/lib/vivomenu-mensajes";
import { editablesTurnos } from "@/lib/turnos-respuestas";

interface Estado { claveSecreta: boolean; modulos: boolean; baseCerrada: boolean; cron: boolean; mail: boolean }

const PASOS: { id: keyof Estado; ok: string; falta: string }[] = [
    { id: "modulos", ok: "Las tablas de los módulos nuevos están creadas", falta: "Falta correr 20261217_1_modulos_nuevos.sql en Supabase. Sin eso no se guardan abonos, precios, mensajes ni posventa." },
    { id: "claveSecreta", ok: "La clave secreta del servidor está cargada", falta: "Falta SUPABASE_SERVICE_ROLE_KEY en Vercel. Va antes de cerrar la base." },
    { id: "baseCerrada", ok: "La base está cerrada para la clave pública", falta: "La base sigue abierta. Con la clave secreta ya cargada, corré 20261217_2_cierre_seguridad.sql en Supabase." },
    { id: "mail", ok: "El mail del resumen diario está configurado", falta: "Faltan RESEND_API_KEY y RESUMEN_EMAIL en Vercel para recibir el resumen de la mañana." },
    { id: "cron", ok: "El resumen y la copia semanal corren solos", falta: "Falta CRON_SECRET en Vercel. Sin eso no salen el resumen diario ni la copia semanal." },
];

const SISTEMAS: { id: SistemaConfig; label: string; editables: () => MensajeEditable[]; precio: string }[] = [
    { id: "alojamientos", label: "Alojamientos", editables: editablesAloj, precio: PRECIO_PAGINA },
    { id: "vivomenu", label: "VivoMenu", editables: editablesVivo, precio: "El monto y cada cuánto: $… por mes" },
    { id: "turnos", label: "Sarvo", editables: editablesTurnos, precio: "El monto y cada cuánto: $… por mes" },
];

const inputCls = "w-full px-3 py-2.5 rounded-lg bg-background border border-border text-sm text-foreground";

function EditorMensaje({ m, valor, onGuardar }: { m: MensajeEditable; valor: string | undefined; onGuardar: (texto: string) => Promise<boolean> }) {
    const [texto, setTexto] = useState(valor || m.base);
    const [guardando, setGuardando] = useState(false);
    useEffect(() => setTexto(valor || m.base), [valor, m.base]);

    const original = valor || m.base;
    /** {algo} que no existe: saldría así, con las llaves, en el mensaje al cliente. */
    const desconocidas = Array.from(new Set(texto.match(/\{[^{}\n]*\}/g) || [])).filter((v) => !m.variables.includes(v.slice(1, -1)));

    const guardar = async (nuevo: string) => {
        setGuardando(true);
        // Igual al original = no hay nada editado: si el código mejora el texto, se usa el nuevo.
        const ok = await onGuardar(nuevo.trim() === m.base.trim() ? "" : nuevo.trim());
        setGuardando(false);
        if (ok) toast.success(`Guardado: ${m.label}`);
    };

    return (
        <details className="rounded-xl border border-border bg-background/40">
            <summary className="cursor-pointer select-none px-3 py-3 text-sm text-foreground flex items-center justify-between gap-2">
                <span>{m.label}</span>
                {valor && <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/15 text-primary">Editado</span>}
            </summary>
            <div className="px-3 pb-3 space-y-2">
                <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={Math.min(14, Math.max(4, Math.ceil(texto.length / 60) + texto.split("\n").length))} aria-label={m.label} className={cn(inputCls, "resize-y leading-relaxed")} />
                <p className="text-[11px] text-muted-foreground">
                    Se completan solos: {m.variables.map((v) => `{${v}}`).join(" ")}
                </p>
                {desconocidas.length > 0 && <p className="text-[11px] text-rose-300">{desconocidas.join(", ")} no existe acá: saldría escrito tal cual.</p>}
                <div className="flex gap-2">
                    {valor && (
                        <button onClick={() => guardar(m.base)} disabled={guardando} className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-border text-xs font-bold text-muted-foreground">
                            <RotateCcw className="w-3.5 h-3.5" /> Volver al original
                        </button>
                    )}
                    <button onClick={() => guardar(texto)} disabled={guardando || !texto.trim() || texto === original || desconocidas.length > 0} className="ml-auto px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-40">
                        {guardando ? "Guardando…" : "Guardar"}
                    </button>
                </div>
            </div>
        </details>
    );
}

export default function ConfiguracionPage() {
    const { config, listo, error, guardar } = useConfigVentas();
    const [estado, setEstado] = useState<Estado | null>(null);
    const [errorEstado, setErrorEstado] = useState(false);
    const [sistema, setSistema] = useState<SistemaConfig>("alojamientos");
    const [precios, setPrecios] = useState<ConfigVentas["precios"]>(config.precios);
    const [resena, setResena] = useState(config.link_resena);
    useEffect(() => { setPrecios(config.precios); setResena(config.link_resena); }, [config]);

    useEffect(() => {
        fetch("/api/estado").then((r) => (r.ok ? r.json() : Promise.reject())).then(setEstado).catch(() => setErrorEstado(true));
    }, []);

    const activo = SISTEMAS.find((s) => s.id === sistema)!;
    const editables = useMemo(() => activo.editables(), [activo]);
    const cambioPrecios = JSON.stringify(precios) !== JSON.stringify(config.precios) || resena !== config.link_resena;
    const faltan = estado ? PASOS.filter((p) => !estado[p.id]).length : 0;

    return (
        <div className="max-w-3xl mx-auto space-y-6 pb-20 animate-fade-in">
            <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">Configuración</h1>

            <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
                <h2 className="text-sm font-bold text-foreground">Estado{estado && (faltan ? `: faltan ${faltan} de ${PASOS.length}` : ": todo conectado")}</h2>
                {errorEstado && <p className="text-xs text-rose-300">No se pudo consultar el estado. Recargá la página.</p>}
                {!estado && !errorEstado && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
                {estado && (
                    <ul className="space-y-2.5">
                        {PASOS.map((p) => (
                            <li key={p.id} className="flex items-start gap-2 text-xs">
                                {estado[p.id] ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" /> : <Circle className="w-4 h-4 shrink-0 text-amber-400" />}
                                <span className={cn("[overflow-wrap:anywhere]", estado[p.id] ? "text-muted-foreground" : "text-foreground")}>{estado[p.id] ? p.ok : p.falta}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
                <h2 className="text-sm font-bold text-foreground">Precios</h2>
                <p className="text-xs text-muted-foreground">Se usan tal cual los escribas en los mensajes, y para completar el cierre de venta.</p>
                {error && listo && <p className="text-xs text-amber-300">Todavía no se pueden guardar cambios: {error}</p>}
                {SISTEMAS.map((s) => (
                    <label key={s.id} className="block space-y-1 text-[11px] text-muted-foreground">
                        <span>{s.label}</span>
                        <input value={precios[s.id]} onChange={(e) => setPrecios({ ...precios, [s.id]: e.target.value })} placeholder={s.precio} className={inputCls} />
                    </label>
                ))}
                <label className="block space-y-1 text-[11px] text-muted-foreground">
                    <span>Link para dejarte una reseña en Google (lo usa Posventa)</span>
                    <input value={resena} onChange={(e) => setResena(e.target.value)} placeholder="https://g.page/r/…/review" className={inputCls} />
                </label>
                <button
                    onClick={async () => {
                        const recortados = Object.fromEntries(Object.entries(precios).map(([k, v]) => [k, v.trim()])) as ConfigVentas["precios"];
                        if (await guardar({ precios: recortados, link_resena: resena.trim() })) toast.success("Precios guardados");
                    }}
                    disabled={!cambioPrecios}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold disabled:opacity-40"
                >
                    Guardar precios
                </button>
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
                <h2 className="text-sm font-bold text-foreground">Mensajes</h2>
                <p className="text-xs text-muted-foreground">Lo que cambies acá es lo que se abre en WhatsApp. Si falta un dato (por ejemplo, el nombre), esa parte se saca sola.</p>
                <div className="grid grid-cols-3 gap-1.5">
                    {SISTEMAS.map((s) => (
                        <button key={s.id} onClick={() => setSistema(s.id)} aria-pressed={sistema === s.id} className={cn("py-2.5 rounded-xl text-xs font-bold border", sistema === s.id ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-border")}>
                            {s.label}
                        </button>
                    ))}
                </div>
                <div className="space-y-2">
                    {editables.map((m) => (
                        <EditorMensaje
                            key={m.clave}
                            m={m}
                            valor={config.textos[m.clave]}
                            onGuardar={(texto) => {
                                const textos = { ...config.textos };
                                if (texto) textos[m.clave] = texto;
                                else delete textos[m.clave];
                                return guardar({ textos });
                            }}
                        />
                    ))}
                </div>
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
                <h2 className="text-sm font-bold text-foreground">Copia de seguridad</h2>
                <p className="text-xs text-muted-foreground">
                    Todos los datos en un archivo. Además se guarda una sola por semana en Supabase. Tiene datos de tus clientes: no lo compartas.
                </p>
                <a href="/api/copia" download className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-bold text-foreground hover:border-primary/40">
                    <Download className="w-4 h-4" /> Descargar copia
                </a>
            </section>

            <p className="text-xs text-muted-foreground">
                También están <Link href="/recursos" className="text-primary">Recursos</Link> y <Link href="/scraper" className="text-primary">el buscador de Google Maps</Link>, que salieron del menú.
            </p>
        </div>
    );
}
