// ============================================================
// Motor de mensajes — VivoMenu (menú digital y pedidos para gastronomía)
// ============================================================
// Comparte con Galu la infraestructura de prospeccion.ts (estados, follow-ups,
// listados) pero los mensajes son propios.
//
// Rehecho el 2026-11-20 con lo que pidió Gastón después de leer la versión de
// la fase 10 (repo menu-digital, marketing/ventas/mensajes.md):
//   · se habla como se habla en Tucumán: "Hola, cómo están? Me llamo Gastón,
//     soy de acá de Tucumán". Nada de "No es un pedido, disculpá", que hace
//     que no lo lean, ni frases que suenan armadas;
//   · no se da por hecho que tenemos su carta: casi ningún local la publica
//     entera. Se manda la de muestra y se ofrece armar la suya con una foto.
//     Solo si Gastón ya se la armó (revision_url) el primer mensaje la muestra;
//   · tres mensajes en ocho días (el primero, el día 3 y el día 8) y se cierra.
//     fu3 queda para el que pidió que le escriban más adelante.
// Lo usa la pantalla del celular (/prospeccion/vivomenu) y el modal de siempre.
// ============================================================

import type { Prospecto, EscaneoVivo } from "./types";
import { diasDesde, prospectoVacio } from "./prospeccion";
import { conTexto, configVentas, editable, type MensajeEditable, type Variables } from "./config-mensajes";
import { COMUNES_EDITABLES, OPCIONES_COMUNES, mensajeComun, type OpcionRespuesta, type TextosSistema } from "./respuestas";

/** Un solo lugar para cambiar quién firma los mensajes. */
export const VIVOMENU_REMITENTE = "Gastón";
export const VIVOMENU_CIUDAD = "Tucumán";

/** El menú de muestra que se manda cuando todavía no se le armó el suyo. */
export const DEMO_VIVOMENU = "https://vivomenu.com.ar/m/burger-house-tuc";

export type PasoMensajeVivoMenu =
    | "primer_contacto"
    | "rama_empleado"
    | "rama_dueno"
    | "fu1"           // día 3
    | "fu2"           // día 8, el cierre
    | "fu3"           // el que dijo "después"
    | "interes_tibio"
    | "compromiso_visita"
    | "no_interesa";

export const PASO_VIVOMENU_LABELS: Record<PasoMensajeVivoMenu, string> = {
    primer_contacto: "Primer mensaje",
    rama_empleado: "Contestó un empleado",
    rama_dueno: "Contestó el dueño",
    fu1: "Día 3",
    fu2: "Día 8 (cierre)",
    fu3: "Recontacto (dijo «después»)",
    interes_tibio: "Pedirle la foto de la carta",
    compromiso_visita: "Proponer la visita",
    no_interesa: "No le interesa",
};

/** Pasos sin texto de una fuente escrita: avisar en la UI. Hoy, ninguno. */
export const PASOS_SIN_FUENTE_TEXTUAL: PasoMensajeVivoMenu[] = [];

/** §3.4 — clasifica un canal existente. */
export function tieneWhatsappBusiness(p: Prospecto): boolean {
    return p.es_whatsapp_business === true;
}

export type CanalVivo = "whatsapp" | "instagram";

/** Por dónde se le escribe: WhatsApp si hay un número, si no Instagram. */
export function canalVivo(p: Prospecto): CanalVivo {
    if (p.telefono_wa) return "whatsapp";
    return p.instagram_url ? "instagram" : "whatsapp";
}

/**
 * Si el local vende por PedidosYa. Sale de la ficha de Google ("Pedir en línea")
 * y lo deja escrito la importación del 2026-12-06 en las notas
 * ("Prioridad A · PedidosYa · …"). Decide cuál de los dos primeros mensajes va:
 * al que está en PedidosYa se le habla de la comisión; al que toma todo por
 * WhatsApp, del ida y vuelta.
 */
export function enPedidosYa(p: Prospecto): boolean {
    return /pedidos\s?ya/i.test(p.notas || "");
}

/** Lo que dijo el escaneo de Google, o null si todavía no se escaneó. */
export function vivoDe(p: Prospecto): EscaneoVivo | null {
    const e = p.escaneo as { vivo?: EscaneoVivo } | null;
    return e?.vivo ?? null;
}

/** Lo que dejó verificar-google.ts: el nivel de precio de Google (0 a 4) o null. */
function precioGoogle(p: Prospecto): number | null {
    const g = (p.escaneo as { google?: { precio?: number | null } } | null)?.google;
    return typeof g?.precio === "number" ? g.precio : null;
}

/** Lo que es de pedir y llevar: pizzería, lomitería, hamburguesería… */
const RUBRO_DELIVERY = /pizz|r[aá]pida|hamburgues|lomit|sandwich|s[aá]ngu|rotiser|empanad|sushi|poller|delivery|para llevar|comida para llevar|milanes/i;
/** Lo que es de sentarse: restaurante, bar, parrilla, cervecería, café. */
const RUBRO_SALON = /restaurante|restaurant|\bbar\b|parrilla|cervecer|caf[eé]|bistr|resto\b|asador|vinoteca/i;

/** Palabras que no distinguen a un local de otro, para encontrar sucursales. */
const GENERICAS = new Set([
    "la", "el", "los", "las", "de", "del", "y", "&", "pizzeria", "pizzería", "restaurante", "resto", "restó", "bar",
    "sandwicheria", "sandwichería", "lomiteria", "lomitería", "parrilla", "rotiseria", "rotisería", "cafe", "café",
    "hamburgueseria", "hamburguesería", "comidas", "comida", "rapida", "rápida", "casa", "sucursal", "suc",
    "pizza", "pizzas", "sushi", "burger", "burgers", "empanadas", "pastas", "fabrica", "fábrica", "fast", "food",
    "delivery", "house", "grill", "coffee", "beer", "drugstore", "kiosco", "the", "don", "doña", "mi", "tu", "su",
    "esquina", "lomitos", "sanguches", "sandwiches", "heladeria", "heladería", "panaderia", "panadería",
    "sangucheria", "sanguchería", "sabor", "sabores", "nuevo", "nueva", "abuela", "delicias", "empanada", "mila",
    "milas", "polleria", "pollería", "combos", "horno", "como", "santa", "open", "king", "lista", "puro",
    "barrio", "norte", "sur", "centro", "lomas", "mamá", "mama", "punto", "burguer", "burguers", "full", "casero",
]);

function claveNombre(negocio: string): string {
    const palabras = negocio
        .toLowerCase()
        .split(/[\s\-–—|·,.()]+/)
        .filter((w) => w.length > 1 && !GENERICAS.has(w));
    // La primera palabra que distingue al local: "Leno Perón", "Leno Plaza
    // Independencia" y "Leno Aconquija" son la misma cadena.
    return palabras[0] || "";
}

/**
 * Las cadenas: el mismo nombre en dos o más locales del listado ("La Pizzada
 * Centro", "La Pizzada Barrio Norte"). Devuelve los ids. Una cadena ya tiene
 * su sistema o una persona que decide desde otro lado: va al final.
 */
export function detectarCadenas(locales: Prospecto[]): Set<string> {
    const porClave = new Map<string, string[]>();
    for (const p of locales) {
        const k = claveNombre(p.negocio || "");
        if (k.length < 4) continue;
        porClave.set(k, [...(porClave.get(k) || []), p.id]);
    }
    const ids = new Set<string>();
    for (const lista of Array.from(porClave.values())) if (lista.length >= 2) lista.forEach((id: string) => ids.add(id));
    return ids;
}

/**
 * El orden de la cola (decisión de Gastón del 2026-12-07, después de que el
 * orden anterior le puso primero a Il Postino, La Pizzada y Mi Nueva Estancia):
 *   1. delivery y PedidosYa: el local chico que vive del pedido;
 *   2. los que además tienen salón;
 *   3. al final, las cadenas, los caros y los grandes de muchos años, que ya
 *      tienen su sistema o no lo necesitan. Miles de reseñas es la señal de
 *      "grande o de hace muchos años": no suma, resta.
 * No es un juicio sobre el local: es a quién conviene escribirle primero.
 */
export function prioridadVivo(p: Prospecto, cadenas?: Set<string>): number {
    const v = vivoDe(p);
    const rubro = `${p.rubro || ""} ${v?.categoria || ""}`;
    let puntos = 0;

    if (enPedidosYa(p)) puntos += 40;
    if (v?.delivery) puntos += 25;
    if (v?.para_llevar) puntos += 10;
    if (RUBRO_DELIVERY.test(rubro)) puntos += 15;

    if (v?.salon) puntos -= 10;
    if (v && !v.delivery && !v.para_llevar && v.salon) puntos -= 40;
    if (RUBRO_SALON.test(rubro) && !RUBRO_DELIVERY.test(rubro)) puntos -= 15;

    const r = p.reviews_count ?? 0;
    puntos += r > 4000 ? -90 : r > 2000 ? -60 : r > 1000 ? -30 : r > 400 ? 5 : r >= 30 ? 15 : 0;

    const precio = precioGoogle(p);
    if (precio !== null && precio >= 3) puntos -= 40;
    if (precio === 1) puntos += 5;

    if (cadenas?.has(p.id)) puntos -= 100;

    const notas = p.notas || "";
    if (/tel celular(?!\?)/i.test(notas)) puntos += 10;
    else if (/tel fijo/i.test(notas)) puntos -= 30;
    if (/prioridad a\b/i.test(notas)) puntos += 5;
    return puntos;
}

/**
 * Genera el texto del paso pedido, listo para pegar en WhatsApp o Instagram.
 * Se habla en plural ("les escribo") porque el número de un local lo lee
 * cualquiera; cuando contesta alguien, se pasa al vos.
 */
// El canal ya no cambia el texto (desde el 2026-12-06 es el mismo por WhatsApp e Instagram); queda en la firma para no tocar a quien lo llama.
export function generarMensajeVivoMenu(paso: PasoMensajeVivoMenu, p: Prospecto, _canal: CanalVivo = canalVivo(p)): string {
    return conTexto(claveVivo(paso, p), variablesVivo(p), () => mensajeBaseVivo(paso, p));
}

function variablesVivo(p: Prospecto): Variables {
    const { texto1, texto2 } = proximosDiasEnvio();
    return {
        negocio: p.negocio,
        nombre: (p.contacto_nombre || "").trim().split(/\s+/)[0],
        demo: p.revision_url.trim() || DEMO_VIVOMENU,
        precio: configVentas().precios.vivomenu,
        dia1: texto1,
        dia2: texto2,
    };
}

/** El primer mensaje y el día 3 cambian según el local: cada versión se edita aparte. */
function claveVivo(paso: PasoMensajeVivoMenu, p: Prospecto): string {
    const suCarta = !!p.revision_url.trim();
    if (paso === "primer_contacto") return `vivomenu.primer_contacto.${suCarta ? "carta" : enPedidosYa(p) ? "pedidosya" : "whatsapp"}`;
    if (paso === "fu1") return `vivomenu.fu1.${suCarta ? "carta" : "muestra"}`;
    return `vivomenu.${paso}`;
}

function mensajeBaseVivo(paso: PasoMensajeVivoMenu, p: Prospecto): string {
    const suCarta = p.revision_url.trim();
    const link = suCarta || DEMO_VIVOMENU;

    // Reescritos el 2026-12-06 con los borradores de Gastón. Dos aperturas según
    // el local: el que está en PedidosYa (la comisión) y el que toma todo por
    // WhatsApp (el ida y vuelta). Nunca "armo cartas online" ni "todo automático":
    // el cliente igual toca "enviar" en su WhatsApp, y si el dueño lo prueba y ve
    // que no es automático, desconfía de lo demás.
    if (paso === "primer_contacto") {
        const saludo = `Hola! Cómo están? Me llamo ${VIVOMENU_REMITENTE}, soy de acá de ${VIVOMENU_CIUDAD}.`;
        if (suCarta) {
            return [
                saludo,
                "",
                `Les armé su menú online para que los clientes les pidan desde ahí y el pedido les llegue al WhatsApp ya armado, con la dirección y el total. Mírenlo como si fueran un cliente: ${link}`,
                "",
                "Si les sirve, se los dejo andando gratis.",
            ].join("\n");
        }
        if (enPedidosYa(p)) {
            return [
                `${saludo} Vi que están en PedidosYa y quería preguntarles, ¿cuánto les queda de cada pedido después de la comisión?`,
                "",
                `Estoy armando menús online para negocios de acá, para que el cliente que ya los conoce les pida directo por WhatsApp, con el pedido ya armado y sin la comisión de PedidosYa. Les muestro cómo queda: ${link}`,
                "",
                "Si me pasan una foto de su menú, les armo uno de ustedes gratis así ven cómo se vería y cómo funciona.",
            ].join("\n");
        }
        return [
            `${saludo} Estoy armando menús online para negocios de acá, donde el cliente elige lo que quiere y a ustedes les llega el pedido armado al WhatsApp, con la dirección y el total, sin tanto ida y vuelta. Les muestro cómo queda: ${link}`,
            "",
            "Si me pasan una foto de su menú, les armo uno de ustedes gratis así ven cómo se vería y cómo funciona.",
        ].join("\n");
    }

    // Cuando contesta alguien se usa su nombre, si Gastón lo cargó.
    const nombre = (p.contacto_nombre || "").trim().split(/\s+/)[0];
    const conNombre = nombre ? `, ${nombre}` : "";

    if (paso === "rama_empleado") {
        return `Gracias${conNombre}! Si le podés pasar el mensaje al dueño, te agradezco. A vos también te sirve: los pedidos llegan armados y no hay que preguntar todo de a uno.`;
    }

    if (paso === "rama_dueno") {
        return `Buenísimo${conNombre}! Te hago una pregunta: los pedidos te entran más por WhatsApp o por PedidosYa?`;
    }

    if (paso === "fu1") {
        return suCarta
            ? `Hola de nuevo! No sé si pudieron ver el menú que les armé: ${link}. Si algún precio está viejo me dicen y lo cambio.`
            : "Hola de nuevo! No sé si pudieron ver el link que les mandé. Si me pasan una foto de su menú les armo el de ustedes y se los mando para que lo vean, sin compromiso.";
    }

    if (paso === "fu2") {
        return "Última vez que les escribo por esto, no quiero molestar. Si algún día quieren probarlo, me escriben y se los armo. Éxitos!";
    }

    if (paso === "fu3") {
        return "Hola, cómo andan? Les escribo como habíamos quedado, por lo del link para los pedidos. ¿Les armo la carta esta semana?";
    }

    if (paso === "interes_tibio") {
        return `Dale${conNombre}! Pasame una foto del menú, con los precios, y te lo armo. En un rato te mando el link para que lo veas.`;
    }

    if (paso === "no_interesa") {
        return `Dale${conNombre}, gracias igual por responder. Éxitos con el local!`;
    }

    // compromiso_visita
    const { texto1, texto2 } = proximosDiasEnvio();
    return `Si te parece, paso por el local y te lo dejo andando. La instalación es gratis y lo probás 15 días con tus pedidos. Si no te sirve, lo sacamos. ¿Te queda bien el ${texto1} a las 16, o el ${texto2}?`;
}

/** Los próximos martes y jueves desde hoy, en formato "martes 12" (§4 — el mapa completo). */
export function proximosDiasEnvio(hoy: Date = new Date()): { texto1: string; texto2: string; fecha1: Date; fecha2: Date } {
    const formateador = new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric" });
    const buscar = (diaSemana: number) => {
        const d = new Date(hoy);
        const delta = (diaSemana - d.getDay() + 7) % 7 || 7; // siempre el próximo, no hoy
        d.setDate(d.getDate() + delta);
        return d;
    };
    // En orden cronológico, no siempre martes primero. Un miércoles, "el próximo
    // martes" cae recién a los seis días y el jueves a los dos, y el mensaje
    // terminaba ofreciendo "te va martes 8, o jueves 3?" — al revés, y se lee
    // como que uno no miró el calendario antes de escribir.
    const [primero, segundo] = [buscar(2), buscar(4)].sort((a, b) => a.getTime() - b.getTime());
    return {
        texto1: formateador.format(primero),
        texto2: formateador.format(segundo),
        fecha1: primero,
        fecha2: segundo,
    };
}

// ─────────────────────────────────────────────────────────────
// §7 — Rampa de volumen (calentar el número, evitar el bloqueo de WhatsApp)
// ─────────────────────────────────────────────────────────────

interface TierRampa { semana: number; porDia: number; porSemana: number; esTecho: boolean }

const RAMPA: { porDia: number; porSemana: number }[] = [
    { porDia: 5, porSemana: 10 },   // semana 1
    { porDia: 8, porSemana: 16 },   // semana 2
    { porDia: 10, porSemana: 20 },  // semana 3
];
const TECHO = { porDia: 12, porSemana: 24 }; // semana 4 en adelante

/**
 * §7.2 — el volumen no arranca en el techo: calienta el número y da margen
 * para corregir el mensaje. Se calcula desde el primer envío real registrado
 * con sistema="vivomenu"; si todavía no mandaste nada, arranca en semana 1.
 */
export function calcularRampaVivoMenu(prospectosVivoMenu: Prospecto[], hoy: Date = new Date()): TierRampa {
    const fechas = prospectosVivoMenu
        .map((p) => p.fecha_envio)
        .filter((f): f is string => !!f)
        .sort();

    if (fechas.length === 0) return { semana: 1, ...RAMPA[0], esTecho: false };

    const dias = diasDesde(fechas[0], hoy);
    const semanaIdx = Math.max(0, Math.floor(dias / 7));
    const tier = RAMPA[semanaIdx];
    if (tier) return { semana: semanaIdx + 1, ...tier, esTecho: false };
    return { semana: semanaIdx + 1, ...TECHO, esTecho: true };
}

/** §7.1 — "el sábado es el peor día... no se manda, se prepara." Aviso, no bloqueo. */
export function avisoDiaVivoMenu(hoy: Date = new Date()): string | null {
    const dia = hoy.getDay(); // 0 domingo … 6 sábado
    if (dia === 6) {
        return "Hoy es sábado: el sistema VivoMenu no manda primeros contactos este día — es el peor momento para un local gastronómico. Aprovechá para investigar y dejar preparados los mensajes del martes.";
    }
    if (dia === 0) {
        return "Domingo: tampoco es día de envío. Responder conversaciones abiertas está bien; iniciar en frío, no.";
    }
    return null;
}

// ─── Cuando contestan (respuestas.ts) ────────────────────────

export const OPCIONES_VIVOMENU: OpcionRespuesta[] = [
    { id: "dueno", label: "Contestó el dueño", dias: 2 },
    { id: "interesa", label: "Le interesa: pedirle la foto de la carta", dias: 2 },
    { id: "precio", label: "Preguntó el precio: precio y demo", dias: 2 },
    { id: "recepcion", label: "Contestó un empleado", dias: 3 },
    { id: "visita", label: "Proponer la visita", dias: 2 },
    ...OPCIONES_COMUNES,
];

/** El ejemplo que se manda: su carta si ya está armada, si no la de muestra. */
export const textosVivoMenu = (p: Prospecto): TextosSistema => ({
    sistema: "vivomenu",
    que: "el menú online",
    demo: p.revision_url.trim() || DEMO_VIVOMENU,
    oferta: "Si me pasás una foto del menú te armo el tuyo gratis, así lo ves funcionando antes de decidir.",
    fuInteresa: "Me falta la foto del menú con los precios para armarte el tuyo. Si ya lo tenés en Instagram, decime y lo saco de ahí.",
});

const PASO_DE_OPCION: Partial<Record<OpcionRespuesta["id"], PasoMensajeVivoMenu>> = {
    dueno: "rama_dueno", interesa: "interes_tibio", recepcion: "rama_empleado", visita: "compromiso_visita", no_interesa: "no_interesa",
};

function mensajePrecioVivo(p: Prospecto): string {
    return `La instalación es gratis y lo probás 15 días con tus pedidos. Si te sirve, después son ${configVentas().precios.vivomenu || "[precio]"}. No hay comisión por pedido.

Mirá cómo queda, armá un pedido como si fueras un cliente: ${textosVivoMenu(p).demo}`;
}

export function responderVivoMenu(id: OpcionRespuesta["id"], p: Prospecto, fecha?: string): string {
    if (id === "precio") return conTexto("vivomenu.precio", variablesVivo(p), () => mensajePrecioVivo(p));
    const paso = PASO_DE_OPCION[id];
    return paso ? generarMensajeVivoMenu(paso, p) : mensajeComun(id, p, textosVivoMenu(p), fecha);
}

/** Todos los mensajes, para editarlos en Configuración. */
export function editablesVivo(): MensajeEditable[] {
    const p = { ...prospectoVacio("vivomenu"), negocio: "Pizzería Don Luis", contacto_nombre: "Martín" } as Prospecto;
    const uno = (paso: PasoMensajeVivoMenu, label = PASO_VIVOMENU_LABELS[paso], extra: Partial<Prospecto> = {}) => {
        const x = { ...p, ...extra };
        return editable(claveVivo(paso, x), label, mensajeBaseVivo(paso, x), variablesVivo(x));
    };
    const conCarta = { revision_url: "https://vivomenu.com.ar/m/don-luis" };
    return [
        uno("primer_contacto", "Primer mensaje: está en PedidosYa", { notas: "PedidosYa" }),
        uno("primer_contacto", "Primer mensaje: toma pedidos por WhatsApp"),
        uno("primer_contacto", "Primer mensaje: ya le armaste la carta", conCarta),
        uno("fu1", "Día 3: con el menú de muestra"),
        uno("fu1", "Día 3: con su carta armada", conCarta),
        uno("fu2"), uno("rama_dueno"), uno("interes_tibio"),
        editable("vivomenu.precio", "Preguntó el precio", mensajePrecioVivo(p), variablesVivo(p)),
        uno("rama_empleado"), uno("compromiso_visita"), uno("no_interesa"),
        ...COMUNES_EDITABLES(p, textosVivoMenu(p)),
    ];
}
