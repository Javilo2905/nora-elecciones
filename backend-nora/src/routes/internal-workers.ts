import type { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';
import { executeWorkerTask, type WorkerTaskName } from '../lib/queue.js';

const VALID_WORKERS = new Set<WorkerTaskName>([
  'whatsapp-message',
  'gps-processor',
  'vehicle-consumption',
  'fuel-ticket',
  'scheduled-dispatch',
]);

/**
 * Endpoint interno invocado por Google Cloud Tasks en producción.
 * Protegido mediante el header `x-internal-worker-secret`.
 */
export async function internalWorkersRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Params: { name: string } }>('/internal/workers/:name', async (request, reply) => {
    const secret = request.headers['x-internal-worker-secret'];
    if (secret !== env.INTERNAL_WORKER_SECRET) {
      return reply.code(401).send({ error: 'Unauthorized worker invocation' });
    }

    const workerName = request.params.name as WorkerTaskName;
    if (!VALID_WORKERS.has(workerName)) {
      return reply.code(404).send({ error: `Worker desconocido: ${workerName}` });
    }

    await executeWorkerTask(workerName, request.body);
    return reply.code(200).send({ ok: true });
  });
}
