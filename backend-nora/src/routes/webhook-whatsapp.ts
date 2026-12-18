import type { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';
import { enqueueTask } from '../lib/queue.js';
import { verifyWhatsAppSignature } from '../lib/whatsapp.js';
import type { IncomingWhatsAppMessage } from '../workers/whatsapp-message.worker.js';

interface MetaWebhookBody {
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: Array<{
          id: string;
          from: string;
          type: string;
          timestamp?: string;
          text?: { body: string };
          image?: { id: string; caption?: string };
          audio?: { id: string };
          location?: { latitude: number; longitude: number };
        }>;
      };
    }>;
  }>;
}

export async function webhookWhatsAppRoutes(app: FastifyInstance): Promise<void> {
  // Verificación inicial del webhook de Meta
  app.get<{
    Querystring: {
      'hub.mode'?: string;
      'hub.verify_token'?: string;
      'hub.challenge'?: string;
    };
  }>('/webhooks/whatsapp', async (request, reply) => {
    const mode = request.query['hub.mode'];
    const token = request.query['hub.verify_token'];
    const challenge = request.query['hub.challenge'];

    if (mode === 'subscribe' && token === env.WHATSAPP_WEBHOOK_VERIFY_TOKEN && challenge) {
      return reply.code(200).type('text/plain').send(challenge);
    }
    return reply.code(403).send({ error: 'Verify token inválido' });
  });

  // Recepción de mensajes: respuesta 200 OK inmediata y despacho asíncrono a cola
  app.post('/webhooks/whatsapp', async (request, reply) => {
    const signature = request.headers['x-hub-signature-256'] as string | undefined;
    const rawBody = JSON.stringify(request.body ?? {});

    if (!verifyWhatsAppSignature(rawBody, signature)) {
      return reply.code(401).send({ error: 'Firma HMAC inválida' });
    }

    const body = request.body as MetaWebhookBody;
    const tasks: Promise<void>[] = [];

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const m of change.value?.messages ?? []) {
          const payload: IncomingWhatsAppMessage = {
            wamid: m.id,
            from: m.from,
            type: m.type,
            timestamp: m.timestamp,
            text: m.text?.body,
            mediaId: m.image?.id ?? m.audio?.id,
            caption: m.image?.caption,
            location: m.location,
          };
          tasks.push(enqueueTask('whatsapp-message', payload, 'webhook'));
        }
      }
    }

    await Promise.allSettled(tasks);
    return reply.code(200).send({ received: true });
  });
}
