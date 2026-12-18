import { supabase } from '../lib/supabase.js';
import { processGeofencesAndEncounters } from '../services/encounters.service.js';
import { updateVehicleOdometer } from '../services/odometer.service.js';

export interface GpsPingPayload {
  usuarioId: string;
  rol: string;
  vehiculoId?: string | null;
  lat: number;
  lng: number;
  precisionM?: number | null;
  velocidadKmh?: number | null;
  rumbo?: number | null;
  bateriaPct?: number | null;
  registradoAt: string;
}

/**
 * Worker asíncrono de ingesta GPS:
 * 1. Actualiza odómetro si el usuario es chofer con vehículo asignado.
 * 2. Inserta el punto en `posiciones_gps` con su `distancia_delta_m`.
 * 3. Actualiza `ultima_posicion` y `ultima_conexion_at` en `usuarios` (dispara Realtime en mapa).
 * 4. Evalúa geocercas de escuelas y cruces/interacciones en PostGIS.
 */
export async function handleGpsProcessorWorker(rawPayload: unknown): Promise<void> {
  const payload = rawPayload as GpsPingPayload;
  const pointWkt = `SRID=4326;POINT(${payload.lng} ${payload.lat})`;

  let distanciaDeltaM = 0;

  if (payload.vehiculoId) {
    const odo = await updateVehicleOdometer({
      vehiculoId: payload.vehiculoId,
      lat: payload.lat,
      lng: payload.lng,
      precisionM: payload.precisionM,
      velocidadKmh: payload.velocidadKmh,
      registradoAt: payload.registradoAt,
    });
    distanciaDeltaM = odo.distanciaDeltaM;
  }

  await supabase.from('posiciones_gps').insert({
    usuario_id: payload.usuarioId,
    vehiculo_id: payload.vehiculoId ?? null,
    rol: payload.rol,
    ubicacion: pointWkt,
    precision_m: payload.precisionM ?? null,
    velocidad_kmh: payload.velocidadKmh ?? null,
    rumbo: payload.rumbo ?? null,
    bateria_pct: payload.bateriaPct ?? null,
    distancia_delta_m: distanciaDeltaM,
    registrado_at: payload.registradoAt,
  });

  await supabase
    .from('usuarios')
    .update({
      gps_activo: true,
      ultima_posicion: pointWkt,
      ultima_conexion_at: payload.registradoAt,
    })
    .eq('id', payload.usuarioId);

  await processGeofencesAndEncounters({
    usuarioId: payload.usuarioId,
    rol: payload.rol,
    vehiculoId: payload.vehiculoId,
    lat: payload.lat,
    lng: payload.lng,
    registradoAt: payload.registradoAt,
  });
}
