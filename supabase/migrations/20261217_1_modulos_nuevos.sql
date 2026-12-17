-- ============================================================
-- Paso 1 de 2 — Tablas y columnas de los módulos nuevos (2026-12-17)
-- ============================================================
-- Abonos, posventa, cotización por link, precios y mensajes editables, moneda
-- en Finanzas. No borra ni cambia nada de lo que ya está. Se puede correr más
-- de una vez. Pegar entero en Supabase → SQL Editor → Run.
-- ============================================================

-- Precios, mensajes y ajustes que se cambian desde Configuración.
CREATE TABLE IF NOT EXISTS configuracion (
  clave TEXT PRIMARY KEY,
  valor JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Quién paga todos los meses (mantenimiento, VivoMenu, Sarvo, hosting).
CREATE TABLE IF NOT EXISTS abonos (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cliente_id UUID REFERENCES clientes(id) ON DELETE SET NULL,
  nombre TEXT NOT NULL,
  tel TEXT NOT NULL DEFAULT '',
  servicio TEXT NOT NULL DEFAULT 'mantenimiento',   -- mantenimiento | vivomenu | sarvo | hosting | otro
  monto NUMERIC(12,2) NOT NULL DEFAULT 0,
  moneda TEXT NOT NULL DEFAULT 'ARS',
  frecuencia TEXT NOT NULL DEFAULT 'mensual',       -- mensual | anual
  proximo_cobro DATE NOT NULL DEFAULT CURRENT_DATE,
  dia_cobro INTEGER,                                -- para que el 31 vuelva a ser 31 después de febrero
  estado TEXT NOT NULL DEFAULT 'activo',            -- activo | pausado | cancelado
  notas TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_abonos_proximo ON abonos (estado, proximo_cobro);

-- Lo que ya había está en dólares; lo nuevo elige la moneda.
ALTER TABLE finanzas
  ADD COLUMN IF NOT EXISTS moneda TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS abono_id UUID REFERENCES abonos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recurrente_hasta DATE;

-- Un mismo cobro de abono no se puede registrar dos veces.
CREATE UNIQUE INDEX IF NOT EXISTS idx_finanzas_abono_fecha ON finanzas (abono_id, fecha_cobro) WHERE abono_id IS NOT NULL;

ALTER TABLE proyectos
  ADD COLUMN IF NOT EXISTS moneda TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS fecha_cierre DATE,
  ADD COLUMN IF NOT EXISTS posventa JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE cotizaciones
  ADD COLUMN IF NOT EXISTS moneda TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS token_publico TEXT,
  ADD COLUMN IF NOT EXISTS vista_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS vistas INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS aceptada_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS aceptada_por TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS respuesta_cliente TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_cotizaciones_token ON cotizaciones (token_publico) WHERE token_publico IS NOT NULL;

-- El historial del Scraper: la tabla figuraba en schema.sql pero nunca se creó,
-- así que las búsquedas quedaban guardadas solo en el navegador.
CREATE TABLE IF NOT EXISTS scraper_busquedas (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rubro TEXT NOT NULL DEFAULT '',
  lugar TEXT NOT NULL DEFAULT '',
  titulo_personalizado TEXT,
  total_resultados INTEGER NOT NULL DEFAULT 0,
  sin_web_count INTEGER NOT NULL DEFAULT 0,
  con_whatsapp_count INTEGER NOT NULL DEFAULT 0,
  prospectos JSONB NOT NULL DEFAULT '[]'::jsonb
);

-- Copias de seguridad semanales: bucket privado, solo lo lee el servidor.
INSERT INTO storage.buckets (id, name, public) VALUES ('copias', 'copias', false) ON CONFLICT (id) DO NOTHING;

-- Las tablas nuevas nacen abiertas igual que las demás; el paso 2 cierra todas juntas.
ALTER TABLE configuracion DISABLE ROW LEVEL SECURITY;
ALTER TABLE abonos DISABLE ROW LEVEL SECURITY;
ALTER TABLE scraper_busquedas DISABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON configuracion, abonos, scraper_busquedas TO anon, service_role;

NOTIFY pgrst, 'reload schema';
