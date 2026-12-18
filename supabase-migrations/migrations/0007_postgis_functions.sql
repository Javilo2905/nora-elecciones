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
