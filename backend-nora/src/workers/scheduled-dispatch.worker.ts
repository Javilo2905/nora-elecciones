import { env } from '../config/env.js';
import { supabase } from '../lib/supabase.js';
import { sendWhatsAppText } from '../lib/whatsapp.js';

export interface ScheduledDispatchPayload {
  disparoId: string;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Envía el enlace único de la PWA de rastreo GPS por WhatsApp a todos los usuarios
 * activos cuyos roles coincidan con `roles_objetivo`, respetando el rate-limit configurado.
 */
export async function handleScheduledDispatchWorker(rawPayload: unknown): Promise<void> {
  const { disparoId } = rawPayload as ScheduledDispatchPayload;

  const { data: disparo, error } = await supabase
    .from('disparos_programados')
    .select('id, nombre_campana, roles_objetivo, estado')
    .eq('id', disparoId)
    .single();

  if (error || !disparo || disparo.estado === 'cancelado' || disparo.estado === 'completado') {
    return;
  }

  await supabase
    .from('disparos_programados')
    .update({ estado: 'en_ejecucion', ejecutado_at: new Date().toISOString() })
    .eq('id', disparoId);

  const { data: destinatarios, error: usersErr } = await supabase
    .from('usuarios')
    .select('id, nombre_completo, telefono_e164, tracking_token, rol')
    .eq('activo', true)
    .in('rol', disparo.roles_objetivo);

  if (usersErr) {
    await supabase
      .from('disparos_programados')
      .update({ estado: 'error' })
      .eq('id', disparoId);
    throw new Error(`Error consultando destinatarios: ${usersErr.message}`);
  }

  const list = destinatarios ?? [];
  await supabase
    .from('disparos_programados')
    .update({ total_destinatarios: list.length })
    .eq('id', disparoId);

  const intervalMs = Math.ceil(1000 / Math.max(1, env.WHATSAPP_DISPATCH_RATE_LIMIT_PER_SEC));
  let okCount = 0;
  let errCount = 0;

  for (const user of list) {
    const trackingUrl = `${env.PWA_TRACKING_BASE_URL.replace(/\/$/, '')}/${user.tracking_token}`;
    const body = [
      `Hola ${user.nombre_completo}, soy ${env.APP_AGENT_NAME} (${env.APP_CLIENT_NAME}).`,
      `Arrancamos la jornada operativa (${disparo.nombre_campana}).`,
      `Activá tu seguimiento GPS desde este enlace único:`,
      trackingUrl,
    ].join('\n');

    try {
      await sendWhatsAppText(user.telefono_e164, body, user.id);
      okCount++;
    } catch (err) {
      console.warn(`[ScheduledDispatch] Falló envío a ${user.telefono_e164}:`, err);
      errCount++;
    }

    await delay(intervalMs);
  }

  await supabase
    .from('disparos_programados')
    .update({
      estado: 'completado',
      enviados_ok: okCount,
      enviados_error: errCount,
    })
    .eq('id', disparoId);
}
