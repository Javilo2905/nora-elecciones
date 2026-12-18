import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { enqueueTask } from '../lib/queue.js';
import { getOrgRuntimeConfig, supabase } from '../lib/supabase.js';

const gpsPingSchema = z.object({
  tracking_token: z.string().min(8),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  precision_m: z.number().nonnegative().nullable().optional(),
  velocidad_kmh: z.number().nonnegative().nullable().optional(),
  rumbo: z.number().min(0).max(360).nullable().optional(),
  bateria_pct: z.number().int().min(0).max(100).nullable().optional(),
  registrado_at: z.string().datetime().optional(),
});

export async function gpsRoutes(app: FastifyInstance): Promise<void> {
  // Configuración inicial para la PWA de rastreo según rol del usuario
  app.get<{ Params: { token: string } }>('/api/gps/config/:token', async (request, reply) => {
    const { token } = request.params;

    const { data: usuario, error } = await supabase
      .from('usuarios')
      .select('id, nombre_completo, rol, activo')
      .eq('tracking_token', token)
      .maybeSingle();

    if (error || !usuario || !usuario.activo) {
      return reply.code(404).send({ error: 'Token de rastreo inválido o inactivo' });
    }

    const config = await getOrgRuntimeConfig();
    const intervalSec = config.intervalos_gps_json[usuario.rol] ?? 60;

    return {
      usuario_id: usuario.id,
      nombre_completo: usuario.nombre_completo,
      rol: usuario.rol,
      intervalo_sec: intervalSec,
    };
  });

  // Ingesta de ping GPS desde la PWA (exclusiva por backend-nora con service_role)
  app.post('/api/gps/ping', async (request, reply) => {
    const parsed = gpsPingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Payload GPS inválido', details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const { data: usuario, error } = await supabase
      .from('usuarios')
      .select('id, rol, activo')
      .eq('tracking_token', data.tracking_token)
      .maybeSingle();

    if (error || !usuario || !usuario.activo) {
      return reply.code(401).send({ error: 'Token de rastreo inválido o inactivo' });
    }

    let vehiculoId: string | null = null;
    if (usuario.rol === 'chofer') {
      const { data: vehiculo } = await supabase
        .from('vehiculos')
        .select('id')
        .eq('chofer_id', usuario.id)
        .eq('activo', true)
        .limit(1)
        .maybeSingle();
      vehiculoId = vehiculo?.id ?? null;
    }

    await enqueueTask('gps-processor', {
      usuarioId: usuario.id,
      rol: usuario.rol,
      vehiculoId,
      lat: data.lat,
      lng: data.lng,
      precisionM: data.precision_m ?? null,
      velocidadKmh: data.velocidad_kmh ?? null,
      rumbo: data.rumbo ?? null,
      bateriaPct: data.bateria_pct ?? null,
      registradoAt: data.registrado_at ?? new Date().toISOString(),
    });

    return reply.code(202).send({ accepted: true });
  });
}
