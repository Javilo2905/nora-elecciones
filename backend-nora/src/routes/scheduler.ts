import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { enqueueTask } from '../lib/queue.js';
import { supabase } from '../lib/supabase.js';
import { ROLES_VALIDOS } from '../services/excel-mapper.service.js';

const createDispatchSchema = z.object({
  nombre_campana: z.string().trim().min(2),
  roles_objetivo: z.array(z.enum(ROLES_VALIDOS)).min(1),
  programado_para: z.string().datetime(),
  creado_por_id: z.string().uuid().nullable().optional(),
});

export async function schedulerRoutes(app: FastifyInstance): Promise<void> {
  // Listar disparos programados
  app.get('/api/scheduler/dispatches', async (_request, reply) => {
    const { data, error } = await supabase
      .from('disparos_programados')
      .select('*')
      .order('programado_para', { ascending: false });

    if (error) return reply.code(500).send({ error: error.message });
    return { dispatches: data ?? [] };
  });

  // Crear disparo programado
  app.post('/api/scheduler/dispatches', async (request, reply) => {
    const parsed = createDispatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Datos inválidos', details: parsed.error.flatten() });
    }

    const { data, error } = await supabase
      .from('disparos_programados')
      .insert({
        nombre_campana: parsed.data.nombre_campana,
        roles_objetivo: parsed.data.roles_objetivo,
        programado_para: parsed.data.programado_para,
        creado_por_id: parsed.data.creado_por_id ?? null,
        estado: 'programado',
      })
      .select('*')
      .single();

    if (error || !data) return reply.code(400).send({ error: error?.message ?? 'Error creando disparo' });
    return reply.code(201).send({ dispatch: data });
  });

  // Cancelar disparo programado
  app.delete<{ Params: { id: string } }>('/api/scheduler/dispatches/:id', async (request, reply) => {
    const { data, error } = await supabase
      .from('disparos_programados')
      .update({ estado: 'cancelado' })
      .eq('id', request.params.id)
      .eq('estado', 'programado')
      .select('id, estado')
      .maybeSingle();

    if (error) return reply.code(500).send({ error: error.message });
    if (!data) return reply.code(404).send({ error: 'Disparo no encontrado o ya ejecutado' });
    return { dispatch: data };
  });

  // Endpoint invocado por Google Cloud Scheduler cada minuto (protegido con INTERNAL_WORKER_SECRET)
  app.post('/api/scheduler/run', async (request, reply) => {
    const secret = request.headers['x-internal-worker-secret'];
    if (secret !== env.INTERNAL_WORKER_SECRET) {
      return reply.code(401).send({ error: 'Unauthorized scheduler invocation' });
    }

    const nowIso = new Date().toISOString();
    const { data: pendientes, error } = await supabase
      .from('disparos_programados')
      .select('id')
      .eq('estado', 'programado')
      .lte('programado_para', nowIso);

    if (error) return reply.code(500).send({ error: error.message });

    const list = pendientes ?? [];
    for (const item of list) {
      await enqueueTask('scheduled-dispatch', { disparoId: item.id });
    }

    return { queued: list.length, ids: list.map((i) => i.id) };
  });
}
