import { env } from '../config/env.js';
import { estimateUrbanConsumptionAI } from '../lib/ai.js';
import { supabase } from '../lib/supabase.js';

export interface VehicleConsumptionPayload {
  vehiculoId: string;
  force?: boolean;
}

const DEFAULT_BY_CATEGORY: Record<string, number> = {
  auto: env.FUEL_DEFAULT_KML_AUTO,
  sedan: env.FUEL_DEFAULT_KML_SEDAN,
  pickup: env.FUEL_DEFAULT_KML_PICKUP,
  utilitario: env.FUEL_DEFAULT_KML_UTILITARIO,
  moto: env.FUEL_DEFAULT_KML_MOTO,
};

export function getFallbackConsumptionByCategory(tipoVehiculo: string): number {
  return DEFAULT_BY_CATEGORY[tipoVehiculo] ?? env.FUEL_DEFAULT_KML_AUTO;
}

/**
 * Estima automáticamente el consumo urbano promedio (km/l) para un vehículo sin consumo manual:
 * 1. Consulta a la IA con marca, modelo, año, tipo_vehiculo y tipo_combustible.
 * 2. Si faltan datos o la IA no responde, aplica un promedio conservador por `tipo_vehiculo`.
 * 3. Guarda `consumo_km_l`, `consumo_origen` ('estimado_ia' | 'promedio_categoria') y detalle.
 */
export async function handleVehicleConsumptionWorker(rawPayload: unknown): Promise<void> {
  const { vehiculoId, force = false } = rawPayload as VehicleConsumptionPayload;

  const { data: vehiculo, error } = await supabase
    .from('vehiculos')
    .select('id, marca, modelo, anio, tipo_vehiculo, tipo_combustible, consumo_km_l, consumo_origen')
    .eq('id', vehiculoId)
    .single();

  if (error || !vehiculo) {
    console.warn(`[VehicleConsumption] Vehículo ${vehiculoId} no encontrado`);
    return;
  }

  // No pisar un consumo cargado manualmente salvo que se fuerce explícitamente
  if (!force && vehiculo.consumo_origen === 'manual' && vehiculo.consumo_km_l !== null) {
    return;
  }

  const hasModelInfo = Boolean(vehiculo.marca?.trim() && vehiculo.modelo?.trim());
  const aiResult = hasModelInfo
    ? await estimateUrbanConsumptionAI({
        marca: vehiculo.marca,
        modelo: vehiculo.modelo,
        anio: vehiculo.anio,
        tipo_vehiculo: vehiculo.tipo_vehiculo,
        tipo_combustible: vehiculo.tipo_combustible,
      })
    : null;

  if (aiResult) {
    await supabase
      .from('vehiculos')
      .update({
        consumo_km_l: aiResult.consumo_km_l,
        consumo_origen: 'estimado_ia',
        consumo_estimado_detalle: aiResult.detalle,
      })
      .eq('id', vehiculo.id);
    return;
  }

  const fallbackKmL = getFallbackConsumptionByCategory(vehiculo.tipo_vehiculo);
  await supabase
    .from('vehiculos')
    .update({
      consumo_km_l: fallbackKmL,
      consumo_origen: 'promedio_categoria',
      consumo_estimado_detalle: `Promedio conservador por categoría (${vehiculo.tipo_vehiculo})`,
    })
    .eq('id', vehiculo.id);
}
