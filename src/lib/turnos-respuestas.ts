// ============================================================
// Sarvo — qué se le responde al que contestó
//
// Aparte de turnos.ts porque prospeccion.ts importa turnos.ts y respuestas.ts
// importa prospeccion.ts: adentro de turnos.ts se armaba un ciclo.
// ============================================================

import type { Prospecto } from "./types";
import {
    PASO_TURNOS_LABELS, canalTurnos, claveTurnos, generarMensajeTurnos, linkDemo, mensajeBaseTurnos, nombreCorto, variablesTurnos, type PasoTurnos,
} from "./turnos";
import { prospectoVacio } from "./prospeccion";
import { ESCANEO_SARVO_VACIO, ESCANEO_VACIO, type EscaneoSarvo } from "./types";
import { conTexto, editable, type MensajeEditable } from "./config-mensajes";
import { COMUNES_EDITABLES, OPCIONES_COMUNES, mensajeComun, type OpcionRespuesta, type TextosSistema } from "./respuestas";

export const OPCIONES_TURNOS: OpcionRespuesta[] = [
    { id: "interesa", label: "Le interesa: mandarle el link", dias: 2 },
    { id: "precio", label: "Preguntó el precio: precio y demo", dias: 2 },
    { id: "llamada", label: "Ya la probó: los 15 minutos", dias: 2 },
    { id: "recepcion", label: "Contestó la recepción", dias: 3 },
    ...OPCIONES_COMUNES,
    { id: "referido", label: "Pedirle dos colegas", dias: 5 },
];

export const textosTurnos = (p: Prospecto): TextosSistema => ({
    sistema: "turnos",
    que: "la página de turnos",
    demo: linkDemo(p),
    oferta: "El primer mes es gratis y la cargo yo, así que para probarla no tenés que hacer nada.",
    fuInteresa: "Pudiste probar la página de turnos? Si te gustó, la dejo andando con tus servicios y tus horarios esta semana. La cargo yo.",
});

const PASO_DE_OPCION: Partial<Record<OpcionRespuesta["id"], PasoTurnos>> = {
    interesa: "link", precio: "precio", llamada: "llamada", referido: "referido", no_interesa: "no_interesa",
};

function mensajeRecepcion(p: Prospecto): string {
    const demo = linkDemo(p);
    return `Gracias! ¿Me pasás el contacto de quien maneja ${nombreCorto(p.negocio)}, así le muestro cómo funciona? Si preferís, reenviale este mensaje y que me escriba cuando pueda.${demo ? `\n\nAcá hay una página de turnos de ejemplo: ${demo}` : ""}`;
}

export function responderTurnos(id: OpcionRespuesta["id"], p: Prospecto, fecha?: string): string {
    if (id === "recepcion") return conTexto("turnos.recepcion", variablesTurnos(p), () => mensajeRecepcion(p));
    const paso = PASO_DE_OPCION[id];
    return paso ? generarMensajeTurnos(paso, p, canalTurnos(p)) : mensajeComun(id, p, textosTurnos(p), fecha);
}

/** Todos los mensajes, para editarlos en Configuración. */
export function editablesTurnos(): MensajeEditable[] {
    const con = (sarvo: Partial<EscaneoSarvo>, extra: Partial<Prospecto> = {}): Prospecto => ({
        ...(prospectoVacio("odontologia") as Prospecto),
        negocio: "Consultorio Moreyra",
        contacto_nombre: "Julieta",
        ciudad: "San Miguel de Tucumán",
        rubro: "Nutricionista",
        escaneo: { ...ESCANEO_VACIO, sarvo: { ...ESCANEO_SARVO_VACIO, rubro: "nutricion", ...sarvo } },
        ...extra,
    });
    const uno = (paso: PasoTurnos, p: Prospecto, label = PASO_TURNOS_LABELS[paso]) =>
        editable(claveTurnos(paso, p), label, mensajeBaseTurnos(paso, p), variablesTurnos(p));
    const solo = con({ segmento: "solo" });
    const centro = con({ segmento: "centro" });
    const pagina = { revision_url: "https://sarvo-app.vercel.app/consultorio-moreyra" };
    const soloConPagina = con({ segmento: "solo" }, pagina);
    return [
        uno("m1", solo, "Primer mensaje: al profesional"),
        uno("m1", soloConPagina, "Primer mensaje: al profesional, con su página armada"),
        uno("m1", centro, "Primer mensaje: al dueño de un centro"),
        uno("m1", con({ segmento: "centro" }, pagina), "Primer mensaje: al dueño de un centro, con su página armada"),
        uno("m1_recepcion", centro, "Primer mensaje: a la recepcionista"),
        uno("fu1", solo),
        uno("fu2", solo),
        uno("fu2", soloConPagina, "Día 8: con su página armada"),
        uno("link", solo), uno("llamada", solo), uno("precio", solo),
        editable("turnos.recepcion", "Contestó la recepción", mensajeRecepcion(solo), variablesTurnos(solo)),
        uno("no_interesa", solo), uno("referido", solo),
        ...COMUNES_EDITABLES(solo, textosTurnos(solo)),
    ];
}
