import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify from 'fastify';
import { env } from './config/env.js';
import { registerWorkerHandler } from './lib/queue.js';
import { gpsRoutes } from './routes/gps.js';
import { healthRoutes } from './routes/health.js';
import { importsRoutes } from './routes/imports.js';
import { internalWorkersRoutes } from './routes/internal-workers.js';
import { reportsRoutes } from './routes/reports.js';
import { schedulerRoutes } from './routes/scheduler.js';
import { vehiclesRoutes } from './routes/vehicles.js';
import { webhookWhatsAppRoutes } from './routes/webhook-whatsapp.js';
import { handleFuelTicketWorker } from './workers/fuel-ticket.worker.js';
import { handleGpsProcessorWorker } from './workers/gps-processor.worker.js';
import { handleScheduledDispatchWorker } from './workers/scheduled-dispatch.worker.js';
import { handleVehicleConsumptionWorker } from './workers/vehicle-consumption.worker.js';
import { handleWhatsAppMessageWorker } from './workers/whatsapp-message.worker.js';

// Registrar todos los handlers de workers asíncronos
registerWorkerHandler('whatsapp-message', handleWhatsAppMessageWorker);
registerWorkerHandler('gps-processor', handleGpsProcessorWorker);
registerWorkerHandler('vehicle-consumption', handleVehicleConsumptionWorker);
registerWorkerHandler('fuel-ticket', handleFuelTicketWorker);
registerWorkerHandler('scheduled-dispatch', handleScheduledDispatchWorker);

const app = Fastify({
  logger: {
    level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  },
});

await app.register(cors, {
  origin: [env.DASHBOARD_PUBLIC_URL, 'http://localhost:3000'],
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
});
await app.register(multipart, { limits: { fileSize: 15 * 1024 * 1024 } });

await app.register(healthRoutes);
await app.register(webhookWhatsAppRoutes);
await app.register(gpsRoutes);
await app.register(vehiclesRoutes);
await app.register(importsRoutes);
await app.register(schedulerRoutes);
await app.register(reportsRoutes);
await app.register(internalWorkersRoutes);

const shutdown = async (signal: string) => {
  app.log.info(`Recibida señal ${signal}, cerrando backend-nora...`);
  await app.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  app.log.info(
    `🚀 backend-nora (${env.APP_CLIENT_NAME}) escuchando en puerto ${env.PORT} [queue=${env.QUEUE_DRIVER}]`
  );
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
