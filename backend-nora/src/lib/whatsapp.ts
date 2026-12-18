import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { supabase } from './supabase.js';

const GRAPH_BASE = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}`;

export function verifyWhatsAppSignature(rawBody: string | Buffer, signatureHeader?: string): boolean {
  if (!env.WHATSAPP_APP_SECRET) {
    // En desarrollo local sin secret configurado permitimos pasar para testing
    return env.NODE_ENV !== 'production';
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected =
    'sha256=' +
    crypto.createHmac('sha256', env.WHATSAPP_APP_SECRET).update(rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function sendWhatsAppText(
  toPhoneE164: string,
  body: string,
  usuarioId?: string
): Promise<{ wamid?: string }> {
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    console.warn(`[WhatsApp MOCK] -> ${toPhoneE164}: ${body}`);
    return {};
  }

  const res = await fetch(`${GRAPH_BASE}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: toPhoneE164.replace(/^\+/, ''),
      type: 'text',
      text: { body },
    }),
  });

  const json = (await res.json()) as { messages?: Array<{ id: string }>; error?: unknown };
  if (!res.ok) {
    throw new Error(`WhatsApp API error (${res.status}): ${JSON.stringify(json.error ?? json)}`);
  }

  const wamid = json.messages?.[0]?.id;

  await supabase.from('logs_mensajes').insert({
    usuario_id: usuarioId ?? null,
    telefono_e164: toPhoneE164,
    direccion: 'saliente',
    wamid: wamid ?? null,
    tipo_contenido: 'text',
    contenido: body,
    estado_entrega: 'sent',
  });

  return { wamid };
}

export async function downloadWhatsAppMedia(
  mediaId: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!env.WHATSAPP_ACCESS_TOKEN) {
    throw new Error('WHATSAPP_ACCESS_TOKEN no configurado para descargar media');
  }

  const metaRes = await fetch(`${GRAPH_BASE}/${mediaId}`, {
    headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}` },
  });
  if (!metaRes.ok) {
    throw new Error(`No se pudo obtener metadata de media ${mediaId}: ${metaRes.status}`);
  }
  const meta = (await metaRes.json()) as { url: string; mime_type: string };

  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}` },
  });
  if (!fileRes.ok) {
    throw new Error(`No se pudo descargar archivo de media ${mediaId}: ${fileRes.status}`);
  }

  const arrayBuffer = await fileRes.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType: meta.mime_type || 'application/octet-stream',
  };
}
