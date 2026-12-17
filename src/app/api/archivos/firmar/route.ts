import { NextResponse } from "next/server";
import { firmarSubida } from "@/lib/archivos-servidor";

export async function POST(req: Request) {
    try {
        const { carpeta, nombre, prefijo } = await req.json();
        return NextResponse.json(await firmarSubida(String(carpeta), String(nombre), String(prefijo || "")));
    } catch (e) {
        console.error("No se pudo firmar la subida:", e);
        return NextResponse.json({ error: (e as { message?: string })?.message || "No se pudo preparar la subida" }, { status: 400 });
    }
}
