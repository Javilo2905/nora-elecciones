import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { enqueueTask } from '../lib/queue.js';
import { supabase } from '../lib/supabase.js';
import { getFallbackConsumptionByCategory } from '../workers/vehicle-consumption.worker.js';

const createVehicleSchema = z.object({
  chofer_id: z.string().uuid().nullable().optional(),
  patente: z.string().trim().min(3).max(20).nullable().optional(),
  marca: z.string().trim().min(1),
  modelo: z.string().trim().min(1),
  anio: z.number().int().min(1960).max(2100).nullable().optional(),
  tipo_vehiculo: z.enum(['auto', 'sedan', 'pickup', 'utilitario', 'moto']),
  tipo_combustible: z.enum(['nafta', 'diesel', 'gnc']),
  consumo_km_l: z.number().positive().nullable().optional(),
  capacidad_pasajeros: z.number().int().positive().optional(),
});

const updateConsumptionSchema = z.object({
  consumo_km_l: z.number().positive(),
  notas: z.string().max(240).optional(),
});

export async function vehiclesRoutes(app: FastifyInstance): Promise<void> {
  // Listado de vehículos con su consumo y origen
  app.get('/api/vehicles', async (_request, reply) => {
    const { data, error } = await supabase
      .from('vehiculos')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return reply.code(500).send({ error: error.message });
    }
    return { vehicles: data ?? [] };
  });

  // Alta de vehículo: si no se pasa consumo_km_l, arranca con promedio de categoría
  // y dispara el worker de estimación IA en background.
  app.post('/api/vehicles', async (request, reply) => {
    const parsed = createVehicleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Datos de vehículo inválidos', details: parsed.error.flatten() });
    }

    const input = parsed.data;
    const isManual = typeof input.consumo_km_l === 'number' && input.consumo_km_l > 0;
    const initialConsumption = isManual
      ? input.consumo_km_l
      : getFallbackConsumptionByCategory(input.tipo_vehiculo);

    const { data: vehiculo, error } = await supabase
      .from('vehiculos')
      .insert({
        chofer_id: input.chofer_id ?? null,
        patente: input.patente ?? null,
        marca: input.marca,
        modelo: input.modelo,
        anio: input.anio ?? null,
        tipo_vehiculo: input.tipo_vehiculo,
        tipo_combustible: input.tipo_combustible,
        consumo_km_l: initialConsumption,
        consumo_origen: isManual ? 'manual' : 'promedio_categoria',
        capacidad_pasajeros: input.capacidad_pasajeros ?? 4,
      })
      .select('*')
      .single();

    if (error || !vehiculo) {
      return reply.code(400).send({ error: error?.message ?? 'No se pudo crear el vehículo' });
    }

    if (!isManual) {
      await enqueueTask('vehicle-consumption', { vehiculoId: vehiculo.id });
    }

    return reply.code(201).send({ vehicle: vehiculo });
  });

  // Edición manual de consumo desde el Dashboard
  app.patch<{ Params: { id: string } }>('/api/vehicles/:id/consumption', async (request, reply) => {
    const parsed = updateConsumptionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Consumo inválido', details: parsed.error.flatten() });
    }

    const { data, error } = await supabase
      .from('vehiculos')
      .update({
        consumo_km_l: parsed.data.consumo_km_l,
        consumo_origen: 'manual',
        consumo_estimado_detalle: parsed.data.notas ?? 'Ajustado manualmente desde Dashboard',
      })
      .eq('id', request.params.id)
      .select('*')
      .single();

    if (error || !data) {
      return reply.code(404).send({ error: error?.message ?? 'Vehículo no encontrado' });
    }

    return { vehicle: data };
  });

  // Forzar re-estimación IA de un vehículo
  app.post<{ Params: { id: string } }>('/api/vehicles/:id/re-estimate', async (request, reply) => {
    await enqueueTask('vehicle-consumption', { vehiculoId: request.params.id, force: true });
    return reply.code(202).send({ queued: true });
  });
}
