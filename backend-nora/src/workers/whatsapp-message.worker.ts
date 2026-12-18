import { env } from '../config/env.js';
import { generateNoraReplyAI, transcribeAudioAI } from '../lib/ai.js';
import { enqueueTask } from '../lib/queue.js';
import { supabase } from '../lib/supabase.js';
import { downloadWhatsAppMedia, sendWhatsAppText } from '../lib/whatsapp.js';

export interface IncomingWhatsAppMessage {
  wamid: string;
  from: string; // teléfono sin '+' o E.164
  type: 'text' | 'audio' | 'image' | 'location' | 'interactive' | 'document' | string;
  text?: string;
  mediaId?: string;
  caption?: string;
  location?: { latitude: number; longitude: number };
  timestamp?: string;
}

/**
 * Orquestador base de Nora para mensajes entrantes de WhatsApp:
 * - Identifica al actor en `usuarios` por teléfono.
 * - Registra el mensaje en `logs_mensajes` (idempotente por `wamid`).
 * - Enruta imágenes de choferes a `fuel-ticket`, audios a transcripción IA, ubicaciones a GPS y texto a Nora IA.
 */
export async function handleWhatsAppMessageWorker(rawPayload: unknown): Promise<void> {
  const msg = rawPayload as IncomingWhatsAppMessage;
  const telefonoE164 = msg.from.startsWith('+') ? msg.from : `+${msg.from}`;

  // 1. Buscar usuario registrado
  const { data: usuario } = await supabase
    .from('usuarios')
    .select('id, nombre_completo, rol, activo, tracking_token, escuela_id, mesa_id')
    .eq('telefono_e164', telefonoE164)
    .maybeSingle();

  // 2. Guardar log entrante (si wamid ya existe, evitar doble procesamiento)
  const { error: logErr } = await supabase.from('logs_mensajes').insert({
    usuario_id: usuario?.id ?? null,
    telefono_e164: telefonoE164,
    direccion: 'entrante',
    wamid: msg.wamid,
    tipo_contenido: normalizeContentType(msg.type),
    contenido: msg.text ?? msg.caption ?? null,
    metadata_json: msg as unknown as Record<string, unknown>,
  });

  if (logErr && logErr.code === '23505') {
    // Mensaje duplicado (retry de Meta)
    return;
  }

  if (!usuario || !usuario.activo) {
    await sendWhatsAppText(
      telefonoE164,
      `Hola, soy ${env.APP_AGENT_NAME} (${env.APP_CLIENT_NAME}). Tu número todavía no está habilitado en el padrón operativo. Pedile a tu coordinador que te dé de alta.`
    );
    return;
  }

  // 3. Manejo según tipo de mensaje
  if (msg.type === 'image' && msg.mediaId) {
    if (usuario.rol === 'chofer') {
      await enqueueTask('fuel-ticket', {
        usuarioId: usuario.id,
        telefonoE164,
        wamid: msg.wamid,
        mediaId: msg.mediaId,
      });
      return;
    }

    // Otros roles (ej. fiscal_mesa enviando foto de acta o incidencia)
    await sendWhatsAppText(
      telefonoE164,
      `📸 Foto recibida, ${usuario.nombre_completo}. Quedó registrada para tu coordinador.`,
      usuario.id
    );
    return;
  }

  if (msg.type === 'location' && msg.location) {
    const { data: vehiculo } = await supabase
      .from('vehiculos')
      .select('id')
      .eq('chofer_id', usuario.id)
      .eq('activo', true)
      .limit(1)
      .maybeSingle();

    await enqueueTask('gps-processor', {
      usuarioId: usuario.id,
      rol: usuario.rol,
      vehiculoId: vehiculo?.id ?? null,
      lat: msg.location.latitude,
      lng: msg.location.longitude,
      registradoAt: new Date().toISOString(),
    });

    await sendWhatsAppText(
      telefonoE164,
      `📍 Ubicación registrada. Recordá mantener abierto tu enlace de rastreo: ${env.PWA_TRACKING_BASE_URL}/${usuario.tracking_token}`,
      usuario.id
    );
    return;
  }

  let textoUsuario = msg.text?.trim() ?? '';

  if (msg.type === 'audio' && msg.mediaId) {
    try {
      const { buffer, mimeType } = await downloadWhatsAppMedia(msg.mediaId);
      textoUsuario = await transcribeAudioAI(buffer, mimeType);
    } catch (err) {
      console.warn('[WhatsAppWorker] Error transcribiendo audio:', err);
      await sendWhatsAppText(
        telefonoE164,
        'No pude procesar el audio recién. ¿Me lo podés repetir o escribir por texto?',
        usuario.id
      );
      return;
    }
  }

  // Si es chofer reportando carga en efectivo por texto (ej. "cargue 20 litros en efectivo")
  if (usuario.rol === 'chofer' && /\b(cargu[eé]|nafta|diesel|gnc|litros|combustible)\b/i.test(textoUsuario)) {
    const litrosMatch = textoUsuario.match(/(\d+(?:[.,]\d+)?)\s*(?:l|lts|litros?)\b/i);
    if (litrosMatch) {
      const litrosManual = Number(litrosMatch[1].replace(',', '.'));
      await enqueueTask('fuel-ticket', {
        usuarioId: usuario.id,
        telefonoE164,
        wamid: msg.wamid,
        litrosManual,
        metodoPago: 'efectivo',
      });
      return;
    }
  }

  const reply = await generateNoraReplyAI({
    rol: usuario.rol,
    nombre: usuario.nombre_completo,
    mensaje: textoUsuario || `[Mensaje tipo ${msg.type}]`,
  });

  await sendWhatsAppText(telefonoE164, reply, usuario.id);
}

function normalizeContentType(
  rawType: string
): 'text' | 'audio' | 'image' | 'template' | 'location' | 'interactive' | 'document' {
  const allowed = new Set(['text', 'audio', 'image', 'template', 'location', 'interactive', 'document']);
  return (allowed.has(rawType) ? rawType : 'text') as
    | 'text'
    | 'audio'
    | 'image'
    | 'template'
    | 'location'
    | 'interactive'
    | 'document';
}
