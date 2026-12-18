import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

// Cliente privilegiado (service_role) exclusivo de backend-nora.
// Saltea RLS para ingesta GPS, workers de WhatsApp, IA y auditoría.
export const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

export interface OrgRuntimeConfig {
  radio_geocerca_escuela_m: number;
  cruce_radio_m: number;
  cruce_duracion_min_seg: number;
  visita_duracion_min_seg: number;
  desvio_combustible_pct: number;
  alerta_detencion_min: number;
  intervalos_gps_json: Record<string, number>;
}

let cachedOrgConfig: { value: OrgRuntimeConfig; expiresAt: number } | null = null;

/**
 * Lee la configuración operativa desde `organizaciones_config` con caché corta (30s),
 * usando las variables de entorno como fallback seguro.
 */
export async function getOrgRuntimeConfig(): Promise<OrgRuntimeConfig> {
  const now = Date.now();
  if (cachedOrgConfig && cachedOrgConfig.expiresAt > now) {
    return cachedOrgConfig.value;
  }

  const fallback: OrgRuntimeConfig = {
    radio_geocerca_escuela_m: env.GEOFENCE_SCHOOL_RADIUS_METERS,
    cruce_radio_m: env.ENCOUNTER_RADIUS_METERS,
    cruce_duracion_min_seg: env.ENCOUNTER_MIN_DURATION_SEC,
    visita_duracion_min_seg: env.VISIT_MIN_DURATION_SEC,
    desvio_combustible_pct: env.FUEL_DEVIATION_ALERT_PERCENT,
    alerta_detencion_min: env.VEHICLE_STOP_ALERT_MINUTES,
    intervalos_gps_json: {
      chofer: env.GPS_INTERVAL_VEHICULO_SEC,
      puntero: env.GPS_INTERVAL_PUNTERO_SEC,
      fiscal_general: env.GPS_INTERVAL_FISCAL_GENERAL_SEC,
      logistica_refrigerio: env.GPS_INTERVAL_LOGISTICA_SEC,
      fiscal_mesa: env.GPS_INTERVAL_FISCAL_MESA_SEC,
      presidente_mesa: env.GPS_INTERVAL_FISCAL_MESA_SEC,
      coordinador: 120,
    },
  };

  const { data, error } = await supabase
    .from('organizaciones_config')
    .select(
      'radio_geocerca_escuela_m, cruce_radio_m, cruce_duracion_min_seg, visita_duracion_min_seg, desvio_combustible_pct, alerta_detencion_min, intervalos_gps_json'
    )
    .limit(1)
    .maybeSingle();

  const resolved: OrgRuntimeConfig =
    !error && data
      ? {
          radio_geocerca_escuela_m: data.radio_geocerca_escuela_m ?? fallback.radio_geocerca_escuela_m,
          cruce_radio_m: data.cruce_radio_m ?? fallback.cruce_radio_m,
          cruce_duracion_min_seg: data.cruce_duracion_min_seg ?? fallback.cruce_duracion_min_seg,
          visita_duracion_min_seg: data.visita_duracion_min_seg ?? fallback.visita_duracion_min_seg,
          desvio_combustible_pct: Number(data.desvio_combustible_pct ?? fallback.desvio_combustible_pct),
          alerta_detencion_min: data.alerta_detencion_min ?? fallback.alerta_detencion_min,
          intervalos_gps_json: (data.intervalos_gps_json as Record<string, number>) ?? fallback.intervalos_gps_json,
        }
      : fallback;

  cachedOrgConfig = { value: resolved, expiresAt: now + 30_000 };
  return resolved;
}
