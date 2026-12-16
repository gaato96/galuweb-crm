// ============================================================
// Motor de prospección en frío — Galu Agencia
// Baja a código el sistema operativo de contacto en frío (doc 08):
//   §3.1 descarte rápido · §3.2 calificación · §4 escalera del dato
//   §5 escalera de mensajes · §7.3 fallas en mercado sin webs
//   §8 orden de trabajo sobre listas grandes · §11 métricas
// Todas las funciones son puras: se pueden testear y reusar desde la API.
// ============================================================

import type {
    Prospecto,
    EscaneoProspecto,
    ClasificacionWeb,
    EstadoProspecto,
    FallaVerificable,
    Sistema,
} from "./types";
import { ESCANEO_VACIO, ESCANEO_SARVO_VACIO, FALLA_LABELS } from "./types";
import {
    detectarRubro, senialPrincipal, lecturaDelDolor, regaloDeSenial, saludoDe, conectorDe,
} from "./dolores-rubro";
import { scoreTurnos, motivoFueraTurnos } from "./turnos";

// ─────────────────────────────────────────────────────────────
// §4 — La escalera del dato de personalización
// ─────────────────────────────────────────────────────────────

export const NIVEL_DATO_LABELS: Record<number, string> = {
    1: "N1 · Queja de un cliente",
    2: "N2 · Falla verificable",
    3: "N3 · Hito reciente",
    4: "N4 · Detalle de su trabajo",
};

export const NIVEL_DATO_COLORS: Record<number, string> = {
    1: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
    2: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
    3: "bg-amber-500/20 text-amber-300 border-amber-500/30",
    4: "bg-slate-500/20 text-slate-300 border-slate-500/30",
};

export function normalizarEscaneo(e: Partial<EscaneoProspecto> | null | undefined): EscaneoProspecto {
    return {
        tiene_queja_cliente: !!e?.tiene_queja_cliente,
        queja_textual: e?.queja_textual || "",
        fallas: Array.isArray(e?.fallas) ? e!.fallas : [],
        hito_reciente: e?.hito_reciente || "",
        detalle_trabajo: e?.detalle_trabajo || "",
        // Lo de Sarvo se conserva tal cual: sin esto, cada guardado lo borraba.
        ...(e?.sarvo ? { sarvo: { ...ESCANEO_SARVO_VACIO, ...e.sarvo } } : {}),
        // Lo de VivoMenu, igual: se conserva tal cual.
        ...(e?.vivo ? { vivo: e.vivo } : {}),
        // Y lo de verificar-google.ts y el seguimiento de los que contestaron.
        ...(e?.google ? { google: e.google } : {}),
        ...(e?.seguimiento ? { seguimiento: e.seguimiento } : {}),
    };
}

/**
 * §4 — "tomá el más alto que encuentres, y si hay una queja de cliente esa gana siempre".
 * El nivel NO depende de si tiene web: los cuatro niveles existen en las dos situaciones.
 */
export function calcularNivelDato(escaneo: EscaneoProspecto): number | null {
    if (escaneo.tiene_queja_cliente && escaneo.queja_textual.trim()) return 1;
    if (escaneo.fallas.length > 0) return 2;
    if (escaneo.hito_reciente.trim()) return 3;
    if (escaneo.detalle_trabajo.trim()) return 4;
    return null;
}

/** El texto del dato, no "vi su Instagram" (§3.3). Se autocompleta desde el nivel más alto. */
export function sugerirDatoUsado(escaneo: EscaneoProspecto): string {
    const nivel = calcularNivelDato(escaneo);
    if (nivel === 1) return escaneo.queja_textual.trim();
    if (nivel === 2) return escaneo.fallas.map((f) => FALLA_LABELS[f]).join(" · ");
    if (nivel === 3) return escaneo.hito_reciente.trim();
    if (nivel === 4) return escaneo.detalle_trabajo.trim();
    return "";
}

// ─────────────────────────────────────────────────────────────
// §8 — Peso de las reseñas según el rubro
// "A un abogado casi nadie lo reseña, gane o pierda el juicio."
// ─────────────────────────────────────────────────────────────

const RUBROS_RESENA_FUERTE = [
    "odontolog", "dentista", "consultorio", "medic", "clinic", "pediatr", "kinesi",
    // Gastronomía. La lista larga es a propósito: Google Maps devuelve la categoría
    // ya especializada ("Hamburguesería", "Parrilla", "Sushi"), no "restaurante".
    // Con la lista corta esos caían en "neutro" y el peso de las reseñas se
    // calculaba mal justo en el rubro donde más se reseña.
    "gastronom", "restaurant", "resto", "bar", "pub", "cerveceri", "cafeter", "cafe",
    "pizzer", "rotiser", "comida", "hamburgues", "parrilla", "sushi", "heladeri",
    "panaderi", "confiteri", "sandwich", "empanada", "pasta", "milanesa", "grill",
    "cocina", "delivery", "food",
    "comercio", "indumentaria", "calzado", "optic", "estetic", "peluquer", "barber",
    "gimnasio", "hotel", "veterinar",
];

const RUBROS_RESENA_DEBIL = [
    "abogad", "juridic", "contad", "contable", "estudio", "arquitect", "escriban",
    "asesor", "consultor", "seguro",
];

export type PesoResena = "fuerte" | "debil" | "neutro";

export function pesoResenaDelRubro(rubro: string): PesoResena {
    const r = normalizar(rubro);
    if (!r) return "neutro";
    if (RUBROS_RESENA_FUERTE.some((k) => r.includes(k))) return "fuerte";
    if (RUBROS_RESENA_DEBIL.some((k) => r.includes(k))) return "debil";
    return "neutro";
}

export function normalizar(str: string): string {
    return (str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/**
 * Una cantidad de rese\u00f1as negativa nunca es un dato real: es un signo que se
 * col\u00f3 al pegar desde Sheets o al escribir a mano (el input no lo bloqueaba).
 * Se normaliza ac\u00e1, en un solo lugar, para que todo lo que lee reviews_count
 * (score, alertas, cola, la lectura que cita el rating) vea siempre el valor
 * correcto, sin depender de que cada prospecto se haya vuelto a guardar.
 */
export function rese\u00f1asSanas(reviews: number | null): number | null {
    if (reviews == null) return null;
    const n = Math.abs(reviews);

    /**
     * Una cantidad de rese\u00f1as es SIEMPRE un entero. Un valor con decimales no
     * es un dato: es el separador de miles que se ley\u00f3 como coma decimal al
     * importar ("1.234 rese\u00f1as" guardado como 1,234). Antes de arreglar el
     * importador, eso mandaba fuera de la cola a todo local con m\u00e1s de mil
     * rese\u00f1as \u2014 los mejores prospectos, justamente \u2014 con el cartel "volumen
     * bajo" y el n\u00famero original al lado, que se lee al rev\u00e9s de como lo
     * estaba entendiendo el c\u00f3digo.
     *
     * Se devuelve null (no sabemos) en vez de intentar reconstruirlo: "1.2"
     * pudo haber sido 1.200 o 12, y JavaScript ya perdi\u00f3 los ceros del final.
     * Sin dato, el prospecto entra a la cola y el escaneo le trae la cantidad
     * real desde la ficha de Google.
     */
    if (!Number.isInteger(n)) return null;
    return n;
}

/**
 * §8 — "El umbral de reseñas es relativo al rubro, no absoluto."
 * Devuelve el percentil (0-1) del prospecto dentro de su propio rubro.
 * Con menos de 4 prospectos del rubro cargados no hay distribución que mirar → null.
 */
export function percentilResenasEnRubro(prospecto: Prospecto, universo: Prospecto[]): number | null {
    const reviews = reseñasSanas(prospecto.reviews_count);
    if (reviews == null) return null;

    const mismoRubro = universo.filter(
        (p) => normalizar(p.rubro) === normalizar(prospecto.rubro) && p.reviews_count != null
    );
    if (mismoRubro.length < 4) return null;

    const menores = mismoRubro.filter((p) => (reseñasSanas(p.reviews_count) ?? 0) < reviews).length;
    return menores / mismoRubro.length;
}

// ─────────────────────────────────────────────────────────────
// §8 — Orden de trabajo por segmento
// "primero los ~50 de Instagram-como-web, después los sin nada,
//  y al final los con web real (argumento de rediseño, más difícil y peor pagado)"
// ─────────────────────────────────────────────────────────────

export const PRIORIDAD_SEGMENTO: Record<ClasificacionWeb, number> = {
    solo_redes: 1,
    sin_web: 2,
    web_debil: 3,
    web_buena: 4,
    sin_definir: 5,
};

const PUNTOS_SEGMENTO: Record<ClasificacionWeb, number> = {
    solo_redes: 20,  // ya demostró la intención sin tener el activo — el mejor segmento
    sin_web: 14,
    web_debil: 10,
    web_buena: 2,
    sin_definir: 6,
};

const PUNTOS_NIVEL: Record<number, number> = { 1: 40, 2: 30, 3: 15, 4: 8 };

export interface DesgloseScore {
    total: number;
    partes: { concepto: string; puntos: number }[];
}

/**
 * Score 0-100 de prioridad de contacto. Ordena la cola de trabajo del día.
 * El universo se usa para el percentil de reseñas relativo al rubro (§8).
 *
 * Cada sistema puntúa distinto porque el producto es otro y lo que predice una
 * respuesta también: ver calcularScoreVivoMenu para el detalle del contraste.
 */
export function calcularScore(prospecto: Prospecto, universo: Prospecto[] = []): DesgloseScore {
    if (prospecto.estado === "descartado") {
        return { total: 0, partes: [{ concepto: "Descartado", puntos: 0 }] };
    }
    if (prospecto.sistema === "vivomenu") return calcularScoreVivoMenu(prospecto);
    if (prospecto.sistema === "agencias") return calcularScoreAgencia(prospecto);
    if (prospecto.sistema === "odontologia") return calcularScoreOdontologia(prospecto);

    const partes: { concepto: string; puntos: number }[] = [];

    // 1. Nivel del dato — "el campo que decide si el mensaje funciona" (§3.2 punto 7)
    const escaneo = normalizarEscaneo(prospecto.escaneo);
    const nivel = calcularNivelDato(escaneo);
    if (nivel) {
        partes.push({ concepto: NIVEL_DATO_LABELS[nivel], puntos: PUNTOS_NIVEL[nivel] });
    } else {
        partes.push({ concepto: "Sin dato de personalización", puntos: 0 });
    }

    // 2. Segmento (§8)
    partes.push({
        concepto: `Segmento: ${prospecto.clasificacion_web.replace("_", " ")}`,
        puntos: PUNTOS_SEGMENTO[prospecto.clasificacion_web] ?? 0,
    });

    // 3. Reseñas, con peso relativo al rubro (§8)
    const peso = pesoResenaDelRubro(prospecto.rubro);
    const percentil = percentilResenasEnRubro(prospecto, universo);

    // 3a. Piso absoluto. El percentil es relativo y engaña: si todos los del rubro
    // tienen 2 reseñas, el que tiene 3 queda en percentil 75 y suma puntos igual.
    // Pocas reseñas en un rubro donde la gente sí reseña significa poco flujo o
    // ficha abandonada (§3.1), y eso no depende de con quién se lo compare.
    const reviews = reseñasSanas(prospecto.reviews_count);
    if (peso !== "debil" && reviews != null) {
        if (reviews < 5) {
            partes.push({
                concepto: `Solo ${reviews} ${reviews === 1 ? "reseña" : "reseñas"}: casi sin flujo`,
                puntos: -30,
            });
        } else if (reviews < 15) {
            partes.push({ concepto: `${reviews} reseñas: volumen bajo`, puntos: -10 });
        }
    }

    if (percentil != null && peso !== "debil") {
        const max = peso === "fuerte" ? 15 : 10;
        const puntos = Math.round(percentil * max);
        partes.push({ concepto: `Reseñas: percentil ${Math.round(percentil * 100)} del rubro`, puntos });
    } else if (peso === "debil") {
        // "En rubros donde nadie reseña, la cantidad de reseñas es un indicador débil."
        // Se reemplaza por actividad de IG, tamaño y especialidad, ya contemplados abajo.
        partes.push({ concepto: "Reseñas: indicador débil en este rubro", puntos: 0 });
    }

    // 4. Demanda de búsqueda de la especialidad (§8)
    if (prospecto.demanda_busqueda === "alta") {
        partes.push({ concepto: "Especialidad con demanda de búsqueda", puntos: 10 });
    } else if (prospecto.demanda_busqueda === "baja") {
        partes.push({ concepto: "Sin demanda de búsqueda (usar ángulo de credibilidad)", puntos: 0 });
    }

    // 5. Actividad de Instagram (§3.2 punto 3)
    if (prospecto.dias_ultimo_post != null) {
        if (prospecto.dias_ultimo_post <= 60) {
            partes.push({ concepto: "Instagram activo (últimos 60 días)", puntos: 8 });
        } else {
            partes.push({ concepto: "Instagram sin posts en 60+ días", puntos: -6 });
        }
    }

    // 6. Canal resuelto (§3.2 punto 4)
    if (prospecto.whatsapp_publicado || prospecto.instagram_url) {
        partes.push({ concepto: "Canal de contacto resuelto", puntos: 5 });
    }

    // 7. Tamaño / quién decide (§3.2 punto 5)
    if (prospecto.cant_profesionales != null) {
        if (prospecto.cant_profesionales <= 3) {
            partes.push({ concepto: "1-3 profesionales: decide uno solo", puntos: 7 });
        } else {
            partes.push({ concepto: "Estudio grande: ciclo largo", puntos: 2 });
        }
    }

    const total = Math.max(0, Math.min(100, partes.reduce((s, p) => s + p.puntos, 0)));
    return { total, partes };
}

/**
 * Score de VivoMenu — menú digital + gestión gastronómica.
 *
 * El de Galu no sirve acá y por eso la cola salía plana: mide cosas que en
 * gastronomía no separan a nadie.
 *
 *   · "Cantidad de profesionales" y "demanda de búsqueda de la especialidad"
 *     son de un consultorio. Un bar no tiene profesionales y la comida la
 *     busca todo el mundo: los dos campos vienen vacíos y suman cero siempre.
 *   · El segmento pesa 20 puntos y casi todos los locales caen en "solo redes",
 *     así que el mismo puntaje se lo lleva todo el mundo. Peor: un local con
 *     web linda bajaba a 2 puntos, cuando para VivoMenu tener web no cambia
 *     nada — el pedido igual entra por WhatsApp.
 *   · Pocas reseñas restaba hasta 30 puntos. En un consultorio eso es ficha
 *     abandonada; en gastronomía, un local de barrio con 12 reseñas puede
 *     estar vendiendo 200 pedidos por finde.
 *
 * Lo que sí predice acá es otra cosa: que ya vendan online pagando comisión,
 * que tengan flujo real, y que todo el pedido dependa de alguien contestando.
 */
export function calcularScoreVivoMenu(p: Prospecto): DesgloseScore {
    const partes: { concepto: string; puntos: number }[] = [];
    const escaneo = normalizarEscaneo(p.escaneo);
    const fallas = new Set(escaneo.fallas);

    // 1. Nivel del dato — sigue siendo lo que decide si el mensaje funciona.
    const nivel = calcularNivelDato(escaneo);
    if (nivel) {
        partes.push({ concepto: NIVEL_DATO_LABELS[nivel], puntos: PUNTOS_NIVEL[nivel] });
    } else {
        partes.push({ concepto: "Sin dato de personalización", puntos: 0 });
    }

    // 2. Ya venden online y pagan por hacerlo. Es la señal más fuerte del
    //    catálogo (peso 100): no hay que convencerlos de que el pedido online
    //    sirve, ya lo saben — se les muestra lo que les cuesta la comisión.
    if (fallas.has("en_apps_delivery")) {
        // Bajó de 25 a 15 el 2026-11-20: el plan apunta al que toma los pedidos por
        // WhatsApp; el que vende casi todo por la app no tiene ese problema.
        partes.push({ concepto: "En PedidosYa / Rappi: paga comisión por cada pedido", puntos: 15 });
    }

    // 3. Todo el pedido pasa por una persona contestando. Es el dolor que el
    //    producto resuelve de frente, y el que hace que el demo se entienda solo.
    if (fallas.has("pedidos_solo_whatsapp")) {
        // Subió de 12 a 20 el 2026-11-20: es el cliente principal del plan.
        partes.push({ concepto: "Para pedir hay que escribir y esperar", puntos: 20 });
    }
    if (fallas.has("carta_sin_precios") || fallas.has("carta_como_imagen") || fallas.has("precio_por_privado")) {
        partes.push({ concepto: "La carta publicada no deja decidir sola", puntos: 10 });
    }

    // 4. Reseñas como medida de FLUJO, no de reputación. Acá el volumen dice
    //    cuántos pedidos por semana hay atrás, que es lo que define si el
    //    sistema le cambia el día o no.
    const reviews = reseñasSanas(p.reviews_count);
    if (reviews != null) {
        if (reviews >= 100) partes.push({ concepto: `${reviews} reseñas: mucho movimiento`, puntos: 15 });
        else if (reviews >= 30) partes.push({ concepto: `${reviews} reseñas: flujo sostenido`, puntos: 12 });
        else if (reviews >= 15) partes.push({ concepto: `${reviews} reseñas: flujo razonable`, puntos: 8 });
        else if (reviews >= 5) partes.push({ concepto: `${reviews} reseñas: flujo bajo`, puntos: 0 });
        else partes.push({ concepto: `Solo ${reviews}: casi sin movimiento`, puntos: -25 });
    }

    // 5. Instagram vivo. En gastronomía es donde se publica la carta y por
    //    donde entran los pedidos: si está muerto, el local también suele estarlo.
    if (p.dias_ultimo_post != null) {
        if (p.dias_ultimo_post <= 30) {
            partes.push({ concepto: "Instagram activo (último mes)", puntos: 12 });
        } else if (p.dias_ultimo_post <= 60) {
            partes.push({ concepto: "Instagram con actividad (60 días)", puntos: 6 });
        } else {
            partes.push({ concepto: "Instagram sin posts en 60+ días", puntos: -10 });
        }
    }

    // 6. Canal. Pesa más que en Galu porque el WhatsApp del local no es solo la
    //    forma de contactarlo: es el lugar donde ocurre el problema que se le va
    //    a mostrar, y el mismo lugar donde entra el demo.
    if (p.whatsapp_publicado) {
        partes.push({ concepto: "WhatsApp publicado: se escribe directo", puntos: 12 });
    } else if (p.instagram_url) {
        partes.push({ concepto: "Solo Instagram: va por DM", puntos: 5 });
    }

    // 7. Reputación castigada por la operación, no por la cocina. Un local con
    //    buena comida y rating mediocre suele tener el problema del pedido mal
    //    tomado — que es justo lo que el producto arregla.
    if (p.rating != null && reviews != null && reviews >= 15 && p.rating < 4.2) {
        partes.push({ concepto: `Rating ${p.rating} con volumen: algo se cae en la operación`, puntos: 8 });
    }

    const total = Math.max(0, Math.min(100, partes.reduce((s, x) => s + x.puntos, 0)));
    return { total, partes };
}

/**
 * Score de agencias — proveedor white label para agencias del exterior.
 *
 * Acá se invierte casi todo lo que puntúa en los otros dos sistemas, porque el
 * cliente es otro: no es un negocio al que hay que convencer de que necesita
 * una web, es una empresa que YA vendió webs que no puede ejecutar.
 *
 *   · La señal que manda es una AUSENCIA: que no ofrezca desarrollo web. Una
 *     agencia con la web rota no es mejor prospecto — una que no vende webs sí,
 *     porque cada pedido que le entra hoy lo rechaza o lo terceriza a ciegas.
 *   · Las reseñas de Google no dicen nada. Una agencia se elige por portfolio y
 *     por recomendación, no por estrellas en Maps; muchas ni ficha tienen.
 *   · El tamaño sí importa, y con una ventana estrecha: menos de 3 personas no
 *     terceriza (lo hace el dueño), más de 30 ya tiene proveedor fijo.
 *   · "Clasificación web" no aplica: todas tienen web, es su vidriera.
 */
export function calcularScoreAgencia(p: Prospecto): DesgloseScore {
    const partes: { concepto: string; puntos: number }[] = [];
    const escaneo = normalizarEscaneo(p.escaneo);
    const fallas = new Set(escaneo.fallas);

    // 1. EL filtro, que ahora separa dos listas en vez de descartar una.
    //
    //    Hasta el 2026-09-10 esto devolvía 0 y sacaba de la lista a toda agencia
    //    que ofreciera desarrollo web. El razonamiento era que no terceriza lo
    //    que ya vende, y es falso: ofrecer un servicio no es tenerlo adentro.
    //    Lo habitual en agencias de 3 a 20 personas es venderlo y ejecutarlo
    //    con un freelance distinto cada vez, según el costo que consigan.
    //
    //    Lo que cambia entonces no es a quién se le escribe, sino qué se le
    //    ofrece: a la lista A capacidad que no tiene, a la lista B continuidad
    //    y precio. Y la lista B arranca abajo a propósito —12 contra 35— para
    //    que nunca le gane un lugar de los diez del día a la lista A, que es la
    //    que el plan puso a prueba.
    if (p.ofrece_desarrollo_web === false) {
        partes.push({ concepto: "No ofrece desarrollo web: le entran pedidos que rechaza", puntos: 35 });
    } else if (p.ofrece_desarrollo_web === true) {
        partes.push({ concepto: "Ofrece desarrollo web (lista B): lo vende, casi seguro lo terceriza", puntos: 12 });
    } else {
        partes.push({ concepto: "Sin verificar si ofrece desarrollo web", puntos: 0 });
    }

    // 2. Nivel del dato. Igual que en los otros sistemas: decide si el mensaje
    //    se lee como escrito para ellos o como plantilla.
    const nivel = calcularNivelDato(escaneo);
    if (nivel) {
        partes.push({ concepto: NIVEL_DATO_LABELS[nivel], puntos: PUNTOS_NIVEL[nivel] });
    } else {
        partes.push({ concepto: "Sin dato de personalización", puntos: 0 });
    }

    // 3. Señales de que hay trabajo de web dando vueltas sin quién lo tome.
    if (fallas.has("busca_disenador")) {
        // La más fuerte del catálogo: dijeron en voz alta que les falta la mano
        // que vos ofrecés. No hay que deducir nada.
        partes.push({ concepto: "Publicó que busca diseñador o dev", puntos: 20 });
    }
    if (fallas.has("casos_solo_redes")) {
        partes.push({ concepto: "Portfolio de redes y pauta, ninguna web", puntos: 12 });
    }
    if (fallas.has("clientes_sin_web")) {
        partes.push({ concepto: "Sus clientes no tienen web: hay demanda adentro de su cartera", puntos: 10 });
    }
    if (fallas.has("equipo_sin_devs")) {
        // En la lista A es una señal más. En la B es la confirmación del
        // supuesto entero: venden desarrollo y no hay quién lo haga adentro.
        if (p.ofrece_desarrollo_web === true) {
            partes.push({ concepto: "Vende desarrollo y no muestra ningún dev: lo terceriza seguro", puntos: 18 });
        } else {
            partes.push({ concepto: "El equipo que muestra no tiene devs", puntos: 8 });
        }
    }

    // 4. Tamaño. Ventana estrecha y con castigo en los dos extremos: los dos
    //    fallan por motivos opuestos y los dos hacen perder el mensaje.
    if (p.tam_equipo != null) {
        if (p.tam_equipo >= 3 && p.tam_equipo <= 20) {
            partes.push({ concepto: `${p.tam_equipo} personas: terceriza y decide rápido`, puntos: 15 });
        } else if (p.tam_equipo > 20 && p.tam_equipo <= 30) {
            partes.push({ concepto: `${p.tam_equipo} personas: probablemente ya tenga proveedor`, puntos: 4 });
        } else if (p.tam_equipo > 30) {
            partes.push({ concepto: `${p.tam_equipo} personas: tiene proveedor fijo y compras formales`, puntos: -12 });
        } else {
            partes.push({ concepto: `${p.tam_equipo}: demasiado chica, lo hace el dueño`, puntos: -10 });
        }
    }

    // 5. Que tenga clientes visibles. Sin cartera no hay nada que tercerizar,
    //    por buena que se vea la agencia.
    if (p.muestra_clientes === true) {
        partes.push({ concepto: "Muestra clientes o casos", puntos: 10 });
    } else if (p.muestra_clientes === false) {
        partes.push({ concepto: "Sin clientes visibles: no hay trabajo para tercerizar", puntos: -15 });
    }

    // 6. Canal para llegar al que decide. En agencias del exterior el orden se
    //    invierte respecto del comercio local: el mail y LinkedIn llegan al
    //    dueño, y el Instagram lo maneja un community manager que no decide.
    if (p.email.trim()) {
        partes.push({ concepto: "Email de contacto", puntos: 8 });
    } else if (p.linkedin_url.trim()) {
        partes.push({ concepto: "LinkedIn del equipo", puntos: 6 });
    } else if (p.instagram_url.trim()) {
        partes.push({ concepto: "Solo Instagram: lo atiende el community, no el dueño", puntos: 2 });
    }

    // 7. Actividad. Una agencia con las redes muertas suele estar muerta.
    if (p.dias_ultimo_post != null) {
        if (p.dias_ultimo_post <= 30) {
            partes.push({ concepto: "Publicando este mes: está operando", puntos: 6 });
        } else if (p.dias_ultimo_post > 120) {
            partes.push({ concepto: "Sin publicar hace 120+ días: puede estar cerrada", puntos: -15 });
        }
    }

    const total = Math.max(0, Math.min(100, partes.reduce((s, x) => s + x.puntos, 0)));
    return { total, partes };
}

// ─────────────────────────────────────────────────────────────
// §3.1 — Descarte rápido
// ─────────────────────────────────────────────────────────────

/**
 * Score de consultorios odontológicos (sistema "odontologia", producto Sarvo).
 *
 * Lo que lo distingue de los otros tres: el dato que más pesa no se observa, se
 * provoca. Se le escribe al consultorio como paciente un sábado a la noche y se
 * anota cuánto tardó en contestar. Un consultorio que responde en diez minutos
 * no tiene el problema que Sarvo resuelve, por buenas que se vean todas las
 * demás señales — y por eso ahí el puntaje es negativo, no cero.
 */
export function calcularScoreOdontologia(p: Prospecto): DesgloseScore {
    // Desde el 2026-11-09 el sistema es Sarvo para cualquier negocio con turnos,
    // y el score es el del método nuevo (turnos.ts). Lo de abajo queda para leer
    // cómo se puntuaba con la prueba de la hora; no se ejecuta.
    return scoreTurnos(p);
}

/** El score de la prueba de la hora (hasta el 2026-11-09). Ya no se usa. */
export function calcularScoreOdontologiaPruebaHora(p: Prospecto): DesgloseScore {
    const partes: { concepto: string; puntos: number }[] = [];
    const escaneo = normalizarEscaneo(p.escaneo);
    const fallas = new Set(escaneo.fallas);

    // 1. EL filtro. Sin un WhatsApp donde escribirle no hay dónde instalar el
    //    producto. No es "un dato menos": es que no se le puede vender.
    if (!p.whatsapp_publicado && !p.telefono_wa.trim()) {
        return {
            total: 0,
            partes: [{ concepto: "Sin WhatsApp: no hay dónde instalar Sarvo", puntos: 0 }],
        };
    }
    // Los dos casos no valen lo mismo y decían la misma frase. El escaneo saca
    // el móvil de la ficha de Google, pero desde ahí NO se puede afirmar que el
    // consultorio lo publique como WhatsApp — eso lo confirma una persona
    // mirando la ficha o el Instagram. El filtro del plan es "que publiquen
    // WhatsApp", así que el confirmado tiene que pesar más que el deducido.
    if (p.whatsapp_publicado) {
        partes.push({ concepto: "Publica WhatsApp (confirmado)", puntos: 20 });
    } else {
        partes.push({ concepto: "Tiene móvil en la ficha, falta confirmar que sea WhatsApp", puntos: 10 });
    }

    // 2. La prueba de la hora. Es el corazón del sistema y vale más que
    //    cualquier otra señal, porque además de calificar es el mensaje.
    const horas = horasDePrueba(p);
    if (p.prueba_sin_respuesta) {
        partes.push({ concepto: "Nunca contestaron la prueba", puntos: 40 });
    } else if (horas == null) {
        partes.push({ concepto: "Prueba del sábado sin correr", puntos: 0 });
    } else if (horas >= 24) {
        partes.push({ concepto: `Tardaron ${horas} h en contestar`, puntos: 35 });
    } else if (horas >= 12) {
        partes.push({ concepto: `Tardaron ${horas} h en contestar`, puntos: 28 });
    } else if (horas >= 4) {
        partes.push({ concepto: `Tardaron ${horas} h en contestar`, puntos: 18 });
    } else if (horas >= 1) {
        partes.push({ concepto: `Tardaron ${horas} h en contestar`, puntos: 8 });
    } else {
        partes.push({ concepto: "Contestaron en menos de una hora: no tienen el dolor", puntos: -20 });
    }

    // 3. Nivel del dato, igual que en los otros sistemas.
    const nivel = calcularNivelDato(escaneo);
    if (nivel) {
        partes.push({ concepto: NIVEL_DATO_LABELS[nivel], puntos: PUNTOS_NIVEL[nivel] });
    }

    // 4. Señales de agenda manejada a mano. Son las del catálogo de dolores
    //    que apuntan a consulta perdida y a capacidad.
    if (fallas.has("comentarios_sin_responder")) {
        partes.push({ concepto: "Comentarios pidiendo turno sin responder", puntos: 12 });
    }
    if (fallas.has("aviso_ausentismo")) {
        partes.push({ concepto: "Publicaron que avisen si no pueden venir: el ausentismo les duele", puntos: 12 });
    }
    if (fallas.has("turnos_disponibles_posteo")) {
        partes.push({ concepto: "Publican que quedan turnos libres", puntos: 10 });
    }
    if (fallas.has("varios_prof_un_canal")) {
        partes.push({ concepto: "Varios profesionales y un solo canal de turnos", puntos: 10 });
    }
    if (fallas.has("sin_reserva_online")) {
        partes.push({ concepto: "Sin ninguna forma de reservar online", puntos: 8 });
    }

    // 5. Volumen. Las reseñas son el proxy de cuánta consulta reciben: un
    //    consultorio sin pacientes no tiene turnos que perder.
    const reviews = reseñasSanas(p.reviews_count);
    if (reviews != null) {
        if (reviews >= 100) partes.push({ concepto: `${reviews} reseñas: mucho movimiento`, puntos: 12 });
        else if (reviews >= 30) partes.push({ concepto: `${reviews} reseñas: movimiento sostenido`, puntos: 8 });
        else if (reviews < 5) partes.push({ concepto: `${reviews} reseñas: puede no tener volumen`, puntos: -8 });
    }

    // 6. Cantidad de profesionales. Más sillones, más agenda que coordinar, y
    //    además decide el plan que se le cotiza (§3 del plan).
    if (p.cant_profesionales != null && p.cant_profesionales > 1) {
        partes.push({
            concepto: `${p.cant_profesionales} profesionales: agenda que coordinar`,
            puntos: p.cant_profesionales >= 4 ? 12 : 8,
        });
    }

    // 7. WhatsApp Business App. Cuenta en contra, y es contraintuitivo: si el
    //    número principal está en la app, pasarlo a Cloud API borra el historial
    //    de conversaciones con sus pacientes y no pueden volver a usar la app con
    //    ese número. Es el frenazo del cierre que describe el roadmap de Sarvo.
    //    No descalifica, pero hay que saberlo antes de prometer un plazo.
    if (p.es_whatsapp_business === true) {
        partes.push({ concepto: "Usa WhatsApp Business App: el alta le cuesta el historial", puntos: -6 });
    }

    // 8. Actividad. Un consultorio con las redes muertas puede estar cerrado.
    if (p.dias_ultimo_post != null && p.dias_ultimo_post > 120) {
        partes.push({ concepto: "Sin publicar hace 120+ días: puede estar cerrado", puntos: -15 });
    }

    const total = Math.max(0, Math.min(100, partes.reduce((s, x) => s + x.puntos, 0)));
    return { total, partes };
}

/**
 * Horas entre el mensaje de prueba y la respuesta. Duplica a propósito la
 * lógica de odontologia-mensajes.ts para no cruzar los módulos: acá se usa
 * para puntuar, allá para redactar.
 */
function horasDePrueba(p: Prospecto): number | null {
    if (!p.prueba_enviada_at || !p.prueba_respondida_at) return null;
    const desde = new Date(p.prueba_enviada_at).getTime();
    const hasta = new Date(p.prueba_respondida_at).getTime();
    if (Number.isNaN(desde) || Number.isNaN(hasta)) return null;
    return Math.max(0, Math.round((hasta - desde) / 3_600_000));
}

export interface AlertaDescarte {
    regla: string;
    detalle: string;
}

/**
 * Orden de la cola de trabajo. Cambia según el sistema porque el segmento
 * discrimina distinto en cada uno:
 *
 *   · Galu (§8): el segmento separa de verdad. Hay prospectos con web buena, con
 *     web débil y sin nada, y el argumento de venta es otro en cada caso, así que
 *     conviene trabajar un segmento entero antes de pasar al siguiente.
 *
 *   · VivoMenu: casi todos los locales de comida están en "solo redes". Ordenar
 *     por segmento primero no separa nada y tapa el score, que sí distingue.
 *     El segmento igual pesa, porque ya suma hasta 20 puntos dentro del score.
 */
export function compararParaCola(sistema: Sistema) {
    return (a: Prospecto, b: Prospecto): number => {
        // Agencias: la clasificación web de la propia agencia no dice nada (todas
        // tienen web, es su vidriera). Lo que separa es si ofrece desarrollo o no,
        // y eso ya vale 35 puntos dentro del score. Ordenar por score alcanza.
        if (sistema === "galu") {
            const segA = PRIORIDAD_SEGMENTO[a.clasificacion_web];
            const segB = PRIORIDAD_SEGMENTO[b.clasificacion_web];
            if (segA !== segB) return segA - segB;
        }
        return b.score - a.score;
    };
}

/**
 * §3.1 — motivo por el que un prospecto no merece un lugar en la cola del día.
 * No lo borra ni lo descarta: sigue en la planilla por si querés revisarlo. Solo
 * evita que ocupe uno de los diez mensajes del día, que es el recurso escaso.
 */
export function motivoFueraDeCola(p: Prospecto): string | null {
    if (p.sistema === "odontologia") return motivoFueraTurnos(p);
    // Agencias: los motivos son otros. Las reseñas de Maps no aplican (una
    // agencia se elige por portfolio) y el canal por defecto es el mail.
    if (p.sistema === "agencias") {
        // Ofrecer desarrollo web ya no saca de la cola: es la lista B, con su
        // propio mensaje y su propio score. Lo único que la mantiene atrás es
        // que arranca en 12 puntos contra los 35 de la lista A.
        // El LinkedIn de la empresa (/company/) no es un canal: no hay a quién
        // escribirle ahí. Es el que trae el escaneo casi siempre, porque es el que
        // va linkeado en el pie de la web, y contarlo como canal daba por
        // contactables agencias a las que no había por dónde entrar.
        const linkedinEscribible = p.linkedin_url.trim().toLowerCase().includes("/in/");
        if (!p.email.trim() && !linkedinEscribible && !p.instagram_url.trim()) {
            // Si ya se escaneó y sigue sin mail, LinkedIn ni Instagram, no es una
            // tarea pendiente: es que no hay por dónde entrar.
            return p.sitio_web_url.trim() && !p.escaneado_at
                ? MOTIVO_SIN_ESCANEAR
                : "sin canal de contacto";
        }
        // El filtro de agencias el robot lo resuelve a veces y a veces no. Si ya
        // pasó y sigue en null, no lo va a resolver apretándolo de nuevo: hay que
        // abrir su página de Servicios a mano.
        if (p.ofrece_desarrollo_web == null) {
            return p.escaneado_at ? MOTIVO_FALTA_A_MANO : MOTIVO_SIN_ESCANEAR;
        }
        return null;
    }

    const peso = pesoResenaDelRubro(p.rubro);
    const reviews = reseñasSanas(p.reviews_count);
    if (peso !== "debil" && reviews != null && reviews < 5) {
        return `${reviews} ${reviews === 1 ? "reseña" : "reseñas"}`;
    }
    if (!p.whatsapp_publicado && !p.instagram_url && !p.telefono.trim()) {
        // Sin canal cargado hay dos situaciones muy distintas, y tratarlas igual
        // dejaba 479 prospectos buenos enterrados abajo de todo:
        //
        //   · Si hay ficha de Google, el teléfono existe — nadie fue a buscarlo
        //     todavía. El escaneo lo trae en un click. Eso no es un descarte,
        //     es una tarea pendiente.
        //   · Sin ficha ni nada, ahí sí no hay por dónde entrar.
        // Con ficha de Google el teléfono existe y el escaneo lo trae. Pero si el
        // escaneo ya corrió y no lo trajo, insistir no cambia nada.
        return p.maps_url.trim() && !p.escaneado_at
            ? MOTIVO_SIN_ESCANEAR
            : "sin canal de contacto";
    }
    return null;
}

/**
 * Se compara por identidad en la pantalla para separar "todavía no lo miramos"
 * de "no se puede contactar", así que vive en una constante y no suelto.
 */
export const MOTIVO_SIN_ESCANEAR = "sin escanear";

/**
 * Ya se escaneó y lo que falta no lo puede traer el robot.
 *
 * Existe para que el botón de escanear deje de ofrecer los mismos prospectos
 * una y otra vez: lo que cae acá necesita una persona abriendo una página, no
 * otra corrida del escaneo.
 */
export const MOTIVO_FALTA_A_MANO = "falta revisar a mano";

export function alertasDescarte(p: Prospecto): AlertaDescarte[] {
    const alertas: AlertaDescarte[] = [];

    if (p.sistema === "agencias") {
        if (p.ofrece_desarrollo_web === true) {
            alertas.push({
                regla: "Ofrece desarrollo web — lista B",
                detalle:
                    "No se descarta, pero cambia el mensaje: ofrecerle capacidad que ya tiene quema el contacto. El ángulo es que lo ejecuta gente de afuera que cambia cada vez. Va después de la lista A, no en lugar de ella.",
            });
        }
        if (p.ofrece_desarrollo_web == null) {
            alertas.push({
                regla: "Falta el filtro principal",
                detalle: "Abrí su página de servicios y confirmá si ofrece desarrollo web. Sin eso no se puede calificar.",
            });
        }
        if (p.tam_equipo != null && p.tam_equipo < 3) {
            alertas.push({
                regla: "Demasiado chica",
                detalle: `${p.tam_equipo} persona(s): lo hace el dueño, no terceriza.`,
            });
        }
        if (p.tam_equipo != null && p.tam_equipo > 30) {
            alertas.push({
                regla: "Demasiado grande",
                detalle: "Más de 30: proveedor fijo y proceso de compras. El mensaje en frío no llega al que decide.",
            });
        }
        if (p.muestra_clientes === false) {
            alertas.push({
                regla: "Sin cartera visible",
                detalle: "No muestra clientes ni casos. Si no tiene trabajo, no tiene qué tercerizar.",
            });
        }
        if (p.dias_ultimo_post != null && p.dias_ultimo_post > 120) {
            alertas.push({
                regla: "Puede estar cerrada",
                detalle: `Sin publicar hace ${p.dias_ultimo_post} días.`,
            });
        }
        return alertas;
    }

    const reviews = reseñasSanas(p.reviews_count);
    if (reviews != null && reviews < 5) {
        alertas.push({
            regla: "Volumen demasiado bajo",
            detalle: `${reviews} reseñas — casi no hay flujo, o la ficha está abandonada.`,
        });
    }
    if (p.clasificacion_web === "web_buena") {
        alertas.push({
            regla: "Ya tiene web moderna",
            detalle: "Descartar salvo que haya una falla específica → ahí es candidato de rediseño.",
        });
    }
    if (p.dias_ultimo_post != null && p.dias_ultimo_post > 180) {
        alertas.push({
            regla: "Cuenta abandonada",
            detalle: `Último post hace ${p.dias_ultimo_post} días — el DM se pierde.`,
        });
    }
    if (!p.whatsapp_publicado && !p.instagram_url) {
        alertas.push({
            regla: "Sin canal de contacto",
            detalle: "Ni WhatsApp publicado ni Instagram. No hay por dónde escribir.",
        });
    }
    return alertas;
}

// ─────────────────────────────────────────────────────────────
// §5 — La escalera de mensajes
// ─────────────────────────────────────────────────────────────
/**
 * Rubros donde el negocio se organiza por turnos, más allá de la salud.
 *
 * `detectarRubro` solo distingue odontología, gastronomía y agencias porque es
 * lo que necesitan los sistemas activos. Para reactivar los 45 hace falta una
 * distinción más: peluquerías, estética, gimnasios y talleres tienen agenda, y
 * el beneficio que les mueve la aguja es el turno, no el pedido.
 */
const CLAVES_TURNOS = [
    "peluquer", "barber", "estetic", "estétic", "spa", "masaj", "uñas", "unas", "manicur",
    "depilac", "tatu", "gimnasio", "gym", "pilates", "yoga", "entrenad", "psicolog",
    "kinesi", "veterinar", "taller", "mecanic", "mecánic", "lavader", "fotograf",
];

function rubroDeTurnos(p: Pick<Prospecto, "rubro" | "especialidad">): boolean {
    const texto = `${p.rubro || ""} ${p.especialidad || ""}`.toLowerCase();
    return CLAVES_TURNOS.some((k) => texto.includes(k));
}


export type PasoMensaje =
    | "m1" | "m2" | "m3" | "fu1" | "fu2" | "fu3" | "ruteo"
    | "fu_revision1" | "fu_revision2"
    | "toque_vigencia"
    | "reactivacion";

export const PASO_MENSAJE_LABELS: Record<PasoMensaje, string> = {
    m1: "Mensaje 1 — Permiso",
    m2: "Mensaje 2 — Entrega del análisis",
    m3: "Mensaje 3 — Caso y oferta",
    fu1: "Follow-up 1 (3-4 días)",
    fu2: "Follow-up 2 (7-10 días)",
    fu3: "Follow-up 3", // Galu no llega acá (doc 08 no tiene mensaje 4); existe para que el calendario de VivoMenu comparta el mismo tipo.
    ruteo: "Línea de ruteo al decisor",
    // Post-análisis: se manda el link ya entregado (m2/m3), no el mensaje de permiso.
    fu_revision1: "Follow-up análisis 1 (3-4 días)",
    fu_revision2: "Follow-up análisis 2 (7-10 días)",
    toque_vigencia: "Toque de vigencia (cada 21 días)",
    reactivacion: "Reactivación — el asistente de WhatsApp (los 45)",
};

/**
 * Fallback de consecuencia cuando no hay ninguna señal marcada (nivel 3, 4 o sin dato).
 * La consecuencia real ya no sale de acá: sale del rubro y del dolor al que apunta
 * la señal observada (ver lecturaDelDolor en dolores-rubro.ts). Que el dolor
 * dependiera de si tenía web o no era el error de origen del planteo anterior.
 */
const CONSECUENCIA_GENERICA: Record<ClasificacionWeb, string> = {
    sin_web:
        "Te lo comento porque ese lugar hoy está libre: el que aparece ahí se queda con todos los que buscan. No es que tengas algo mal hecho — es que nadie lo está ocupando.",
    solo_redes:
        "Te lo comento porque el que busca en Google no llega a Instagram: si no hay nada que abrir, compara 2 o 3 y se queda con el que sí tiene algo.",
    web_debil:
        "Te lo digo porque el que entra desde el celular y no puede leer nada se va en 5 segundos, y esa consulta termina en otro lado.",
    web_buena:
        "Te lo digo porque es lo primero que ve alguien que los está por elegir, y hoy juega en contra.",
    sin_definir:
        "Te lo digo porque el que busca compara 2 o 3 antes de escribir, y suele quedarse con el que sí tiene algo que mirar.",
};

/**
 * §5 — Mensaje 1, estructura fija de 3 líneas:
 *   L1 el dato observable · L2 la consecuencia en plata o tiempo · L3 permiso de una palabra.
 * §4 regla de uso: con nivel 3 o 4 va la versión corta, sin diagnóstico de la consecuencia.
 */
export function generarMensaje(paso: PasoMensaje, p: Prospecto): string {
    // El toque de vigencia no pertenece al embudo de conversión: es lo que se le
    // manda a alguien que YA dijo que sí y con quien no hay nada que negociar.
    // Por eso sale antes de todo el armado de niveles de dato y ofertas.
    if (paso === "toque_vigencia") {
        const nombre = p.contacto_nombre.trim().split(" ")[0];
        const hola = nombre ? `Hola ${nombre}, ¿cómo va?` : "Hola, ¿cómo va?";
        return [
            hola,
            "",
            "Te escribo cortito para que me tengas presente: sigo con lugar para tomar trabajo este mes.",
            "",
            "[QUÉ TERMINASTE ESTE MES — una línea, concreta]",
            "",
            "Si te entra algo, avisame y te paso plazo el mismo día.",
        ].join("\n");
    }

    // ── Reactivación de los 45 ───────────────────────────────────────────
    //
    // El sistema "galu" está archivado, pero los 45 contactos no son basura:
    // son 45 personas que ya saben quién es Gastón y a las que nunca se les
    // ofreció algo que sirviera. Lo que se les ofrecía era una web, que es
    // exactamente lo que ninguno compró.
    //
    // Tres reglas para que esto no sea "te escribo de nuevo a ver si ahora sí":
    //
    //   1. **No se menciona la web ni el análisis.** Ese intento terminó, y
    //      recordarlo pone al otro a decir que no de nuevo. Producto nuevo,
    //      conversación nueva.
    //   2. **Cero técnico.** No se dice agente, IA, bot, automatización ni
    //      WhatsApp Business API. Se dice qué pasa: contesta, agenda, recuerda.
    //   3. **NO SE MANDA ANTES DE QUE EXISTA EL VIDEO.** El pedido es permiso
    //      para mandarlo, así que si dicen que sí y no hay video, se quema el
    //      contacto por segunda vez y esa sí es la última. El video de 40
    //      segundos es la condición de salida de la Etapa 2 del plan.
    //
    // El beneficio cambia con el rubro porque un restaurante no tiene turnos y
    // un consultorio no tiene pedidos. Lo que no cambia es el pedido final.
    if (paso === "reactivacion") {
        const nombre = p.contacto_nombre.trim().split(" ")[0];
        const hola = nombre ? `Hola ${nombre}, ¿cómo andás?` : "Hola, ¿cómo va?";
        const rubroProsp = detectarRubro(p);
        const conTurnos = rubroProsp === "odontologia" || rubroDeTurnos(p);

        const queHace = conTurnos
            ? "Contesta las consultas de siempre (precios, horarios, si hay lugar), deja el turno agendado solo y el día antes le manda el recordatorio al cliente para que no falte."
            : rubroProsp === "gastronomia"
              ? "Contesta las consultas de siempre (precios, horarios, si hacen envío), toma el pedido y lo deja anotado, sin que nadie tenga que estar mirando el celular."
              : "Contesta las consultas de siempre (precios, horarios, disponibilidad) y deja los datos del que preguntó anotados, sin que nadie tenga que estar mirando el celular.";

        return [
            `${hola} Soy Gastón, de Galu. Te escribo por algo nuevo, no por lo de la otra vez.`,
            "",
            "Armé un asistente que atiende el WhatsApp del negocio las 24 horas, todos los días.",
            "",
            queHace,
            "",
            "¿Te mando un video de 40 segundos para que veas cómo contesta?",
        ].join("\n");
    }

    const escaneo = normalizarEscaneo(p.escaneo);
    const nivel = calcularNivelDato(escaneo);
    const rubro = p.especialidad || p.rubro || "tu rubro";
    const ciudad = p.ciudad || "la zona";

    const saludo = saludoDe(p);

    if (paso === "ruteo") {
        return "Che, una cosa: esto lo maneja alguien más? Si me decís con quién le escribo directo y no te hago de intermediaria.";
    }

    if (paso === "m1") {
        // Versión corta — nivel 3 o 4. "Un mensaje largo apoyado en un dato flojo se lee como plantilla."
        if (!nivel || nivel >= 3) {
            const observacion =
                nivel === 3
                    ? `Vi que ${minuscula(escaneo.hito_reciente)}, felicitaciones.`
                    : nivel === 4
                      ? `Vi ${minuscula(escaneo.detalle_trabajo)}.`
                      : `Estuve viendo ${p.negocio}.`;
            return [
                `${saludo} ${observacion}`,
                "",
                "Una pregunta corta: tienen algo online donde el que los busca pueda ver los servicios y dejar sus datos, o hoy va todo por WhatsApp?",
            ].join("\n");
        }

        // Versión completa — nivel 1 o 2.
        // L1 = lo que se vio (verificable). L2 = qué suele significar eso en el rubro
        // (lectura, nunca afirmación sobre este negocio en particular).
        const rubroProsp = detectarRubro(p);
        const senial = senialPrincipal(escaneo.fallas);

        const observacion =
            nivel === 1
                ? `Estuve viendo las reseñas ${p.negocio ? `de ${p.negocio}` : ""} y vi que hay gente que menciona que ${minuscula(escaneo.queja_textual)}.`.replace(
                      /\s+/g,
                      " "
                  )
                : senial
                  ? senial.linea1(p)
                  : `Estuve viendo ${p.negocio}.`;

        const lectura =
            nivel === 1
                ? lecturaDelDolor(rubroProsp, "consulta_perdida", p)
                : senial
                  ? senial.lecturaPropia?.(p) ?? lecturaDelDolor(rubroProsp, senial.patron, p)
                  : CONSECUENCIA_GENERICA[p.clasificacion_web];

        const linea1 = `${saludo} ${observacion}`;
        const linea2 = `${conectorDe(p)} ${lectura}`;
        const linea3 = `Te armé un análisis en una página con lo que veo desde afuera: qué ve la gente que busca ${rubro} en ${ciudad}, cuántos son por mes, y qué se puede arreglar o corregir sin contratar a nadie más. Tranqui, es gratis, sin compromiso. Te lo puedo mandar?`;

        return [linea1, "", linea2, "", linea3].join("\n");
    }

    // §6 corregido (2026-09-03) — El embudo se cortaba exactamente acá: sobre 45
    // contactos, 5 aceptaron el análisis y ninguno siguió. El mensaje anterior
    // entregaba el diagnóstico completo, decía "son 4 cosas" y terminaba en una
    // pregunta de calificación. Tres cosas fallaban a la vez:
    //
    //   1. Entregaba todo el valor y no pedía nada a cambio. El que lo recibe
    //      dice gracias y queda a mano: no hay ninguna razón para escribir de nuevo.
    //   2. Cuatro problemas son una lista de tareas para el año que viene. Uno
    //      solo es algo que se arregla el jueves.
    //   3. No aparecía ni un precio ni una fecha en todo el intercambio, así que
    //      para avanzar el prospecto tenía que tomar él la iniciativa de
    //      preguntar cuánto salía. Nadie hace eso.
    //
    // El mensaje nuevo entrega lo mismo pero deja UNA decisión arriba de la mesa,
    // con precio y fecha. La pregunta de calificación se mantiene, pero después
    // de la oferta y como algo secundario — antes se comía el lugar del pedido.
    if (paso === "m2") {
        const link = p.revision_url || "[link de la revisión]";
        const oferta = ofertaDe(p);

        return [
            `Ahí va 👇 ${link}`,
            "",
            `Son 4 cosas, pero si tuviera que arreglar una sola sería ${oferta.titulo}: es la que más consultas te está costando hoy. Las otras tres están explicadas ahí y las podés hacer vos, sin mí.`,
            "",
            `Esa primera te la dejo resuelta por ${oferta.precio} y la tenés lista ${oferta.plazo}. Te paso el detalle de qué toco?`,
        ].join("\n");
    }

    // Mensaje 3 — se manda cuando contesta algo al m2. Antes ofrecía una llamada
    // gratis de 20-30 minutos, o sea una segunda cosa gratis encima de la
    // primera: dos regalos seguidos y ningún momento en el que se pida la venta.
    // Ahora la llamada sigue existiendo, pero como forma de arrancar el trabajo
    // ya cotizado, no como una consultoría aparte.
    if (paso === "m3") {
        const oferta = ofertaDe(p);
        return [
            `Buenísimo. Te cuento cómo sería: ${oferta.titulo} lo dejo funcionando en ${oferta.plazo}, por ${oferta.precio}. Se arranca con la mitad y la otra mitad cuando lo ves andando.`,
            "",
            "Antes de empezar hacemos 20 minutos por llamada o por audio para que me pases los datos y las fotos que quieras que vayan. Nada más que eso.",
            "",
            "Arrancamos esta semana o preferís la que viene?",
        ].join("\n");
    }

    if (paso === "fu1") {
        const regalo = regaloDeSenial(escaneo.fallas, p);
        return [
            `Che, te dejo lo más importante de lo que había visto, así al menos te queda el dato: ${regalo}`,
            "",
            "Si te interesa el resto, avisame. Si no, no hay drama.",
        ].join("\n");
    }

    // §6 — Seguimiento post-análisis. Se manda el link ya entregado, distinto del
    // primer contacto: acá el que falta no es el permiso, es la respuesta.
    // Los dos repiten la oferta, porque el que no contestó muchas veces ni llegó
    // a ver que había un precio y una fecha.
    if (paso === "fu_revision1") {
        const link = p.revision_url || "[link de la revisión]";
        const oferta = ofertaDe(p);
        return [
            `Che, pudiste ver el análisis? ${link}`,
            "",
            `Te repito lo único que hay que decidir, así no lo buscás: ${oferta.titulo}, ${oferta.precio}, listo ${oferta.plazo}.`,
            "",
            "Si es que no por ahora, decime tranquilo y no te escribo más.",
        ].join("\n");
    }

    // El último toque regala el dato y cierra la puerta él mismo. Un "no" acá
    // vale más que un prospecto abierto seis meses: libera el lugar de la cola.
    if (paso === "fu_revision2") {
        const oferta = ofertaDe(p);
        return [
            "Última vuelta por acá, no quiero ser pesado.",
            "",
            `Te dejo el dato aunque no laburemos juntos: ${oferta.titulo} es lo que más te conviene tocar, con nosotros o con quien sea.`,
            "",
            `Si en algún momento te sirve retomarlo, quedo. Éxitos con ${p.negocio || "el negocio"}!`,
        ].join("\n");
    }

    // fu2 — el que más respuestas trae de los tres
    return "Última por acá para no ser pesado 😅 Si en algún momento sentís que estás perdiendo consultas porque no te encuentran o no llegás a contestar, escribime. Éxitos!";
}

function minuscula(txt: string): string {
    const t = (txt || "").trim();
    if (!t) return "";
    return t.charAt(0).toLowerCase() + t.slice(1);
}

// ─────────────────────────────────────────────────────────────
// La oferta que cierra el análisis
// ─────────────────────────────────────────────────────────────

export interface OfertaProspecto {
    titulo: string;
    precio: string;
    plazo: string;
}

/**
 * Los tres valores que necesita el mensaje 2, con marcadores visibles cuando
 * faltan. Los marcadores van entre corchetes a propósito: si alguno queda sin
 * completar, se ve a simple vista en el mensaje antes de mandarlo, en vez de
 * salir una frase que suena bien y no dice nada.
 */
export function ofertaDe(p: Prospecto): OfertaProspecto {
    return {
        titulo: p.oferta_titulo.trim() || "[qué arreglo primero]",
        precio: p.oferta_precio.trim() || "[precio]",
        plazo: p.oferta_plazo.trim() || "[cuándo]",
    };
}

/**
 * Si esto es false, el análisis no se manda: saldría igual que los 5 que se
 * cayeron en agosto — todo el valor entregado y nada que decidir.
 */
export function ofertaCompleta(p: Prospecto): boolean {
    return !!(p.oferta_titulo.trim() && p.oferta_precio.trim() && p.oferta_plazo.trim());
}

/** Qué falta para poder mandar el análisis, en lenguaje de pantalla. */
export function faltaParaOferta(p: Prospecto): string[] {
    const falta: string[] = [];
    if (!p.oferta_titulo.trim()) falta.push("qué arreglás primero");
    if (!p.oferta_precio.trim()) falta.push("el precio");
    if (!p.oferta_plazo.trim()) falta.push("para cuándo");
    return falta;
}

// ─────────────────────────────────────────────────────────────
// Follow-ups: FU1 a los 3-4 días, FU2 a los 7-10. Después, archivar.
// ─────────────────────────────────────────────────────────────

export type AccionSeguimiento = { paso: PasoMensaje; vencido: boolean; dias: number } | null;

// "revision_enviada" queda afuera a propósito: tiene su propia cadencia de
// seguimiento más abajo (fu_revision1/fu_revision2), post-análisis.
const ESTADOS_CERRADOS: EstadoProspecto[] = [
    "respondio", "reunion", "cliente", "descartado", "sin_respuesta",
];

/**
 * Cada cuánto se toca a alguien que ya acordó pero todavía no mandó trabajo.
 *
 * Tres semanas no es un número elegido al azar: más seguido se lee como
 * apuro por alguien que no te debe nada, y más espaciado te saca de la cabeza
 * justo cuando le entra el cliente que te iba a derivar. El toque no pregunta
 * "¿hay novedades?" —eso pone al otro a dar explicaciones— sino que informa
 * capacidad y suma una novedad propia.
 */
export const DIAS_VIGENCIA = 21;

/**
 * Doc 08 (Galu) define solo dos toques: día 3-4 y día 7-10.
 * VivoMenu §5 Rama C define tres: día 3, día 7 y día 14 — sin mensaje 4 en ninguno.
 */
const CADENCIA_FOLLOWUP: Record<Sistema, { fu1: number; fu2: number; fu3?: number }> = {
    galu: { fu1: 3, fu2: 7 },
    // VivoMenu (desde el 2026-11-20, fase 10 del plan): igual que Sarvo, tres
    // mensajes en ocho días (el primero, el día 3 y el día 8, que cierra). fu3
    // queda solo para el que pidió que le escriban más adelante.
    vivomenu: { fu1: 3, fu2: 5 },
    // Agencias: dos toques y afuera. Un dueño de agencia que no contestó dos
    // veces no está evaluando nada, tiene la bandeja llena. Insistir más lo
    // único que hace es quemar el contacto para cuando sí necesite un proveedor.
    agencias: { fu1: 4, fu2: 10 },
    // Odontología: tres toques. Un odontólogo no tiene la bandeja saturada de un
    // dueño de agencia — tiene el celular lleno de pacientes, que es distinto:
    // no te ignora, te pierde entre mensajes. El tercer toque a los 14 días
    // recupera más de lo que quema.
    // Sarvo (desde el 2026-11-09): tres mensajes en ocho días. El primero, el
    // día 3 con un recurso y el día 8 el cierre; después se cierra hasta febrero.
    // fu2 cuenta desde el fu1: 3 + 5 = día 8.
    odontologia: { fu1: 3, fu2: 5 },
    // Alojamientos (2026-12-06): el primero, el día 3 con una página de ejemplo,
    // y a los cuatro días sin respuesta se cierra. fu2 casi no se usa.
    alojamientos: { fu1: 3, fu2: 5 },
};

export function proximaAccion(p: Prospecto, hoy: Date = new Date()): AccionSeguimiento {
    if (ESTADOS_CERRADOS.includes(p.estado)) return null;
    const cadencia = CADENCIA_FOLLOWUP[p.sistema] || CADENCIA_FOLLOWUP.galu;

    if (p.estado === "enviado" && p.fecha_envio) {
        const dias = diasDesde(p.fecha_envio, hoy);
        return { paso: "fu1", vencido: dias >= cadencia.fu1, dias };
    }
    if (p.estado === "fu1" && p.fecha_fu1) {
        const dias = diasDesde(p.fecha_fu1, hoy);
        return { paso: "fu2", vencido: dias >= cadencia.fu2, dias };
    }
    if (p.estado === "fu2" && p.fecha_fu2 && cadencia.fu3) {
        const dias = diasDesde(p.fecha_fu2, hoy);
        return { paso: "fu3", vencido: dias >= cadencia.fu3, dias };
    }

    // §6 — Después del análisis, la misma cadencia de dos toques (3-4 / 7-10 días),
    // pero sobre fecha_revision en vez de fecha_envio, porque el mensaje 1 nunca fue.
    // Solo Galu: en VivoMenu "revision_enviada" es el paso "interés tibio" y no tiene
    // un fu_revision propio todavía, y fu_revision1/2 no existen en su tipo de paso.
    // El acuerdo sin trabajo tiene su propio reloj y no muere nunca solo: mientras
    // el estado siga en "acordado", cada 21 días vuelve a aparecer en la cola.
    if (p.estado === "acordado") {
        const desde = p.fecha_ultimo_toque || p.fecha_acuerdo;
        if (!desde) return { paso: "toque_vigencia", vencido: true, dias: 0 };
        const dias = diasDesde(desde, hoy);
        return { paso: "toque_vigencia", vencido: dias >= DIAS_VIGENCIA, dias };
    }

    if (p.sistema === "galu" && p.estado === "revision_enviada" && p.fecha_revision) {
        if (!p.fecha_revision_fu1) {
            const dias = diasDesde(p.fecha_revision, hoy);
            return { paso: "fu_revision1", vencido: dias >= cadencia.fu1, dias };
        }
        if (!p.fecha_revision_fu2) {
            const dias = diasDesde(p.fecha_revision_fu1, hoy);
            return { paso: "fu_revision2", vencido: dias >= cadencia.fu2, dias };
        }
    }
    return null;
}

export function diasDesde(fecha: string, hoy: Date = new Date()): number {
    const d = new Date(fecha + (fecha.length === 10 ? "T00:00:00" : ""));
    return Math.floor((hoy.getTime() - d.getTime()) / 86_400_000);
}

/**
 * La fecha de hoy en la zona del que está usando el CRM, no en UTC.
 *
 * Acá había un bug que se veía todas las noches: `toISOString()` devuelve UTC,
 * y en Argentina (UTC-3) a partir de las 21:00 eso ya es el día siguiente. O sea
 * que a las 21:08 el contador de "enviados hoy" se ponía en cero solo, y todo lo
 * que se mandaba de ahí en adelante quedaba sellado con la fecha de mañana — lo
 * que además corría un día toda la cadencia de follow-ups.
 *
 * `en-CA` porque su formato de fecha corto ya es YYYY-MM-DD, que es lo que
 * espera Postgres y lo que compara el resto del código.
 */
// Vive en utils.ts, junto al resto del formateo de fechas. Se re-exporta acá
// para no tocar los imports de todo el módulo de prospección.
export { hoyISO } from "./utils";

// ─────────────────────────────────────────────────────────────
// §6 — Resumen para pasar el prospecto a análisis
// ─────────────────────────────────────────────────────────────
// Junta lo que ya está cargado en la planilla (datos + Escaneo) en el mismo
// formato que se viene mandando a mano: Nombre / Rubro / Especialidad /
// Ciudad / Instagram / Maps / Detalles. Lo único que no puede autocompletar
// es la búsqueda del rubro y el Planificador de palabras clave — esos hay
// que pegarlos aparte, así que quedan como recordatorio explícito.

export function resumenParaAnalisis(p: Prospecto): string {
    const lineas: string[] = [
        `Nombre: ${p.negocio || "[nombre]"}`,
        `Rubro: ${p.rubro || "[rubro]"}`,
    ];
    if (p.especialidad) lineas.push(`Especialidad: ${p.especialidad}`);
    lineas.push(`Ciudad: ${p.ciudad || "[ciudad]"}`);
    if (p.instagram_url) lineas.push(`Instagram: ${p.instagram_url}`);
    if (p.maps_url) lineas.push(`Maps: ${p.maps_url}`);
    if (p.sitio_web_url) lineas.push(`Sitio web: ${p.sitio_web_url}`);

    // El escaneo ya usa el mismo catálogo (FALLA_LABELS) con el que se viene
    // redactando "Detalles" a mano — por eso alcanza con mapearlo, sin reescribir nada.
    const detalles: string[] = [];
    if (p.escaneo.queja_textual) detalles.push(p.escaneo.queja_textual);
    detalles.push(...p.escaneo.fallas.map((f) => FALLA_LABELS[f]));
    if (p.escaneo.hito_reciente) detalles.push(p.escaneo.hito_reciente);
    if (p.escaneo.detalle_trabajo) detalles.push(p.escaneo.detalle_trabajo);
    if (p.rating != null && p.reviews_count != null) {
        detalles.push(`${p.rating} con ${p.reviews_count} opiniones`);
    }
    if (p.cant_profesionales) {
        detalles.push(`${p.cant_profesionales} profesional${p.cant_profesionales > 1 ? "es" : ""}`);
    }
    if (p.notas) detalles.push(p.notas);

    lineas.push("");
    lineas.push(
        detalles.length > 0
            ? `Detalles: ${detalles.join(" · ")}`
            : "Detalles: [completar el Escaneo o escribir acá antes de copiar]"
    );

    lineas.push("");
    lineas.push("Búsquedas por rubro: [pegar acá el link de share.google con la búsqueda del rubro + ciudad]");
    lineas.push("Planificador de palabras clave: [pegar acá la captura o los datos de Keyword Planner]");

    return lineas.join("\n");
}

// ─────────────────────────────────────────────────────────────
// §11 — Qué mirar a las 3 semanas
// ─────────────────────────────────────────────────────────────

const ESTADOS_ENVIADOS: EstadoProspecto[] = [
    "enviado", "fu1", "fu2", "fu3", "sin_respuesta", "respondio", "revision_enviada",
    "acordado", "reunion", "cliente",
];
const ESTADOS_RESPONDIO: EstadoProspecto[] = ["respondio", "revision_enviada", "reunion", "cliente"];

export interface CorteMetrica {
    clave: string;
    enviados: number;
    respondieron: number;
    tasa: number;
}

// ───────────────────────────────────────────────────
// El mismo negocio, en otro sistema
// ───────────────────────────────────────────────────
//
// Copiar una lista a otro sistema arranca el embudo nuevo en cero —que es lo
// correcto, si no la tasa de respuesta del producto nuevo nace contaminada—,
// pero eso deja al copiado sin ninguna señal de que a ese negocio ya se le
// escribió por el producto anterior. Y esa información no se perdió: sigue
// entera en el prospecto original, en el otro sistema.
//
// Estas funciones la van a buscar. No se guarda nada nuevo en la base: se cruza
// en memoria contra los prospectos que la pantalla ya tiene cargados.

/** La identidad del negocio, sin el sistema. Es la clave única de la tabla menos esa columna. */
export function claveNegocio(p: Pick<Prospecto, "negocio" | "ciudad" | "pais">): string {
    return `${normalizar(p.negocio)}|${normalizar(p.ciudad)}|${normalizar(p.pais || "")}`;
}

/**
 * Índice negocio → todas sus copias, en todos los sistemas. Se arma una vez por
 * pantalla: sin esto, cruzar cada fila contra el universo entero es O(n²) y con
 * 500 prospectos se nota al scrollear.
 */
export function indexarPorNegocio(prospectos: Prospecto[]): Map<string, Prospecto[]> {
    const mapa = new Map<string, Prospecto[]>();
    for (const p of prospectos) {
        const k = claveNegocio(p);
        const lista = mapa.get(k);
        if (lista) lista.push(p);
        else mapa.set(k, [p]);
    }
    return mapa;
}

/**
 * ¿A este negocio ya se le escribió desde otro sistema? Devuelve esa copia.
 *
 * No descalifica: escribirle de nuevo con otro producto y otro guion es una
 * decisión legítima —no es el mismo mensaje ni la misma oferta—. Lo que no se
 * puede es no saberlo.
 */
export function gemeloYaContactado(
    p: Prospecto,
    indice: Map<string, Prospecto[]>
): Prospecto | null {
    const copias = indice.get(claveNegocio(p));
    if (!copias) return null;
    for (const otro of copias) {
        if (otro.id === p.id || otro.sistema === p.sistema) continue;
        if (fueEnviado(otro)) return otro;
    }
    return null;
}

/** Cuándo se le escribió, para poder decirlo en la pantalla. */
export function fechaDeContacto(p: Prospecto): string | null {
    return p.fecha_fu3 || p.fecha_fu2 || p.fecha_fu1 || p.fecha_envio;
}

/** Contestó y después se cerró (dijo que no, o le interesó y no siguió): igual cuenta como respuesta. */
const cerradoConRespuesta = (p: Prospecto) =>
    (p.estado === "descartado" || p.estado === "sin_respuesta") && !!p.fecha_respuesta;

export function fueEnviado(p: Prospecto): boolean {
    return ESTADOS_ENVIADOS.includes(p.estado) || cerradoConRespuesta(p);
}
export function respondio(p: Prospecto): boolean {
    return ESTADOS_RESPONDIO.includes(p.estado) || cerradoConRespuesta(p);
}

function agrupar(prospectos: Prospecto[], clave: (p: Prospecto) => string): CorteMetrica[] {
    const mapa = new Map<string, { enviados: number; respondieron: number }>();
    prospectos.filter(fueEnviado).forEach((p) => {
        const k = clave(p);
        const acc = mapa.get(k) || { enviados: 0, respondieron: 0 };
        acc.enviados++;
        if (respondio(p)) acc.respondieron++;
        mapa.set(k, acc);
    });
    return Array.from(mapa.entries())
        .map(([clave, v]) => ({
            clave,
            enviados: v.enviados,
            respondieron: v.respondieron,
            tasa: v.enviados ? v.respondieron / v.enviados : 0,
        }))
        .sort((a, b) => b.enviados - a.enviados);
}

export function tasaPorNivelDato(prospectos: Prospecto[]): CorteMetrica[] {
    return agrupar(prospectos, (p) => {
        const n = p.nivel_dato ?? calcularNivelDato(normalizarEscaneo(p.escaneo));
        return n ? NIVEL_DATO_LABELS[n] : "Sin dato";
    });
}

export function tasaPorRubro(prospectos: Prospecto[]): CorteMetrica[] {
    return agrupar(prospectos, (p) => p.rubro || "Sin rubro");
}

export function tasaPorQuienLeyo(prospectos: Prospecto[]): CorteMetrica[] {
    return agrupar(prospectos, (p) => p.quien_leyo || "no_se");
}

/**
 * El corte que decide dónde concentrar el mes. Una tanda por ciudad, 10 mensajes
 * por día: a las 4 semanas hay cuatro listados con ~50 envíos cada uno, y este
 * corte dice cuál responde y cuál no. Antes de los listados no se podía saber,
 * porque todo caía en el mismo promedio del sistema.
 */
export function tasaPorLista(
    prospectos: Prospecto[],
    nombrePorId: Map<string, string>
): CorteMetrica[] {
    return agrupar(prospectos, (p) =>
        p.lista_id ? nombrePorId.get(p.lista_id) || "Listado borrado" : "Sin listado"
    );
}

export function tasaPorPais(prospectos: Prospecto[]): CorteMetrica[] {
    return agrupar(prospectos, (p) => p.pais || "Sin país");
}

/**
 * Cuántos envíos hacen falta antes de sacar conclusiones de un listado. Por
 * debajo de esto la tasa de respuesta es ruido: con 10 envíos, un solo "sí"
 * da 10% y dos dan 20%, y no hay ninguna diferencia real entre las dos cosas.
 */
export const MUESTRA_MINIMA_LISTA = 30;

/** §11 — Diagnóstico rápido según dónde se corta el embudo. */
export interface DiagnosticoEmbudo {
    sintoma: string;
    causa: string;
    accion: string;
    activo: boolean;
}

export function diagnosticoEmbudo(prospectos: Prospecto[]): DiagnosticoEmbudo[] {
    const enviados = prospectos.filter(fueEnviado);
    const respondieron = enviados.filter(respondio);
    const revisiones = prospectos.filter((p) =>
        ["revision_enviada", "reunion", "cliente"].includes(p.estado)
    );
    const reuniones = prospectos.filter((p) => ["reunion", "cliente"].includes(p.estado));
    const clientes = prospectos.filter((p) => p.estado === "cliente");

    const hayMuestra = enviados.length >= 20;
    const tasaResp = enviados.length ? respondieron.length / enviados.length : 0;

    return [
        {
            sintoma: "Nadie responde (menos del 5%)",
            causa: "Línea 1 débil o dato genérico",
            accion: "Tocar el dato, no el volumen",
            activo: hayMuestra && tasaResp < 0.05,
        },
        {
            sintoma: "Responden pero no aceptan el análisis",
            causa: "La consecuencia (línea 2) no le duele o no la entiende",
            accion: "Reescribir la línea 2 en su idioma",
            activo: respondieron.length >= 5 && revisiones.length / respondieron.length < 0.4,
        },
        {
            sintoma: "Aceptan el análisis y después desaparecen",
            causa: "El análisis no dice nada que no supieran",
            accion: "Que el punto 3 sea de verdad accionable y gratis",
            activo: revisiones.length >= 4 && reuniones.length / revisiones.length < 0.35,
        },
        {
            sintoma: "Llegan a la consultoría y no cierran",
            causa: "Problema de oferta o precio, no de prospección",
            accion: "Volver a la decisión de precios (plan maestro §8)",
            activo: reuniones.length >= 3 && clientes.length / reuniones.length < 0.25,
        },
    ];
}

// ─────────────────────────────────────────────────────────────
// Importación desde la planilla de Google Sheets (pegado TSV/CSV)
// ─────────────────────────────────────────────────────────────

// Los nombres raros (xxvwce, usdlk, mw4etd…) son las clases de Google Maps que
// usa como encabezado la exportación de Instant Data Scraper.
export const CAMPOS_IMPORTABLES = [
    { key: "negocio", label: "Negocio", alias: ["negocio", "nombre", "empresa", "titulo", "name", "xxvwce"] },
    { key: "contacto_nombre", label: "Contacto", alias: ["contacto", "referente", "dueno", "dueño", "owner", "founder"] },
    { key: "rubro", label: "Rubro", alias: ["rubro", "categoria", "category", "tipo", "w4efsd"] },
    { key: "especialidad", label: "Especialidad", alias: ["especialidad", "subrubro"] },
    { key: "ciudad", label: "Ciudad", alias: ["ciudad", "lugar", "localidad", "city"] },
    // País va antes que dirección a propósito: en prospección internacional es
    // el campo que más se olvida mapear, y sin él el índice único de la tabla
    // colapsa dos agencias distintas de dos "Santiago" en una sola.
    { key: "pais", label: "País", alias: ["pais", "país", "country", "nacion"] },
    { key: "direccion", label: "Dirección", alias: ["direccion", "domicilio", "address", "w4efsd 3"] },
    { key: "telefono", label: "Teléfono", alias: ["telefono", "tel", "celular", "phone", "whatsapp", "usdlk"] },
    { key: "email", label: "Email", alias: ["email", "mail", "correo", "e-mail"] },
    { key: "sitio_web_url", label: "Sitio web", alias: ["sitio", "web", "website", "url", "sitio web", "pagina", "lcr4fd"] },
    { key: "instagram_url", label: "Instagram", alias: ["instagram", "ig", "red social", "redes"] },
    { key: "linkedin_url", label: "LinkedIn", alias: ["linkedin", "in", "perfil linkedin"] },
    { key: "servicios", label: "Servicios que ofrece", alias: ["servicios", "services", "que hace", "oferta"] },
    { key: "maps_url", label: "Link de Maps", alias: ["maps", "google maps", "link", "perfil", "ficha", "hfpxzc"] },
    { key: "rating", label: "Rating", alias: ["rating", "estrellas", "puntaje", "score", "calificacion", "mw4etd"] },
    { key: "reviews_count", label: "Cant. reseñas", alias: ["reviews", "resenas", "reseñas", "opiniones", "comentarios", "uy7f9"] },
    { key: "tam_equipo", label: "Tamaño del equipo", alias: ["equipo", "personas", "empleados", "team", "headcount", "tamano"] },
    { key: "notas", label: "Notas", alias: ["notas", "observaciones", "comentario"] },
] as const;

/** Campos que solo tienen sentido en el sistema "agencias". El importador los oculta en los otros. */
export const CAMPOS_SOLO_AGENCIAS: CampoImportable[] = ["servicios", "linkedin_url", "tam_equipo"];

export type CampoImportable = (typeof CAMPOS_IMPORTABLES)[number]["key"];

export interface FilaParseada {
    headers: string[];
    filas: string[][];
}

/** Parsea lo pegado desde Google Sheets (TSV) o un CSV. Respeta comillas dobles. */
export function parsearPegado(texto: string): FilaParseada | null {
    const limpio = texto.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!limpio) return null;

    const lineas = limpio.split("\n").filter((l) => l.trim().length > 0);
    if (lineas.length === 0) return null;

    const sep = lineas[0].includes("\t") ? "\t" : lineas[0].split(";").length > lineas[0].split(",").length ? ";" : ",";
    const partir = (linea: string): string[] => {
        const out: string[] = [];
        let actual = "";
        let enComillas = false;
        for (let i = 0; i < linea.length; i++) {
            const c = linea[i];
            if (c === '"') {
                if (enComillas && linea[i + 1] === '"') { actual += '"'; i++; }
                else enComillas = !enComillas;
            } else if (c === sep && !enComillas) {
                out.push(actual.trim());
                actual = "";
            } else {
                actual += c;
            }
        }
        out.push(actual.trim());
        return out;
    };

    const headers = partir(lineas[0]);
    const clave = (h: string) => h.trim().toLowerCase();
    const conocidos = new Set(headers.map(clave).filter(Boolean));

    /*
     * Varias exportaciones pegadas una abajo de la otra.
     *
     * Los scrapers de Maps (Instant Data Scraper y similares) no siempre sacan
     * las columnas en el mismo orden: en una tanda el rating va al final y en la
     * siguiente va pegado al nombre. Antes todo el pegado se leía con el orden
     * del primer encabezado, y en las tandas siguientes el rating caía en
     * "rubro", la dirección en "web" y la URL en "reseñas" — 40 agencias de
     * Monterrey quedaron así. Ahora, cuando aparece otra fila de encabezados,
     * las filas que siguen se reacomodan al orden del primero.
     *
     * El encabezado repetido suele venir corrido con celdas vacías adelante, pero
     * las filas de datos no: por eso se usa el ORDEN de sus celdas no vacías, no
     * su posición.
     */
    let orden: number[] | null = null;
    const filas: string[][] = [];
    for (const linea of lineas.slice(1)) {
        const celdas = partir(linea);
        const llenas = celdas.filter((c) => c.trim());
        const esEncabezado =
            llenas.length >= Math.min(3, conocidos.size) && llenas.every((c) => conocidos.has(clave(c)));
        if (esEncabezado) {
            orden = llenas.map((c) => headers.findIndex((h) => clave(h) === clave(c)));
            continue;
        }
        if (!orden) {
            filas.push(celdas);
            continue;
        }
        const fila = new Array(headers.length).fill("");
        celdas.forEach((c, k) => {
            const destino = orden![k] ?? k;
            if (destino >= 0 && destino < headers.length) fila[destino] = c;
        });
        filas.push(fila);
    }
    return { headers, filas };
}

/** Adivina a qué campo del CRM corresponde cada columna de la planilla. */
export function mapearColumnas(headers: string[]): (CampoImportable | "")[] {
    const usados = new Set<string>();
    return headers.map((h) => {
        const n = normalizar(h);
        for (const campo of CAMPOS_IMPORTABLES) {
            if (usados.has(campo.key)) continue;
            if (campo.alias.some((a) => n === a || n.includes(a))) {
                usados.add(campo.key);
                return campo.key;
            }
        }
        return "" as const;
    });
}

/** Clasificación web automática a partir de la URL del campo "sitio web" (§8). */
export function clasificarWebDesdeUrl(url: string): ClasificacionWeb {
    const u = normalizar(url);
    if (!u) return "sin_web";
    if (u.includes("instagram.com") || u.includes("facebook.com") || u.includes("linktr.ee")) return "solo_redes";
    return "web_debil"; // hay que abrirla para confirmar si es "buena"
}

/**
 * Normaliza un teléfono a formato wa.me. Devuelve "" si no es usable.
 *
 * Sin código de país se asume Argentina. Con código de otro país (+52, +57…)
 * se respeta: antes todo pasaba por la regla argentina, y "+52 33 1523 4822"
 * de una agencia de Guadalajara quedaba como 5495233234822, un número que no
 * existe — o directamente vacío, y la agencia figuraba sin WhatsApp.
 */
export function telefonoAWhatsapp(raw: string): string {
    if (!raw) return "";
    let d = raw.replace(/\D/g, "");
    if (!d) return "";

    const internacional = /^\s*(\+|00)/.test(raw);
    if (d.startsWith("00")) d = d.slice(2);
    if (internacional && !d.startsWith("54")) {
        // México: el "1" después del 52 era de los celulares y WhatsApp ya no lo usa.
        if (d.startsWith("521") && d.length === 13) d = "52" + d.slice(3);
        return d.length >= 10 && d.length <= 15 ? d : "";
    }
    if (d.startsWith("549")) return d.length >= 12 ? d : "";
    if (d.startsWith("54")) d = d.slice(2);
    if (d.startsWith("0")) d = d.slice(1);          // 0 de larga distancia

    // El "15" va después del código de área (0381-15-4123456) y no existe en formato
    // internacional. Sin sacarlo, wa.me abre un chat con un número que no es de nadie.
    if (d.length === 12) {
        for (const i of [2, 3, 4]) {
            if (d.slice(i, i + 2) === "15") { d = d.slice(0, i) + d.slice(i + 2); break; }
        }
    }
    if (d.startsWith("15")) d = d.slice(2);          // 15 suelto, sin código de área

    // Un número argentino sin 0 ni 15 tiene 10 dígitos (área 2-4 + abonado 6-8).
    if (d.length < 8 || d.length > 11) return "";
    return "549" + d;
}

// ─────────────────────────────────────────────────────────────
// Duplicados — mismo negocio cargado más de una vez
// ─────────────────────────────────────────────────────────────

/**
 * Cuánto avanzó cada estado en el embudo. Se usa para decidir cuál copia
 * conservar cuando hay duplicados: nunca se borra la que ya tiene trabajo
 * encima a favor de una copia en blanco que se coló en una reimportación.
 * "descartado" queda debajo de todo — si hay cualquier otra copia, gana ella.
 */
const RANGO_ESTADO: Record<EstadoProspecto, number> = {
    descartado: -1,
    sin_calificar: 0,
    calificado: 1,
    enviado: 2,
    fu1: 3,
    fu2: 4,
    fu3: 5,
    sin_respuesta: 5,
    respondio: 6,
    revision_enviada: 7,
    reunion: 8,
    // Un acuerdo cerrado pesa más que una reunión agendada: la reunión todavía se
    // puede caer, el acuerdo ya se dio. Solo lo supera un cliente facturando.
    acordado: 9,
    cliente: 10,
};

export interface GrupoDuplicado {
    clave: string;
    conservar: Prospecto;
    borrar: Prospecto[];
}

/**
 * Agrupa por nombre normalizado dentro del mismo sistema (Galu y VivoMenu
 * pueden prospectar el mismo negocio a propósito, así que eso no cuenta como
 * duplicado — ver la migración 20260807_prospectos_sistema.sql).
 *
 * Dentro de cada grupo, la que se conserva es la de mayor avance en el embudo;
 * en empate, la de mayor score; en empate final, la más reciente. El resto
 * queda en "borrar", pero esta función no borra nada — solo decide.
 */
export function detectarDuplicados(prospectos: Prospecto[]): GrupoDuplicado[] {
    const grupos = new Map<string, Prospecto[]>();
    for (const p of prospectos) {
        if (!p.negocio.trim()) continue;
        // Colapsa espacios internos además de los de los bordes: es común que
        // el pegado desde Sheets deje doble espacio entre palabras, y eso no
        // debería alcanzar para que dos filas del mismo negocio no se agrupen.
        const clave = `${normalizar(p.negocio).replace(/\s+/g, " ")}|${p.sistema}`;
        const arr = grupos.get(clave);
        if (arr) arr.push(p); else grupos.set(clave, [p]);
    }

    const resultado: GrupoDuplicado[] = [];
    for (const [clave, items] of Array.from(grupos.entries())) {
        if (items.length < 2) continue;
        const ordenados = [...items].sort((a, b) => {
            const rangoA = RANGO_ESTADO[a.estado] ?? 0;
            const rangoB = RANGO_ESTADO[b.estado] ?? 0;
            if (rangoA !== rangoB) return rangoB - rangoA;
            if (a.score !== b.score) return b.score - a.score;
            return (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at);
        });
        resultado.push({ clave, conservar: ordenados[0], borrar: ordenados.slice(1) });
    }
    return resultado.sort((a, b) => b.borrar.length - a.borrar.length);
}

/**
 * Copia un prospecto a otro sistema, para volver a trabajar la misma lista con
 * otro producto y otro guion.
 *
 * Es copia y no mudanza a propósito. Los 45 odontólogos de Tucumán a los que se
 * les ofreció un análisis tienen que seguir figurando en el sistema "galu" con
 * su resultado —cero clientes—, porque ese es el registro de qué se probó. Lo
 * que arranca de cero es el embudo nuevo: si se arrastraran los estados y las
 * fechas viejas, la tasa de respuesta de Sarvo nacería contaminada con la del
 * producto anterior y no habría forma de saber si el guion nuevo funciona.
 *
 * Se lleva lo que describe al negocio —que no cambió— y se deja atrás todo lo
 * que describe la conversación —que sí—. El escaneo también se limpia: sus
 * señales apuntaban al dolor del producto viejo.
 *
 * El índice único de la tabla es (negocio, ciudad, país, sistema), así que la
 * copia no colisiona con el original y createBulk deduplica sola.
 */
export function copiarASistema(
    p: Prospecto,
    sistema: Sistema,
    listaId: string | null = null
): Omit<Prospecto, "id" | "created_at"> {
    return {
        ...prospectoVacio(sistema),
        lista_id: listaId,
        // Identidad y contacto: es el mismo negocio.
        negocio: p.negocio,
        contacto_nombre: p.contacto_nombre,
        rubro: p.rubro,
        especialidad: p.especialidad,
        ciudad: p.ciudad,
        pais: p.pais,
        direccion: p.direccion,
        telefono: p.telefono,
        telefono_wa: p.telefono_wa,
        whatsapp_publicado: p.whatsapp_publicado,
        es_whatsapp_business: p.es_whatsapp_business,
        instagram_url: p.instagram_url,
        linkedin_url: p.linkedin_url,
        email: p.email,
        sitio_web_url: p.sitio_web_url,
        maps_url: p.maps_url,
        canal: p.canal,
        // Observaciones del negocio que no dependen del producto que se le vende.
        clasificacion_web: p.clasificacion_web,
        rating: p.rating,
        reviews_count: p.reviews_count,
        cant_profesionales: p.cant_profesionales,
        dias_ultimo_post: p.dias_ultimo_post,
        origen: p.origen,
        notas: p.notas,
    };
}

export function prospectoVacio(sistema: Sistema = "agencias"): Omit<Prospecto, "id" | "created_at"> {
    return {
        sistema,
        lista_id: null,
        negocio: "",
        contacto_nombre: "",
        rubro: "",
        especialidad: "",
        ciudad: "",
        pais: "",
        direccion: "",
        telefono: "",
        telefono_wa: "",
        whatsapp_publicado: false,
        es_whatsapp_business: null,
        instagram_url: "",
        linkedin_url: "",
        email: "",
        dias_ultimo_post: null,
        sitio_web_url: "",
        maps_url: "",
        // En agencias el DM de Instagram lo atiende el community manager. El canal
        // por defecto es el mail, que sí llega a quien decide.
        canal: "instagram",
        ofrece_desarrollo_web: null,
        tam_equipo: null,
        muestra_clientes: null,
        servicios: "",
        clasificacion_web: "sin_definir",
        demanda_busqueda: "sin_definir",
        rating: null,
        reviews_count: null,
        cant_profesionales: null,
        escaneo: { ...ESCANEO_VACIO },
        dato_usado: "",
        nivel_dato: null,
        score: 0,
        estado: "sin_calificar",
        motivo_descarte: "",
        fecha_envio: null,
        fecha_fu1: null,
        fecha_fu2: null,
        fecha_fu3: null,
        fecha_respuesta: null,
        escaneado_at: null,
        fecha_acuerdo: null,
        fecha_ultimo_toque: null,
        prueba_enviada_at: null,
        prueba_respondida_at: null,
        prueba_sin_respuesta: false,
        fecha_revision: null,
        fecha_revision_fu1: null,
        fecha_revision_fu2: null,
        quien_leyo: null,
        revision_url: "",
        mensaje_enviado: "",
        oferta_titulo: "",
        oferta_precio: "",
        oferta_plazo: "",
        cliente_id: null,
        origen: "manual",
        notas: "",
    };
}
