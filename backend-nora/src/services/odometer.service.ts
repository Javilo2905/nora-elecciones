import { env } from '../config/env.js';
import { supabase } from '../lib/supabase.js';

export interface OdometerUpdateInput {
  vehiculoId: string;
  lat: number;
  lng: number;
  precisionM?: number | null;
  velocidadKmh?: number | null;
  registradoAt: string;
}

export interface OdometerUpdateResult {
  distanciaDeltaM: number;
  kmAcumulados: number;
  contabilizado: boolean;
}

/**
 * Calcula la distancia recorrida desde la última posición válida del vehículo
 * aplicando filtros anti-ruido (precisión máxima, velocidad mínima y distancia mínima).
 */
export async function updateVehicleOdometer(
  input: OdometerUpdateInput
): Promise<OdometerUpdateResult> {
  const { data: vehiculo, error } = await supabase
    .from('vehiculos')
    .select('id, km_recorridos_gps, ultima_pos_at')
    .eq('id', input.vehiculoId)
    .single();

  if (error || !vehiculo) {
    throw new Error(`Vehículo ${input.vehiculoId} no encontrado para odómetro`);
  }

  const currentKm = Number(vehiculo.km_recorridos_gps ?? 0);

  // 1. Descartar puntos con muy mala precisión GPS
  if (
    typeof input.precisionM === 'number' &&
    input.precisionM > env.ODOMETER_MAX_ACCURACY_METERS
  ) {
    return { distanciaDeltaM: 0, kmAcumulados: currentKm, contabilizado: false };
  }

  // 2. Obtener última posición registrada del vehículo en posiciones_gps para calcular delta exacto
  const { data: lastPos } = await supabase
    .from('posiciones_gps')
    .select('id, ubicacion, registrado_at')
    .eq('vehiculo_id', input.vehiculoId)
    .order('registrado_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let distanciaDeltaM = 0;

  if (lastPos?.ubicacion) {
    // Extraer coordenadas de la última posición usando PostGIS via RPC calcular_distancia_m
    // Si lastPos.ubicacion viene en formato GeoJSON (cuando PostGIS se serializa) o WKB,
    // calculamos directamente en DB con ST_Distance mediante RPC o consulta segura.
    const coords = parseGeographyPoint(lastPos.ubicacion);
    if (coords) {
      const { data: distData } = await supabase.rpc('calcular_distancia_m', {
        p_lat1: coords.lat,
        p_lng1: coords.lng,
        p_lat2: input.lat,
        p_lng2: input.lng,
      });
      distanciaDeltaM = Number(distData ?? 0);
    }
  }

  // 3. Filtro anti-ruido en reposo: distancia mínima y velocidad mínima
  const speedOk =
    typeof input.velocidadKmh !== 'number' || input.velocidadKmh >= env.ODOMETER_MIN_SPEED_KMH;
  const distanceOk = distanciaDeltaM >= env.ODOMETER_MIN_DISTANCE_METERS && distanciaDeltaM < 50_000;

  const contabilizado = speedOk && distanceOk;
  const deltaAplicado = contabilizado ? distanciaDeltaM : 0;
  const nuevoKm = Math.round((currentKm + deltaAplicado / 1000) * 100) / 100;

  await supabase
    .from('vehiculos')
    .update({
      km_recorridos_gps: nuevoKm,
      ultima_posicion_odometro: `SRID=4326;POINT(${input.lng} ${input.lat})`,
      ultima_pos_at: input.registradoAt,
    })
    .eq('id', input.vehiculoId);

  return {
    distanciaDeltaM: deltaAplicado,
    kmAcumulados: nuevoKm,
    contabilizado,
  };
}

function parseGeographyPoint(value: unknown): { lat: number; lng: number } | null {
  if (!value) return null;
  if (typeof value === 'object' && value !== null && 'coordinates' in value) {
    const coords = (value as { coordinates: unknown }).coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      return { lng: Number(coords[0]), lat: Number(coords[1]) };
    }
  }
  if (typeof value === 'string') {
    const match = value.match(/POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
    if (match) {
      return { lng: Number(match[1]), lat: Number(match[2]) };
    }
  }
  return null;
}
