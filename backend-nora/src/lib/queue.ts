import { CloudTasksClient } from '@google-cloud/tasks';
import { env } from '../config/env.js';

export type WorkerTaskName =
  | 'whatsapp-message'
  | 'gps-processor'
  | 'vehicle-consumption'
  | 'fuel-ticket'
  | 'scheduled-dispatch';

type TaskHandler = (payload: unknown) => Promise<void>;

const handlers = new Map<WorkerTaskName, TaskHandler>();
let cloudTasksClient: CloudTasksClient | null = null;

export function registerWorkerHandler(name: WorkerTaskName, handler: TaskHandler): void {
  handlers.set(name, handler);
}

export async function executeWorkerTask(name: WorkerTaskName, payload: unknown): Promise<void> {
  const handler = handlers.get(name);
  if (!handler) {
    throw new Error(`No hay handler registrado para el worker "${name}"`);
  }
  await handler(payload);
}

/**
 * Encola una tarea de forma asíncrona:
 * - `memory`: ejecuta en background con setImmediate (ideal para desarrollo local).
 * - `cloud_tasks`: despacha una tarea HTTP a Google Cloud Tasks apuntando a /internal/workers/:name.
 */
export async function enqueueTask(
  name: WorkerTaskName,
  payload: unknown,
  queueType: 'webhook' | 'workers' = 'workers'
): Promise<void> {
  if (env.QUEUE_DRIVER === 'memory') {
    setImmediate(() => {
      executeWorkerTask(name, payload).catch((err) => {
        console.error(`[Queue:memory] Error ejecutando worker "${name}":`, err);
      });
    });
    return;
  }

  if (!cloudTasksClient) {
    cloudTasksClient = new CloudTasksClient();
  }

  const queueName =
    queueType === 'webhook'
      ? env.GCP_CLOUD_TASKS_QUEUE_WEBHOOK
      : env.GCP_CLOUD_TASKS_QUEUE_WORKERS;

  const parent = cloudTasksClient.queuePath(env.GCP_PROJECT_ID, env.GCP_REGION, queueName);
  const url = `${env.BACKEND_PUBLIC_URL.replace(/\/$/, '')}/internal/workers/${name}`;

  const task: Parameters<CloudTasksClient['createTask']>[0]['task'] = {
    httpRequest: {
      httpMethod: 'POST',
      url,
      headers: {
        'Content-Type': 'application/json',
        'x-internal-worker-secret': env.INTERNAL_WORKER_SECRET,
      },
      body: Buffer.from(JSON.stringify(payload)).toString('base64'),
      ...(env.GCP_TASKS_SERVICE_ACCOUNT_EMAIL
        ? {
            oidcToken: {
              serviceAccountEmail: env.GCP_TASKS_SERVICE_ACCOUNT_EMAIL,
            },
          }
        : {}),
    },
  };

  await cloudTasksClient.createTask({ parent, task });
}
