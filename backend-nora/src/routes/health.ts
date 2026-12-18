import type { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => {
    return {
      status: 'ok',
      service: 'backend-nora',
      client: env.APP_CLIENT_NAME,
      agent: env.APP_AGENT_NAME,
      queueDriver: env.QUEUE_DRIVER,
      timestamp: new Date().toISOString(),
    };
  });
}
