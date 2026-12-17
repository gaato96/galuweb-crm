import type { Metadata } from "next";
import { Toaster } from "sonner";
import { cotizacionPublica, estaVencida, venceEl } from "@/lib/cotizacion-publica";
import { clientesStore } from "@/lib/store";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { SeccionesPDF } from "@/lib/types";
import AceptarCotizacion from "./aceptar";

// La cotización tal como la ve el cliente en el celular. Solo salen de acá los
// datos de la propuesta: nada del relevamiento ni de las notas internas.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tu propuesta — Galu Diseño Web", description: "Propuesta de Galu Diseño Web", robots: { index: false, follow: false } };

const ANTES: [keyof SeccionesPDF, string][] = [["descripcion", "El proyecto"], ["alcance", "Qué incluye"], ["arquitectura", "Tecnología"], ["cronograma", "Tiempos"]];
const DESPUES: [keyof SeccionesPDF, string][] = [["terminos", "Condiciones"], ["conclusion", "Para cerrar"], ["proximos_pasos", "Cómo seguimos"]];

function Texto({ children }: { children: string }) {
    return (
        <div className="space-y-2 text-[15px] leading-relaxed text-slate-700">
            {children.split("\n").filter((l) => l.trim()).map((l, i) => {
                const limpio = l.trim().replace(/\*\*/g, "");
                return /^[-•*]\s*/.test(limpio) ? (
                    <p key={i} className="pl-4 relative before:content-[''] before:absolute before:left-0 before:top-[0.65em] before:w-1.5 before:h-1.5 before:rounded-full before:bg-amber-400">
                        {limpio.replace(/^[-•*]\s*/, "")}
                    </p>
                ) : (
                    <p key={i} className={/^\*\*.*\*\*$/.test(l.trim()) ? "font-bold text-slate-900 pt-2" : undefined}>{limpio}</p>
                );
            })}
        </div>
    );
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
    return (
        <main className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center text-center px-6 gap-2">
            <h1 className="text-xl font-extrabold">{titulo}</h1>
            <p className="text-sm text-slate-600 max-w-sm">{texto}</p>
        </main>
    );
}

export default async function CotizacionPublicaPage({ params }: { params: { token: string } }) {
    const q = await cotizacionPublica(params.token).catch((e) => {
        console.error("Cotización pública:", e);
        return undefined;
    });
    if (q === undefined) return <Aviso titulo="No pudimos abrir la propuesta" texto="Probá de nuevo en unos minutos." />;
    if (!q) return <Aviso titulo="Esta propuesta ya no está disponible" texto="Pedinos el link nuevo por WhatsApp y te lo mandamos." />;

    const cliente = await clientesStore.getPublico(q.cliente_id);
    const plata = (n: number) => formatCurrency(Number(n), q.moneda || "USD");
    const secciones = q.secciones_pdf || ({} as SeccionesPDF);
    const bloque = ([clave, titulo]: [keyof SeccionesPDF, string]) =>
        secciones[clave]?.trim() ? (
            <section key={clave} className="space-y-3">
                <h2 className="text-lg font-extrabold text-slate-900">{titulo}</h2>
                <Texto>{secciones[clave]!}</Texto>
            </section>
        ) : null;

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900">
            <Toaster position="top-center" />
            <header className="bg-[#101B2A] text-white border-b-4 border-[#FBC02D]">
                <div className="max-w-2xl mx-auto px-5 py-8 space-y-5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/icon-512x512.png" alt="Galu Diseño Web" className="h-14 w-auto" />
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-extrabold [overflow-wrap:anywhere]">Propuesta para {cliente?.negocio || cliente?.nombre || "tu negocio"}</h1>
                        <p className="text-sm text-slate-300 mt-1">
                            {formatDate(q.fecha_emision || q.created_at.slice(0, 10))} · {q.estado === "aceptada" ? "Aceptada" : estaVencida(q) ? `Venció el ${formatDate(venceEl(q))}` : `Válida hasta el ${formatDate(venceEl(q))}`}
                        </p>
                    </div>
                </div>
            </header>

            <main className="max-w-2xl mx-auto px-5 py-8 space-y-9 pb-16">
                {ANTES.map(bloque)}

                <section className="space-y-3">
                    <h2 className="text-lg font-extrabold">Inversión</h2>
                    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                        {q.items.map((i, n) => (
                            <div key={n} className="flex justify-between gap-4 px-4 py-3 border-b border-slate-100 text-sm">
                                <span className="text-slate-700 [overflow-wrap:anywhere]">{i.descripcion}</span>
                                <span className="font-semibold tabular-nums shrink-0">{plata(i.precio)}</span>
                            </div>
                        ))}
                        <div className="flex justify-between gap-4 px-4 py-4 bg-slate-900 text-white">
                            <span className="font-bold">Total</span>
                            <span className="text-lg font-extrabold tabular-nums">{plata(q.total)}</span>
                        </div>
                    </div>
                    {(q.plan_pago || []).length > 0 && (
                        <div className="grid sm:grid-cols-3 gap-2">
                            {q.plan_pago!.map((t, n) => (
                                <div key={n} className="rounded-2xl border border-slate-200 bg-white p-4">
                                    <p className="text-xs text-slate-500">{t.cuando}</p>
                                    <p className="text-lg font-extrabold tabular-nums">{plata(t.monto)}</p>
                                    {t.detalle && <p className="text-xs text-slate-500">{t.detalle}</p>}
                                </div>
                            ))}
                        </div>
                    )}
                    {q.pdf_url && <a href={q.pdf_url} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-bold text-sky-700 underline underline-offset-4">Ver el PDF</a>}
                </section>

                {DESPUES.map(bloque)}

                <AceptarCotizacion token={params.token} aceptada={q.estado === "aceptada"} vencida={estaVencida(q)} nombre={cliente?.nombre || ""} total={plata(q.total)} />
            </main>
        </div>
    );
}
