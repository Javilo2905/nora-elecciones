'use client';

import { CalendarClock, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getBackendUrl } from '@/lib/api';
import { supabase } from '@/lib/supabase-client';

const ALL_ROLES = [
  'chofer',
  'puntero',
  'fiscal_general',
  'fiscal_mesa',
  'presidente_mesa',
  'logistica_refrigerio',
] as const;

interface DispatchRow {
  id: string;
  nombre_campana: string;
  roles_objetivo: string[];
  programado_para: string;
  estado: string;
  total_destinatarios: number;
  enviados_ok: number;
  enviados_error: number;
  created_at: string;
}

export default function DisparosPage() {
  const [dispatches, setDispatches] = useState<DispatchRow[]>([]);
  const [nombreCampana, setNombreCampana] = useState('Inicio de Jornada 07:30');
  const [programadoPara, setProgramadoPara] = useState('');
  const [roles, setRoles] = useState<Set<string>>(() => new Set(ALL_ROLES));
  const [saving, setSaving] = useState(false);

  const loadDispatches = useCallback(async () => {
    const { data } = await supabase
      .from('disparos_programados')
      .select('*')
      .order('programado_para', { ascending: false });
    setDispatches((data as DispatchRow[]) ?? []);
  }, []);

  useEffect(() => {
    void loadDispatches();
  }, [loadDispatches]);

  function toggleRole(r: string) {
    setRoles((prev) => {
      const next = new Set(prev);
      if (next.has(r)) next.delete(r);
      else next.add(r);
      return next;
    });
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!programadoPara || roles.size === 0) return;
    setSaving(true);
    try {
      await fetch(`${getBackendUrl()}/api/scheduler/dispatches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre_campana: nombreCampana,
          roles_objetivo: Array.from(roles),
          programado_para: new Date(programadoPara).toISOString(),
        }),
      });
      await loadDispatches();
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel(id: string) {
    await fetch(`${getBackendUrl()}/api/scheduler/dispatches/${id}`, { method: 'DELETE' });
    await loadDispatches();
  }

  return (
    <div className="space-y-8 p-6">
      <header>
        <h1 className="text-2xl font-bold text-white">Disparos Programados de Enlaces GPS</h1>
        <p className="text-sm text-slate-400">
          Programá el envío automático por WhatsApp del enlace único de la PWA a todos los actores
        </p>
      </header>

      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Nombre de campaña
            </label>
            <input
              type="text"
              required
              value={nombreCampana}
              onChange={(e) => setNombreCampana(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Fecha y hora de disparo
            </label>
            <input
              type="datetime-local"
              required
              value={programadoPara}
              onChange={(e) => setProgramadoPara(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-slate-300">Roles destinatarios</p>
          <div className="flex flex-wrap gap-2">
            {ALL_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => toggleRole(r)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  roles.has(r)
                    ? 'border-brand bg-brand/20 text-blue-200'
                    : 'border-slate-800 bg-slate-950 text-slate-500'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          <Send className="h-4 w-4" /> {saving ? 'Programando...' : 'Programar disparo'}
        </button>
      </form>

      <section>
        <div className="mb-3 flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-blue-400" />
          <h2 className="text-base font-semibold text-white">
            Campañas programadas ({dispatches.length})
          </h2>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Campaña</th>
                <th className="px-4 py-3">Programado para</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Progreso (OK / Error)</th>
                <th className="px-4 py-3">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {dispatches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No hay disparos programados todavía.
                  </td>
                </tr>
              ) : (
                dispatches.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">{d.nombre_campana}</p>
                      <p className="text-slate-500">{d.roles_objetivo.join(', ')}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {new Date(d.programado_para).toLocaleString('es-AR')}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-slate-200">
                        {d.estado}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {d.enviados_ok} OK / {d.enviados_error} err (de {d.total_destinatarios})
                    </td>
                    <td className="px-4 py-3">
                      {d.estado === 'programado' && (
                        <button
                          type="button"
                          onClick={() => void handleCancel(d.id)}
                          className="inline-flex items-center gap-1 text-red-400 hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Cancelar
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
