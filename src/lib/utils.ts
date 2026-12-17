import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

/** Los registros viejos están en dólares: por eso USD es lo que se asume sin moneda. */
export function formatCurrency(amount: number, moneda: "USD" | "ARS" = "USD"): string {
    return new Intl.NumberFormat("es-AR", {
        style: "currency",
        currency: moneda,
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(amount);
}

/**
 * "2026-12-01" como fecha local. new Date("2026-12-01") es medianoche UTC, que
 * en Argentina todavía es 30 de noviembre: los cobros del día 1 caían en el mes
 * anterior y todas las fechas se mostraban un día antes.
 */
export function aFecha(date: string | Date): Date {
    return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`) : new Date(date);
}

export function slugify(text: string): string {
    return text
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)+/g, "");
}

export function getInitials(name: string): string {
    return name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);
}

/**
 * La fecha de hoy como YYYY-MM-DD, en la zona horaria de quien usa la app.
 *
 * `en-CA` porque su formato de fecha corto ya es YYYY-MM-DD, que es lo que
 * espera Postgres y lo que compara el resto del código. Con toISOString() la
 * fecha se corre un día para atrás en Argentina después de las 21hs.
 */
export function hoyISO(): string {
    // El servidor está en UTC: a las 21 h de acá para él ya es mañana.
    return new Date().toLocaleDateString("en-CA", typeof window === "undefined" ? { timeZone: "America/Argentina/Buenos_Aires" } : undefined);
}

export function formatDate(date: string | Date): string {
    return new Intl.DateTimeFormat("es-AR", {
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(aFecha(date));
}

/**
 * Descarga texto como archivo. Usa Blob y no `data:` URI: los data URI se
 * rompen con contenidos largos y con caracteres como `#`.
 */
export function descargarTexto(nombreArchivo: string, contenido: string, mime = "text/markdown;charset=utf-8") {
    const blob = new Blob([contenido], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombreArchivo;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Se libera en el próximo tick: Safari necesita que la URL siga viva al hacer click.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Descarga varios documentos como un .md único, con separadores por título. */
export function descargarMarkdownCombinado(
    nombreArchivo: string,
    docs: { titulo: string; contenido: string }[]
) {
    const cuerpo = docs
        .map((d) => `# ${d.titulo}\n\n${d.contenido}`)
        .join("\n\n---\n\n");
    descargarTexto(nombreArchivo, cuerpo);
}

/** Días de calendario de hoy a esa fecha: 0 es hoy, negativo es vencido. */
export function daysFromNow(date: string | Date): number {
    const hoy = aFecha(hoyISO());
    const target = aFecha(date);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - hoy.getTime()) / 86_400_000);
}
