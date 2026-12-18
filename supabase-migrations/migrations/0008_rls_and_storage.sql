-- ============================================================================
-- 0008_rls_and_storage.sql
-- Políticas RLS estrictas (solo coordinador autenticado en Dashboard;
-- ingesta GPS desde PWA pasa exclusivamente por backend-nora con service_role)
-- y creación de buckets de Storage
-- ============================================================================

-- Helper para verificar si el usuario autenticado en Supabase Auth es coordinador activo
CREATE OR REPLACE FUNCTION public.es_coordinador_autenticado()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuarios u
    WHERE u.auth_user_id = auth.uid()
      AND u.rol = 'coordinador'
      AND u.activo = TRUE
  );
$$;

-- Habilitar RLS en todas las tablas operativas
ALTER TABLE public.organizaciones_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ciudades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circuitos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escuelas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mesas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehiculos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posiciones_gps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitas_escuelas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cruces_interacciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.viajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cargas_combustible ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.actas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.importaciones_excel ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disparos_programados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logs_mensajes ENABLE ROW LEVEL SECURITY;

-- Nota de seguridad:
-- - `service_role` (usado exclusivamente por backend-nora en Cloud Run) saltea RLS.
-- - La PWA de rastreo NO escribe ni lee directamente en Supabase; envía sus pings
--   a `backend-nora` autenticada con `tracking_token`.
-- - En el Dashboard, solo usuarios autenticados con rol `coordinador` tienen acceso.

CREATE POLICY "coordinador_all_organizaciones_config" ON public.organizaciones_config
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_ciudades" ON public.ciudades
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_circuitos" ON public.circuitos
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_escuelas" ON public.escuelas
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_mesas" ON public.mesas
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_usuarios" ON public.usuarios
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_vehiculos" ON public.vehiculos
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

-- posiciones_gps: solo lectura para coordinador en Dashboard; escritura exclusiva vía backend-nora (service_role)
CREATE POLICY "coordinador_select_posiciones_gps" ON public.posiciones_gps
  FOR SELECT TO authenticated USING (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_visitas_escuelas" ON public.visitas_escuelas
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_cruces_interacciones" ON public.cruces_interacciones
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_viajes" ON public.viajes
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_cargas_combustible" ON public.cargas_combustible
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_incidentes" ON public.incidentes
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_actas" ON public.actas
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_importaciones_excel" ON public.importaciones_excel
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_all_disparos_programados" ON public.disparos_programados
  FOR ALL TO authenticated USING (public.es_coordinador_autenticado()) WITH CHECK (public.es_coordinador_autenticado());

CREATE POLICY "coordinador_select_logs_mensajes" ON public.logs_mensajes
  FOR SELECT TO authenticated USING (public.es_coordinador_autenticado());

-- Buckets privados de Storage (acceso vía URLs firmadas desde backend-nora o coordinador autenticado)
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('actas-escrutinio', 'actas-escrutinio', FALSE),
  ('tickets-combustible', 'tickets-combustible', FALSE),
  ('audios-whatsapp', 'audios-whatsapp', FALSE),
  ('excel-imports', 'excel-imports', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "coordinador_read_storage_objects" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('actas-escrutinio', 'tickets-combustible', 'audios-whatsapp', 'excel-imports')
    AND public.es_coordinador_autenticado()
  );
