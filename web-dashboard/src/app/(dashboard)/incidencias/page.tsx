'use client';

import { AlertTriangle, CheckCircle2, FileCheck2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase-client';

interface IncidenteRow {
  id: string;
  tipo: string;
  prioridad: string;
  descripcion: string;
  estado: 'abierto' | 'en_curso' | 'resuelto';
  created_at: string;
}

interface ActaRow {
  id: string;
  mesa_id: string;
  escuela_id: string;
  foto_url: string;
  validada: boolean;
  created_at: string;
}

export default function IncidenciasPage() {
  const [incidentes, setIncidentes] = useState<IncidenteRow[]>([]);
  const [actas, setActas] = useState<ActaRow[]>([]);
  const [estadoFilter, setEstadoFilter] = useState<string>('todos');

  const loadData = useCallback(async () => {
    const [{ data: incData }, { data: actData }] = await Promise.all([
      supabase.from('incidentes').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('actas').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    setIncidentes((incData as IncidenteRow[]) ?? []);
    setActas((actData as ActaRow[]) ?? []);
  }, []);

  useEffect(() => {
    void loadData();
    const channel = supabase
      .channel('dashboard-incidencias-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'incidentes' }, () => {
        void loadData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'actas' }, () => {
        void loadData();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadData]);

  async function updateIncidenteEstado(id: string, estado: 'en_curso' | 'resuelto') {
    await supabase
      .from('incidentes')
      .update({
        estado,
        resuelto_at: estado === 'resuelto' ? new Date().toISOString() : null,
      })
      .eq('id', id);
    await loadData();
  }

  async function validateActa(id: string) {
    await supabase
      .from('actas')
      .update({ validada: true, validada_at: new Date().toISOString() })
      .eq('id', id);
    await loadData();
  }

  const filteredIncidentes =
    estadoFilter === 'todos' ? incidentes : incidentes.filter((i) => i.estado === estadoFilter);

  return (
    <div className="space-y-8 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Incidencias y Actas de Escrutinio</h1>
          <p className="text-sm text-slate-400">
            Seguimiento en vivo de alertas operativas y validación de actas recibidas por Nora
          </p>
        </div>

        <select
          value={estadoFilter}
          onChange={(e) => setEstadoFilter(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
        >
          <option value="todos">Todos los estados</option>
          <option value="abierto">Abiertos</option>
          <option value="en_curso">En curso</option>
          <option value="resuelto">Resueltos</option>
        </select>
      </header>

      {/* Panel de incidentes */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          <h2 className="text-base font-semibold text-white">
            Incidentes ({filteredIncidentes.length})
          </h2>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Tipo / Prioridad</th>
                <th className="px-4 py-3">Descripción</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filteredIncidentes.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                    Sin incidentes para el filtro seleccionado.
                  </td>
                </tr>
              ) : (
                filteredIncidentes.map((inc) => (
                  <tr key={inc.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold uppercase text-amber-300">{inc.tipo}</p>
                      <p className="text-slate-500">Prioridad: {inc.prioridad}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{inc.descripcion}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-slate-200">
                        {inc.estado}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        {inc.estado === 'abierto' && (
                          <button
                            type="button"
                            onClick={() => void updateIncidenteEstado(inc.id, 'en_curso')}
                            className="rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
                          >
                            Tomar
                          </button>
                        )}
                        {inc.estado !== 'resuelto' && (
                          <button
                            type="button"
                            onClick={() => void updateIncidenteEstado(inc.id, 'resuelto')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                          >
                            Resolver
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabla de actas */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <FileCheck2 className="h-4 w-4 text-emerald-400" />
          <h2 className="text-base font-semibold text-white">Actas recibidas ({actas.length})</h2>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Mesa</th>
                <th className="px-4 py-3">Recibida</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {actas.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                    Todavía no se recibieron actas de escrutinio.
                  </td>
                </tr>
              ) : (
                actas.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-medium text-white">{a.mesa_id}</td>
                    <td className="px-4 py-3 text-slate-300">
                      {new Date(a.created_at).toLocaleTimeString('es-AR')}
                    </td>
                    <td className="px-4 py-3">
                      {a.validada ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Validada
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-amber-300">
                          Pendiente
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {!a.validada && (
                        <button
                          type="button"
                          onClick={() => void validateActa(a.id)}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                        >
                          Validar acta
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
