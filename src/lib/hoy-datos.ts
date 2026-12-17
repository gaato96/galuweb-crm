import {
    abonosStore, archivosProyectoStore, clientesStore, cotizacionesStore, finanzasStore, infraestructuraStore, prospectosStore,
    proyectosStore, tareasStore, ticketsStore,
} from "./store";
import type { DatosHoy } from "./hoy";

/**
 * Lee todo lo que necesita "Hoy". Si una parte falla, el resto se muestra igual
 * y se informa cuál falló: un error no puede parecer "no hay nada que hacer".
 */
export async function leerHoy(): Promise<{ datos: DatosHoy; fallaron: string[] }> {
    const fallaron: string[] = [];
    const leer = async <T>(nombre: string, f: () => Promise<T[]>): Promise<T[]> => {
        try {
            return await f();
        } catch (e) {
            console.error(`Hoy: no se pudo leer ${nombre}`, e);
            fallaron.push(nombre);
            return [];
        }
    };
    const [prospectos, finanzas, abonos, proyectos, tareas, cotizaciones, infraestructura, tickets, archivos, clientes] = await Promise.all([
        leer("prospectos", prospectosStore.getTrabajados),
        leer("finanzas", finanzasStore.getAll),
        leer("abonos", abonosStore.getAll),
        leer("proyectos", proyectosStore.getAll),
        leer("tareas", tareasStore.getAll),
        leer("cotizaciones", cotizacionesStore.getAll),
        leer("infraestructura", infraestructuraStore.getAll),
        leer("tickets", ticketsStore.getAll),
        leer("archivos", () => archivosProyectoStore.getRecientesDeClientes(7)),
        leer("clientes", clientesStore.getAll),
    ]);
    return { datos: { prospectos, finanzas, abonos, proyectos, tareas, cotizaciones, infraestructura, tickets, archivos, clientes }, fallaron };
}
