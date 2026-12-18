import type { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';
import { supabase } from '../lib/supabase.js';
import { sendWhatsAppText } from '../lib/whatsapp.js';

async function buildOperationalSummary() {
  const [
    { data: vehiculos },
    { count: mesasTotal },
    { count: mesasAbiertas },
    { count: crucesTotal },
    { count: visitasConfirmadas },
    { count: alertasCombustible },
    { count: incidentesAbiertos },
  ] = await Promise.all([
    supabase.from('vehiculos').select('id, km_recorridos_gps, activo').eq('activo', true),
    supabase.from('mesas').select('id', { count: 'exact', head: true }),
    supabase
      .from('mesas')
      .select('id', { count: 'exact', head: true })
      .in('estado_apertura', ['abierta', 'cerrada', 'escrutada']),
    supabase.from('cruces_interacciones').select('id', { count: 'exact', head: true }),
    supabase
      .from('visitas_escuelas')
      .select('id', { count: 'exact', head: true })
      .eq('confirmada', true),
    supabase
      .from('cargas_combustible')
      .select('id', { count: 'exact', head: true })
      .eq('alerta_desvio', true),
    supabase
      .from('incidentes')
      .select('id', { count: 'exact', head: true })
      .in('estado', ['abierto', 'en_curso']),
  ]);

  const vehiculosActivos = vehiculos?.length ?? 0;
  const kmTotales =
    Math.round(
      (vehiculos ?? []).reduce((acc, v) => acc + Number(v.km_recorridos_gps ?? 0), 0) * 100
    ) / 100;

  return {
    timestamp: new Date().toISOString(),
    vehiculos_activos: vehiculosActivos,
    km_gps_totales: kmTotales,
    mesas_totales: mesasTotal ?? 0,
    mesas_abiertas: mesasAbiertas ?? 0,
    cruces_detectados: crucesTotal ?? 0,
    visitas_escuelas_confirmadas: visitasConfirmadas ?? 0,
    alertas_combustible: alertasCombustible ?? 0,
    incidentes_abiertos: incidentesAbiertos ?? 0,
  };
}

export async function reportsRoutes(app: FastifyInstance): Promise<void> {
  // Resumen operativo en JSON para el Dashboard
  app.get('/api/reports/summary', async () => {
    return buildOperationalSummary();
  });

  // Envío periódico automático del resumen por WhatsApp a todos los coordinadores activos
  app.post('/api/reports/broadcast-coordinators', async (request, reply) => {
    const secret = request.headers['x-internal-worker-secret'];
    if (secret !== env.INTERNAL_WORKER_SECRET) {
      return reply.code(401).send({ error: 'Unauthorized report broadcast' });
    }

    const summary = await buildOperationalSummary();

    const { data: coordinadores, error } = await supabase
      .from('usuarios')
      .select('id, nombre_completo, telefono_e164')
      .eq('rol', 'coordinador')
      .eq('activo', true);

    if (error) return reply.code(500).send({ error: error.message });

    const mensaje = [
      `📊 *Resumen ${env.APP_AGENT_NAME} — ${env.APP_CLIENT_NAME}*`,
      `• Mesas abiertas: ${summary.mesas_abiertas}/${summary.mesas_totales}`,
      `• Vehículos activos: ${summary.vehiculos_activos} (${summary.km_gps_totales} km GPS)`,
      `• Visitas confirmadas: ${summary.visitas_escuelas_confirmadas} | Cruces: ${summary.cruces_detectados}`,
      `• Alertas combustible: ${summary.alertas_combustible} | Incidentes abiertos: ${summary.incidentes_abiertos}`,
    ].join('\n');

    let sent = 0;
    for (const c of coordinadores ?? []) {
      try {
        await sendWhatsAppText(c.telefono_e164, mensaje, c.id);
        sent++;
      } catch (err) {
        console.warn(`[Reports] Error enviando resumen a ${c.telefono_e164}:`, err);
      }
    }

    return { sent, total_coordinadores: coordinadores?.length ?? 0, summary };
  });
}
