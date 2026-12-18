'use client';

import { Car, Check, GitCompareArrows, School } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase-client';

type TabKey = 'cruces' | 'visitas' | 'viajes';

interface CruceRow {
  id: string;
  actor_a_id: string;
  actor_b_id: string;
  escuela_id: string | null;
  distancia_min_m: number | null;
  inicio_at: string;
  fin_at: string | null;
  duracion_seg: number | null;
  motivo: string | null;
  origen_motivo: string;
}

interface VisitaRow {
  id: string;
  usuario_id: string;
  escuela_id: string;
  rol: string;
  inicio_at: string;
  fin_at: string | null;
  duracion_seg: number | null;
  confirmada: boolean;
  motivo: string | null;
}

interface ViajeRow {
  id: string;
  puntero_id: string;
  vehiculo_id: string | null;
  escuela_destino_id: string | null;
  hora_recogida_at: string | null;
  hora_llegada_escuela_at: string | null;
  cant_electores: number;
  estado: string;
  created_at: string;
}

const MOTIVOS_RAPIDOS = [
  'reposicion_boletas',
  'entrega_refrigerio',
  'visita_control',
  'traslado_electores',
  'asistencia_mesa',
];

export default function CrucesPage() {
  const [tab, setTab] = useState<TabKey>('cruces');
  const [cruces, setCruces] = useState<CruceRow[]>([]);
  const [visitas, setVisitas] = useState<VisitaRow[]>([]);
  const [viajes, setViajes] = useState<ViajeRow[]>([]);
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [schoolNames, setSchoolNames] = useState<Record<string, string>>({});
  const [editingMotivo, setEditingMotivo] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    const [
      { data: cData },
      { data: vData },
      { data: trData },
      { data: uData },
      { data: sData },
    ] = await Promise.all([
      supabase
        .from('cruces_interacciones')
        .select('*')
        .order('inicio_at', { ascending: false })
        .limit(100),
      supabase
        .from('visitas_escuelas')
        .select('*')
        .order('inicio_at', { ascending: false })
        .limit(100),
      supabase.from('viajes').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('usuarios').select('id, nombre_completo, rol'),
      supabase.from('escuelas').select('id, nombre'),
    ]);

    setCruces((cData as CruceRow[]) ?? []);
    setVisitas((vData as VisitaRow[]) ?? []);
    setViajes((trData as ViajeRow[]) ?? []);

    const uMap: Record<string, string> = {};
    for (const u of uData ?? []) uMap[u.id] = `${u.nombre_completo} (${u.rol})`;
    setUserNames(uMap);

    const sMap: Record<string, string> = {};
    for (const s of sData ?? []) sMap[s.id] = s.nombre;
    setSchoolNames(sMap);
  }, []);

  useEffect(() => {
    void loadData();
    const channel = supabase
      .channel('dashboard-cruces-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cruces_interacciones' }, () => {
        void loadData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'visitas_escuelas' }, () => {
        void loadData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'viajes' }, () => {
        void loadData();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadData]);

  async function saveCruceMotivo(id: string) {
    const motivo = editingMotivo[id]?.trim();
    if (!motivo) return;
    await supabase
      .from('cruces_interacciones')
      .update({ motivo, origen_motivo: 'dashboard' })
      .eq('id', id);
    await loadData();
  }

  async function saveVisitaMotivo(id: string) {
    const motivo = editingMotivo[id]?.trim();
    if (!motivo) return;
    await supabase.from('visitas_escuelas').update({ motivo }).eq('id', id);
    await loadData();
  }

  return (
    <div className="p-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Cruces, Visitas y Viajes</h1>
          <p className="text-sm text-slate-400">
            Auditoría automática PostGIS en tiempo real (encuentros, check-in en escuelas y traslados)
          </p>
        </div>

        <div className="flex gap-2 rounded-xl border border-slate-800 bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setTab('cruces')}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              tab === 'cruces' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <GitCompareArrows className="h-4 w-4" /> Cruces ({cruces.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('visitas')}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              tab === 'visitas' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <School className="h-4 w-4" /> Visitas Escuelas ({visitas.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('viajes')}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              tab === 'viajes' ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Car className="h-4 w-4" /> Viajes ({viajes.length})
          </button>
        </div>
      </header>

      {tab === 'cruces' && (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Actores</th>
                <th className="px-4 py-3">Escuela</th>
                <th className="px-4 py-3">Inicio / Fin</th>
                <th className="px-4 py-3">Duración</th>
                <th className="px-4 py-3">Motivo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {cruces.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Todavía no se registraron cruces automáticos.
                  </td>
                </tr>
              ) : (
                cruces.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">{userNames[c.actor_a_id] ?? c.actor_a_id}</p>
                      <p className="text-slate-400">↔ {userNames[c.actor_b_id] ?? c.actor_b_id}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {c.escuela_id ? (schoolNames[c.escuela_id] ?? c.escuela_id) : 'En vía pública'}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      <div>{new Date(c.inicio_at).toLocaleTimeString('es-AR')}</div>
                      <div className="text-slate-500">
                        {c.fin_at ? new Date(c.fin_at).toLocaleTimeString('es-AR') : 'En curso...'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {c.duracion_seg !== null ? `${c.duracion_seg}s` : 'Activo'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <select
                          value={editingMotivo[c.id] ?? c.motivo ?? ''}
                          onChange={(e) =>
                            setEditingMotivo((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                        >
                          <option value="">Sin motivo</option>
                          {MOTIVOS_RAPIDOS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void saveCruceMotivo(c.id)}
                          className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-500"
                          title="Guardar motivo"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'visitas' && (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Usuario</th>
                <th className="px-4 py-3">Escuela</th>
                <th className="px-4 py-3">Check-in / Check-out</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Motivo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {visitas.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Sin visitas a escuelas registradas.
                  </td>
                </tr>
              ) : (
                visitas.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium text-white">
                      {userNames[v.usuario_id] ?? v.usuario_id}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {schoolNames[v.escuela_id] ?? v.escuela_id}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {new Date(v.inicio_at).toLocaleTimeString('es-AR')} —{' '}
                      {v.fin_at ? new Date(v.fin_at).toLocaleTimeString('es-AR') : 'En escuela'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          v.confirmada
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {v.confirmada ? 'Confirmada' : 'Cruce rápido / Abierta'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingMotivo[v.id] ?? v.motivo ?? ''}
                          onChange={(e) =>
                            setEditingMotivo((prev) => ({ ...prev, [v.id]: e.target.value }))
                          }
                          placeholder="Ej: entrega refrigerio"
                          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void saveVisitaMotivo(v.id)}
                          className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-500"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'viajes' && (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Puntero</th>
                <th className="px-4 py-3">Escuela Destino</th>
                <th className="px-4 py-3">Electores</th>
                <th className="px-4 py-3">Recogida / Llegada</th>
                <th className="px-4 py-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {viajes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Sin viajes registrados.
                  </td>
                </tr>
              ) : (
                viajes.map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium text-white">
                      {userNames[tr.puntero_id] ?? tr.puntero_id}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {tr.escuela_destino_id
                        ? (schoolNames[tr.escuela_destino_id] ?? tr.escuela_destino_id)
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-300">{tr.cant_electores}</td>
                    <td className="px-4 py-3 text-slate-300">
                      {tr.hora_recogida_at
                        ? new Date(tr.hora_recogida_at).toLocaleTimeString('es-AR')
                        : 'Pend.'}{' '}
                      →{' '}
                      {tr.hora_llegada_escuela_at
                        ? new Date(tr.hora_llegada_escuela_at).toLocaleTimeString('es-AR')
                        : 'Pend.'}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-blue-500/20 px-2 py-0.5 text-[11px] font-medium text-blue-300">
                        {tr.estado}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
