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
