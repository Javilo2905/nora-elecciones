import { env } from '../config/env.js';
import { extractFuelTicketAI } from '../lib/ai.js';
import { supabase } from '../lib/supabase.js';
import { downloadWhatsAppMedia, sendWhatsAppText } from '../lib/whatsapp.js';
import { auditAndSaveFuelLoad } from '../services/fuel-audit.service.js';

export interface FuelTicketWorkerPayload {
  usuarioId: string;
  telefonoE164: string;
  wamid: string;
  mediaId?: string;
  litrosManual?: number;
  montoManual?: number;
  metodoPago?: 'ticket_estacion' | 'efectivo' | 'tarjeta' | 'vale';
}

/**
 * Procesa una foto de ticket de combustible (o registro en efectivo) enviada por un chofer:
 * 1. Descarga imagen de WhatsApp y la sube al bucket privado `tickets-combustible`.
 * 2. Extrae litros, monto y estación con IA (Gemini Vision).
 * 3. Audita contra km GPS + consumo estimado y responde al chofer por WhatsApp.
 */
export async function handleFuelTicketWorker(rawPayload: unknown): Promise<void> {
  const payload = rawPayload as FuelTicketWorkerPayload;

  // Buscar vehículo asignado al chofer
  const { data: vehiculo } = await supabase
    .from('vehiculos')
    .select('id, marca, modelo')
    .eq('chofer_id', payload.usuarioId)
    .eq('activo', true)
    .limit(1)
    .maybeSingle();

  if (!vehiculo) {
    await sendWhatsAppText(
      payload.telefonoE164,
      'No encontré un vehículo asignado a tu usuario. Avisale a tu coordinador para vincularlo.',
      payload.usuarioId
    );
    return;
  }

  let litros = payload.litrosManual ?? null;
  let monto = payload.montoManual ?? null;
  let estacionNombre: string | null = null;
  let fotoTicketUrl: string | null = null;

  if (payload.mediaId) {
    const { buffer, mimeType } = await downloadWhatsAppMedia(payload.mediaId);
    const ext = mimeType.includes('png') ? 'png' : 'jpg';
    const storagePath = `${vehiculo.id}/${Date.now()}-${payload.wamid}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(env.SUPABASE_STORAGE_BUCKET_TICKETS)
      .upload(storagePath, buffer, { contentType: mimeType, upsert: false });

    if (!uploadErr) {
      fotoTicketUrl = `${env.SUPABASE_STORAGE_BUCKET_TICKETS}/${storagePath}`;
    }

    const ocr = await extractFuelTicketAI(buffer, mimeType);
    litros = litros ?? ocr.litros;
    monto = monto ?? ocr.monto;
    estacionNombre = ocr.estacion_nombre;
  }

  if (!litros || litros <= 0) {
    await sendWhatsAppText(
      payload.telefonoE164,
      'Recibí la foto, pero no pude leer bien los litros del ticket. ¿Me pasás cuántos litros cargaste (ej: "cargue 25 litros")?',
      payload.usuarioId
    );
    return;
  }

  const audit = await auditAndSaveFuelLoad({
    vehiculoId: vehiculo.id,
    choferId: payload.usuarioId,
    wamid: payload.wamid,
    litros,
    monto,
    metodoPago: payload.metodoPago ?? (payload.mediaId ? 'ticket_estacion' : 'efectivo'),
    estacionNombre,
    fotoTicketUrl,
  });

  if (audit.duplicada) {
    return;
  }

  const resumen = `✅ Carga registrada (${vehiculo.marca} ${vehiculo.modelo}): ${litros} L${
    monto ? ` ($${monto})` : ''
  }${estacionNombre ? ` en ${estacionNombre}` : ''}.`;

  await sendWhatsAppText(payload.telefonoE164, resumen, payload.usuarioId);
}
