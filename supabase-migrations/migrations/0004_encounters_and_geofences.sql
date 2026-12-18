-- ============================================================================
-- 0004_encounters_and_geofences.sql
-- Visitas a escuelas (check-in/out), cruces entre actores y viajes de electores
-- ============================================================================

-- 1. Visitas automáticas a escuelas (Fiscales Generales y Logística/Refrigerio)
CREATE TABLE public.visitas_escuelas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  escuela_id UUID NOT NULL REFERENCES public.escuelas(id) ON DELETE CASCADE,
  rol public.rol_usuario NOT NULL,
  inicio_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fin_at TIMESTAMPTZ,
  duracion_seg INTEGER GENERATED ALWAYS AS (
    CASE
      WHEN fin_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (fin_at - inicio_at))::INTEGER)
      ELSE NULL
    END
  ) STORED,
  confirmada BOOLEAN NOT NULL DEFAULT FALSE,
  motivo TEXT,
  notas TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índice parcial para cerrar visitas abiertas en O(1)
CREATE INDEX idx_visitas_escuelas_abiertas
  ON public.visitas_escuelas (usuario_id, escuela_id)
  WHERE fin_at IS NULL;
CREATE INDEX idx_visitas_escuelas_escuela_inicio
  ON public.visitas_escuelas (escuela_id, inicio_at DESC);

-- 2. Cruces / Interacciones automáticas detectadas por PostGIS
CREATE TABLE public.cruces_interacciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_a_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  actor_b_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  vehiculo_id UUID REFERENCES public.vehiculos(id) ON DELETE SET NULL,
  escuela_id UUID REFERENCES public.escuelas(id) ON DELETE SET NULL,
  ubicacion_encuentro GEOGRAPHY(Point, 4326) NOT NULL,
  distancia_min_m REAL,
  inicio_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fin_at TIMESTAMPTZ,
  duracion_seg INTEGER GENERATED ALWAYS AS (
    CASE
      WHEN fin_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (fin_at - inicio_at))::INTEGER)
      ELSE NULL
    END
  ) STORED,
  motivo TEXT,
  origen_motivo public.origen_motivo NOT NULL DEFAULT 'pendiente',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (actor_a_id <> actor_b_id)
);

CREATE INDEX idx_cruces_ubicacion_gist ON public.cruces_interacciones USING GIST (ubicacion_encuentro);
CREATE INDEX idx_cruces_abiertos
  ON public.cruces_interacciones (actor_a_id, actor_b_id)
  WHERE fin_at IS NULL;
CREATE INDEX idx_cruces_inicio ON public.cruces_interacciones (inicio_at DESC);

-- 3. Viajes de traslado de electores (Puntero <-> Vehículo -> Escuela destino)
CREATE TABLE public.viajes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  puntero_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  vehiculo_id UUID REFERENCES public.vehiculos(id) ON DELETE SET NULL,
  chofer_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  escuela_destino_id UUID REFERENCES public.escuelas(id) ON DELETE SET NULL,
  cruce_recogida_id UUID REFERENCES public.cruces_interacciones(id) ON DELETE SET NULL,
  ubicacion_recogida GEOGRAPHY(Point, 4326),
  hora_recogida_at TIMESTAMPTZ,
  hora_llegada_escuela_at TIMESTAMPTZ,
  cant_electores INTEGER NOT NULL DEFAULT 1 CHECK (cant_electores > 0),
  estado public.estado_viaje NOT NULL DEFAULT 'solicitado',
  notas TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_viajes_estado ON public.viajes (estado, created_at DESC);
CREATE INDEX idx_viajes_vehiculo ON public.viajes (vehiculo_id) WHERE vehiculo_id IS NOT NULL;
CREATE INDEX idx_viajes_puntero ON public.viajes (puntero_id);

CREATE TRIGGER trg_viajes_updated_at
  BEFORE UPDATE ON public.viajes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
