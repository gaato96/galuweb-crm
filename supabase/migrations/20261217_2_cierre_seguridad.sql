-- ============================================================
-- Paso 2 de 2 — Cerrar la base a la clave pública (2026-12-17)
-- ============================================================
-- 🛑 ANTES: en el CRM, Configuración → "Estado" tiene que decir que la clave
-- secreta está cargada. Si no está, al correr esto el CRM deja de ver los datos
-- (no se borra nada: se arregla cargando la clave, o con el bloque del final).
--
-- Reemplaza a 20260806_seguridad_rls.sql, que esperaba la migración al servidor.
-- ============================================================

DO $$
DECLARE t TEXT;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Las tablas que se creen de acá en más también nacen cerradas.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;

-- Archivos: los links siguen abriendo, pero ya nadie puede listar, subir ni borrar
-- sin pasar por el CRM.
DROP POLICY IF EXISTS "galu_assets_lectura_publica" ON storage.objects;
DROP POLICY IF EXISTS "galu_assets_subida" ON storage.objects;
DROP POLICY IF EXISTS "galu_assets_actualizacion" ON storage.objects;
DROP POLICY IF EXISTS "galu_assets_borrado" ON storage.objects;

NOTIFY pgrst, 'reload schema';

-- Verificación: todas tienen que decir rowsecurity = true.
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY 1;

-- ── Volver atrás, solo si algo falla ─────────────────────────
-- DO $$
-- DECLARE t TEXT;
-- BEGIN
--   FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
--     EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', t);
--     EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon', t);
--   END LOOP;
-- END $$;
