"use client";

import { CierreVenta } from "@/components/prospeccion/cierre-venta";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    ClipboardList, Plus, Upload, Download, RefreshCw, Search, Target,
    Table2, Columns3, BarChart3, Loader2, ExternalLink, Instagram, Phone,
    AlertTriangle, CheckCircle2, Clock, Stethoscope, UtensilsCrossed, Globe,
    ScanSearch, Copy, Trash2, X, Handshake, BedDouble, MoreHorizontal, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type {
    Prospecto, EstadoProspecto, ClasificacionWeb, ScraperBusqueda, Sistema, ListaProspeccion,
} from "@/lib/types";
import {
    ESTADO_PROSPECTO_LABELS, ESTADO_PROSPECTO_COLORS, CLASIFICACION_WEB_LABELS,
    QUIEN_LEYO_LABELS, SISTEMA_LABELS, SISTEMA_PITCH,
    SISTEMAS_ACTIVOS, SISTEMAS_ARCHIVADOS, sistemaArchivado,
} from "@/lib/types";
import { prospectosStore, scraperStore, listasStore, mensajeError, type ResultadoImportacion } from "@/lib/store";
import {
    calcularNivelDato, normalizarEscaneo, normalizar, proximaAccion, hoyISO,
    prospectoVacio, fueEnviado, respondio, tasaPorNivelDato, tasaPorRubro,
    tasaPorQuienLeyo, tasaPorLista, tasaPorPais, diagnosticoEmbudo, diasDesde,
    NIVEL_DATO_COLORS, PASO_MENSAJE_LABELS, motivoFueraDeCola, compararParaCola,
    detectarDuplicados, reseñasSanas, MOTIVO_SIN_ESCANEAR, MOTIVO_FALTA_A_MANO, MUESTRA_MINIMA_LISTA,
    copiarASistema, indexarPorNegocio, gemeloYaContactado, fechaDeContacto, fueEnviado as yaSeEnvio,
    type CorteMetrica,
} from "@/lib/prospeccion";
import { calcularRampaVivoMenu, avisoDiaVivoMenu, prioridadVivo, detectarCadenas } from "@/lib/vivomenu-mensajes";
import { prioridadAloj } from "@/lib/alojamientos-mensajes";
import { resumenEscaneo, type EscaneoAutomatico } from "@/lib/escaneo-auto";
import ProspectoModal from "./prospecto-modal";
import ImportarPanel, { type DestinoImportacion } from "./importar-panel";

type Vista = "cola" | "planilla" | "embudo" | "metricas";

const VISTAS: { id: Vista; label: string; corto: string; icon: typeof Target }[] = [
    { id: "cola", label: "Cola del día", corto: "Cola", icon: Target },
    { id: "planilla", label: "Planilla", corto: "Planilla", icon: Table2 },
    { id: "embudo", label: "Embudo", corto: "Embudo", icon: Columns3 },
    { id: "metricas", label: "Métricas", corto: "Métricas", icon: BarChart3 },
];

/**
 * Los sistemas que se trabajan desde su pantalla del celular: su orden manda
 * también acá, y no se les pide "el dato de personalización" (el mensaje sale
 * de lo que trajo la importación, que va en las notas).
 */
const CON_PANTALLA_PROPIA: Sistema[] = ["alojamientos", "vivomenu"];
const CLAVE_SISTEMA = "prospeccion-sistema";

const SISTEMA_ICONS: Record<Sistema, typeof Globe> = {
    galu: Globe,
    vivomenu: UtensilsCrossed,
    agencias: Handshake,
    odontologia: Stethoscope,
    alojamientos: BedDouble,
};

/**
 * Orden de las solapas: primero los que admiten carga nueva, y los archivados
 * al final. "galu" sigue estando —sus 45 prospectos son el registro de qué se
 * probó— pero no puede seguir siendo la primera puerta que se ve.
 */
const SISTEMAS_EN_ORDEN: Sistema[] = [...SISTEMAS_ACTIVOS, ...SISTEMAS_ARCHIVADOS];

const COLUMNAS_EMBUDO: EstadoProspecto[] = [
    "sin_calificar", "calificado", "enviado", "fu1", "fu2", "fu3", "respondio", "revision_enviada", "reunion",
    // "acordado" va entre la reunión y el cliente porque eso es: ya dijo que sí,
    // todavía no facturó. Es la meta del carril de agencias y hasta ahora no
    // tenía columna, así que esos acuerdos no se veían en ningún lado.
    "acordado", "cliente",
];

/**
 * Las once columnas no entran en una pantalla normal, y leer una fila obligaba a
 * deslizar de costado. Se ordenan por lo que hace falta para decidir a quién
 * escribir: el negocio, el dato y el estado siempre; el resto va apareciendo a
 * medida que hay ancho. Ninguna se pierde — en pantalla chica están en las
 * tarjetas, y el detalle completo está en la ficha.
 */
const COLUMNAS_PLANILLA: { label: string; oculta: string }[] = [
    { label: "Envío", oculta: "hidden 2xl:table-cell" },
    { label: "Negocio", oculta: "" },
    { label: "Rubro", oculta: "hidden xl:table-cell" },
    { label: "Ciudad", oculta: "hidden 2xl:table-cell" },
    { label: "Canal", oculta: "hidden lg:table-cell" },
    { label: "Clasif. web", oculta: "hidden 2xl:table-cell" },
    { label: "Dato usado", oculta: "" },
    { label: "Nivel", oculta: "" },
    { label: "Leyó", oculta: "hidden 2xl:table-cell" },
    { label: "Estado", oculta: "" },
    { label: "Score", oculta: "" },
];

/** Objetivo diario de Galu: 10 mensajes por bloque de trabajo (doc 08). */
const OBJETIVO_DIARIO_GALU = 10;

export default function ProspeccionPage() {
    const [prospectos, setProspectos] = useState<Prospecto[]>([]);
    const [busquedas, setBusquedas] = useState<ScraperBusqueda[]>([]);
    const [listas, setListas] = useState<ListaProspeccion[]>([]);
    const [cargando, setCargando] = useState(true);
    const [errorCarga, setErrorCarga] = useState<string | null>(null);

    // Arranca en el último sistema que se usó; la primera vez, en alojamientos,
    // que es lo que se trabaja desde el 2026-12-06 (agencias está en pausa).
    const [sistemaActivo, setSistemaActivoState] = useState<Sistema>("alojamientos");
    useEffect(() => {
        try {
            const guardado = localStorage.getItem(CLAVE_SISTEMA) as Sistema | null;
            if (guardado && guardado in SISTEMA_LABELS) setSistemaActivoState(guardado);
        } catch { /* sin storage: queda alojamientos */ }
    }, []);
    const setSistemaActivo = useCallback((s: Sistema) => {
        setSistemaActivoState(s);
        try { localStorage.setItem(CLAVE_SISTEMA, s); } catch { /* nada */ }
    }, []);
    const [verFiltros, setVerFiltros] = useState(false);
    const [verTodosFollowUps, setVerTodosFollowUps] = useState(false);
    const [copiando, setCopiando] = useState(false);
    const [vista, setVista] = useState<Vista>("cola");
    const [busqueda, setBusqueda] = useState("");
    const [filtroRubro, setFiltroRubro] = useState("");
    const [filtroEstado, setFiltroEstado] = useState<EstadoProspecto | "">("");
    const [filtroSegmento, setFiltroSegmento] = useState<ClasificacionWeb | "">("");
    const [filtroNivel, setFiltroNivel] = useState<string>("");
    /** "" = todos · "sin" = los cargados antes de que existieran los listados. */
    const [filtroLista, setFiltroLista] = useState<string>("");
    /** "" = todos · "ya" = solo los que ya se contactaron por otro sistema · "no" = solo los vírgenes. */
    const [filtroGemelo, setFiltroGemelo] = useState<"" | "ya" | "no">("");

    const [seleccionado, setSeleccionado] = useState<Prospecto | null>(null);
    const [mostrarImportar, setMostrarImportar] = useState(false);
    const [recalculando, setRecalculando] = useState(false);
    const [escaneoLote, setEscaneoLote] = useState<{ hechos: number; total: number } | null>(null);
    const [mostrarDuplicados, setMostrarDuplicados] = useState(false);

    // ─── Carga ───
    const cargar = useCallback(async () => {
        setCargando(true);
        setErrorCarga(null);
        try {
            const data = await prospectosStore.getAll();
            setProspectos(data);
        } catch (e) {
            const msg = mensajeError(e);
            setErrorCarga(msg);
        } finally {
            setCargando(false);
        }
    }, []);

    const cargarListas = useCallback(() => {
        // Si la tabla todavía no existe (migración sin correr), la pantalla sigue
        // funcionando exactamente como antes: sin listados, no sin prospección.
        listasStore.getAll().then(setListas).catch(() => setListas([]));
    }, []);

    useEffect(() => {
        cargar();
        cargarListas();
        scraperStore.getAllSearches().then(setBusquedas).catch(() => setBusquedas([]));
    }, [cargar, cargarListas]);

    // ─── Derivados ───

    // Cada sistema tiene su propia cola de trabajo, ritmo y métricas — pero
    // conviven en la misma tabla para reusar scraping, escalera de datos y score.
    const prospectosDelSistema = useMemo(
        () => prospectos.filter((p) => p.sistema === sistemaActivo),
        [prospectos, sistemaActivo]
    );

    const rampaVivoMenu = useMemo(
        () => (sistemaActivo === "vivomenu" ? calcularRampaVivoMenu(prospectosDelSistema) : null),
        [sistemaActivo, prospectosDelSistema]
    );
    const objetivoDiario = rampaVivoMenu?.porDia ?? OBJETIVO_DIARIO_GALU;
    const avisoDia = sistemaActivo === "vivomenu" ? avisoDiaVivoMenu() : null;

    const rubros = useMemo(
        () => Array.from(new Set(prospectosDelSistema.map((p) => p.rubro).filter(Boolean))).sort(),
        [prospectosDelSistema]
    );

    /** Los listados del sistema activo, con cuántos prospectos tiene cada uno. */
    const listasDelSistema = useMemo(() => {
        const cuenta = new Map<string, number>();
        for (const p of prospectosDelSistema) {
            if (p.lista_id) cuenta.set(p.lista_id, (cuenta.get(p.lista_id) || 0) + 1);
        }
        return listas
            .filter((l) => l.sistema === sistemaActivo && !l.archivada)
            .map((l) => ({ ...l, cantidad: cuenta.get(l.id) || 0 }));
    }, [listas, sistemaActivo, prospectosDelSistema]);

    const nombrePorLista = useMemo(
        () => new Map(listas.map((l) => [l.id, l.nombre])),
        [listas]
    );

    /**
     * El mismo negocio puede estar cargado en varios sistemas —es lo que pasa al
     * copiar una lista de un producto a otro—. El índice cruza TODOS los
     * prospectos, no solo los del sistema activo, para poder avisar en cada ficha
     * si a ese negocio ya se le escribió desde otro lado.
     */
    const indiceNegocios = useMemo(() => indexarPorNegocio(prospectos), [prospectos]);

    const hayGemelos = useMemo(
        () => prospectosDelSistema.some((p) => gemeloYaContactado(p, indiceNegocios)),
        [prospectosDelSistema, indiceNegocios]
    );

    const filtrosActivos = [filtroLista, filtroRubro, filtroEstado, filtroSegmento, filtroNivel, filtroGemelo].filter(Boolean).length;

    const filtrados = useMemo(() => {
        const q = normalizar(busqueda);
        return prospectosDelSistema.filter((p) => {
            if (q && ![p.negocio, p.rubro, p.especialidad, p.ciudad, p.pais, p.dato_usado, p.telefono, p.email].some(
                (v) => v && normalizar(v).includes(q)
            )) return false;
            if (filtroLista === "sin" ? !!p.lista_id : filtroLista && p.lista_id !== filtroLista) return false;
            if (filtroRubro && p.rubro !== filtroRubro) return false;
            if (filtroEstado && p.estado !== filtroEstado) return false;
            if (filtroSegmento && p.clasificacion_web !== filtroSegmento) return false;
            if (filtroNivel) {
                const n = calcularNivelDato(normalizarEscaneo(p.escaneo));
                if (filtroNivel === "sin" ? n !== null : String(n) !== filtroNivel) return false;
            }
            if (filtroGemelo) {
                const gemelo = gemeloYaContactado(p, indiceNegocios);
                if (filtroGemelo === "ya" ? !gemelo : !!gemelo) return false;
            }
            return true;
        });
    }, [prospectosDelSistema, busqueda, filtroLista, filtroRubro, filtroEstado, filtroSegmento, filtroNivel, filtroGemelo, indiceNegocios]);

    /**
     * Orden de trabajo de §8: primero el segmento, después el score.
     * Los ya contactados y los descartados salen de la cola.
     */
    const { cola, fueraDeCola } = useMemo(() => {
        const pendientes = filtrados.filter(
            (p) => p.estado === "sin_calificar" || p.estado === "calificado"
        );
        // Los que no dan el volumen mínimo salen de la cola, pero se cuentan aparte:
        // un filtro que no se ve es un filtro en el que no se puede confiar.
        const descartables = pendientes.filter((p) => motivoFueraDeCola(p) !== null);
        // Alojamientos y VivoMenu usan el mismo orden que su pantalla del
        // celular: si no, esta cola le mostraba primero a los hoteles y a las
        // cadenas que allá van al final.
        const cadenas = sistemaActivo === "vivomenu" ? detectarCadenas(prospectosDelSistema) : undefined;
        const orden =
            sistemaActivo === "alojamientos"
                ? (a: Prospecto, b: Prospecto) => prioridadAloj(b) - prioridadAloj(a)
                : sistemaActivo === "vivomenu"
                ? (a: Prospecto, b: Prospecto) => prioridadVivo(b, cadenas) - prioridadVivo(a, cadenas)
                : compararParaCola(sistemaActivo);
        const trabajables = pendientes
            .filter((p) => motivoFueraDeCola(p) === null)
            .sort(orden);
        return { cola: trabajables, fueraDeCola: descartables };
    }, [filtrados, sistemaActivo, prospectosDelSistema]);

    /** Follow-ups que tocan hoy, según la cadencia del sistema activo. */
    const followUpsPendientes = useMemo(
        () =>
            prospectosDelSistema
                .map((p) => ({ p, accion: proximaAccion(p) }))
                .filter((x) => x.accion?.vencido)
                .sort((a, b) => (b.accion?.dias ?? 0) - (a.accion?.dias ?? 0)),
        [prospectosDelSistema]
    );

    /**
     * El recorrido de las flechas se CONGELA al abrir una ficha y no se recalcula
     * mientras el modal está abierto.
     *
     * Si se derivara en vivo de la cola, registrar el envío echaría al prospecto de
     * la lista en el mismo gesto (pasa a "enviado" y la cola solo tiene sin calificar
     * y calificados): la ficha quedaría fuera de su propio recorrido y las flechas y
     * el "Guardar y seguir" desaparecerían justo cuando hacen falta, que es para
     * pasar al siguiente. Trabajar el bloque del día implica ir cambiando de estado,
     * así que la lista tiene que sobrevivir a esos cambios.
     */
    const [recorridoIds, setRecorridoIds] = useState<string[]>([]);

    const abrirProspecto = useCallback((p: Prospecto, lista: Prospecto[]) => {
        const ids = lista.map((x) => x.id);
        // Los de "fuera de la cola" se abren desde la misma vista pero no están en
        // la cola: sin esto quedarían fuera de su propio recorrido. Se abren solos.
        setRecorridoIds(ids.includes(p.id) ? ids : [p.id]);
        setSeleccionado(p);
    }, []);

    /** Los ids del recorrido resueltos contra el estado actual (y sin los borrados). */
    const listaNavegable = useMemo(() => {
        if (recorridoIds.length === 0) return [];
        const porId = new Map(prospectos.map((p) => [p.id, p]));
        return recorridoIds.map((id) => porId.get(id)).filter((p): p is Prospecto => !!p);
    }, [recorridoIds, prospectos]);

    const indiceSeleccionado = useMemo(
        () => (seleccionado ? listaNavegable.findIndex((p) => p.id === seleccionado.id) : -1),
        [seleccionado, listaNavegable]
    );

    const enviadosHoy = prospectosDelSistema.filter((p) => p.fecha_envio === hoyISO()).length;
    const enviadosSemana = prospectosDelSistema.filter((p) => p.fecha_envio && diasDesde(p.fecha_envio) < 7).length;
    const totalEnviados = prospectosDelSistema.filter(fueEnviado).length;
    const totalRespondio = prospectosDelSistema.filter(respondio).length;
    const tasaGlobal = totalEnviados ? totalRespondio / totalEnviados : 0;

    // ─── Acciones ───
    const guardar = async (id: string, cambios: Partial<Prospecto>) => {
        const actual = prospectos.find((p) => p.id === id);
        const actualizado = await prospectosStore.update(id, cambios, actual, prospectos);
        setProspectos((prev) => prev.map((p) => (p.id === id ? actualizado : p)));
        setSeleccionado((s) => (s && s.id === id ? actualizado : s));
    };

    const crearNuevo = async () => {
        try {
            const creado = await prospectosStore.create(
                { ...prospectoVacio(sistemaActivo), negocio: "Nuevo prospecto" },
                prospectos
            );
            setProspectos((prev) => [creado, ...prev]);
            setSeleccionado(creado);
        } catch (e) {
            toast.error(mensajeError(e));
        }
    };

    const eliminar = async (id: string) => {
        await prospectosStore.delete(id);
        setProspectos((prev) => prev.filter((p) => p.id !== id));
        setSeleccionado(null);
        toast.success("Prospecto eliminado");
    };

    /** El que compró: se abre el cierre de venta. */
    const [vendido, setVendido] = useState<Prospecto | null>(null);

    /** Un solo lugar para reportar el resultado, con el detalle de lo que no entró. */
    const reportarImportacion = (r: ResultadoImportacion, sufijo: string) => {
        const partes = [`${r.insertados.length} prospectos ${sufijo}`];
        if (r.duplicados > 0) partes.push(`${r.duplicados} ya estaban o venían sin nombre`);
        if (r.fallidos.length > 0) partes.push(`${r.fallidos.length} con error`);

        if (r.fallidos.length > 0) {
            console.warn("[prospeccion] Registros rechazados:", r.fallidos);
            toast.warning(partes.join(" · "), {
                description: `Primero: ${r.fallidos[0].negocio} — ${r.fallidos[0].motivo}`,
                duration: 10000,
            });
        } else if (r.insertados.length === 0) {
            toast.info(partes.join(" · "));
        } else {
            toast.success(partes.join(" · "));
        }
    };

    const importarFilas = async (items: Partial<Prospecto>[]) => {
        try {
            const r = await prospectosStore.createBulk(items, prospectos);
            await cargar();
            cargarListas();
            setMostrarImportar(false);
            reportarImportacion(r, "importados");
        } catch (e) {
            console.error("[prospeccion] Error al importar filas:", e);
            toast.error(mensajeError(e), { duration: 12000 });
        }
    };

    const importarScraper = async (
        b: ScraperBusqueda,
        sistema: Sistema,
        destino: DestinoImportacion
    ) => {
        const lista = Array.isArray(b.prospectos) ? b.prospectos : [];
        if (lista.length === 0) {
            toast.error("Esa búsqueda del Scraper no tiene prospectos guardados. Volvé a correrla desde el Scraper.");
            return;
        }
        try {
            const r = await prospectosStore.importarDesdeScraper(lista, prospectos, sistema, {
                listaId: destino.listaId,
                pais: destino.pais,
            });
            await cargar();
            cargarListas();
            setMostrarImportar(false);
            reportarImportacion(r, "traídos del Scraper");
        } catch (e) {
            console.error("[prospeccion] Error al importar del Scraper:", e);
            toast.error(mensajeError(e), { duration: 12000 });
        }
    };

    const crearLista = async (datos: Partial<ListaProspeccion>) => {
        const creada = await listasStore.create(datos);
        setListas((prev) => [creada, ...prev]);
        return creada;
    };

    const diagnosticar = async () => {
        const t = toast.loading("Probando lectura y escritura sobre la tabla...");
        const r = await prospectosStore.diagnosticar();
        toast.dismiss(t);
        if (r.ok) toast.success(r.detalle);
        else toast.error(r.detalle, { duration: 20000 });
        console.log("[prospeccion] Diagnóstico:", r);
    };

    /**
     * Escaneo del bloque del día. La ruta procesa de a pocos a propósito, así que
     * acá se manda en tandas: se ve el progreso, y lo que ya se escaneó queda
     * guardado aunque una tanda falle o se corte la conexión a la mitad.
     *
     * A diferencia del escaneo de a uno (que deja todo en el borrador para
     * revisar), este SÍ guarda: el sentido es llegar a la cola con los veinte ya
     * escaneados. Como el escaneo nunca pisa lo cargado a mano, guardar es seguro.
     */
    const TANDA = 5;
    const escanearBloque = async (delBloque: Prospecto[]) => {
        if (delBloque.length === 0) return;
        setEscaneoLote({ hechos: 0, total: delBloque.length });

        const conSenial: string[] = [];
        let conDatos = 0;
        let sinNada = 0;
        let fallidos = 0;

        try {
            for (let i = 0; i < delBloque.length; i += TANDA) {
                const tanda = delBloque.slice(i, i + TANDA);
                try {
                    const res = await fetch("/api/prospeccion/escanear", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ prospectos: tanda }),
                    });
                    const json = await res.json();
                    if (!res.ok) throw new Error(json.error || "Error al escanear");

                    for (const r of (json.resultados || []) as EscaneoAutomatico[]) {
                        /* Acá estaba el bug que hacía que el botón no cambiara nada.
                         *
                         * Antes: si no había señales nuevas (`agregadas`), se hacía
                         * `continue` y se tiraba TODO el resultado. Pero `agregadas` son
                         * solo señales de dolor — el teléfono, el Instagram, el mail,
                         * las reseñas y la clasificación web viajan en `campos`, que es
                         * otra cosa. O sea que el caso más común y el único que import
                         * a para esta pantalla —"traíme el teléfono de la ficha de
                         * Google, que no tiene ninguna queja en las reseñas"— se
                         * descartaba entero y el prospecto quedaba igual que antes,
                         * afuera de la cola y pidiendo escaneo de nuevo.
                         *
                         * Ahora se guarda siempre: los campos que haya, más el sello de
                         * escaneado, que es lo que evita que el próximo lote sean los
                         * mismos veinte. */
                        const { escaneado_at: _sello, ...datos } = r.campos;
                        const traeDatos = Object.keys(datos).length > 0;
                        try {
                            await guardar(r.prospecto_id, { ...r.campos, escaneo: r.escaneo });
                            if (r.agregadas.length > 0) conSenial.push(resumenEscaneo(r));
                            else if (traeDatos) conDatos++;
                            else sinNada++;
                        } catch {
                            fallidos++;
                        }
                    }
                } catch (e) {
                    fallidos += tanda.length;
                    console.error("[escaneo lote]", e);
                }
                setEscaneoLote({ hechos: Math.min(i + TANDA, delBloque.length), total: delBloque.length });
            }

            // Tres resultados distintos, y antes se contaban dos. "Trajo el
            // teléfono pero ninguna queja" no es lo mismo que "no encontró nada":
            // el primero entra a la cola, el segundo no.
            const partes: string[] = [];
            if (conSenial.length > 0) partes.push(`${conSenial.length} con señales`);
            if (conDatos > 0) partes.push(`${conDatos} con datos nuevos`);
            if (sinNada > 0) partes.push(`${sinNada} sin nada que traer`);

            if (conSenial.length > 0 || conDatos > 0) {
                toast.success(`${partes.join(" · ")}. Los que entraron a la cola ya están arriba.`, {
                    duration: 8000,
                });
                if (conSenial.length > 0) console.info("[escaneo lote]\n" + conSenial.join("\n"));
            } else if (fallidos === 0) {
                toast.info(`Los ${sinNada} quedaron escaneados y sin datos nuevos. No vuelven a pedir escaneo.`);
            }
            if (fallidos > 0) toast.error(`${fallidos} no se pudieron escanear. Probá de nuevo con esos.`);
        } finally {
            setEscaneoLote(null);
        }
    };

    const recalcular = async () => {
        setRecalculando(true);
        try {
            const actualizados = await prospectosStore.recalcularScores(prospectos);
            setProspectos([...actualizados].sort((a, b) => b.score - a.score));
            toast.success("Scores recalculados sobre la distribución actual de cada rubro");
        } catch (e) {
            toast.error(mensajeError(e));
        } finally {
            setRecalculando(false);
        }
    };

    const eliminarDuplicados = async (ids: string[]) => {
        try {
            await prospectosStore.deleteMany(ids);
            setProspectos((prev) => prev.filter((p) => !ids.includes(p.id)));
            toast.success(`${ids.length} ${ids.length === 1 ? "duplicado eliminado" : "duplicados eliminados"}`);
            setMostrarDuplicados(false);
        } catch (e) {
            toast.error(mensajeError(e));
        }
    };

    /**
     * Copia lo que está filtrado en pantalla a otro sistema.
     *
     * El caso que lo motivó: los odontólogos de Tucumán viven en el sistema "galu"
     * con el guion del análisis gratis, y hay que volver a trabajarlos con Sarvo.
     * Rehacer el scrapeo sería tirar a la basura la calificación ya hecha.
     *
     * La selección es el filtro de pantalla, no una lista de checkboxes: filtrar
     * por listado y rubro ya es exactamente el gesto de "estos". Y es copia, no
     * mudanza — ver copiarASistema(): el registro de qué se probó con el producto
     * viejo tiene que quedar donde está.
     */
    const copiarASistemaDestino = async (destino: Sistema) => {
        if (filtrados.length === 0) {
            toast.error("No hay prospectos filtrados para copiar");
            return;
        }
        /* Los ya contactados se cuentan y se avisan ANTES de copiar.
         *
         * Copiar el listado entero y después no saber a quién se le había escrito
         * es exactamente el problema que esto evita: la copia arranca en cero a
         * propósito —si no, la tasa del producto nuevo nace contaminada— y ese
         * cero borra de la vista que a 45 de esos negocios ya se les mandó un
         * mensaje por el producto anterior. */
        const yaContactados = filtrados.filter(yaSeEnvio);
        const virgenes = filtrados.filter((p) => !yaSeEnvio(p));

        let aCopiar = filtrados;
        if (yaContactados.length > 0) {
            const soloVirgenes = window.confirm(
                `De los ${filtrados.length}, a ${yaContactados.length} ya les escribiste desde ${SISTEMA_LABELS[sistemaActivo]}.\n\n` +
                `Aceptar = copiar solo los ${virgenes.length} sin contactar.\n` +
                `Cancelar = elegir de nuevo (te lo pregunto otra vez).`
            );
            if (!soloVirgenes) {
                const todos = window.confirm(
                    `¿Copiar los ${filtrados.length}, incluidos los ${yaContactados.length} ya contactados?\n\n` +
                    `Se pueden copiar igual: el mensaje de ${SISTEMA_LABELS[destino]} es otro producto y otro guion. ` +
                    `Van a quedar marcados con "ya contactado" en la ficha y en la cola.`
                );
                if (!todos) return;
            } else {
                aCopiar = virgenes;
            }
        }
        if (aCopiar.length === 0) {
            toast.error("No quedó ninguno para copiar");
            return;
        }

        const ok = window.confirm(
            `Copiar ${aCopiar.length} prospecto${aCopiar.length === 1 ? "" : "s"} a "${SISTEMA_LABELS[destino]}".\n\n` +
            `Los originales quedan intactos en ${SISTEMA_LABELS[sistemaActivo]}. Las copias arrancan ` +
            `sin estado, sin fechas y sin escaneo: el embudo nuevo empieza de cero.`
        );
        if (!ok) return;

        setCopiando(true);
        try {
            const copias = aCopiar.map((p) => copiarASistema(p, destino, null));
            const res = await prospectosStore.createBulk(copias, prospectos);
            setProspectos((prev) => [...prev, ...res.insertados].sort((a, b) => b.score - a.score));
            const partes = [`${res.insertados.length} copiado${res.insertados.length === 1 ? "" : "s"}`];
            if (res.duplicados > 0) partes.push(`${res.duplicados} ya estaban`);
            if (res.fallidos.length > 0) partes.push(`${res.fallidos.length} fallaron`);
            toast.success(partes.join(" · "));
            if (res.insertados.length > 0) {
                setSistemaActivo(destino);
                setFiltroLista("");
            }
        } catch (e) {
            toast.error(mensajeError(e));
        } finally {
            setCopiando(false);
        }
    };

    const exportarCsv = () => {
        if (filtrados.length === 0) {
            toast.error("No hay prospectos para exportar");
            return;
        }
        const headers = [
            "Fecha de envío", "Negocio", "Rubro", "Especialidad", "Ciudad", "Link del perfil",
            "Canal", "Clasificación web", "Dato usado", "Nivel del dato", "Quién leyó", "Estado", "Score",
        ];
        const filas = filtrados.map((p) => [
            p.fecha_envio || "",
            p.negocio,
            p.rubro,
            p.especialidad,
            p.ciudad,
            p.instagram_url || p.maps_url || p.sitio_web_url,
            p.canal,
            CLASIFICACION_WEB_LABELS[p.clasificacion_web],
            p.dato_usado,
            p.nivel_dato ?? "",
            p.quien_leyo ? QUIEN_LEYO_LABELS[p.quien_leyo] : "",
            ESTADO_PROSPECTO_LABELS[p.estado],
            p.score,
        ]);

        const escapar = (v: string | number) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const csv = [headers, ...filas].map((f) => f.map(escapar).join(",")).join("\r\n");
        // BOM para que Excel respete los acentos; Blob en vez de data: URI para listas largas.
        const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `prospeccion_${hoyISO()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success("Planilla exportada");
    };

    // ─── Render ───
    return (
        <div className="space-y-5 max-w-[1500px] mx-auto pb-12">
            {/* Cabecera: compacta. Antes eran seis botones grandes que en el
                celular ocupaban la pantalla entera antes de llegar a algo útil. */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2.5">
                        <ClipboardList className="w-6 h-6 text-primary shrink-0" />
                        Planilla de Prospectos
                    </h1>
                    <p className="hidden sm:block text-xs text-muted-foreground mt-0.5">
                        Contacto en frío: la cola de cada sistema, la planilla y el embudo hasta la reunión.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <BotonHeader onClick={() => setMostrarImportar(true)} icon={Upload} label="Importar" primario />
                    <BotonHeader onClick={crearNuevo} icon={Plus} label="Nuevo" />
                    <MasAcciones
                        acciones={[
                            { label: "Exportar CSV", icon: Download, onClick: exportarCsv },
                            { label: recalculando ? "Recalculando…" : "Recalcular scores", icon: RefreshCw, onClick: recalcular },
                            { label: "Diagnóstico", icon: Stethoscope, onClick: diagnosticar },
                            { label: "Duplicados", icon: Copy, onClick: () => setMostrarDuplicados(true) },
                        ]}
                    />
                </div>
            </div>

            {/* Sistema de prospección — comparten planilla, no guion de mensajes */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
                {SISTEMAS_EN_ORDEN.map((s) => {
                    const Icon = SISTEMA_ICONS[s];
                    const cant = prospectos.filter((p) => p.sistema === s).length;
                    return (
                        <button
                            key={s}
                            title={SISTEMA_PITCH[s]}
                            onClick={() => {
                                setSistemaActivo(s);
                                // Los listados son de un sistema. Sin esto, al cambiar de
                                // pestaña queda activo un filtro de listado que no puede
                                // coincidir con nada y la pantalla se ve vacía sin motivo.
                                setFiltroLista("");
                            }}
                            className={cn(
                                "flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs sm:text-sm font-bold border transition-all min-w-0",
                                sistemaActivo === s
                                    ? "bg-primary text-primary-foreground border-primary shadow-md"
                                    : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-primary/40",
                                // Los archivados siguen entrando —el historial se consulta—
                                // pero atenuados, para que la vista no invite a volver a un
                                // ICP que el plan ya dio de baja.
                                sistemaArchivado(s) && sistemaActivo !== s && "opacity-50"
                            )}
                        >
                            <Icon className="w-4 h-4 shrink-0" />
                            {/* En el celular, solo el nombre ("Alojamientos"); el producto va en sm+. */}
                            <span className="truncate sm:hidden">{SISTEMA_LABELS[s].split(" — ")[0]}</span>
                            <span className="hidden sm:inline">{SISTEMA_LABELS[s]}</span>
                            <span className={cn("ml-auto sm:ml-0 px-1.5 py-0.5 rounded-full text-[10px] tabular-nums shrink-0", sistemaActivo === s ? "bg-black/20" : "bg-secondary")}>
                                {cant}
                            </span>
                        </button>
                    );
                })}
            </div>

            {/* Aviso operativo de VivoMenu: rampa de volumen + días sin envío (§7) */}
            {sistemaActivo === "vivomenu" && rampaVivoMenu && (
                <div className="rounded-2xl border border-cyan-500/25 bg-cyan-500/[0.06] p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                    <UtensilsCrossed className="w-4 h-4 text-cyan-300 shrink-0" />
                    <p className="text-xs sm:text-sm text-cyan-100 flex-1">
                        <span className="font-bold">Semana {rampaVivoMenu.semana}</span> del sistema VivoMenu — objetivo{" "}
                        <span className="font-bold">{rampaVivoMenu.porDia}/día · {rampaVivoMenu.porSemana}/semana</span>
                        {rampaVivoMenu.esTecho && " (techo)"}. Calentando el número para no activar el bloqueo de WhatsApp.
                    </p>
                    {avisoDia && (
                        <p className="text-xs text-amber-300 font-semibold sm:max-w-xs">{avisoDia}</p>
                    )}
                </div>
            )}

            {/* Agencias: lo que hay que recordar antes de escribir, porque es lo
                contrario de lo que pide el resto de la pantalla. */}
            {sistemaActivo === "agencias" && (
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4 flex flex-col sm:flex-row sm:items-start gap-3">
                    <Handshake className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                    <div className="flex-1 space-y-1">
                        <p className="text-xs sm:text-sm text-emerald-100">
                            <span className="font-bold">Objetivo 10 por día · una ciudad por semana.</span>{" "}
                            Califica la agencia que <span className="font-bold">NO</span> ofrece desarrollo web:
                            es la que rechaza pedidos que podría tomar. Si ya lo ofrece, se descarta.
                        </p>
                        <p className="text-[11px] text-emerald-200/70">
                            Acá no va análisis gratis ni diagnóstico. Se ofrece capacidad de proveedor y se pide un sí o un no.
                            Canal: mail o LinkedIn — el Instagram lo atiende el community, no quien decide.
                        </p>
                    </div>
                </div>
            )}

            {/* Agencias: las que tienen mail las escribe la rutina diaria (scripts/
                prospeccion/agencias-rutina.ts). Las que no, van a mano desde acá. */}
            {sistemaActivo === "agencias" && (
                <Link
                    href="/prospeccion/agencias-manual"
                    className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4 flex items-center gap-3 hover:border-emerald-400/50 transition-colors"
                >
                    <Handshake className="w-4 h-4 text-emerald-300 shrink-0" />
                    <div className="flex-1">
                        <p className="text-xs sm:text-sm text-emerald-100 font-bold">Agencias sin mail: contactar a mano</p>
                        <p className="text-[11px] text-emerald-200/70">
                            Las de mail las escribe la rutina de las 15 h. Estas van por WhatsApp o Instagram, con un toque.
                        </p>
                    </div>
                    <span className="text-emerald-300 text-sm font-bold">→</span>
                </Link>
            )}

            {/* Alojamientos: desde el 2026-12-06, igual que VivoMenu, desde el celular. */}
            {sistemaActivo === "alojamientos" && (
                <Link
                    href="/prospeccion/alojamientos"
                    className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.07] p-4 flex items-center gap-3 hover:border-emerald-400/50 transition-colors"
                >
                    <BedDouble className="w-4 h-4 text-emerald-300 shrink-0" />
                    <div className="flex-1">
                        <p className="text-xs sm:text-sm text-emerald-100 font-bold">Alojamientos: trabajá desde acá</p>
                        <p className="text-[11px] text-emerald-200/70">
                            Los del día con el mensaje escrito (en Booking o no), el día 3 con la página de ejemplo, y los que contestaron.
                        </p>
                    </div>
                    <span className="text-emerald-300 text-sm font-bold">→</span>
                </Link>
            )}

            {/* VivoMenu: desde el 2026-11-20 se trabaja desde su pantalla del celular. */}
            {sistemaActivo === "vivomenu" && (
                <Link
                    href="/prospeccion/vivomenu"
                    className="rounded-2xl border border-orange-500/30 bg-orange-500/[0.07] p-4 flex items-center gap-3 hover:border-orange-400/50 transition-colors"
                >
                    <UtensilsCrossed className="w-4 h-4 text-orange-300 shrink-0" />
                    <div className="flex-1">
                        <p className="text-xs sm:text-sm text-orange-100 font-bold">VivoMenu · Locales: trabajá desde acá</p>
                        <p className="text-[11px] text-orange-200/70">
                            Los del día con el mensaje escrito y la ficha de Google leída sola, los seguimientos del día 3 y 8, y los que contestaron.
                        </p>
                    </div>
                    <span className="text-orange-300 text-sm font-bold">→</span>
                </Link>
            )}

            {/* Sarvo: desde el 2026-11-09 todo el flujo (traer, escanear, mandar,
                seguir) vive en su propia pantalla, pensada para el celular. */}
            {sistemaActivo === "odontologia" && (
                <Link
                    href="/prospeccion/turnos"
                    className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.07] p-4 flex items-center gap-3 hover:border-emerald-400/50 transition-colors"
                >
                    <Stethoscope className="w-4 h-4 text-emerald-300 shrink-0" />
                    <div className="flex-1">
                        <p className="text-xs sm:text-sm text-emerald-100 font-bold">Sarvo · Turnos: trabajá desde acá</p>
                        <p className="text-[11px] text-emerald-200/70">
                            Traer un rubro de Maps, escaneo automático, los 12 del día con el mensaje escrito y los seguimientos del día 3 y 8.
                        </p>
                    </div>
                    <span className="text-emerald-300 text-sm font-bold">→</span>
                </Link>
            )}

            {/* KPIs */}
            <div className="grid grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
                <Kpi label="En la planilla" valor={prospectosDelSistema.length} detalle={`${cola.length} sin contactar`} />
                <Kpi
                    label="Enviados hoy"
                    valor={enviadosHoy}
                    detalle={`objetivo ${objetivoDiario}`}
                    tono={enviadosHoy >= objetivoDiario ? "ok" : enviadosHoy > 0 ? "medio" : "neutro"}
                />
                <Kpi label="Últimos 7 días" valor={enviadosSemana} detalle="mensajes 1 enviados" />
                <Kpi
                    label="Tasa de respuesta"
                    valor={`${Math.round(tasaGlobal * 100)}%`}
                    detalle={`${totalRespondio} de ${totalEnviados}`}
                    tono={totalEnviados >= 20 ? (tasaGlobal < 0.05 ? "alerta" : "ok") : "neutro"}
                />
                <Kpi
                    label="Follow-ups vencidos"
                    valor={followUpsPendientes.length}
                    detalle="tocan hoy o antes"
                    tono={followUpsPendientes.length > 0 ? "medio" : "neutro"}
                />
            </div>

            {/* Follow-ups que tocan */}
            {followUpsPendientes.length > 0 && vista !== "metricas" && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] p-4">
                    <p className="text-xs font-bold text-amber-300 flex items-center gap-2 mb-3">
                        <Clock className="w-4 h-4" />
                        Follow-ups que tocan ({followUpsPendientes.length})
                    </p>
                    {/* En grilla, no en una fila que se desliza de costado. */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                        {followUpsPendientes.slice(0, verTodosFollowUps ? 40 : 4).map(({ p, accion }) => (
                            <button
                                key={p.id}
                                onClick={() => setSeleccionado(p)}
                                className="min-w-0 text-left px-3 py-2 rounded-lg border border-amber-500/25 bg-background/50 hover:border-amber-500/50 transition-colors"
                            >
                                <p className="text-xs font-bold text-foreground truncate">{p.negocio}</p>
                                <p className="text-[11px] text-amber-300/80 truncate">
                                    {accion && PASO_MENSAJE_LABELS[accion.paso]} · hace {accion?.dias} días
                                </p>
                            </button>
                        ))}
                    </div>
                    {followUpsPendientes.length > 4 && (
                        <button
                            onClick={() => setVerTodosFollowUps((v) => !v)}
                            className="mt-2 text-[11px] font-bold text-amber-300 hover:text-amber-200"
                        >
                            {verTodosFollowUps ? "Ver menos" : `Ver los ${followUpsPendientes.length}`}
                        </button>
                    )}
                </div>
            )}

            {/* Barra de vistas y filtros */}
            <div className="space-y-3">
                <div className="grid grid-cols-4 sm:flex sm:flex-wrap gap-1.5">
                    {VISTAS.map((v) => (
                        <button
                            key={v.id}
                            onClick={() => setVista(v.id)}
                            className={cn(
                                "flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-2 rounded-xl text-xs font-bold border transition-all",
                                vista === v.id
                                    ? "bg-primary text-primary-foreground border-primary shadow-md"
                                    : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-primary/40"
                            )}
                        >
                            <v.icon className="w-4 h-4 shrink-0" />
                            <span className="sm:hidden">{v.corto}</span>
                            <span className="hidden sm:inline">{v.label}</span>
                        </button>
                    ))}
                </div>

                {vista !== "metricas" && (
                    <div className="flex gap-2 flex-wrap items-center">
                        <div className="relative flex-1 min-w-0 md:min-w-[200px] md:flex-1 basis-[calc(100%-7rem)] md:basis-auto">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input
                                value={busqueda}
                                onChange={(e) => setBusqueda(e.target.value)}
                                placeholder="Buscar negocio, rubro, ciudad o dato usado..."
                                className="w-full pl-9 pr-3 py-2 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                            />
                        </div>
                        {/* En el celular los filtros van plegados: eran seis selects, uno por
                            renglón, entre la cabecera y la cola. */}
                        <button
                            type="button"
                            onClick={() => setVerFiltros((v) => !v)}
                            className={cn(
                                "md:hidden shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold",
                                filtrosActivos > 0 ? "border-primary/50 bg-primary/15 text-primary" : "border-border bg-card text-muted-foreground"
                            )}
                        >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            Filtros{filtrosActivos > 0 ? ` (${filtrosActivos})` : ""}
                        </button>
                        <div className={cn("w-full md:w-auto md:contents grid-cols-2 gap-2 [&>select]:min-w-0 [&>select]:w-full md:[&>select]:w-auto", verFiltros ? "grid" : "hidden")}>
                        {/* El listado va primero: es el corte más grueso, el que
                            separa una tanda de otra. Los demás filtran adentro. */}
                        {listasDelSistema.length > 0 && (
                            <select value={filtroLista} onChange={(e) => setFiltroLista(e.target.value)} className={selectCls}>
                                <option value="">Todos los listados</option>
                                {listasDelSistema.map((l) => (
                                    <option key={l.id} value={l.id}>{l.nombre} ({l.cantidad})</option>
                                ))}
                                <option value="sin">Sin listado</option>
                            </select>
                        )}
                        {/* Copiar a otro sistema. Actúa sobre lo que está filtrado en
                            pantalla, que ya es el gesto de "estos": filtrás por listado
                            y rubro, y copiás. Vuelve solo a "" para que no se dispare
                            dos veces. */}
                        {filtrados.length > 0 && (
                            <select
                                value=""
                                disabled={copiando}
                                onChange={(e) => {
                                    const destino = e.target.value as Sistema;
                                    e.target.value = "";
                                    if (destino) void copiarASistemaDestino(destino);
                                }}
                                className={selectCls}
                                title="Copia los prospectos filtrados a otro sistema. Los originales no se tocan."
                            >
                                <option value="">{copiando ? "Copiando…" : `Copiar ${filtrados.length} a…`}</option>
                                {SISTEMAS_ACTIVOS.filter((s) => s !== sistemaActivo).map((s) => (
                                    <option key={s} value={s}>{SISTEMA_LABELS[s]}</option>
                                ))}
                            </select>
                        )}
                        {/* Aparece solo cuando hay algo que separar: si ningún negocio de
                            este sistema está cargado también en otro, el filtro sobra. */}
                        {hayGemelos && (
                            <select
                                value={filtroGemelo}
                                onChange={(e) => setFiltroGemelo(e.target.value as "" | "ya" | "no")}
                                className={selectCls}
                                title="Cruza contra los otros sistemas: el mismo negocio puede estar cargado dos veces"
                            >
                                <option value="">Contactados o no</option>
                                <option value="no">Sin contactar nunca</option>
                                <option value="ya">Ya contactados por otro producto</option>
                            </select>
                        )}
                        <select value={filtroRubro} onChange={(e) => setFiltroRubro(e.target.value)} className={selectCls}>
                            <option value="">Todos los rubros</option>
                            {rubros.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        {/* La clasificación web es del negocio prospectado. En agencias no
                            dice nada: todas tienen web, es su vidriera. Lo que califica ahí
                            es si ofrecen desarrollo, y eso se filtra por estado y score. */}
                        {sistemaActivo !== "agencias" && (
                            <select value={filtroSegmento} onChange={(e) => setFiltroSegmento(e.target.value as ClasificacionWeb | "")} className={selectCls}>
                                <option value="">Todos los segmentos</option>
                                {(Object.keys(CLASIFICACION_WEB_LABELS) as ClasificacionWeb[]).map((c) => (
                                    <option key={c} value={c}>{CLASIFICACION_WEB_LABELS[c]}</option>
                                ))}
                            </select>
                        )}
                        <select value={filtroNivel} onChange={(e) => setFiltroNivel(e.target.value)} className={selectCls}>
                            <option value="">Todos los niveles</option>
                            <option value="1">Nivel 1</option>
                            <option value="2">Nivel 2</option>
                            <option value="3">Nivel 3</option>
                            <option value="4">Nivel 4</option>
                            <option value="sin">Sin dato</option>
                        </select>
                        <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value as EstadoProspecto | "")} className={selectCls}>
                            <option value="">Todos los estados</option>
                            {(Object.keys(ESTADO_PROSPECTO_LABELS) as EstadoProspecto[]).map((e) => (
                                <option key={e} value={e}>{ESTADO_PROSPECTO_LABELS[e]}</option>
                            ))}
                        </select>
                        </div>
                    </div>
                )}
            </div>

            {/* Estados de carga */}
            {cargando && (
                <div className="flex items-center justify-center gap-3 py-20 text-muted-foreground">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-sm">Cargando la planilla...</span>
                </div>
            )}

            {errorCarga && !cargando && (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5">
                    <p className="text-sm font-bold text-rose-300 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4" />
                        No se pudo leer la tabla de prospectos
                    </p>
                    <p className="text-xs text-rose-200/80 mt-1">{errorCarga}</p>
                    <p className="text-xs text-muted-foreground mt-3">
                        Si dice que la relación no existe, falta correr la migración{" "}
                        <code className="px-1.5 py-0.5 rounded bg-background/60 text-foreground">supabase/migrations/20260806_prospectos.sql</code>{" "}
                        en el SQL Editor de Supabase.
                    </p>
                </div>
            )}

            {!cargando && !errorCarga && (
                <>
                    {vista === "cola" && (
                        <VistaCola
                            cola={cola}
                            indiceNegocios={indiceNegocios}
                            fueraDeCola={fueraDeCola}
                            onAbrir={(p) => abrirProspecto(p, cola)}
                            objetivoDiario={objetivoDiario}
                            esVivoMenu={sistemaActivo === "vivomenu"}
                            esAgencia={sistemaActivo === "agencias"}
                            sinDato={CON_PANTALLA_PROPIA.includes(sistemaActivo)}
                            onEscanearBloque={escanearBloque}
                            escaneoLote={escaneoLote}
                            totalDelSistema={prospectosDelSistema.length}
                            yaTrabajados={
                                prospectosDelSistema.filter(
                                    (p) => p.estado !== "sin_calificar" && p.estado !== "calificado"
                                ).length
                            }
                        />
                    )}
                    {vista === "planilla" && <VistaPlanilla prospectos={filtrados} onAbrir={(p) => abrirProspecto(p, filtrados)} onCambiarEstado={(id, estado) => guardar(id, { estado })} />}
                    {vista === "embudo" && <VistaEmbudo prospectos={filtrados} onAbrir={(p) => abrirProspecto(p, filtrados)} />}
                    {vista === "metricas" && (
                        <VistaMetricas prospectos={prospectosDelSistema} nombrePorLista={nombrePorLista} />
                    )}
                </>
            )}

            {/* Modales */}
            {vendido && (
                <CierreVenta
                    p={vendido}
                    onCerrar={() => setVendido(null)}
                    onListo={() => { setSeleccionado(null); cargar(); }}
                />
            )}
            {seleccionado && (
                <ProspectoModal
                    prospecto={seleccionado}
                    universo={prospectos}
                    onGuardar={(cambios) => guardar(seleccionado.id, cambios)}
                    onEliminar={() => eliminar(seleccionado.id)}
                    onConvertirCliente={async () => setVendido(seleccionado)}
                    onCerrar={() => setSeleccionado(null)}
                    navegacion={
                        indiceSeleccionado >= 0
                            ? {
                                  indice: indiceSeleccionado,
                                  total: listaNavegable.length,
                                  anterior: listaNavegable[indiceSeleccionado - 1] ?? null,
                                  siguiente: listaNavegable[indiceSeleccionado + 1] ?? null,
                                  onIr: (destino) => setSeleccionado(destino),
                              }
                            : undefined
                    }
                />
            )}
            {mostrarDuplicados && (
                <ModalDuplicados
                    prospectos={prospectos}
                    onEliminar={eliminarDuplicados}
                    onCerrar={() => setMostrarDuplicados(false)}
                />
            )}
            {mostrarImportar && (
                <ImportarPanel
                    busquedasScraper={busquedas}
                    sistemaInicial={sistemaActivo}
                    listas={listas}
                    onCrearLista={crearLista}
                    onImportarFilas={importarFilas}
                    onImportarScraper={importarScraper}
                    onCerrar={() => setMostrarImportar(false)}
                />
            )}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════
// Vista: Cola del día
// ═══════════════════════════════════════════════════════════

function VistaCola({
    cola, onAbrir, objetivoDiario, fueraDeCola, esVivoMenu, esAgencia, onEscanearBloque, escaneoLote, indiceNegocios,
    totalDelSistema, yaTrabajados, sinDato,
}: {
    /** Alojamientos y VivoMenu: no se pide el dato, se muestran las notas de la importación. */
    sinDato: boolean;
    cola: Prospecto[];
    onAbrir: (p: Prospecto) => void;
    objetivoDiario: number;
    fueraDeCola: Prospecto[];
    esVivoMenu: boolean;
    esAgencia: boolean;
    onEscanearBloque: (delBloque: Prospecto[]) => Promise<void>;
    /** Para avisar en la fila si a ese negocio ya se le escribio desde otro sistema. */
    indiceNegocios: Map<string, Prospecto[]>;
    escaneoLote: { hechos: number; total: number } | null;
    /** Cuántos hay cargados en este sistema, más allá de si entran a la cola. */
    totalDelSistema: number;
    /** Los que ya salieron de la cola por estar contactados o descartados. */
    yaTrabajados: number;
}) {
    const [verFuera, setVerFuera] = useState(false);

    // Los motivos por los que un prospecto queda afuera, separados: el primero se
    // resuelve con un click y los otros no. En agencias el resto no son reseñas
    // flojas sino el filtro ya resuelto en contra ("ya ofrece desarrollo web"),
    // que es un descarte de verdad y no una tarea pendiente.
    const porEscanear = fueraDeCola.filter((p) => motivoFueraDeCola(p) === MOTIVO_SIN_ESCANEAR);
    const sinCanalReal = fueraDeCola.filter((p) => motivoFueraDeCola(p) === "sin canal de contacto").length;
    const faltaAMano = fueraDeCola.filter((p) => motivoFueraDeCola(p) === MOTIVO_FALTA_A_MANO).length;
    const otrosMotivos = fueraDeCola.length - porEscanear.length - sinCanalReal - faltaAMano;

    if (cola.length === 0 && fueraDeCola.length === 0) {
        // Una cola vacía tiene tres causas muy distintas y el mensaje genérico
        // ("importá una planilla") solo acierta en una. Decir cuál es evita salir
        // a buscar el problema al lugar equivocado — que fue exactamente lo que
        // pasó con VivoMenu: había prospectos, pero no en este sistema.
        const sistema = esVivoMenu ? "VivoMenu" : esAgencia ? "Agencias" : "Galu";
        if (totalDelSistema === 0) {
            return (
                <Vacio
                    titulo={`No hay ningún prospecto cargado en ${sistema}`}
                    detalle={`La planilla tiene prospectos, pero ninguno de ${sistema}. Al importar del Scraper o de Sheets hay que elegir el sistema arriba de todo: si quedó en el otro, los prospectos existen pero no se ven acá.`}
                />
            );
        }
        if (yaTrabajados > 0) {
            return (
                <Vacio
                    titulo="La cola está al día"
                    detalle={`Los ${yaTrabajados} prospectos de ${sistema} ya están contactados o descartados. Traé una búsqueda nueva del Scraper para seguir, o mirá los follow-ups que tocan hoy.`}
                />
            );
        }
        return (
            <Vacio
                titulo="No hay nadie en la cola"
                detalle="Importá la planilla de Google Sheets o traé una búsqueda del Scraper para empezar."
            />
        );
    }

    const bloque = cola.slice(0, objetivoDiario);
    const resto = cola.slice(objetivoDiario);

    return (
        <div className="space-y-5">
            <div>
                <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
                    <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide">
                        El bloque de hoy — los {Math.min(objetivoDiario, bloque.length)} de arriba
                    </p>
                    <button
                        type="button"
                        onClick={() => onEscanearBloque(bloque)}
                        disabled={!!escaneoLote || bloque.length === 0}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-[11px] font-bold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                    >
                        {escaneoLote
                            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            : <ScanSearch className="w-3.5 h-3.5" />}
                        {escaneoLote
                            ? `Escaneando ${escaneoLote.hechos}/${escaneoLote.total}...`
                            : `Escanear los ${bloque.length}`}
                    </button>
                </div>
                <p className="text-[11px] text-muted-foreground mb-3">
                    {esAgencia ? (
                        <>
                            Ordenado por score. Acá todas tienen web —es su vidriera—, así que el
                            segmento no distingue: lo que separa es si ofrecen desarrollo o no.{" "}
                            El escaneo lee su propia página y trae mail, LinkedIn e Instagram. El
                            filtro de desarrollo web no lo cierra solo: deja el hallazgo anotado y
                            lo confirmás vos en la ficha.
                        </>
                    ) : (
                        <>
                            {sinDato
                                ? esVivoMenu
                                    ? "El mismo orden que la pantalla del celular: delivery y PedidosYa primero, después los que también tienen salón, y las cadenas y los grandes al final."
                                    : "El mismo orden que la pantalla del celular: cabañas y posadas con celular primero, después hostels y hoteles, y los de teléfono fijo al final."
                                : "Ordenado por segmento y después por score: primero Instagram-como-web, después sin web, y al final los que ya tienen una. El escaneo trae de una la ficha de Google, las reseñas y la búsqueda por rubro; lo que encuentra queda guardado y el Instagram sigue siendo a mano."}
                        </>
                    )}
                </p>
                {/* flex y no grid: en un grid la columna crece hasta el nombre más
                    largo y la fila se salía de la pantalla del celular. */}
                <div className="flex flex-col gap-2">
                    {bloque.map((p, i) => <FilaCola key={p.id} p={p} indice={i + 1} onAbrir={onAbrir} destacado sinDato={sinDato} gemelo={gemeloYaContactado(p, indiceNegocios)} />)}
                </div>
            </div>

            {resto.length > 0 && (
                <div>
                    <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide mb-3">
                        Siguientes en la fila ({resto.length})
                    </p>
                    <div className="flex flex-col gap-2">
                        {resto.slice(0, 40).map((p, i) => <FilaCola key={p.id} p={p} indice={objetivoDiario + i + 1} onAbrir={onAbrir} sinDato={sinDato} gemelo={gemeloYaContactado(p, indiceNegocios)} />)}
                    </div>
                    {resto.length > 40 && (
                        <p className="text-xs text-muted-foreground text-center mt-3">
                            {resto.length - 40} más. Calificar toda la lista antes de mandar el primer mensaje es el error
                            que te deja tres semanas haciendo research sin hablar con nadie.
                        </p>
                    )}
                </div>
            )}

            {fueraDeCola.length > 0 && (
                <div className="rounded-xl border border-border bg-secondary/20 p-3.5">
                    <button
                        onClick={() => setVerFuera((v) => !v)}
                        className="w-full flex items-center justify-between gap-3 text-left"
                    >
                        <span className="min-w-0">
                            <span className="block text-xs font-bold text-foreground">
                                {fueraDeCola.length} fuera de la cola
                            </span>
                            <span className="block text-[11px] text-muted-foreground mt-0.5">
                                {/* El motivo real, contado. Decir siempre "volumen bajo" mandaba a
                                    buscar el problema al lado equivocado cuando en realidad no había
                                    teléfono ni Instagram cargado. */}
                                {[
                                    porEscanear.length > 0
                                        ? esAgencia
                                            ? `${porEscanear.length} sin calificar (falta confirmar si ofrecen desarrollo web)`
                                            : `${porEscanear.length} sin escanear (el teléfono está en Google, falta traerlo)`
                                        : "",
                                    sinCanalReal > 0 ? `${sinCanalReal} sin canal de contacto` : "",
                                    faltaAMano > 0 ? `${faltaAMano} ya escaneados, falta revisarlos a mano` : "",
                                    otrosMotivos > 0
                                        ? esAgencia
                                            ? `${otrosMotivos} descartadas porque ya ofrecen desarrollo web`
                                            : `${otrosMotivos} con menos de 5 reseñas`
                                        : "",
                                ].filter(Boolean).join(" · ")}
                                . Siguen en la planilla, pero no gastan uno de los {objetivoDiario} mensajes del día.
                            </span>
                        </span>
                        <span className="shrink-0 text-[11px] font-bold text-primary">
                            {verFuera ? "Ocultar" : "Ver"}
                        </span>
                    </button>

                    {/* Los "sin escanear" no son un descarte: son una tarea de un click.
                        El escaneo les trae el teléfono de la ficha y entran solos a la cola. */}
                    {porEscanear.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-border flex items-center justify-between gap-3 flex-wrap">
                            <p className="text-[11px] text-muted-foreground min-w-0 flex-1">
                                {esAgencia
                                    ? `El escaneo lee su web y trae mail, LinkedIn e Instagram. Las que quedan sin confirmar no se descartan — hay que abrir su página de Servicios y marcar el filtro a mano.`
                                    : `Van a aparecer en la cola con su teléfono, sus reseñas reales y las señales de la ficha.`}
                                {porEscanear.length > 40 ? ` Son ${porEscanear.length}: va de a 5 y tarda un rato, se puede dejar corriendo.` : ""}
                            </p>
                            <button
                                onClick={() => onEscanearBloque(porEscanear)}
                                disabled={!!escaneoLote}
                                className="shrink-0 flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/15 border border-primary/40 text-primary text-[11px] font-bold hover:bg-primary/25 disabled:opacity-50"
                            >
                                <ScanSearch className="w-3.5 h-3.5" />
                                {escaneoLote
                                    ? `Escaneando ${escaneoLote.hechos}/${escaneoLote.total}`
                                    : `Escanear los ${porEscanear.length}`}
                            </button>
                        </div>
                    )}

                    {verFuera && (
                        <div className="flex flex-col gap-1.5 mt-3">
                            {fueraDeCola.slice(0, 30).map((p) => (
                                <button
                                    key={p.id}
                                    onClick={() => onAbrir(p)}
                                    className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-border bg-card/50 hover:border-primary/40 text-left"
                                >
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-xs font-semibold text-foreground truncate">{p.negocio}</span>
                                        <span className="block text-[11px] text-muted-foreground truncate">
                                            {[p.especialidad || p.rubro, p.ciudad].filter(Boolean).join(" · ")}
                                        </span>
                                    </span>
                                    <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-muted-foreground border border-border">
                                        {motivoFueraDeCola(p)}
                                    </span>
                                </button>
                            ))}
                            {fueraDeCola.length > 30 && (
                                <p className="text-[11px] text-muted-foreground text-center mt-1">
                                    y {fueraDeCola.length - 30} más
                                </p>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

function FilaCola({ p, indice, onAbrir, destacado, gemelo, sinDato }: {
    p: Prospecto; indice: number; onAbrir: (p: Prospecto) => void; destacado?: boolean; sinDato?: boolean;
    /** El mismo negocio en otro sistema, si ya se le escribió desde ahí. */
    gemelo?: Prospecto | null;
}) {
    const nivel = calcularNivelDato(normalizarEscaneo(p.escaneo));
    const link = p.instagram_url || p.maps_url || p.sitio_web_url;

    return (
        <div
            className={cn(
                "flex items-center gap-2 sm:gap-3 p-2.5 sm:p-3 rounded-xl border bg-card transition-all hover:border-primary/40 cursor-pointer min-w-0",
                destacado ? "border-primary/25" : "border-border"
            )}
            onClick={() => onAbrir(p)}
        >
            <span className={cn(
                "shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-extrabold",
                destacado ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground"
            )}>
                {indice}
            </span>

            <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-foreground truncate">
                    {p.negocio}
                    {gemelo && (
                        <span
                            className="ml-1.5 align-middle px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-500/20 text-amber-200 border border-amber-500/40"
                            title={`Ya le escribiste por ${SISTEMA_LABELS[gemelo.sistema]}${
                                fechaDeContacto(gemelo) ? ` el ${fechaDeContacto(gemelo)}` : ""
                            } · estado: ${ESTADO_PROSPECTO_LABELS[gemelo.estado]}`}
                        >
                            YA CONTACTADO
                        </span>
                    )}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                    {[p.especialidad || p.rubro, p.ciudad].filter(Boolean).join(" · ")}
                    {reseñasSanas(p.reviews_count) != null && ` · ${reseñasSanas(p.reviews_count)} reseñas`}
                </p>
            </div>

            <div className="hidden md:block min-w-0 flex-1 max-w-[280px]">
                {sinDato ? (
                    <p className="text-[11px] text-muted-foreground truncate" title={p.notas}>{p.notas}</p>
                ) : p.dato_usado ? (
                    <p className="text-[11px] text-muted-foreground italic truncate" title={p.dato_usado}>&ldquo;{p.dato_usado}&rdquo;</p>
                ) : (
                    <p className="text-[11px] text-rose-400/80">Falta el dato de personalización</p>
                )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
                {!sinDato && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-muted-foreground border border-border hidden lg:inline">
                        {CLASIFICACION_WEB_LABELS[p.clasificacion_web]}
                    </span>
                )}
                {nivel && (
                    <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold border", NIVEL_DATO_COLORS[nivel])}>
                        N{nivel}
                    </span>
                )}
                {!sinDato && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-primary/15 text-primary border border-primary/30 tabular-nums">
                        {p.score}
                    </span>
                )}
                {link && (
                    <a
                        href={link.startsWith("http") ? link : `https://${link}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                        title="Abrir perfil"
                    >
                        {p.instagram_url ? <Instagram className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
                    </a>
                )}
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════
// Vista: Planilla
// ═══════════════════════════════════════════════════════════

function VistaPlanilla({
    prospectos, onAbrir, onCambiarEstado,
}: {
    prospectos: Prospecto[];
    onAbrir: (p: Prospecto) => void;
    onCambiarEstado: (id: string, estado: EstadoProspecto) => void;
}) {
    if (prospectos.length === 0) return <Vacio titulo="Sin resultados" detalle="Probá quitando algún filtro." />;

    return (
        <>
            {/* Mobile: tarjetas. Once columnas en un celular obligan a deslizar
                de costado para leer una fila entera, así que abajo de md no va tabla. */}
            <div className="md:hidden space-y-2">
                {prospectos.map((p) => {
                    const nivel = calcularNivelDato(normalizarEscaneo(p.escaneo));
                    return (
                        <div key={p.id} className="rounded-xl border border-border bg-card p-3 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                                <button
                                    onClick={() => onAbrir(p)}
                                    className="min-w-0 flex-1 text-left"
                                >
                                    <span className="block text-sm font-bold text-foreground truncate">{p.negocio}</span>
                                    <span className="block text-[11px] text-muted-foreground truncate mt-0.5">
                                        {[p.especialidad || p.rubro, p.ciudad].filter(Boolean).join(" · ") || "Sin rubro"}
                                    </span>
                                </button>
                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-primary/15 text-primary border border-primary/30 tabular-nums">
                                    {p.score}
                                </span>
                            </div>

                            {p.dato_usado ? (
                                <p className="text-[11px] text-muted-foreground italic line-clamp-2">&ldquo;{p.dato_usado}&rdquo;</p>
                            ) : (
                                <p className="text-[11px] text-rose-400/80">Falta el dato de personalización</p>
                            )}

                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-muted-foreground border border-border">
                                    {p.canal === "whatsapp" ? <Phone className="w-3 h-3" /> : <Instagram className="w-3 h-3" />}
                                    {CLASIFICACION_WEB_LABELS[p.clasificacion_web]}
                                </span>
                                {nivel && (
                                    <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold border", NIVEL_DATO_COLORS[nivel])}>
                                        N{nivel}
                                    </span>
                                )}
                                {p.fecha_envio && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-secondary text-muted-foreground border border-border tabular-nums">
                                        {p.fecha_envio}
                                    </span>
                                )}
                            </div>

                            <select
                                value={p.estado}
                                onChange={(e) => onCambiarEstado(p.id, e.target.value as EstadoProspecto)}
                                className={cn(
                                    "w-full px-2.5 py-2 rounded-lg text-[11px] font-bold border bg-transparent focus:outline-none",
                                    ESTADO_PROSPECTO_COLORS[p.estado]
                                )}
                            >
                                {(Object.keys(ESTADO_PROSPECTO_LABELS) as EstadoProspecto[]).map((e) => (
                                    <option key={e} value={e} className="bg-card text-foreground">{ESTADO_PROSPECTO_LABELS[e]}</option>
                                ))}
                            </select>
                        </div>
                    );
                })}
            </div>

            {/* Desktop: la tabla completa, donde sí entran las once columnas. */}
            <div className="hidden md:block rounded-2xl border border-border bg-card overflow-x-auto">
            <table className="w-full text-xs">
                <thead className="bg-secondary/50 sticky top-0">
                    <tr className="text-left">
                        {COLUMNAS_PLANILLA.map((c) => (
                            <th key={c.label} className={cn("px-3 py-2.5 font-bold text-muted-foreground whitespace-nowrap", c.oculta)}>
                                {c.label}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {prospectos.map((p) => {
                        const nivel = calcularNivelDato(normalizarEscaneo(p.escaneo));
                        return (
                            <tr key={p.id} className="border-t border-border hover:bg-secondary/30 transition-colors">
                                <td className="px-3 py-2 text-muted-foreground whitespace-nowrap hidden 2xl:table-cell">{p.fecha_envio || "—"}</td>
                                <td className="px-3 py-2">
                                    <button onClick={() => onAbrir(p)} className="font-bold text-foreground hover:text-primary text-left max-w-[220px] truncate block">
                                        {p.negocio}
                                    </button>
                                </td>
                                <td className="px-3 py-2 text-muted-foreground max-w-[130px] truncate hidden xl:table-cell">{p.especialidad || p.rubro || "—"}</td>
                                <td className="px-3 py-2 text-muted-foreground max-w-[120px] truncate hidden 2xl:table-cell">{p.ciudad || "—"}</td>
                                <td className="px-3 py-2 hidden lg:table-cell">
                                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                                        {p.canal === "whatsapp" ? <Phone className="w-3 h-3" /> : <Instagram className="w-3 h-3" />}
                                    </span>
                                </td>
                                <td className="px-3 py-2 text-muted-foreground whitespace-nowrap hidden 2xl:table-cell">{CLASIFICACION_WEB_LABELS[p.clasificacion_web]}</td>
                                <td className="px-3 py-2 text-muted-foreground max-w-[220px] truncate" title={p.dato_usado}>{p.dato_usado || "—"}</td>
                                <td className="px-3 py-2">
                                    {nivel ? (
                                        <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-bold border", NIVEL_DATO_COLORS[nivel])}>N{nivel}</span>
                                    ) : <span className="text-muted-foreground">—</span>}
                                </td>
                                <td className="px-3 py-2 text-muted-foreground whitespace-nowrap hidden 2xl:table-cell">
                                    {p.quien_leyo ? QUIEN_LEYO_LABELS[p.quien_leyo] : "—"}
                                </td>
                                <td className="px-3 py-2">
                                    <select
                                        value={p.estado}
                                        onChange={(e) => onCambiarEstado(p.id, e.target.value as EstadoProspecto)}
                                        className={cn(
                                            "px-2 py-1 rounded-lg text-[10px] font-bold border bg-transparent focus:outline-none cursor-pointer",
                                            ESTADO_PROSPECTO_COLORS[p.estado]
                                        )}
                                    >
                                        {(Object.keys(ESTADO_PROSPECTO_LABELS) as EstadoProspecto[]).map((e) => (
                                            <option key={e} value={e} className="bg-card text-foreground">{ESTADO_PROSPECTO_LABELS[e]}</option>
                                        ))}
                                    </select>
                                </td>
                                <td className="px-3 py-2 font-extrabold text-primary tabular-nums">{p.score}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            </div>
        </>
    );
}

// ═══════════════════════════════════════════════════════════
// Vista: Embudo
// ═══════════════════════════════════════════════════════════

function VistaEmbudo({ prospectos, onAbrir }: { prospectos: Prospecto[]; onAbrir: (p: Prospecto) => void }) {
    // En grilla y sin las columnas vacías: once columnas de 250 px obligaban a
    // deslizar de costado, y casi todas estaban vacías.
    const columnas = COLUMNAS_EMBUDO.map((estado) => ({ estado, items: prospectos.filter((p) => p.estado === estado) }));
    const conAlgo = columnas.filter((c) => c.items.length > 0);
    const vacias = columnas.filter((c) => c.items.length === 0);
    if (conAlgo.length === 0) return <Vacio titulo="Sin resultados" detalle="Probá quitando algún filtro." />;
    return (
        <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {conAlgo.map(({ estado, items }) => (
                    <div key={estado} className="min-w-0 rounded-2xl border border-border bg-card/50 p-3">
                        <div className="flex items-center justify-between mb-3">
                            <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold border", ESTADO_PROSPECTO_COLORS[estado])}>
                                {ESTADO_PROSPECTO_LABELS[estado]}
                            </span>
                            <span className="text-[11px] font-bold text-muted-foreground tabular-nums">{items.length}</span>
                        </div>
                        <div className="space-y-2 max-h-[50vh] overflow-y-auto custom-scrollbar">
                            {items.slice(0, 60).map((p) => (
                                <button
                                    key={p.id}
                                    onClick={() => onAbrir(p)}
                                    className="w-full text-left p-2.5 rounded-lg border border-border bg-background/50 hover:border-primary/40 transition-colors"
                                >
                                    <p className="text-xs font-bold text-foreground truncate">{p.negocio}</p>
                                    <p className="text-[10px] text-muted-foreground truncate">{p.especialidad || p.rubro || "Sin rubro"}</p>
                                    {p.dato_usado && (
                                        <p className="text-[10px] text-muted-foreground/70 italic truncate mt-1">{p.dato_usado}</p>
                                    )}
                                </button>
                            ))}
                            {items.length > 60 && (
                                <p className="text-[10px] text-muted-foreground text-center">y {items.length - 60} más (están en la Planilla)</p>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            {vacias.length > 0 && (
                <p className="text-[11px] text-muted-foreground">
                    Sin nadie en: {vacias.map((c) => ESTADO_PROSPECTO_LABELS[c.estado]).join(" · ")}
                </p>
            )}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════
// Vista: Métricas — qué mirar a las 3 semanas
// ═══════════════════════════════════════════════════════════

function VistaMetricas({
    prospectos,
    nombrePorLista,
}: {
    prospectos: Prospecto[];
    nombrePorLista: Map<string, string>;
}) {
    const enviados = prospectos.filter(fueEnviado).length;
    const porNivel = tasaPorNivelDato(prospectos);
    const porRubro = tasaPorRubro(prospectos);
    const porLector = tasaPorQuienLeyo(prospectos);
    const porLista = tasaPorLista(prospectos, nombrePorLista);
    const porPais = tasaPorPais(prospectos);
    const diagnostico = diagnosticoEmbudo(prospectos);

    // Solo tiene sentido mostrar el corte por listado o por país cuando hay más
    // de uno: con una sola tanda, la tabla repite el número global.
    const hayVariosListados = porLista.length > 1;
    const hayVariosPaises = porPais.length > 1;

    if (enviados === 0) {
        return <Vacio titulo="Todavía no hay mensajes enviados" detalle="Con ~90 mensajes mandados ya hay señal real." />;
    }

    return (
        <div className="space-y-5">
            {enviados < 90 && (
                <p className="text-xs text-muted-foreground bg-secondary/40 border border-border rounded-xl p-3">
                    Llevás <span className="font-bold text-foreground">{enviados}</span> mensajes enviados. Con ~90 ya hay señal
                    real: hasta ahí, leé estos números como tendencia, no como conclusión.
                </p>
            )}

            <div className="grid lg:grid-cols-3 gap-4">
                <TablaMetrica
                    titulo="1. Tasa por nivel de dato"
                    nota="Si los de nivel 1-2 no responden mucho mejor que los de 3-4, el problema no es el dato: es la consecuencia o el pedido."
                    cortes={porNivel}
                />
                <TablaMetrica
                    titulo="2. Tasa por rubro"
                    nota="Recién con volumen suficiente se concentra el esfuerzo en el rubro ganador."
                    cortes={porRubro}
                />
                <TablaMetrica
                    titulo="3. ¿Quién leyó?"
                    nota="Si casi todas las respuestas son de secretarias y ninguna llega al decisor, hay que apuntar el dolor a la secretaria."
                    cortes={porLector.map((c) => ({
                        ...c,
                        clave: QUIEN_LEYO_LABELS[c.clave as keyof typeof QUIEN_LEYO_LABELS] || c.clave,
                    }))}
                />
            </div>

            {/* El corte que decide dónde concentrar el mes siguiente. Va abajo del
                de nivel de dato a propósito: primero se arregla el mensaje, después
                se elige el mercado. Con el mensaje roto, todos los listados dan mal. */}
            {(hayVariosListados || hayVariosPaises) && (
                <div className="grid lg:grid-cols-2 gap-4">
                    {hayVariosListados && (
                        <TablaMetrica
                            titulo="4. Tasa por listado"
                            nota={`Una tanda por ciudad. Con ${MUESTRA_MINIMA_LISTA}+ envíos por listado ya se puede decidir en cuál concentrarse; por debajo, un solo "sí" mueve el porcentaje entero.`}
                            cortes={porLista}
                        />
                    )}
                    {hayVariosPaises && (
                        <TablaMetrica
                            titulo="5. Tasa por país"
                            nota="Junta todos los listados de un mismo país. Es el corte que dice si el mercado funciona, más allá de la ciudad que tocó."
                            cortes={porPais}
                        />
                    )}
                </div>
            )}

            <div className="rounded-2xl border border-border bg-card p-5">
                <h3 className="text-sm font-bold text-foreground mb-1">Dónde se corta el embudo</h3>
                <p className="text-xs text-muted-foreground mb-4">
                    Los síntomas marcados en ámbar son los que hoy dan positivo con tus números.
                </p>
                <div className="space-y-2">
                    {diagnostico.map((d, i) => (
                        <div
                            key={i}
                            className={cn(
                                "grid sm:grid-cols-3 gap-2 p-3 rounded-xl border text-xs",
                                d.activo ? "border-amber-500/40 bg-amber-500/[0.07]" : "border-border bg-background/30 opacity-60"
                            )}
                        >
                            <div className="flex items-start gap-2">
                                {d.activo
                                    ? <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                                    : <CheckCircle2 className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />}
                                <span className={cn("font-bold", d.activo ? "text-amber-200" : "text-muted-foreground")}>{d.sintoma}</span>
                            </div>
                            <span className="text-muted-foreground">{d.causa}</span>
                            <span className={cn("font-semibold", d.activo ? "text-foreground" : "text-muted-foreground")}>{d.accion}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function TablaMetrica({ titulo, nota, cortes }: { titulo: string; nota: string; cortes: CorteMetrica[] }) {
    const max = Math.max(...cortes.map((c) => c.tasa), 0.01);
    return (
        <div className="rounded-2xl border border-border bg-card p-4">
            <h3 className="text-sm font-bold text-foreground">{titulo}</h3>
            <p className="text-[11px] text-muted-foreground mt-1 mb-3 leading-snug">{nota}</p>
            <div className="space-y-2">
                {cortes.length === 0 && <p className="text-xs text-muted-foreground">Sin datos todavía.</p>}
                {cortes.map((c) => (
                    <div key={c.clave} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                            <span className="text-muted-foreground truncate max-w-[60%]" title={c.clave}>{c.clave}</span>
                            <span className="font-bold text-foreground tabular-nums">
                                {Math.round(c.tasa * 100)}% <span className="text-muted-foreground font-normal">({c.respondieron}/{c.enviados})</span>
                            </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(c.tasa / max) * 100}%` }} />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ─── Primitivas ───

const selectCls =
    "px-3 py-2 bg-card border border-border rounded-xl text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer";

/** Las herramientas que se usan poco, en un menú: no compiten con Importar y Nuevo. */
function MasAcciones({ acciones }: { acciones: { label: string; icon: typeof Plus; onClick: () => void }[] }) {
    const [abierto, setAbierto] = useState(false);
    return (
        <div className="relative">
            <button
                onClick={() => setAbierto((v) => !v)}
                className="flex items-center gap-2 px-3 py-2 sm:py-2.5 rounded-xl text-xs font-bold border bg-secondary/70 border-border text-foreground hover:bg-secondary"
                aria-expanded={abierto}
                aria-label="Más herramientas"
            >
                <MoreHorizontal className="w-4 h-4" />
                <span className="hidden sm:inline">Más</span>
            </button>
            {abierto && (
                <>
                    <div className="fixed inset-0 z-30" onClick={() => setAbierto(false)} />
                    <div className="absolute right-0 mt-2 z-40 w-52 rounded-xl border border-border bg-card shadow-xl p-1.5">
                        {acciones.map((a) => (
                            <button
                                key={a.label}
                                onClick={() => { setAbierto(false); a.onClick(); }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-foreground hover:bg-secondary text-left"
                            >
                                <a.icon className="w-4 h-4 text-muted-foreground" />
                                {a.label}
                            </button>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}

function BotonHeader({
    onClick, icon: Icon, label, primario, cargando,
}: { onClick: () => void; icon: typeof Plus; label: string; primario?: boolean; cargando?: boolean }) {
    return (
        <button
            onClick={onClick}
            disabled={cargando}
            className={cn(
                "flex items-center gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold border transition-all disabled:opacity-50",
                primario
                    ? "bg-primary text-primary-foreground border-primary shadow-lg hover:bg-primary/90"
                    : "bg-secondary/70 border-border text-foreground hover:bg-secondary"
            )}
        >
            {cargando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />}
            {label}
        </button>
    );
}

function ModalDuplicados({
    prospectos, onEliminar, onCerrar,
}: {
    prospectos: Prospecto[];
    onEliminar: (ids: string[]) => Promise<void>;
    onCerrar: () => void;
}) {
    const grupos = useMemo(() => detectarDuplicados(prospectos), [prospectos]);
    const [eliminando, setEliminando] = useState(false);
    const totalABorrar = grupos.reduce((s, g) => s + g.borrar.length, 0);

    const confirmar = async () => {
        setEliminando(true);
        await onEliminar(grupos.flatMap((g) => g.borrar.map((p) => p.id)));
        setEliminando(false);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto">
            <div className="w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl my-4">
                <div className="flex items-center justify-between p-5 border-b border-border">
                    <div>
                        <h2 className="text-lg font-extrabold text-foreground flex items-center gap-2">
                            <Copy className="w-5 h-5 text-primary" />
                            Duplicados por nombre
                        </h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Mismo negocio y mismo sistema. Se conserva el que tiene más avance en el embudo —
                            nunca se borra uno ya contactado a favor de uno en blanco.
                        </p>
                    </div>
                    <button onClick={onCerrar} className="p-2 rounded-lg hover:bg-secondary text-muted-foreground">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="max-h-[60vh] overflow-y-auto p-5 space-y-3">
                    {grupos.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">No encontré duplicados por nombre.</p>
                    ) : (
                        grupos.map((g) => (
                            <div key={g.clave} className="rounded-xl border border-border p-3 space-y-2">
                                <p className="text-sm font-bold text-foreground">{g.conservar.negocio}</p>
                                <div className="flex items-center gap-2 text-xs">
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                                        Conserva
                                    </span>
                                    <span className="text-muted-foreground">
                                        {ESTADO_PROSPECTO_LABELS[g.conservar.estado]} · score {g.conservar.score}
                                    </span>
                                </div>
                                {g.borrar.map((p) => (
                                    <div key={p.id} className="flex items-center gap-2 text-xs pl-1">
                                        <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 font-bold">
                                            Borra
                                        </span>
                                        <span className="text-muted-foreground">
                                            {ESTADO_PROSPECTO_LABELS[p.estado]} · score {p.score} · cargado {p.created_at?.slice(0, 10)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        ))
                    )}
                </div>

                {grupos.length > 0 && (
                    <div className="flex items-center justify-between gap-3 p-5 border-t border-border">
                        <p className="text-xs text-muted-foreground">
                            {grupos.length} {grupos.length === 1 ? "negocio duplicado" : "negocios duplicados"} — {totalABorrar}{" "}
                            {totalABorrar === 1 ? "fila se va a borrar" : "filas se van a borrar"}
                        </p>
                        <button
                            onClick={confirmar}
                            disabled={eliminando}
                            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-500 disabled:opacity-50"
                        >
                            {eliminando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                            Eliminar {totalABorrar}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

function Kpi({
    label, valor, detalle, tono = "neutro",
}: { label: string; valor: string | number; detalle?: string; tono?: "neutro" | "ok" | "medio" | "alerta" }) {
    const colores = {
        neutro: "text-foreground",
        ok: "text-emerald-400",
        medio: "text-amber-400",
        alerta: "text-rose-400",
    };
    return (
        <div className="min-w-0 rounded-xl sm:rounded-2xl border border-border bg-card p-2.5 sm:p-4">
            <p className="text-[9px] sm:text-[10px] font-bold text-muted-foreground uppercase tracking-wide leading-tight truncate">{label}</p>
            <p className={cn("text-lg sm:text-2xl font-extrabold mt-0.5 sm:mt-1 tabular-nums", colores[tono])}>{valor}</p>
            {detalle && <p className="text-[10px] sm:text-[11px] text-muted-foreground sm:mt-0.5 truncate">{detalle}</p>}
        </div>
    );
}

function Vacio({ titulo, detalle }: { titulo: string; detalle: string }) {
    return (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 py-16 px-6 text-center">
            <p className="text-sm font-bold text-foreground">{titulo}</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">{detalle}</p>
        </div>
    );
}
