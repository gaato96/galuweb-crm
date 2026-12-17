"use client";

import { useEffect, useState, useRef } from "react";
import { Bell, X, CheckCircle2, Clock, DollarSign, CheckSquare, CheckCheck, CalendarClock, UserCheck, Reply, Server } from "lucide-react";
import { useRouter } from "next/navigation";
import { cn, hoyISO } from "@/lib/utils";
import { leerHoy } from "@/lib/hoy-datos";
import { armarHoy, type GrupoHoy, type ItemHoy } from "@/lib/hoy";

// La misma lista que la pantalla de inicio (lib/hoy.ts): prospectos que esperan
// respuesta, cobros, abonos, entregas, tickets y vencimientos.

const STORAGE_KEY = "crm_notifs_read_v2";

function getReadIds(): Set<string> {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
        return new Set();
    }
}

function saveReadIds(ids: Set<string>) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(ids)));
    } catch { /* */ }
}

const ICONOS: Record<GrupoHoy, React.ComponentType<{ className?: string }>> = {
    responder: Reply, seguir: Clock, cobrar: DollarSign, cliente: UserCheck, entregas: CalendarClock, tareas: CheckSquare, vencen: Server,
};

// ── Main Component ─────────────────────────────────────────────────────────────
export default function NotificationsPanel() {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [notifs, setNotifs] = useState<ItemHoy[]>([]);
    const [readIds, setReadIds] = useState<Set<string>>(new Set());
    const [loaded, setLoaded] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);

    // Load CRM data and generate notifications
    const loadNotifs = async () => {
        try {
            const { datos } = await leerHoy();
            setNotifs(armarHoy(datos, hoyISO()));
        } catch {/* ignore */}
    };

    useEffect(() => {
        setReadIds(getReadIds());
        // La pantalla de inicio lee lo mismo: se le deja terminar primero.
        const t = setTimeout(() => loadNotifs().then(() => setLoaded(true)), 1500);
        return () => clearTimeout(t);
    }, []);

    // Reload when panel opens
    useEffect(() => {
        if (open) loadNotifs().then(() => setLoaded(true));
    }, [open]);

    // Close on outside click
    useEffect(() => {
        const handle = (e: MouseEvent) => {
            if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        if (open) document.addEventListener("mousedown", handle);
        return () => document.removeEventListener("mousedown", handle);
    }, [open]);

    const unreadNotifs = notifs.filter((n) => !readIds.has(n.id));
    const unreadCount = unreadNotifs.length;

    const markAsRead = (id: string) => {
        const updated = new Set(readIds).add(id);
        setReadIds(updated);
        saveReadIds(updated);
    };

    const markAllRead = () => {
        const updated = new Set(Array.from(readIds).concat(notifs.map((n) => n.id)));
        setReadIds(updated);
        saveReadIds(updated);
    };

    return (
        <div className="relative" ref={panelRef}>
            {/* Bell Button */}
            <button
                onClick={() => setOpen((v) => !v)}
                aria-label="Notificaciones"
                className={cn(
                    "relative flex items-center justify-center w-9 h-9 rounded-xl bg-secondary/60 hover:bg-accent border border-border/50 transition-all active:scale-95",
                    open && "bg-accent border-primary/30"
                )}
            >
                <Bell className="w-4 h-4 text-muted-foreground" />
                {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-primary rounded-full text-[10px] font-black text-primary-foreground flex items-center justify-center ring-2 ring-background animate-bounce-once">
                        {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                )}
            </button>

            {/* Panel */}
            {open && (
                <div className="absolute right-0 top-12 z-50 w-[340px] sm:w-[380px] max-h-[75vh] flex flex-col rounded-2xl border border-border/60 bg-card/95 backdrop-blur-xl shadow-2xl shadow-black/30 animate-slide-down overflow-hidden">
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 bg-secondary/20 shrink-0">
                        <div className="flex items-center gap-2">
                            <Bell className="w-4 h-4 text-primary" />
                            <h3 className="text-sm font-bold text-foreground">Notificaciones</h3>
                            {unreadCount > 0 && (
                                <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded-full font-bold">
                                    {unreadCount} nuevas
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-1">
                            {unreadCount > 0 && (
                                <button
                                    onClick={markAllRead}
                                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground font-semibold px-2 py-1 rounded-lg hover:bg-secondary transition-colors"
                                    title="Marcar todas como leídas"
                                >
                                    <CheckCheck className="w-3.5 h-3.5" />
                                    Todo leído
                                </button>
                            )}
                            <button
                                onClick={() => setOpen(false)}
                                className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    {/* List */}
                    <div className="flex-1 overflow-y-auto custom-scrollbar">
                        {!loaded ? (
                            <div className="space-y-2 p-4">
                                {[...Array(3)].map((_, i) => (
                                    <div key={i} className="h-14 rounded-xl bg-secondary/40 animate-pulse" />
                                ))}
                            </div>
                        ) : notifs.length === 0 ? (
                            <div className="py-14 flex flex-col items-center text-center px-6">
                                <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-3">
                                    <CheckCircle2 className="w-7 h-7 text-primary/60" />
                                </div>
                                <p className="text-sm font-bold text-foreground">Todo en orden</p>
                                <p className="text-xs text-muted-foreground mt-1">
                                    Nadie espera respuesta y no hay nada vencido.
                                </p>
                            </div>
                        ) : (
                            <div className="p-2 space-y-1">
                                {notifs.map((n) => {
                                    const isRead = readIds.has(n.id);
                                    const Icono = ICONOS[n.grupo];
                                    return (
                                        <button
                                            key={n.id}
                                            onClick={() => { markAsRead(n.id); setOpen(false); router.push(n.href); }}
                                            className={cn(
                                                "w-full text-left flex items-start gap-3 p-3 rounded-xl border transition-colors",
                                                isRead ? "opacity-50 border-transparent" : n.urgente ? "bg-amber-500/5 border-amber-500/20 hover:border-amber-500/40" : "bg-secondary/30 border-border hover:border-primary/30"
                                            )}
                                        >
                                            <span className={cn("mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0", n.urgente ? "bg-amber-500/15 text-amber-300" : "bg-secondary text-muted-foreground")}>
                                                <Icono className="w-4 h-4" />
                                            </span>
                                            <span className="flex-1 min-w-0">
                                                <span className="block text-xs font-bold text-foreground leading-snug [overflow-wrap:anywhere]">{n.titulo}</span>
                                                <span className="block text-[11px] text-muted-foreground mt-0.5 leading-snug line-clamp-2">{n.detalle}</span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    {notifs.length > 0 && (
                        <div className="px-4 py-2.5 border-t border-border/60 bg-secondary/10 shrink-0 text-center">
                            <p className="text-[10px] text-muted-foreground">
                                {notifs.length - unreadCount} leídas · {unreadCount} sin leer
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
