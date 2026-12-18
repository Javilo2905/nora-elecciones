import { getOrgRuntimeConfig, supabase } from '../lib/supabase.js';
import { getFallbackConsumptionByCategory } from '../workers/vehicle-consumption.worker.js';

export interface FuelAuditInput {
  vehiculoId: string;
  choferId: string;
  wamid?: string | null;
  litros: number;
  monto?: number | null;
  metodoPago: 'ticket_estacion' | 'efectivo' | 'tarjeta' | 'vale';
  estacionNombre?: string | null;
  fotoTicketUrl?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface FuelAuditResult {
  cargaId: string;
  duplicada: boolean;
  alertaDesvio: boolean;
  desvioPct: number;
  litrosEsperados: number;
  kmDesdeUltimaCarga: number;
}

/**
 * Registra una carga de combustible (idempotente por `wamid`), compara litros cargados
 * contra los km GPS recorridos según `consumo_km_l` del vehículo y genera incidente si hay desvío.
 */
export async function auditAndSaveFuelLoad(input: FuelAuditInput): Promise<FuelAuditResult> {
  // 1. Idempotencia por wamid (evita duplicados si el chofer reenvía la misma foto por mala señal)
  if (input.wamid) {
    const { data: existente } = await supabase
      .from('cargas_combustible')
      .select('id, alerta_desvio, desvio_pct, litros_esperados, km_gps_desde_ultima_carga')
      .eq('wamid', input.wamid)
      .maybeSingle();

    if (existente) {
      return {
        cargaId: existente.id,
        duplicada: true,
        alertaDesvio: existente.alerta_desvio,
        desvioPct: Number(existente.desvio_pct ?? 0),
        litrosEsperados: Number(existente.litros_esperados ?? 0),
        kmDesdeUltimaCarga: Number(existente.km_gps_desde_ultima_carga ?? 0),
      };
    }
  }

  const config = await getOrgRuntimeConfig();

  const { data: vehiculo, error: vehErr } = await supabase
    .from('vehiculos')
    .select('id, tipo_vehiculo, consumo_km_l, km_recorridos_gps')
    .eq('id', input.vehiculoId)
    .single();

  if (vehErr || !vehiculo) {
    throw new Error(`Vehículo ${input.vehiculoId} no encontrado para auditoría de combustible`);
  }

  // Última carga para calcular km GPS recorridos desde entonces
  const { data: ultimaCarga } = await supabase
    .from('cargas_combustible')
    .select('created_at')
    .eq('vehiculo_id', input.vehiculoId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let kmDesdeUltimaCarga = Number(vehiculo.km_recorridos_gps ?? 0);
  if (ultimaCarga?.created_at) {
    const { data: puntos } = await supabase
      .from('posiciones_gps')
      .select('distancia_delta_m')
      .eq('vehiculo_id', input.vehiculoId)
      .gt('registrado_at', ultimaCarga.created_at);

    const totalMetros = (puntos ?? []).reduce(
      (acc, p) => acc + Number(p.distancia_delta_m ?? 0),
      0
    );
    kmDesdeUltimaCarga = Math.round((totalMetros / 1000) * 100) / 100;
  }

  const consumoKmL =
    Number(vehiculo.consumo_km_l) > 0
      ? Number(vehiculo.consumo_km_l)
      : getFallbackConsumptionByCategory(vehiculo.tipo_vehiculo);

  const litrosEsperados =
    kmDesdeUltimaCarga > 0 ? Math.round((kmDesdeUltimaCarga / consumoKmL) * 100) / 100 : 0;

  // Si hay km recorridos medidos, calculamos el desvío porcentual.
  // Si kmDesdeUltimaCarga === 0 y carga muchos litros (> 15L), también marcamos alerta para revisión.
  let desvioPct = 0;
  let alertaDesvio = false;

  if (litrosEsperados > 0) {
    desvioPct = Math.round(((input.litros - litrosEsperados) / litrosEsperados) * 10000) / 100;
    alertaDesvio = desvioPct > config.desvio_combustible_pct;
  } else if (input.litros > 15) {
    desvioPct = 100;
    alertaDesvio = true;
  }

  const ubicacionWkt =
    typeof input.lat === 'number' && typeof input.lng === 'number'
      ? `SRID=4326;POINT(${input.lng} ${input.lat})`
      : null;

  const { data: carga, error: insertErr } = await supabase
    .from('cargas_combustible')
    .insert({
      vehiculo_id: input.vehiculoId,
      chofer_id: input.choferId,
      wamid: input.wamid ?? null,
      litros: input.litros,
      monto: input.monto ?? null,
      metodo_pago: input.metodoPago,
      estacion_nombre: input.estacionNombre ?? null,
      foto_ticket_url: input.fotoTicketUrl ?? null,
      ubicacion_carga: ubicacionWkt,
      coincide_gps_estacion: ubicacionWkt !== null,
      km_gps_desde_ultima_carga: kmDesdeUltimaCarga,
      consumo_km_l_aplicado: consumoKmL,
      litros_esperados: litrosEsperados,
      desvio_pct: desvioPct,
      alerta_desvio: alertaDesvio,
    })
    .select('id')
    .single();

  if (insertErr || !carga) {
    throw new Error(`Error guardando carga de combustible: ${insertErr?.message}`);
  }

  if (alertaDesvio) {
    await supabase.from('incidentes').insert({
      reportado_por_id: input.choferId,
      vehiculo_id: input.vehiculoId,
      tipo: 'desvio_combustible',
      prioridad: 'alta',
      descripcion: `Posible sobrecarga de combustible: cargó ${input.litros} L vs ${litrosEsperados} L esperados (${kmDesdeUltimaCarga} km GPS a ${consumoKmL} km/l; desvío ${desvioPct}%).`,
      media_url: input.fotoTicketUrl ?? null,
    });
  }

  return {
    cargaId: carga.id,
    duplicada: false,
    alertaDesvio,
    desvioPct,
    litrosEsperados,
    kmDesdeUltimaCarga,
  };
}
