// ============================================================
// Precios y mensajes que se editan desde Configuración
// ============================================================
// Sin red y sin importar nada: lo usan los módulos de mensajes de los tres
// sistemas. La pantalla que los va a mostrar carga la configuración una vez y
// llama a aplicarConfigVentas(); desde ahí cada generador usa el texto editado
// si existe, o el que trae el código.

export type SistemaConfig = "alojamientos" | "vivomenu" | "turnos";

export interface ConfigVentas {
    precios: Record<SistemaConfig, string>;
    /** clave ("alojamientos.precio") → texto con {nombre}, {demo}, {precio}… */
    textos: Record<string, string>;
    /** El link para dejar una reseña en Google, para la posventa. */
    link_resena: string;
}

export const CONFIG_VACIA: ConfigVentas = { precios: { alojamientos: "", vivomenu: "", turnos: "" }, textos: {}, link_resena: "" };

let actual: ConfigVentas = CONFIG_VACIA;

export const configVentas = () => actual;

export function normalizarConfig(c: Partial<ConfigVentas> | null | undefined): ConfigVentas {
    return { precios: { ...CONFIG_VACIA.precios, ...(c?.precios || {}) }, textos: { ...(c?.textos || {}) }, link_resena: c?.link_resena || "" };
}

export function aplicarConfigVentas(c: Partial<ConfigVentas> | null | undefined): ConfigVentas {
    actual = normalizarConfig(c);
    return actual;
}

export type Variables = Record<string, string>;

/** Llena las {variables}. La que no tiene dato se va sin dejar ", !" ni un link vacío. */
export function rellenar(texto: string, vars: Variables): string {
    let t = texto;
    for (const [k, v] of Object.entries(vars)) {
        const marca = `{${k}}`;
        if (v) t = t.split(marca).join(v);
        else if (k === "nombre") t = t.replace(/,?[ ]?\{nombre\}/g, "");
        else t = t.split("\n").filter((l) => !l.includes(marca)).join("\n");
    }
    return t.replace(/\n{3,}/g, "\n\n").trim();
}

export function conTexto(clave: string, vars: Variables, porDefecto: () => string): string {
    const editado = actual.textos[clave]?.trim();
    return editado ? rellenar(editado, vars) : porDefecto();
}

/** Al revés: del mensaje de ejemplo a la plantilla, para mostrarla en el editor. */
export function aPlantilla(texto: string, vars: Variables): string {
    return Object.entries(vars)
        .filter(([, v]) => v.length >= 3)
        .sort((a, b) => b[1].length - a[1].length)
        .reduce((t, [k, v]) => t.split(v).join(`{${k}}`), texto);
}

export interface MensajeEditable {
    clave: string;
    label: string;
    /** El texto que trae el código, ya con las {variables} puestas. */
    base: string;
    variables: string[];
}

export function editable(clave: string, label: string, texto: string, vars: Variables): MensajeEditable {
    const base = aPlantilla(texto, vars).replace("[precio]", "{precio}");
    return { clave, label, base, variables: Object.keys(vars).filter((k) => vars[k] || k === "precio") };
}
