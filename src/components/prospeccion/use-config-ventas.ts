"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { configuracionStore, mensajeError } from "@/lib/store";
import { aplicarConfigVentas, configVentas, normalizarConfig, type ConfigVentas, type SistemaConfig } from "@/lib/config-mensajes";

/**
 * Los precios y mensajes editados en Configuración. Al cargarlos se vuelven a
 * dibujar los mensajes de la pantalla. Si la base no responde, quedan los del código.
 */
export function useConfigVentas() {
    const [config, setConfig] = useState<ConfigVentas>(configVentas);
    const [listo, setListo] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const aplicar = (c: ConfigVentas | null) => {
            const cfg = normalizarConfig(c);
            // Los precios cargados en este celular antes de que existiera Configuración.
            for (const s of ["vivomenu", "turnos"] as SistemaConfig[]) {
                try { cfg.precios[s] ||= localStorage.getItem(`${s}.precio`) || ""; } catch { /* sin storage */ }
            }
            setConfig(aplicarConfigVentas(cfg));
        };
        configuracionStore
            .get<ConfigVentas>("ventas")
            .then(aplicar)
            .catch((e) => {
                aplicar(null);
                setError(mensajeError(e));
            })
            .finally(() => setListo(true));
    }, []);

    const guardar = useCallback(async (cambio: Partial<ConfigVentas>): Promise<boolean> => {
        const nueva = normalizarConfig({ ...configVentas(), ...cambio });
        setConfig(aplicarConfigVentas(nueva));
        try {
            await configuracionStore.set("ventas", nueva);
            return true;
        } catch (e) {
            toast.error(`No se guardó en la base, vale solo hasta recargar: ${mensajeError(e)}`);
            return false;
        }
    }, []);

    const guardarPrecio = useCallback(
        (s: SistemaConfig, precio: string) => guardar({ precios: { ...configVentas().precios, [s]: precio } }),
        [guardar]
    );

    return { config, listo, error, guardar, guardarPrecio };
}
