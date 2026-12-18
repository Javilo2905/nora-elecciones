-- ============================================================================
-- 0005_fuel_and_incidents.sql
-- Cargas de combustible (con wamid anti-duplicados), incidentes y actas
-- ============================================================================

-- 1. Cargas de combustible y auditoría vs. km GPS
CREATE TABLE public.cargas_combustible (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehiculo_id UUID NOT NULL REFERENCES public.vehiculos(id) ON DELETE CASCADE,
  chofer_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  wamid TEXT UNIQUE, -- Evita cargas duplicadas si el chofer reenvía la misma foto por mala señal
  litros NUMERIC(8,2) NOT NULL CHECK (litros > 0),
  monto NUMERIC(12,2) CHECK (monto IS NULL OR monto >= 0),
  metodo_pago public.metodo_pago_combustible NOT NULL,
  estacion_nombre TEXT,
  foto_ticket_url TEXT,
  ubicacion_carga GEOGRAPHY(Point, 4326),
  coincide_gps_estacion BOOLEAN,
  km_gps_desde_ultima_carga NUMERIC(10,2) DEFAULT 0,
  consumo_km_l_aplicado NUMERIC(5,2),
  litros_esperados NUMERIC(8,2),
  desvio_pct NUMERIC(6,2),
  alerta_desvio BOOLEAN NOT NULL DEFAULT FALSE,
  revisado_por UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  revisado_at TIMESTAMPTZ,
  notas_auditoria TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_cargas_combustible_ubicacion_gist
  ON public.cargas_combustible USING GIST (ubicacion_carga);
CREATE INDEX idx_cargas_combustible_vehiculo_fecha
  ON public.cargas_combustible (vehiculo_id, created_at DESC);
CREATE INDEX idx_cargas_combustible_alertas
  ON public.cargas_combustible (alerta_desvio, created_at DESC)
  WHERE alerta_desvio = TRUE;

-- 2. Incidentes y alertas operativas
CREATE TABLE public.incidentes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reportado_por_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  escuela_id UUID REFERENCES public.escuelas(id) ON DELETE SET NULL,
  mesa_id UUID REFERENCES public.mesas(id) ON DELETE SET NULL,
  vehiculo_id UUID REFERENCES public.vehiculos(id) ON DELETE SET NULL,
  tipo public.tipo_incidente NOT NULL,
  prioridad public.prioridad_incidente NOT NULL DEFAULT 'media',
  descripcion TEXT NOT NULL,
  media_url TEXT,
  estado public.estado_incidente NOT NULL DEFAULT 'abierto',
  resuelto_por_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  resuelto_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_incidentes_estado_prioridad ON public.incidentes (estado, prioridad, created_at DESC);
CREATE INDEX idx_incidentes_escuela ON public.incidentes (escuela_id) WHERE escuela_id IS NOT NULL;

CREATE TRIGGER trg_incidentes_updated_at
  BEFORE UPDATE ON public.incidentes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Actas de escrutinio
CREATE TABLE public.actas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mesa_id UUID NOT NULL REFERENCES public.mesas(id) ON DELETE CASCADE,
  escuela_id UUID NOT NULL REFERENCES public.escuelas(id) ON DELETE CASCADE,
  enviado_por_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  foto_url TEXT NOT NULL,
  datos_extraidos_ia JSONB NOT NULL DEFAULT '{}'::jsonb,
  validada BOOLEAN NOT NULL DEFAULT FALSE,
  validada_por_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  validada_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_actas_mesa ON public.actas (mesa_id, created_at DESC);
CREATE INDEX idx_actas_validada ON public.actas (validada);
