import { getOrgRuntimeConfig, supabase } from '../lib/supabase.js';

export interface GeofenceAndEncounterInput {
  usuarioId: string;
  rol: string;
  vehiculoId?: string | null;
  lat: number;
  lng: number;
  registradoAt: string;
}

/**
 * 1. Verifica geocercas de escuelas (check-in/out automático para fiscal_general y logistica_refrigerio).
 * 2. Detecta cruces/interacciones entre actores cercanos usando la RPC PostGIS `buscar_actores_cercanos`.
 */
export async function processGeofencesAndEncounters(
  input: GeofenceAndEncounterInput
): Promise<void> {
  const config = await getOrgRuntimeConfig();
  const pointWkt = `SRID=4326;POINT(${input.lng} ${input.lat})`;

  // --- A. CHECK-IN / CHECK-OUT EN ESCUELAS ---
  if (input.rol === 'fiscal_general' || input.rol === 'logistica_refrigerio') {
    const { data: escuelasCercanas } = await supabase.rpc('buscar_escuelas_en_geocerca', {
      p_lat: input.lat,
      p_lng: input.lng,
    });

    const escuelaIdsDentro = new Set<string>(
      (escuelasCercanas ?? []).map((e: { escuela_id: string }) => e.escuela_id)
    );

    // Visitas actualmente abiertas de este usuario
    const { data: visitasAbiertas } = await supabase
      .from('visitas_escuelas')
      .select('id, escuela_id, inicio_at')
      .eq('usuario_id', input.usuarioId)
      .is('fin_at', null);

    const abiertasMap = new Map<string, { id: string; inicio_at: string }>();
    for (const v of visitasAbiertas ?? []) {
      abiertasMap.set(v.escuela_id, { id: v.id, inicio_at: v.inicio_at });
    }

    // Abrir visita nueva si entró a una escuela donde no tenía visita abierta
    for (const escuelaId of escuelaIdsDentro) {
      if (!abiertasMap.has(escuelaId)) {
        await supabase.from('visitas_escuelas').insert({
          usuario_id: input.usuarioId,
          escuela_id: escuelaId,
          rol: input.rol,
          inicio_at: input.registradoAt,
          confirmada: false,
        });
      }
    }

    // Cerrar visitas abiertas de escuelas de las que ya salió
    for (const [escuelaId, visita] of abiertasMap.entries()) {
      if (!escuelaIdsDentro.has(escuelaId)) {
        const duracionSeg = Math.max(
          0,
          Math.floor((new Date(input.registradoAt).getTime() - new Date(visita.inicio_at).getTime()) / 1000)
        );
        await supabase
          .from('visitas_escuelas')
          .update({
            fin_at: input.registradoAt,
            confirmada: duracionSeg >= config.visita_duracion_min_seg,
          })
          .eq('id', visita.id);
      }
    }
  }

  // --- B. CRUCES / INTERACCIONES ENTRE ACTORES ---
  const { data: cercanos } = await supabase.rpc('buscar_actores_cercanos', {
    p_usuario_id: input.usuarioId,
    p_lat: input.lat,
    p_lng: input.lng,
    p_radio_m: config.cruce_radio_m,
    p_ventana_seg: 300,
  });

  const cercanosList = (cercanos ?? []) as Array<{
    usuario_id: string;
    rol: string;
    escuela_id: string | null;
    distancia_m: number;
  }>;

  const cercanosIds = new Set(cercanosList.map((c) => c.usuario_id));

  // Buscar cruces abiertos donde participe este usuario
  const { data: crucesAbiertos } = await supabase
    .from('cruces_interacciones')
    .select('id, actor_a_id, actor_b_id, inicio_at, distancia_min_m')
    .is('fin_at', null)
    .or(`actor_a_id.eq.${input.usuarioId},actor_b_id.eq.${input.usuarioId}`);

  const abiertosPorOtro = new Map<
    string,
    { id: string; inicio_at: string; distancia_min_m: number | null }
  >();
  for (const c of crucesAbiertos ?? []) {
    const otroId = c.actor_a_id === input.usuarioId ? c.actor_b_id : c.actor_a_id;
    abiertosPorOtro.set(otroId, {
      id: c.id,
      inicio_at: c.inicio_at,
      distancia_min_m: c.distancia_min_m,
    });
  }

  // Abrir o actualizar cruces con actores relevantes cercanos
  for (const otro of cercanosList) {
    if (!isRelevantEncounterPair(input.rol, otro.rol)) continue;

    const existente = abiertosPorOtro.get(otro.usuario_id);
    if (!existente) {
      // Orden canónico de IDs para evitar duplicados concurrentes
      const [actorA, actorB] =
        input.usuarioId < otro.usuario_id
          ? [input.usuarioId, otro.usuario_id]
          : [otro.usuario_id, input.usuarioId];

      await supabase.from('cruces_interacciones').insert({
        actor_a_id: actorA,
        actor_b_id: actorB,
        vehiculo_id: input.vehiculoId ?? null,
        escuela_id: otro.escuela_id ?? null,
        ubicacion_encuentro: pointWkt,
        distancia_min_m: Math.round(otro.distancia_m * 10) / 10,
        inicio_at: input.registradoAt,
        origen_motivo: 'pendiente',
      });
    } else if (
      existente.distancia_min_m === null ||
      otro.distancia_m < existente.distancia_min_m
    ) {
      await supabase
        .from('cruces_interacciones')
        .update({ distancia_min_m: Math.round(otro.distancia_m * 10) / 10 })
        .eq('id', existente.id);
    }
  }

  // Cerrar cruces donde el otro actor ya salió del radio
  for (const [otroId, cruce] of abiertosPorOtro.entries()) {
    if (!cercanosIds.has(otroId)) {
      await supabase
        .from('cruces_interacciones')
        .update({ fin_at: input.registradoAt })
        .eq('id', cruce.id);
    }
  }
}

function isRelevantEncounterPair(rolA: string, rolB: string): boolean {
  const pair = [rolA, rolB].sort().join(':');
  const allowed = new Set([
    'fiscal_general:fiscal_mesa',
    'fiscal_general:presidente_mesa',
    'fiscal_mesa:logistica_refrigerio',
    'logistica_refrigerio:presidente_mesa',
    'chofer:puntero',
  ]);
  return allowed.has(pair);
}
