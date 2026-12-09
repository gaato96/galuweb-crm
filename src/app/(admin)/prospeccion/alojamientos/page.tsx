"use client";

// ============================================================
// Alojamientos — la prospección de cabañas, posadas y hostels, desde el celular
// ============================================================
//
// Desde el 2026-12-06. Igual que VivoMenu · Locales, sin leer la ficha de
// Google: la importación ya trajo teléfono, reseñas, si está en Booking y la
// prioridad (en las notas).
//
//   · Hoy          — los del día, ordenados por prioridad, con el mensaje escrito.
//   · Seguir       — el día 3 y el día 8. A los tres días del último se cierra.
//   · Contestaron  — los que respondieron, con el mensaje de cada paso. El que
//                    preguntó el precio sale de acá y vuelve en Seguir a los dos días.
//
// Arriba, el buscador encuentra a cualquiera y carga uno nuevo pegando el link
// de Instagram (lo viste en una publicidad): le escribís hoy, fuera de la cola.
//
// La cuota sube de a poco para no quemar el número de WhatsApp (son mensajes
// en frío a gente que no te tiene agendado): 15, 25 y 30 por día.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BedDouble, MessageCircle, Clock, Reply, Loader2, X, ExternalLink, UserPlus, Undo2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { cn, hoyISO } from "@/lib/utils";
import { prospectosStore, mensajeError } from "@/lib/store";
import type { Prospecto } from "@/lib/types";
import { proximaAccion, diasDesde } from "@/lib/prospeccion";
import {
    generarMensajeAloj, prioridadAloj, enBooking, tipoAloj, telefonoFijo, provinciaDe, PASO_ALOJ_LABELS, type PasoMensajeAloj,
} from "@/lib/alojamientos-mensajes";
import { linkWhatsapp, type AppWhatsapp } from "@/lib/odontologia-mensajes";
import { nombreCorto } from "@/lib/turnos";
import { Tarjeta, Boton, Vacio, Pestanias } from "@/components/prospeccion/celular";
import { BuscarOCargar } from "@/components/prospeccion/buscar-o-cargar";
import {
    cambiosAlPasarPrecio, seguimientoPrecio, precioParaCerrar, esperaPorPrecio, camposAltaRapida, type AltaRapida,
} from "@/lib/celular-prospeccion";

type Pestania = "hoy" | "seguir" | "contestaron";

const SISTEMA = "alojamientos" as const;
const SIN_CONTACTAR = ["sin_calificar", "calificado"];
const EN_CURSO = ["enviado", "fu1", "fu2", "revision_enviada"];
const DIAS_PARA_CERRAR = 3;
const RAMPA = [15, 25];
const TECHO = 30;

const yaContactado = (p: Prospecto) => !!(p.fecha_envio || (p.mensaje_enviado || "").trim());

function cuotaDelDia(alojamientos: Prospecto[], hoy = new Date()): { porDia: number; semana: number } {
    const fechas = alojamientos.map((p) => p.fecha_envio).filter((f): f is string => !!f).sort();
    if (fechas.length === 0) return { porDia: RAMPA[0], semana: 1 };
    const semana = Math.floor(diasDesde(fechas[0], hoy) / 7);
    return { porDia: RAMPA[semana] ?? TECHO, semana: semana + 1 };
}

export default function AlojamientosPage() {
    const [universo, setUniverso] = useState<Prospecto[]>([]);
    const [cargando, setCargando] = useState(true);
    const [pestania, setPestania] = useState<Pestania>("hoy");
    const [provincia, setProvincia] = useState<string>("");
    const [esAndroid, setEsAndroid] = useState(false);
    const [app, setApp] = useState<AppWhatsapp>("business");
    const [verMas, setVerMas] = useState(false);
    /** El que buscaste o cargaste para escribirle hoy, fuera de la cola. */
    const [foco, setFoco] = useState<string | null>(null);
    const cerradosAuto = useRef(false);

    useEffect(() => {
        setEsAndroid(/android/i.test(navigator.userAgent));
        try {
            const guardada = localStorage.getItem("aloj-app-whatsapp");
            if (guardada === "personal" || guardada === "business") setApp(guardada);
        } catch { /* sin storage: queda Business */ }
    }, []);

    const cambiarApp = () => {
        const nueva: AppWhatsapp = app === "business" ? "personal" : "business";
        setApp(nueva);
        try { localStorage.setItem("aloj-app-whatsapp", nueva); } catch { /* nada */ }
        toast.success(`Los mensajes se abren en WhatsApp ${nueva === "business" ? "Business" : "común"}`);
    };

    const cargar = useCallback(async () => {
        try {
            setUniverso(await prospectosStore.getAll());
        } catch (e) {
            toast.error(mensajeError(e));
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        cargar();
    }, [cargar]);

    const alojamientos = useMemo(() => universo.filter((p) => p.sistema === SISTEMA), [universo]);

    const guardar = useCallback(
        async (p: Prospecto, cambios: Partial<Prospecto>) => {
            setUniverso((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...cambios } : x)));
            try {
                const actualizado = await prospectosStore.update(p.id, cambios, p, alojamientos);
                setUniverso((prev) => prev.map((x) => (x.id === p.id ? actualizado : x)));
                return actualizado;
            } catch (e) {
                setUniverso((prev) => prev.map((x) => (x.id === p.id ? p : x)));
                toast.error(`No se guardó ${nombreCorto(p.negocio)}: ${mensajeError(e)}`);
                return null;
            }
        },
        [alojamientos]
    );

    // ─── Derivados ───────────────────────────────────────────

    const hoy = hoyISO();
    const cuota = useMemo(() => cuotaDelDia(alojamientos), [alojamientos]);
    const enviadosHoy = alojamientos.filter((p) => p.fecha_envio === hoy).length;
    const restantesHoy = Math.max(0, cuota.porDia - enviadosHoy);

    const provincias = useMemo(() => {
        const c = new Map<string, number>();
        for (const p of alojamientos) {
            if (!SIN_CONTACTAR.includes(p.estado) || yaContactado(p)) continue;
            const pr = provinciaDe(p);
            if (pr) c.set(pr, (c.get(pr) || 0) + 1);
        }
        return Array.from(c.entries()).sort((a, b) => b[1] - a[1]);
    }, [alojamientos]);

    const listos = useMemo(
        () =>
            alojamientos
                .filter((p) => SIN_CONTACTAR.includes(p.estado) && !yaContactado(p) && p.telefono_wa)
                .filter((p) => !provincia || provinciaDe(p) === provincia)
                .sort((a, b) => prioridadAloj(b) - prioridadAloj(a)),
        [alojamientos, provincia]
    );

    const seguimientos = useMemo(
        () =>
            alojamientos
                .map((p) => ({ p, accion: proximaAccion(p) }))
                .filter((x) => x.accion?.vencido && (x.accion.paso === "fu1" || x.accion.paso === "fu2")),
        [alojamientos]
    );
    const seguimientosPrecio = useMemo(
        () => alojamientos.map((p) => ({ p, s: seguimientoPrecio(p) })).filter((x) => x.s),
        [alojamientos]
    );
    const enCurso = useMemo(() => alojamientos.filter((p) => EN_CURSO.includes(p.estado)), [alojamientos]);
    const contestaron = useMemo(() => alojamientos.filter((p) => p.estado === "respondio" || p.estado === "reunion"), [alojamientos]);
    const clientes = alojamientos.filter((p) => p.estado === "cliente").length;

    // El día 8 fue el último mensaje: a los tres días sin respuesta se cierra.
    useEffect(() => {
        if (cargando || cerradosAuto.current) return;
        cerradosAuto.current = true;
        const vencidos = alojamientos.filter(
            (p) => (p.estado === "fu2" && p.fecha_fu2 && diasDesde(p.fecha_fu2) >= DIAS_PARA_CERRAR) || precioParaCerrar(p)
        );
        if (vencidos.length === 0) return;
        vencidos.forEach((p) => guardar(p, { estado: "sin_respuesta" }));
        toast.info(`${vencidos.length} sin respuesta después del último mensaje: cerrados`);
    }, [cargando, alojamientos, guardar]);

    // ─── Mandar ──────────────────────────────────────────────

    /** Primero se abre la app y después se guarda: al revés, Android bloquea la apertura. */
    const enviar = (p: Prospecto, paso: PasoMensajeAloj, texto: string) => {
        if (p.telefono_wa) window.location.href = linkWhatsapp(p.telefono_wa, texto, app, esAndroid);
        else {
            navigator.clipboard.writeText(texto).catch(() => {});
            toast.info("Sin WhatsApp: el mensaje quedó copiado");
        }
        if (paso === "primer_contacto") guardar(p, { estado: "enviado", fecha_envio: hoyISO(), mensaje_enviado: texto, canal: "whatsapp" });
        else if (paso === "fu1") guardar(p, { estado: "fu1", fecha_fu1: hoyISO() });
        else if (paso === "fu2") guardar(p, { estado: "fu2", fecha_fu2: hoyISO() });
        else if (paso === "no_interesa") guardar(p, { estado: "descartado", motivo_descarte: "Dijo que no" });
        else if (paso === "precio") {
            guardar(p, cambiosAlPasarPrecio(p));
            toast.success(`${nombreCorto(p.negocio)}: en dos días te aparece en Seguir para preguntarle si lo pensó`);
        } else if (paso === "fu_precio") guardar(p, { fecha_revision_fu1: hoyISO() });
    };

    const contesto = (p: Prospecto) => {
        if (p.estado !== "respondio") guardar(p, { estado: "respondio", fecha_respuesta: hoyISO() });
        setPestania("contestaron");
        toast.success(`${nombreCorto(p.negocio)} contestó: poné su nombre y elegí qué le respondés`);
    };

    /** Le escribís hoy aunque no le toque: va arriba de todo en "Hoy". */
    const escribirHoy = (p: Prospecto) => {
        if (!SIN_CONTACTAR.includes(p.estado)) guardar(p, { estado: "calificado", motivo_descarte: "" });
        setFoco(p.id);
        setPestania("hoy");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const cargarNuevo = async (a: AltaRapida) => {
        try {
            const creado = await prospectosStore.create({ ...camposAltaRapida(a), sistema: SISTEMA, rubro: "Alojamiento" }, alojamientos);
            setUniverso((prev) => [creado, ...prev]);
            toast.success(`${nombreCorto(creado.negocio)} cargado: está arriba de todo en "Hoy"`);
            escribirHoy(creado);
            return creado;
        } catch (e) {
            toast.error(mensajeError(e));
            return null;
        }
    };

    const deshacerEnvio = (p: Prospecto) => guardar(p, { estado: "calificado", fecha_envio: null, mensaje_enviado: "" });

    const cliente = async (p: Prospecto) => {
        try {
            await prospectosStore.convertirACliente(p);
            await cargar();
            toast.success(`${nombreCorto(p.negocio)} pasó a Clientes`);
        } catch (e) {
            toast.error(mensajeError(e));
        }
    };

    const recientes = alojamientos.filter(
        (p) => p.estado === "enviado" && p.fecha_envio === hoy && Date.now() - new Date(p.updated_at || 0).getTime() < 15 * 60_000
    );
    const enFoco = alojamientos.find((p) => p.id === foco && !yaContactado(p));
    const cola = enFoco ? listos.filter((p) => p.id !== enFoco.id) : listos;
    const visibles = verMas ? cola : cola.slice(0, Math.max(restantesHoy, 3));

    // ─── Pantalla ────────────────────────────────────────────

    return (
        <div className="max-w-2xl mx-auto space-y-4 pb-24">
            <div className="space-y-1">
                <Link href="/prospeccion" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                    <ArrowLeft className="w-3.5 h-3.5" /> Prospección
                </Link>
                <div className="flex items-center justify-between gap-2">
                    <h1 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
                        <BedDouble className="w-5 h-5 text-emerald-300" />
                        Alojamientos
                    </h1>
                    <button onClick={cambiarApp} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" aria-label="Cambiar la app de WhatsApp">
                        <Settings2 className="w-3.5 h-3.5" /> {app === "business" ? "WA Business" : "WA común"}
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
                <Contador valor={`${enviadosHoy}/${cuota.porDia}`} label={`Hoy · semana ${cuota.semana}`} />
                <Contador valor={String(contestaron.length)} label="Contestaron" />
                <Contador valor={String(clientes)} label="Clientes" />
            </div>

            <BuscarOCargar
                prospectos={alojamientos}
                que="alojamiento"
                onEscribirHoy={escribirHoy}
                onContesto={contesto}
                onAbrir={() => setPestania("contestaron")}
                onCargar={cargarNuevo}
            />

            <Pestanias
                valor={pestania}
                onCambio={setPestania}
                opciones={[
                    { id: "hoy", label: "Hoy", cant: Math.min(listos.length, restantesHoy), icon: MessageCircle },
                    { id: "seguir", label: "Seguir", cant: seguimientos.length + seguimientosPrecio.length, icon: Clock },
                    { id: "contestaron", label: "Contestaron", cant: contestaron.length, icon: Reply },
                ]}
            />

            {recientes.length > 0 && (
                <div className="rounded-xl border border-border bg-card/60 p-3 space-y-2">
                    <p className="text-[11px] text-muted-foreground">Recién marcados como enviados:</p>
                    {recientes.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-2">
                            <span className="text-xs text-foreground [overflow-wrap:anywhere]">{nombreCorto(p.negocio)}</span>
                            <button onClick={() => deshacerEnvio(p)} className="shrink-0 inline-flex items-center gap-1 text-[11px] text-amber-300">
                                <Undo2 className="w-3 h-3" /> Deshacer
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {cargando ? (
                <div className="flex justify-center py-16 text-muted-foreground">
                    <Loader2 className="w-5 h-5 animate-spin" />
                </div>
            ) : pestania === "hoy" ? (
                <section className="space-y-3">
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                        {restantesHoy > 0
                            ? `Te quedan ${restantesHoy} de los ${cuota.porDia} de hoy. Primero cabañas y posadas con celular, después hostels y hoteles, y los de teléfono fijo al final.`
                            : `Ya hiciste los ${cuota.porDia} de hoy. Los que siguen son para mañana.`}
                    </p>
                    {provincias.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                            <FiltroProvincia activo={!provincia} onClick={() => setProvincia("")}>Todas</FiltroProvincia>
                            {provincias.map(([pr, n]) => (
                                <FiltroProvincia key={pr} activo={provincia === pr} onClick={() => setProvincia(pr)}>
                                    {pr} · {n}
                                </FiltroProvincia>
                            ))}
                        </div>
                    )}
                    {enFoco && (
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold text-emerald-300">Le escribís hoy, aunque no le toque</span>
                                <button onClick={() => setFoco(null)} className="text-muted-foreground">Sacar</button>
                            </div>
                            <TarjetaAloj
                                p={enFoco}
                                onEnviar={(texto) => enviar(enFoco, "primer_contacto", texto)}
                                onDescartar={() => {
                                    guardar(enFoco, { estado: "descartado", motivo_descarte: "No califica (visto desde el celular)" });
                                    setFoco(null);
                                }}
                            />
                        </div>
                    )}
                    {listos.length === 0 && !enFoco && <Vacio texto="No quedan alojamientos sin contactar." />}
                    {visibles.map((p) => (
                        <TarjetaAloj
                            key={p.id}
                            p={p}
                            onEnviar={(texto) => enviar(p, "primer_contacto", texto)}
                            onDescartar={() => guardar(p, { estado: "descartado", motivo_descarte: "No califica (visto desde el celular)" })}
                        />
                    ))}
                    {!verMas && cola.length > visibles.length && (
                        <button onClick={() => setVerMas(true)} className="w-full text-xs text-muted-foreground py-2">
                            Ver {cola.length - visibles.length} más
                        </button>
                    )}
                </section>
            ) : pestania === "seguir" ? (
                <section className="space-y-3">
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Día 3 y día 8, y a los dos días de pasarle el precio. Si alguno contestó, tocá &ldquo;Contestó&rdquo; y pasa a la otra pestaña.
                    </p>
                    {seguimientos.length === 0 && seguimientosPrecio.length === 0 && <Vacio texto="No hay seguimientos que toquen hoy." />}
                    {seguimientosPrecio.map(({ p, s }) => {
                        const texto = generarMensajeAloj("fu_precio", p);
                        return (
                            <Tarjeta key={p.id} p={p} extra={<span />}>
                                <p className="text-[11px] text-amber-200/90">
                                    Preguntó el precio el {p.fecha_revision!.split("-").reverse().slice(0, 2).join("/")} · hace {s!.dias} días
                                </p>
                                <VerMensaje texto={texto} />
                                <div className="grid grid-cols-2 gap-2">
                                    <Boton onClick={() => enviar(p, "fu_precio", texto)} tono="business" icon={MessageCircle}>
                                        Enviar
                                    </Boton>
                                    <Boton onClick={() => contesto(p)} tono="ok" icon={Reply}>
                                        Contestó
                                    </Boton>
                                </div>
                            </Tarjeta>
                        );
                    })}
                    {seguimientos.map(({ p, accion }) => {
                        const paso = accion!.paso as "fu1" | "fu2";
                        const texto = generarMensajeAloj(paso, p);
                        return (
                            <Tarjeta key={p.id} p={p} extra={<span />}>
                                <p className="text-[11px] text-sky-200/80">
                                    {PASO_ALOJ_LABELS[paso]} · hace {accion!.dias} días
                                </p>
                                <VerMensaje texto={texto} />
                                <div className="grid grid-cols-2 gap-2">
                                    <Boton onClick={() => enviar(p, paso, texto)} tono="business" icon={MessageCircle}>
                                        Enviar
                                    </Boton>
                                    <Boton onClick={() => contesto(p)} tono="ok" icon={Reply}>
                                        Contestó
                                    </Boton>
                                </div>
                            </Tarjeta>
                        );
                    })}
                    {enCurso.length > 0 && (
                        <details className="rounded-xl border border-border bg-card/40 p-3">
                            <summary className="text-xs text-muted-foreground cursor-pointer">
                                Esperando respuesta ({enCurso.length}): tocá si alguno contestó
                            </summary>
                            <div className="mt-3 space-y-2">
                                {enCurso.map((p) => (
                                    <div key={p.id} className="flex items-center justify-between gap-2">
                                        <span className="text-xs text-foreground [overflow-wrap:anywhere]">
                                            {nombreCorto(p.negocio)} · {esperaPorPrecio(p) ? "le pasaste el precio" : p.estado === "enviado" ? "mensaje 1" : p.estado === "fu1" ? "día 3" : "día 8"}
                                        </span>
                                        <button onClick={() => contesto(p)} className="shrink-0 text-[11px] font-bold text-emerald-300">
                                            Contestó
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </details>
                    )}
                </section>
            ) : (
                <section className="space-y-3">
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Contestales el mismo día. Cada botón abre el chat con el mensaje de ese paso.
                    </p>
                    {contestaron.length === 0 && <Vacio texto="Todavía no contestó nadie." />}
                    {contestaron.map((p) => (
                        <TarjetaContesto
                            key={p.id}
                            p={p}
                            onEnviar={(paso, texto) => enviar(p, paso, texto)}
                            onGuardar={(c) => guardar(p, c)}
                            onCliente={() => cliente(p)}
                        />
                    ))}
                </section>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────
// Piezas
// ─────────────────────────────────────────────────────────────

function Contador({ valor, label }: { valor: string; label: string }) {
    return (
        <div className="rounded-xl border border-border bg-card p-2.5 text-center">
            <p className="text-base font-extrabold tabular-nums text-foreground">{valor}</p>
            <p className="text-[10px] text-muted-foreground leading-tight">{label}</p>
        </div>
    );
}

function FiltroProvincia({ activo, onClick, children }: { activo: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            onClick={onClick}
            className={cn(
                "px-2.5 py-1 rounded-full text-[11px] font-bold border",
                activo ? "bg-emerald-500/15 text-emerald-200 border-emerald-500/40" : "bg-secondary text-muted-foreground border-border"
            )}
        >
            {children}
        </button>
    );
}

function VerMensaje({ texto }: { texto: string }) {
    return (
        <details className="text-[11px] text-muted-foreground">
            <summary className="cursor-pointer select-none">Ver el mensaje</summary>
            <p className="whitespace-pre-line mt-2 leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{texto}</p>
        </details>
    );
}

function Chip({ children, tono = "neutro" }: { children: React.ReactNode; tono?: "neutro" | "ok" | "alerta" }) {
    const tonos = {
        neutro: "bg-secondary text-muted-foreground border-border",
        ok: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
        alerta: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    };
    return <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold border", tonos[tono])}>{children}</span>;
}

function TarjetaContesto({
    p, onEnviar, onGuardar, onCliente,
}: {
    p: Prospecto;
    onEnviar: (paso: PasoMensajeAloj, texto: string) => void;
    onGuardar: (c: Partial<Prospecto>) => void;
    onCliente: () => void;
}) {
    const [nombre, setNombre] = useState(p.contacto_nombre);
    useEffect(() => setNombre(p.contacto_nombre), [p.id, p.contacto_nombre]);
    const borrador: Prospecto = { ...p, contacto_nombre: nombre };
    const pasos: PasoMensajeAloj[] = ["recepcion", "pedir_datos", "precio", "no_interesa"];
    return (
        <Tarjeta p={p} extra={<span />}>
            <p className="text-[11px] text-muted-foreground">
                Contestó {p.fecha_respuesta ? `el ${p.fecha_respuesta.split("-").reverse().slice(0, 2).join("/")}` : ""}
            </p>
            <label className="block space-y-1 text-[11px] text-muted-foreground">
                <span>¿Cómo se llama quien te contestó? (los mensajes lo usan)</span>
                <input
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    onBlur={() => nombre.trim() !== p.contacto_nombre && onGuardar({ contacto_nombre: nombre.trim() })}
                    placeholder="Ej: Marta"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm text-foreground"
                />
            </label>
            <div className="grid grid-cols-2 gap-2">
                {pasos.map((paso) => (
                    <Boton key={paso} onClick={() => onEnviar(paso, generarMensajeAloj(paso, borrador))} tono={paso === "no_interesa" ? "neutro" : "personal"}>
                        <span className="text-[11px]">{PASO_ALOJ_LABELS[paso]}</span>
                    </Boton>
                ))}
                <Boton onClick={onCliente} tono="ok" icon={UserPlus}>
                    <span className="text-[11px]">Pasó a cliente</span>
                </Boton>
            </div>
            <VerMensaje texto={generarMensajeAloj("pedir_datos", borrador)} />
        </Tarjeta>
    );
}

function TarjetaAloj({ p, onEnviar, onDescartar }: { p: Prospecto; onEnviar: (texto: string) => void; onDescartar: () => void }) {
    const texto = generarMensajeAloj("primer_contacto", p);
    const prioridadA = /prioridad a\b/i.test(p.notas || "");
    return (
        <Tarjeta p={p} extra={<span />}>
            <div className="flex flex-wrap gap-1.5">
                {p.ciudad && <Chip>{p.ciudad}</Chip>}
                {p.rubro && <Chip>{p.rubro}</Chip>}
                {enBooking(p) && <Chip tono="alerta">En Booking</Chip>}
                {prioridadA && <Chip tono="ok">Prioridad A</Chip>}
                {tipoAloj(p) === "hotel" && <Chip tono="alerta">Hotel: contesta la recepción</Chip>}
                {telefonoFijo(p) !== "no" && <Chip tono="alerta">{telefonoFijo(p) === "si" ? "Teléfono fijo" : "Puede ser fijo"}</Chip>}
                {p.reviews_count != null && <Chip>{p.reviews_count} reseñas{p.rating ? ` · ${p.rating}` : ""}</Chip>}
            </div>
            <div className="flex flex-wrap gap-3 text-[11px]">
                {p.maps_url && (
                    <a href={p.maps_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sky-300">
                        <ExternalLink className="w-3 h-3" /> Maps
                    </a>
                )}
                {p.instagram_url && (
                    <a href={p.instagram_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-fuchsia-300">
                        <ExternalLink className="w-3 h-3" /> Instagram
                    </a>
                )}
            </div>
            <VerMensaje texto={texto} />
            <Boton onClick={() => onEnviar(texto)} tono="business" icon={MessageCircle}>
                Mandar por WhatsApp
            </Boton>
            <details className="text-[11px] text-muted-foreground">
                <summary className="cursor-pointer select-none">Más opciones</summary>
                <div className="mt-2">
                    <Boton onClick={onDescartar} tono="neutro" icon={X}>
                        No es para esto (tiene web, cerró, es una cadena)
                    </Boton>
                </div>
            </details>
        </Tarjeta>
    );
}
