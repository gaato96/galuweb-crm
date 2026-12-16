// ============================================================
// Sarvo — qué se le responde al que contestó
//
// Aparte de turnos.ts porque prospeccion.ts importa turnos.ts y respuestas.ts
// importa prospeccion.ts: adentro de turnos.ts se armaba un ciclo.
// ============================================================

import type { Prospecto } from "./types";
import { PRECIO_NIVEL_1, canalTurnos, generarMensajeTurnos, linkDemo, nombreCorto, type PasoTurnos } from "./turnos";
import { OPCIONES_COMUNES, mensajeComun, type OpcionRespuesta, type TextosSistema } from "./respuestas";

export const OPCIONES_TURNOS: OpcionRespuesta[] = [
    { id: "interesa", label: "Le interesa: mandarle el link", dias: 2 },
    { id: "precio", label: "Preguntó el precio: precio y demo", dias: 2 },
    { id: "llamada", label: "Ya la probó: los 15 minutos", dias: 2 },
    { id: "recepcion", label: "Contestó la recepción", dias: 3 },
    ...OPCIONES_COMUNES,
    { id: "referido", label: "Pedirle dos colegas", dias: 5 },
];

export const textosTurnos = (p: Prospecto): TextosSistema => ({
    que: "la página de turnos",
    demo: linkDemo(p),
    oferta: "El primer mes es gratis y la cargo yo, así que para probarla no tenés que hacer nada.",
    fuInteresa: "Pudiste probar la página de turnos? Si te gustó, la dejo andando con tus servicios y tus horarios esta semana. La cargo yo.",
});

const PASO_DE_OPCION: Partial<Record<OpcionRespuesta["id"], PasoTurnos>> = {
    interesa: "link", precio: "precio", llamada: "llamada", referido: "referido", no_interesa: "no_interesa",
};

/** `precio` es lo que Gastón cargó en la pantalla, tal cual: "$15.000 por mes". */
export function responderTurnos(id: OpcionRespuesta["id"], p: Prospecto, fecha?: string, precio?: string): string {
    const t = textosTurnos(p);
    if (id === "recepcion") {
        return `Gracias! ¿Me pasás el contacto de quien maneja ${nombreCorto(p.negocio)}, así le muestro cómo funciona? Si preferís, reenviale este mensaje y que me escriba cuando pueda.${t.demo ? `\n\nAcá hay una página de turnos de ejemplo: ${t.demo}` : ""}`;
    }
    const paso = PASO_DE_OPCION[id];
    return paso ? generarMensajeTurnos(paso, p, canalTurnos(p), precio || PRECIO_NIVEL_1) : mensajeComun(id, p, t, fecha);
}
