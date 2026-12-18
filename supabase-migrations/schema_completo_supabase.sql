-- ============================================================================
-- NORA ELECCIONES — SCHEMA COMPLETO PARA SUPABASE SQL EDITOR
-- Generado a partir de las migraciones 0001 a 0009 en orden estricto
-- ============================================================================
-- ============================================================================
-- 0001_extensions_and_enums.sql
-- Extensiones PostGIS/utilidades y tipos ENUM base para Nora Elecciones
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Roles de todos los actores de la jornada electoral
CREATE TYPE public.rol_usuario AS ENUM (
  'fiscal_general',
  'fiscal_mesa',
  'presidente_mesa',
  'puntero',
  'chofer',
  'logistica_refrigerio',
  'coordinador'
);

-- Tipos de vehículo y combustible
CREATE TYPE public.tipo_vehiculo AS ENUM (
  'auto',
  'sedan',
  'pickup',
  'utilitario',
  'moto'
);

CREATE TYPE public.tipo_combustible AS ENUM (
  'nafta',
  'diesel',
  'gnc'
);

-- Origen del valor consumo_km_l en la tabla vehiculos
CREATE TYPE public.consumo_origen AS ENUM (
  'manual',
  'estimado_ia',
  'promedio_categoria'
);

-- Método de pago de cargas de combustible
CREATE TYPE public.metodo_pago_combustible AS ENUM (
  'ticket_estacion',
  'efectivo',
  'tarjeta',
  'vale'
);

-- Estados de mesa electoral
CREATE TYPE public.estado_mesa AS ENUM (
  'pendiente',
  'abierta',
  'cerrada',
  'escrutada'
);

-- Estados de viaje (traslado de electores)
CREATE TYPE public.estado_viaje AS ENUM (
  'solicitado',
  'asignado',
  'en_recogida',
  'en_camino_escuela',
  'completado',
  'cancelado'
);

-- Origen del motivo en cruces/interacciones
CREATE TYPE public.origen_motivo AS ENUM (
  'pendiente',
  'whatsapp',
  'dashboard',
  'automatico'
);

-- Tipos, prioridades y estados de incidentes
CREATE TYPE public.tipo_incidente AS ENUM (
  'faltante_boletas',
  'demora_apertura',
  'desvio_geocerca',
  'detencion_prolongada',
  'desvio_combustible',
  'otro'
);

CREATE TYPE public.prioridad_incidente AS ENUM (
  'baja',
  'media',
  'alta',
  'critica'
);

CREATE TYPE public.estado_incidente AS ENUM (
  'abierto',
  'en_curso',
  'resuelto'
);

-- Estados de importación Excel/CSV
CREATE TYPE public.estado_importacion AS ENUM (
  'pendiente_mapeo',
  'procesando',
  'completado',
  'completado_parcial',
  'error'
);

-- Estados de disparos programados de enlaces GPS
CREATE TYPE public.estado_disparo AS ENUM (
  'programado',
  'en_ejecucion',
  'completado',
  'cancelado',
  'error'
);

-- Dirección de mensajes de WhatsApp
CREATE TYPE public.direccion_mensaje AS ENUM (
  'entrante',
  'saliente'
);

-- Función helper para actualizar updated_at automáticamente
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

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

-- ============================================================================
-- 0007_postgis_functions.sql
-- Funciones RPC PostGIS para geocercas, proximidad/cruces y distancia GPS
-- ============================================================================

-- 1. Encuentra escuelas cuya geocerca contiene una coordenada dada
CREATE OR REPLACE FUNCTION public.buscar_escuelas_en_geocerca(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION
)
RETURNS TABLE (
  escuela_id UUID,
  nombre TEXT,
  distancia_m DOUBLE PRECISION,
  radio_geocerca_m INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.id AS escuela_id,
    e.nombre,
    ST_Distance(e.ubicacion, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography) AS distancia_m,
    e.radio_geocerca_m
  FROM public.escuelas e
  WHERE e.activa = TRUE
    AND ST_DWithin(
      e.ubicacion,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      e.radio_geocerca_m
    )
  ORDER BY distancia_m ASC;
$$;

-- 2. Encuentra actores activos cercanos dentro de un radio (en metros) y ventana de tiempo
CREATE OR REPLACE FUNCTION public.buscar_actores_cercanos(
  p_usuario_id UUID,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_radio_m INTEGER DEFAULT 60,
  p_ventana_seg INTEGER DEFAULT 300
)
RETURNS TABLE (
  usuario_id UUID,
  rol public.rol_usuario,
  escuela_id UUID,
  distancia_m DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id AS usuario_id,
    u.rol,
    u.escuela_id,
    ST_Distance(u.ultima_posicion, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography) AS distancia_m
  FROM public.usuarios u
  WHERE u.id <> p_usuario_id
    AND u.activo = TRUE
    AND u.ultima_posicion IS NOT NULL
    AND u.ultima_conexion_at >= NOW() - make_interval(secs => p_ventana_seg)
    AND ST_DWithin(
      u.ultima_posicion,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      p_radio_m
    )
  ORDER BY distancia_m ASC;
$$;

-- 3. Calcula distancia en metros entre dos coordenadas (para odómetro GPS)
CREATE OR REPLACE FUNCTION public.calcular_distancia_m(
  p_lat1 DOUBLE PRECISION,
  p_lng1 DOUBLE PRECISION,
  p_lat2 DOUBLE PRECISION,
  p_lng2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ST_Distance(
    ST_SetSRID(ST_MakePoint(p_lng1, p_lat1), 4326)::geography,
    ST_SetSRID(ST_MakePoint(p_lng2, p_lat2), 4326)::geography
  );
$$;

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

-- ============================================================================
-- 0009_realtime_publication.sql
-- Habilitación de Supabase Realtime para el Dashboard de comando en vivo
-- ============================================================================

ALTER PUBLICATION supabase_realtime ADD TABLE
  public.usuarios,
  public.vehiculos,
  public.visitas_escuelas,
  public.cruces_interacciones,
  public.viajes,
  public.cargas_combustible,
  public.incidentes,
  public.actas;
