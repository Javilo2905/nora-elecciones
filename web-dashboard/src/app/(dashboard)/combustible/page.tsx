'use client';

import { AlertTriangle, Check, ExternalLink, Fuel, RefreshCw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { getBackendUrl } from '@/lib/api';
import { supabase } from '@/lib/supabase-client';

interface VehiculoRow {
  id: string;
  patente: string | null;
  marca: string;
  modelo: string;
  anio: number | null;
  tipo_vehiculo: string;
  tipo_combustible: string;
  consumo_km_l: number | null;
  consumo_origen: 'manual' | 'estimado_ia' | 'promedio_categoria';
  consumo_estimado_detalle: string | null;
  km_recorridos_gps: number;
}

interface CargaRow {
  id: string;
  vehiculo_id: string;
  litros: number;
  monto: number | null;
  metodo_pago: string;
  estacion_nombre: string | null;
  foto_ticket_url: string | null;
  km_gps_desde_ultima_carga: number | null;
  consumo_km_l_aplicado: number | null;
  litros_esperados: number | null;
  desvio_pct: number | null;
  alerta_desvio: boolean;
  created_at: string;
}

const ORIGIN_BADGE: Record<string, { label: string; cls: string }> = {
  manual: { label: 'Manual', cls: 'bg-emerald-500/20 text-emerald-300' },
  estimado_ia: { label: 'Estimado IA', cls: 'bg-violet-500/20 text-violet-300' },
  promedio_categoria: { label: 'Prom. Categoría', cls: 'bg-amber-500/20 text-amber-300' },
};

export default function CombustiblePage() {
  const [vehiculos, setVehiculos] = useState<VehiculoRow[]>([]);
  const [cargas, setCargas] = useState<CargaRow[]>([]);
  const [editKmL, setEditKmL] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ticketModalUrl, setTicketModalUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [{ data: vData }, { data: cData }] = await Promise.all([
      supabase.from('vehiculos').select('*').order('created_at', { ascending: false }),
      supabase
        .from('cargas_combustible')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100),
    ]);
    setVehiculos((vData as VehiculoRow[]) ?? []);
    setCargas((cData as CargaRow[]) ?? []);
  }, []);

  useEffect(() => {
    void loadData();
    const channel = supabase
      .channel('dashboard-combustible-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cargas_combustible' }, () => {
        void loadData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vehiculos' }, () => {
        void loadData();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadData]);

  async function handleSaveManualConsumption(vehiculoId: string) {
    const val = Number(editKmL[vehiculoId]);
    if (!Number.isFinite(val) || val <= 0) return;
    setBusyId(vehiculoId);
    try {
      await fetch(`${getBackendUrl()}/api/vehicles/${vehiculoId}/consumption`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consumo_km_l: val }),
      });
      await loadData();
    } finally {
      setBusyId(null);
    }
  }

  async function handleReEstimate(vehiculoId: string) {
    setBusyId(vehiculoId);
    try {
      await fetch(`${getBackendUrl()}/api/vehicles/${vehiculoId}/re-estimate`, {
        method: 'POST',
      });
      setTimeout(() => void loadData(), 2000);
    } finally {
      setBusyId(null);
    }
  }

  async function openTicketPhoto(storagePath: string) {
    const cleanPath = storagePath.replace(/^tickets-combustible\//, '');
    const { data } = await supabase.storage
      .from('tickets-combustible')
      .createSignedUrl(cleanPath, 300);
    if (data?.signedUrl) {
      setTicketModalUrl(data.signedUrl);
    }
  }

  const vehMap = new Map(vehiculos.map((v) => [v.id, v]));

  return (
    <div className="space-y-8 p-6">
      <header>
        <h1 className="text-2xl font-bold text-white">Auditoría de Combustible y Flota</h1>
        <p className="text-sm text-slate-400">
          Cruce de litros cargados vs. kilómetros GPS recorridos según consumo urbano estimado por IA
        </p>
      </header>

      {/* Tabla de Cargas de Combustible */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <Fuel className="h-4 w-4 text-amber-400" />
          <h2 className="text-base font-semibold text-white">
            Últimas cargas registradas ({cargas.length})
          </h2>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Vehículo</th>
                <th className="px-4 py-3">Litros / Monto</th>
                <th className="px-4 py-3">Km GPS</th>
                <th className="px-4 py-3">Litros Esperados</th>
                <th className="px-4 py-3">Desvío</th>
                <th className="px-4 py-3">Ticket</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {cargas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Sin cargas de combustible registradas todavía.
                  </td>
                </tr>
              ) : (
                cargas.map((c) => {
                  const v = vehMap.get(c.vehiculo_id);
                  return (
                    <tr key={c.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <p className="font-medium text-white">
                          {v ? `${v.marca} ${v.modelo}` : c.vehiculo_id}
                        </p>
                        <p className="text-slate-400">
                          {c.estacion_nombre ?? c.metodo_pago} •{' '}
                          {new Date(c.created_at).toLocaleTimeString('es-AR')}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-white">
                        <span className="font-semibold">{c.litros} L</span>
                        {c.monto !== null && (
                          <span className="ml-2 text-slate-400">${c.monto}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {c.km_gps_desde_ultima_carga ?? 0} km
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {c.litros_esperados ?? 0} L ({c.consumo_km_l_aplicado ?? '—'} km/l)
                      </td>
                      <td className="px-4 py-3">
                        {c.alerta_desvio ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2.5 py-0.5 font-semibold text-red-300">
                            <AlertTriangle className="h-3 w-3" /> +{c.desvio_pct}%
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-emerald-300">
                            Normal ({c.desvio_pct ?? 0}%)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {c.foto_ticket_url ? (
                          <button
                            type="button"
                            onClick={() => void openTicketPhoto(c.foto_ticket_url!)}
                            className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                          >
                            Ver foto <ExternalLink className="h-3 w-3" />
                          </button>
                        ) : (
                          <span className="text-slate-500">Sin foto</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabla de Vehículos y Consumo Urbano */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-violet-400" />
          <h2 className="text-base font-semibold text-white">
            Flota y Consumo Urbano ({vehiculos.length})
          </h2>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Vehículo</th>
                <th className="px-4 py-3">Tipo / Combustible</th>
                <th className="px-4 py-3">Km GPS</th>
                <th className="px-4 py-3">Origen Consumo</th>
                <th className="px-4 py-3">Consumo (km/l)</th>
                <th className="px-4 py-3">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {vehiculos.map((v) => {
                const badge = ORIGIN_BADGE[v.consumo_origen] ?? ORIGIN_BADGE.promedio_categoria;
                return (
                  <tr key={v.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">
                        {v.marca} {v.modelo} {v.anio ? `(${v.anio})` : ''}
                      </p>
                      <p className="text-slate-500">{v.patente ?? 'Sin patente'}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {v.tipo_vehiculo} • {v.tipo_combustible}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">{v.km_recorridos_gps} km</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-0.5 font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.1"
                          value={editKmL[v.id] ?? (v.consumo_km_l ?? '')}
                          onChange={(e) =>
                            setEditKmL((prev) => ({ ...prev, [v.id]: e.target.value }))
                          }
                          className="w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={busyId === v.id}
                          onClick={() => void handleSaveManualConsumption(v.id)}
                          className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-500 disabled:opacity-50"
                          title="Guardar consumo manual"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => void handleReEstimate(v.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-violet-300 hover:bg-slate-800 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" /> Re-estimar IA
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal simple para ver ticket firmado */}
      {ticketModalUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setTicketModalUrl(null)}
        >
          <div className="max-h-[90vh] max-w-lg overflow-auto rounded-xl border border-slate-700 bg-slate-900 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ticketModalUrl} alt="Ticket de combustible" className="w-full rounded-lg" />
          </div>
        </div>
      )}
    </div>
  );
}
