-- ============================================================================
-- 0003_gps_and_odometer.sql
-- Historial continuo de posiciones GPS (PostGIS) para todos los roles
-- ============================================================================

CREATE TABLE public.posiciones_gps (
  id BIGSERIAL PRIMARY KEY,
  usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  vehiculo_id UUID REFERENCES public.vehiculos(id) ON DELETE SET NULL,
  rol public.rol_usuario NOT NULL,
  ubicacion GEOGRAPHY(Point, 4326) NOT NULL,
  precision_m REAL,
  velocidad_kmh REAL,
  rumbo REAL,
  bateria_pct SMALLINT CHECK (bateria_pct IS NULL OR (bateria_pct >= 0 AND bateria_pct <= 100)),
  distancia_delta_m REAL NOT NULL DEFAULT 0 CHECK (distancia_delta_m >= 0),
  registrado_at TIMESTAMPTZ NOT NULL,
  recibido_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices espaciales y de series temporales para consultas en vivo y odómetro
CREATE INDEX idx_posiciones_gps_ubicacion_gist ON public.posiciones_gps USING GIST (ubicacion);
CREATE INDEX idx_posiciones_gps_usuario_tiempo ON public.posiciones_gps (usuario_id, registrado_at DESC);
CREATE INDEX idx_posiciones_gps_vehiculo_tiempo ON public.posiciones_gps (vehiculo_id, registrado_at DESC)
  WHERE vehiculo_id IS NOT NULL;
CREATE INDEX idx_posiciones_gps_registrado_at ON public.posiciones_gps (registrado_at DESC);
