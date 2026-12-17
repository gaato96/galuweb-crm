import { supabase } from "./supabase";

// Las subidas van directo del navegador a Supabase (Vercel corta los pedidos de
// más de 4,5 MB), pero con un permiso de un solo uso que firma el servidor.

export const BUCKET = "galu-assets";
const CARPETAS = /^(cotizaciones|contratos|logos|proyectos\/[0-9a-f-]{36})$/i;

export async function firmarSubida(carpeta: string, nombre: string, prefijo = "") {
    if (!CARPETAS.test(carpeta)) throw new Error("Carpeta no permitida");
    const ext = (String(nombre).split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
    const ruta = `${carpeta}/${prefijo.replace(/[^a-z_]/gi, "")}${crypto.randomUUID()}.${ext}`;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(ruta);
    if (error) throw error;
    return { ruta, token: data.token, url: supabase.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl };
}
