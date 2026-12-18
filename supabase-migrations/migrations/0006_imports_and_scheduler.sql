-- ============================================================================
-- 0006_imports_and_scheduler.sql
-- Importación dual Excel/CSV, disparos programados de enlaces GPS y logs WhatsApp
-- ============================================================================

-- 1. Importaciones Excel/CSV (plantilla oficial + mapeo adaptativo IA + modo parcial)
CREATE TABLE public.importaciones_excel (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subido_por_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  tipo_entidad TEXT NOT NULL CHECK (tipo_entidad IN ('usuarios', 'vehiculos', 'escuelas_mesas', 'mixto')),
  modo TEXT NOT NULL CHECK (modo IN ('plantilla_oficial', 'adaptativo_ia')),
  archivo_url TEXT,
  mapeo_columnas_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  estado public.estado_importacion NOT NULL DEFAULT 'pendiente_mapeo',
  total_filas INTEGER NOT NULL DEFAULT 0,
  filas_importadas INTEGER NOT NULL DEFAULT 0,
  filas_parciales INTEGER NOT NULL DEFAULT 0,
  filas_error INTEGER NOT NULL DEFAULT 0,
  detalle_faltantes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_importaciones_excel_updated_at
  BEFORE UPDATE ON public.importaciones_excel
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Disparos programados de enlaces PWA de rastreo GPS por WhatsApp
CREATE TABLE public.disparos_programados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creado_por_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  nombre_campana TEXT NOT NULL,
  roles_objetivo public.rol_usuario[] NOT NULL,
  programado_para TIMESTAMPTZ NOT NULL,
  estado public.estado_disparo NOT NULL DEFAULT 'programado',
  total_destinatarios INTEGER NOT NULL DEFAULT 0,
  enviados_ok INTEGER NOT NULL DEFAULT 0,
  enviados_error INTEGER NOT NULL DEFAULT 0,
  ejecutado_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_disparos_programados_pendientes
  ON public.disparos_programados (programado_para)
  WHERE estado = 'programado';

CREATE TRIGGER trg_disparos_programados_updated_at
  BEFORE UPDATE ON public.disparos_programados
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Logs de mensajes WhatsApp (trazabilidad e idempotencia)
CREATE TABLE public.logs_mensajes (
  id BIGSERIAL PRIMARY KEY,
  usuario_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  telefono_e164 TEXT NOT NULL,
  direccion public.direccion_mensaje NOT NULL,
  wamid TEXT UNIQUE,
  tipo_contenido TEXT NOT NULL CHECK (tipo_contenido IN ('text', 'audio', 'image', 'template', 'location', 'interactive', 'document')),
  contenido TEXT,
  media_url TEXT,
  estado_entrega TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_logs_mensajes_usuario_fecha ON public.logs_mensajes (usuario_id, created_at DESC);
CREATE INDEX idx_logs_mensajes_telefono_fecha ON public.logs_mensajes (telefono_e164, created_at DESC);
