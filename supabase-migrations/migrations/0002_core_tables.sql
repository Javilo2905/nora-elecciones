-- ============================================================================
-- 0002_core_tables.sql
-- Configuración white-label, geografía electoral, usuarios y vehículos
-- ============================================================================

-- 1. Configuración operativa white-label (1 fila por instancia de cliente)
CREATE TABLE public.organizaciones_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre_organizacion TEXT NOT NULL,
  nombre_agente TEXT NOT NULL DEFAULT 'Nora',
  timezone TEXT NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  color_primario TEXT NOT NULL DEFAULT '#1E40AF',
  logo_url TEXT,
  -- Parámetros operativos configurables en caliente (override de .env)
  radio_geocerca_escuela_m INTEGER NOT NULL DEFAULT 100 CHECK (radio_geocerca_escuela_m > 0),
  cruce_radio_m INTEGER NOT NULL DEFAULT 60 CHECK (cruce_radio_m > 0),
  cruce_duracion_min_seg INTEGER NOT NULL DEFAULT 45 CHECK (cruce_duracion_min_seg >= 0),
  visita_duracion_min_seg INTEGER NOT NULL DEFAULT 120 CHECK (visita_duracion_min_seg >= 0),
  desvio_combustible_pct NUMERIC(5,2) NOT NULL DEFAULT 25.00 CHECK (desvio_combustible_pct >= 0),
  alerta_detencion_min INTEGER NOT NULL DEFAULT 20 CHECK (alerta_detencion_min > 0),
  intervalos_gps_json JSONB NOT NULL DEFAULT '{
    "chofer": 15,
    "puntero": 30,
    "fiscal_general": 45,
    "logistica_refrigerio": 30,
    "fiscal_mesa": 180,
    "presidente_mesa": 180,
    "coordinador": 120
  }'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_organizaciones_config_updated_at
  BEFORE UPDATE ON public.organizaciones_config
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Ciudades y Circuitos
CREATE TABLE public.ciudades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT NOT NULL,
  provincia TEXT,
  codigo_postal TEXT,
  centroide GEOGRAPHY(Point, 4326),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (nombre, provincia)
);

CREATE TABLE public.circuitos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ciudad_id UUID NOT NULL REFERENCES public.ciudades(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  poligono GEOGRAPHY(Polygon, 4326),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ciudad_id, codigo)
);

-- 3. Escuelas y Mesas
CREATE TABLE public.escuelas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ciudad_id UUID NOT NULL REFERENCES public.ciudades(id) ON DELETE RESTRICT,
  circuito_id UUID REFERENCES public.circuitos(id) ON DELETE SET NULL,
  nombre TEXT NOT NULL,
  direccion TEXT,
  ubicacion GEOGRAPHY(Point, 4326) NOT NULL,
  radio_geocerca_m INTEGER NOT NULL DEFAULT 100 CHECK (radio_geocerca_m > 0),
  cant_mesas INTEGER NOT NULL DEFAULT 0 CHECK (cant_mesas >= 0),
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  campos_faltantes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_escuelas_ubicacion_gist ON public.escuelas USING GIST (ubicacion);
CREATE INDEX idx_escuelas_ciudad_circuito ON public.escuelas (ciudad_id, circuito_id);

CREATE TRIGGER trg_escuelas_updated_at
  BEFORE UPDATE ON public.escuelas
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.mesas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  escuela_id UUID NOT NULL REFERENCES public.escuelas(id) ON DELETE CASCADE,
  numero_mesa TEXT NOT NULL,
  estado_apertura public.estado_mesa NOT NULL DEFAULT 'pendiente',
  hora_apertura TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (escuela_id, numero_mesa)
);

CREATE TRIGGER trg_mesas_updated_at
  BEFORE UPDATE ON public.mesas
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Usuarios (todos los actores de la jornada)
CREATE TABLE public.usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE, -- Solo para coordinadores autenticados en Supabase Auth
  nombre_completo TEXT NOT NULL,
  telefono_e164 TEXT NOT NULL UNIQUE,
  dni TEXT,
  rol public.rol_usuario NOT NULL,
  ciudad_id UUID REFERENCES public.ciudades(id) ON DELETE SET NULL,
  circuito_id UUID REFERENCES public.circuitos(id) ON DELETE SET NULL,
  escuela_id UUID REFERENCES public.escuelas(id) ON DELETE SET NULL,
  mesa_id UUID REFERENCES public.mesas(id) ON DELETE SET NULL,
  tracking_token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  gps_activo BOOLEAN NOT NULL DEFAULT FALSE,
  ultima_posicion GEOGRAPHY(Point, 4326),
  ultima_conexion_at TIMESTAMPTZ,
  campos_faltantes JSONB NOT NULL DEFAULT '[]'::jsonb,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_usuarios_ultima_posicion_gist ON public.usuarios USING GIST (ultima_posicion);
CREATE INDEX idx_usuarios_rol_activo ON public.usuarios (rol, activo);
CREATE INDEX idx_usuarios_tracking_token ON public.usuarios (tracking_token);
CREATE INDEX idx_usuarios_escuela ON public.usuarios (escuela_id) WHERE escuela_id IS NOT NULL;

CREATE TRIGGER trg_usuarios_updated_at
  BEFORE UPDATE ON public.usuarios
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Vehículos (con consumo urbano estimado por IA o promedio por categoría)
CREATE TABLE public.vehiculos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chofer_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  patente TEXT UNIQUE,
  marca TEXT NOT NULL,
  modelo TEXT NOT NULL,
  anio INTEGER CHECK (anio IS NULL OR (anio >= 1960 AND anio <= 2100)),
  tipo_vehiculo public.tipo_vehiculo NOT NULL,
  tipo_combustible public.tipo_combustible NOT NULL,
  consumo_km_l NUMERIC(5,2) CHECK (consumo_km_l IS NULL OR consumo_km_l > 0),
  consumo_origen public.consumo_origen NOT NULL DEFAULT 'promedio_categoria',
  consumo_estimado_detalle TEXT,
  km_recorridos_gps NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (km_recorridos_gps >= 0),
  ultima_posicion_odometro GEOGRAPHY(Point, 4326),
  ultima_pos_at TIMESTAMPTZ,
  capacidad_pasajeros INTEGER DEFAULT 4 CHECK (capacidad_pasajeros > 0),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  campos_faltantes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_vehiculos_chofer ON public.vehiculos (chofer_id) WHERE chofer_id IS NOT NULL;
CREATE INDEX idx_vehiculos_activo ON public.vehiculos (activo);

CREATE TRIGGER trg_vehiculos_updated_at
  BEFORE UPDATE ON public.vehiculos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
