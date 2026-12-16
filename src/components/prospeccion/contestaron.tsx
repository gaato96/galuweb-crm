"use client";

// La pestaña "Contestaron" y los seguimientos que salen de ahí, iguales en
// Alojamientos, VivoMenu y Sarvo. La lógica está en src/lib/respuestas.ts.
//
// Un toque en una opción guarda qué dijo, abre el chat con la respuesta y saca
// la tarjeta de Contestaron. Las que necesitan un dato (la fecha, el motivo)
// lo piden ahí mismo y se pueden guardar sin mandar nada.

import { useEffect, useState } from "react";
import { CalendarClock, MessageCircle, Reply, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { cn, hoyISO } from "@/lib/utils";
import type { Prospecto } from "@/lib/types";
import { nombreCorto } from "@/lib/turnos";
import {
    MOTIVOS_NO_SIGUIO, TIPO_RESPUESTA_LABELS, cambiosCierre, cambiosPosponer, cambiosSeguimiento, enSeguimiento, fechaCorta,
    historial, motivoNoSiguio, noSiguio, seguimientoDe, sumarDias, tocaSeguimiento, type OpcionRespuesta,
} from "@/lib/respuestas";
import { Boton, Tarjeta, Vacio } from "./celular";

/** texto vacío = solo se guarda, no se abre ningún chat. */
export type Responder = (p: Prospecto, cambios: Partial<Prospecto>, texto: string, aviso: string) => void;
type Mensaje = (id: OpcionRespuesta["id"], p: Prospecto, fecha?: string) => string;

const inputCls = "w-full px-3 py-2 rounded-lg bg-background border border-border text-sm text-foreground";

/** Guarda, avisa qué pasó y deja deshacerlo: con un toque alcanza para equivocarse. */
export async function registrarRespuesta(
    guardar: (p: Prospecto, c: Partial<Prospecto>) => Promise<Prospecto | null>,
    p: Prospecto,
    cambios: Partial<Prospecto>,
    aviso: string
) {
    const antes = Object.fromEntries(Object.keys(cambios).map((k) => [k, p[k as keyof Prospecto]])) as Partial<Prospecto>;
    const guardado = await guardar(p, cambios);
    if (!guardado) return;
    toast.success(`${nombreCorto(p.negocio)}: ${aviso}`, {
        duration: 12000,
        action: { label: "Deshacer", onClick: () => guardar(guardado, antes) },
    });
}

/** Un dato que se guarda en este celular (el precio que se pasa por mensaje). */
export function usePrecio(clave: string): [string, (v: string) => void] {
    const [precio, setPrecio] = useState("");
    useEffect(() => {
        try {
            setPrecio(localStorage.getItem(clave) || "");
        } catch { /* sin storage: se pide de nuevo */ }
    }, [clave]);
    return [
        precio,
        (v) => {
            setPrecio(v);
            try { localStorage.setItem(clave, v); } catch { /* nada */ }
        },
    ];
}

function Chips({ opciones, valor, onElegir }: { opciones: { id: string; label: string }[]; valor: string; onElegir: (id: string) => void }) {
    return (
        <div className="flex flex-wrap gap-1.5">
            {opciones.map((o) => (
                <button
                    key={o.id}
                    onClick={() => onElegir(o.id)}
                    className={cn(
                        "px-3 py-2 rounded-full text-[11px] font-bold border",
                        valor === o.id ? "bg-primary text-primary-foreground border-primary" : "bg-secondary text-muted-foreground border-border"
                    )}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

function ElegirFecha({ fecha, onCambio, sinFecha }: { fecha: string; onCambio: (f: string) => void; sinFecha?: string }) {
    const hoy = hoyISO();
    const opciones = [
        ...(sinFecha ? [{ id: "", label: sinFecha }] : []),
        { id: sumarDias(hoy, 7), label: "1 semana" },
        { id: sumarDias(hoy, 15), label: "15 días" },
        { id: sumarDias(hoy, 30), label: "1 mes" },
        { id: sumarDias(hoy, 60), label: "2 meses" },
        { id: sumarDias(hoy, 90), label: "3 meses" },
    ];
    return (
        <div className="space-y-2">
            <Chips opciones={opciones} valor={fecha} onElegir={onCambio} />
            <label className="block space-y-1 text-[11px] text-muted-foreground">
                <span>O el día exacto</span>
                <input type="date" min={sumarDias(hoy, 1)} value={fecha} onChange={(e) => onCambio(e.target.value)} className={inputCls} />
            </label>
        </div>
    );
}

const fechaValida = (f: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(f) && f > hoyISO()) return true;
    toast.error("Elegí un día de mañana en adelante");
    return false;
};

function VerMensaje({ texto }: { texto: string }) {
    return (
        <details className="text-[11px] text-muted-foreground">
            <summary className="cursor-pointer select-none">Ver el mensaje</summary>
            <p className="whitespace-pre-line mt-2 leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{texto}</p>
        </details>
    );
}

/** El formulario de las opciones que necesitan un dato. */
function Panel({
    tipo, p, mensaje, onResponder, onCerrar,
}: {
    tipo: NonNullable<OpcionRespuesta["panel"]>;
    p: Prospecto;
    mensaje: Mensaje;
    onResponder: Responder;
    onCerrar: () => void;
}) {
    const [fecha, setFecha] = useState(tipo === "motivo" ? "" : sumarDias(hoyISO(), tipo === "nota" ? 7 : 30));
    const [motivo, setMotivo] = useState("");
    const [detalle, setDetalle] = useState("");

    const guardar = (conMensaje: boolean) => {
        const d = detalle.trim();
        if (tipo === "motivo") {
            const razon = motivo === "Otro" ? d : [motivo, d].filter(Boolean).join(" · ");
            if (!motivo || !razon) {
                toast.error(motivo ? "Escribí el motivo" : "Elegí por qué no siguió");
                return;
            }
            if (fecha && !fechaValida(fecha)) return;
            const texto = conMensaje ? mensaje("no_siguio", p, fecha) : "";
            if (fecha) {
                onResponder(p, cambiosSeguimiento(p, { tipo: "retomar", fecha, motivo: razon }), texto, `anotado, vuelve en Seguir el ${fechaCorta(fecha)}`);
            } else {
                onResponder(p, cambiosCierre(p, razon), texto, "cerrado con el motivo anotado");
            }
        } else {
            if (tipo === "nota" && !d) {
                toast.error("Escribí qué te dijo");
                return;
            }
            if (!fechaValida(fecha)) return;
            const id = tipo === "nota" ? "otra" : "mas_adelante";
            onResponder(p, cambiosSeguimiento(p, { tipo: id, fecha, motivo: d }), conMensaje ? mensaje(id, p, fecha) : "", `vuelve en Seguir el ${fechaCorta(fecha)}`);
        }
        onCerrar();
    };

    return (
        <div className="rounded-xl border border-primary/40 bg-background/40 p-3 space-y-3">
            {tipo === "motivo" && (
                <>
                    <p className="text-xs font-bold text-foreground">¿Por qué no siguió?</p>
                    <Chips opciones={MOTIVOS_NO_SIGUIO.map((m) => ({ id: m, label: m }))} valor={motivo} onElegir={setMotivo} />
                </>
            )}
            <label className="block space-y-1 text-[11px] text-muted-foreground">
                <span>{tipo === "nota" ? "¿Qué te dijo?" : "Detalle (opcional)"}</span>
                <input
                    value={detalle}
                    onChange={(e) => setDetalle(e.target.value)}
                    placeholder={
                        tipo === "motivo" ? "Ej: podía pagar hasta 150 mil" : tipo === "fecha" ? "Ej: después de la temporada" : "Ej: está de viaje, vuelve el lunes"
                    }
                    className={inputCls}
                />
            </label>
            <div className="space-y-1.5">
                <p className="text-xs font-bold text-foreground">{tipo === "motivo" ? "¿Le volvés a escribir?" : "¿Cuándo le volvés a escribir?"}</p>
                <ElegirFecha fecha={fecha} onCambio={setFecha} sinFecha={tipo === "motivo" ? "No, cerrarlo" : undefined} />
            </div>
            {tipo !== "nota" && (
                <>
                    <VerMensaje texto={mensaje(tipo === "motivo" ? "no_siguio" : "mas_adelante", p, fecha)} />
                    <Boton onClick={() => guardar(true)} tono="business" icon={MessageCircle}>
                        Guardar y responderle
                    </Boton>
                </>
            )}
            <div className="grid grid-cols-2 gap-2">
                <Boton onClick={onCerrar} tono="neutro">Cancelar</Boton>
                <Boton onClick={() => guardar(false)} tono="ok">{tipo === "nota" ? "Guardar" : "Solo guardar"}</Boton>
            </div>
        </div>
    );
}

function Historial({ p }: { p: Prospecto }) {
    const lineas = historial(p);
    if (lineas.length === 0) return null;
    return (
        <ul className="rounded-lg bg-secondary/50 px-3 py-2 space-y-0.5 text-[11px] text-muted-foreground">
            {lineas.map((l, i) => <li key={i} className="[overflow-wrap:anywhere]">{l}</li>)}
        </ul>
    );
}

export function TarjetaContesto({
    p, opciones, mensaje, precio, onPrecio, labelCliente, onResponder, onGuardar, onCliente, children,
}: {
    p: Prospecto;
    opciones: OpcionRespuesta[];
    mensaje: Mensaje;
    /** Solo donde el precio no está en el código: se carga una vez desde acá. */
    precio?: string;
    onPrecio?: (v: string) => void;
    labelCliente: string;
    onResponder: Responder;
    onGuardar: (c: Partial<Prospecto>) => void;
    onCliente: () => void;
    children?: React.ReactNode;
}) {
    const [nombre, setNombre] = useState(p.contacto_nombre);
    const [soloAnotar, setSoloAnotar] = useState(false);
    const [panel, setPanel] = useState<OpcionRespuesta["panel"] | "precio" | null>(null);
    const [precioNuevo, setPrecioNuevo] = useState("");
    useEffect(() => setNombre(p.contacto_nombre), [p.id, p.contacto_nombre]);
    const borrador: Prospecto = { ...p, contacto_nombre: nombre.trim() };

    const elegir = (o: OpcionRespuesta) => {
        if (o.panel) {
            setPanel(o.panel);
            return;
        }
        // Sin precio cargado, el mensaje saldría con un hueco.
        if (o.id === "precio" && onPrecio && !precio && !soloAnotar) {
            setPanel("precio");
            return;
        }
        const texto = soloAnotar ? "" : mensaje(o.id, borrador);
        if (o.id === "no_interesa") {
            onResponder(borrador, cambiosCierre(borrador), texto, "cerrado, dijo que no");
            return;
        }
        if (o.id === "no_siguio") return;
        const fecha = sumarDias(hoyISO(), o.dias ?? 3);
        onResponder(borrador, cambiosSeguimiento(borrador, { tipo: o.id, fecha, motivo: "" }), texto, `guardado, vuelve en Seguir el ${fechaCorta(fecha)}`);
    };

    return (
        <Tarjeta p={p} extra={<span />}>
            <p className="text-[11px] text-muted-foreground">Contestó {p.fecha_respuesta ? `el ${fechaCorta(p.fecha_respuesta)}` : ""}</p>
            <Historial p={p} />
            <label className="block space-y-1 text-[11px] text-muted-foreground">
                <span>¿Cómo se llama quien te contestó? (los mensajes lo usan)</span>
                <input
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    onBlur={() => nombre.trim() !== p.contacto_nombre && onGuardar({ contacto_nombre: nombre.trim() })}
                    placeholder="Ej: Marta"
                    className={inputCls}
                />
            </label>

            {panel === "precio" ? (
                <div className="rounded-xl border border-primary/40 bg-background/40 p-3 space-y-3">
                    <label className="block space-y-1 text-[11px] text-muted-foreground">
                        <span>¿Qué precio le pasás? Queda guardado en este celular para los próximos</span>
                        <input value={precioNuevo} onChange={(e) => setPrecioNuevo(e.target.value)} placeholder="El monto y cada cuánto: $… por mes" className={inputCls} />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                        <Boton onClick={() => setPanel(null)} tono="neutro">Cancelar</Boton>
                        <Boton
                            onClick={() => {
                                onPrecio?.(precioNuevo.trim());
                                setPanel(null);
                            }}
                            tono="ok"
                            disabled={!precioNuevo.trim()}
                        >
                            Guardar precio
                        </Boton>
                    </div>
                </div>
            ) : panel ? (
                <Panel key={panel} tipo={panel} p={borrador} mensaje={mensaje} onResponder={onResponder} onCerrar={() => setPanel(null)} />
            ) : (
                <>
                    <p className="text-xs font-bold text-foreground">¿Qué te dijo?</p>
                    <label className="flex items-center gap-2 text-[11px] text-muted-foreground min-h-[32px]">
                        <input type="checkbox" checked={soloAnotar} onChange={(e) => setSoloAnotar(e.target.checked)} className="w-4 h-4" />
                        Ya le respondí yo: solo anotarlo, sin abrir el chat
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                        {opciones.map((o) => (
                            <Boton
                                key={o.id}
                                onClick={() => elegir(o)}
                                tono={o.id === "no_interesa" || o.id === "no_siguio" ? "neutro" : o.panel ? "alerta" : "personal"}
                            >
                                <span className="text-[11px]">{o.label}</span>
                            </Boton>
                        ))}
                        <Boton onClick={onCliente} tono="ok" icon={UserPlus}>
                            <span className="text-[11px]">{labelCliente}</span>
                        </Boton>
                    </div>
                    {onPrecio && precio && (
                        <button
                            onClick={() => {
                                setPrecioNuevo(precio);
                                setPanel("precio");
                            }}
                            className="text-[11px] text-muted-foreground underline underline-offset-2"
                        >
                            Precio que se manda: {precio}. Cambiarlo
                        </button>
                    )}
                    <details className="text-[11px] text-muted-foreground">
                        <summary className="cursor-pointer select-none">Ver qué mensaje manda cada botón</summary>
                        <div className="mt-2 space-y-3">
                            {opciones.filter((o) => !o.panel).map((o) => (
                                <div key={o.id}>
                                    <p className="font-bold">{o.label}</p>
                                    <p className="whitespace-pre-line leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{mensaje(o.id, borrador)}</p>
                                </div>
                            ))}
                        </div>
                    </details>
                    {children}
                </>
            )}
        </Tarjeta>
    );
}

/** Los que ya respondieron y hoy toca volver a escribirles. */
export function TarjetaSeguimiento({
    p, texto, mensaje, onEnviar, onContesto, onResponder,
}: {
    p: Prospecto;
    texto: string;
    mensaje: Mensaje;
    onEnviar: () => void;
    onContesto: () => void;
    onResponder: Responder;
}) {
    const [abierto, setAbierto] = useState<"fecha" | "motivo" | null>(null);
    const [fecha, setFecha] = useState(sumarDias(hoyISO(), 7));
    const s = seguimientoDe(p);
    if (!s) return null;
    return (
        <Tarjeta p={p} extra={<span />}>
            <p className="text-[11px] text-amber-200/90 [overflow-wrap:anywhere]">
                {TIPO_RESPUESTA_LABELS[s.tipo]}
                {s.motivo ? ` · ${s.motivo}` : ""}
                {p.fecha_revision ? ` · hablaron el ${fechaCorta(p.fecha_revision)}` : ""}
            </p>
            <Historial p={p} />
            {abierto === "motivo" ? (
                <Panel tipo="motivo" p={p} mensaje={mensaje} onResponder={onResponder} onCerrar={() => setAbierto(null)} />
            ) : abierto === "fecha" ? (
                <div className="rounded-xl border border-primary/40 bg-background/40 p-3 space-y-3">
                    <ElegirFecha fecha={fecha} onCambio={setFecha} />
                    <div className="grid grid-cols-2 gap-2">
                        <Boton onClick={() => setAbierto(null)} tono="neutro">Cancelar</Boton>
                        <Boton
                            onClick={() => {
                                if (!fechaValida(fecha)) return;
                                onResponder(p, cambiosPosponer(p, fecha), "", `pasado para el ${fechaCorta(fecha)}`);
                                setAbierto(null);
                            }}
                            tono="ok"
                        >
                            Guardar
                        </Boton>
                    </div>
                </div>
            ) : (
                <>
                    <VerMensaje texto={texto} />
                    <div className="grid grid-cols-2 gap-2">
                        <Boton onClick={onEnviar} tono="business" icon={MessageCircle}>Enviar</Boton>
                        <Boton onClick={onContesto} tono="ok" icon={Reply}>Contestó</Boton>
                        <Boton onClick={() => setAbierto("fecha")} tono="neutro" icon={CalendarClock}>
                            <span className="text-[11px]">Otra fecha</span>
                        </Boton>
                        <Boton onClick={() => setAbierto("motivo")} tono="neutro">
                            <span className="text-[11px]">No siguió: anotar por qué</span>
                        </Boton>
                    </div>
                </>
            )}
        </Tarjeta>
    );
}

/** Los que ya respondieron y todavía no les toca, con la fecha de cada uno. */
export function Agenda({ prospectos, onContesto }: { prospectos: Prospecto[]; onContesto: (p: Prospecto) => void }) {
    const lista = prospectos
        .filter((p) => enSeguimiento(p) && !tocaSeguimiento(p))
        .map((p) => ({ p, s: seguimientoDe(p)! }))
        .sort((a, b) => a.s.fecha.localeCompare(b.s.fecha));
    if (lista.length === 0) return null;
    return (
        <details className="rounded-xl border border-border bg-card/40 p-3" open>
            <summary className="text-xs text-muted-foreground cursor-pointer">En conversación ({lista.length}): cuándo le toca a cada uno</summary>
            <div className="mt-3 space-y-3">
                {lista.map(({ p, s }) => (
                    <div key={p.id} className="flex items-center justify-between gap-2">
                        <span className="text-xs text-foreground [overflow-wrap:anywhere]">
                            {nombreCorto(p.negocio)}
                            <span className="block text-[11px] text-muted-foreground">
                                {p.fecha_revision_fu1 ? `seguimiento enviado el ${fechaCorta(p.fecha_revision_fu1)}` : `vuelve el ${fechaCorta(s.fecha)}`}
                                {` · ${TIPO_RESPUESTA_LABELS[s.tipo]}${s.motivo ? ` · ${s.motivo}` : ""}`}
                            </span>
                        </span>
                        <button onClick={() => onContesto(p)} className="shrink-0 py-2 text-[11px] font-bold text-emerald-300">
                            Contestó
                        </button>
                    </div>
                ))}
            </div>
        </details>
    );
}

/** Los que se interesaron y quedaron en la nada, con la cuenta por motivo. */
export function NoSiguieron({ prospectos, onContesto }: { prospectos: Prospecto[]; onContesto: (p: Prospecto) => void }) {
    const lista = prospectos.filter(noSiguio).sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
    if (lista.length === 0) return null;
    const cuenta = new Map<string, number>();
    for (const p of lista) {
        const principal = motivoNoSiguio(p).split(" · ")[0];
        const clave = MOTIVOS_NO_SIGUIO.includes(principal) ? principal : "Otro";
        cuenta.set(clave, (cuenta.get(clave) || 0) + 1);
    }
    return (
        <details className="rounded-xl border border-border bg-card/40 p-3">
            <summary className="text-xs text-muted-foreground cursor-pointer">Les interesó y no siguieron ({lista.length})</summary>
            <p className="mt-2 text-[11px] text-foreground">
                {Array.from(cuenta.entries())
                    .sort((a, b) => b[1] - a[1])
                    .map(([m, n]) => `${m}: ${n}`)
                    .join(" · ")}
            </p>
            <div className="mt-3 space-y-3">
                {lista.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2">
                        <span className="text-xs text-foreground [overflow-wrap:anywhere]">
                            {nombreCorto(p.negocio)}
                            <span className="block text-[11px] text-muted-foreground">{motivoNoSiguio(p)}</span>
                        </span>
                        <button onClick={() => onContesto(p)} className="shrink-0 py-2 text-[11px] font-bold text-emerald-300">
                            Retomar
                        </button>
                    </div>
                ))}
            </div>
        </details>
    );
}

export function SinContestar() {
    return <Vacio texto="No hay nadie esperando que le respondas." />;
}
