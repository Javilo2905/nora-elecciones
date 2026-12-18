'use client';

import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getBackendUrl } from '@/lib/api';
import { supabase } from '@/lib/supabase-client';

interface PreviewResponse {
  importacion_id: string;
  tipo_entidad: 'usuarios' | 'vehiculos' | 'escuelas_mesas';
  headers: string[];
  target_fields: string[];
  suggested_mapping: Record<string, string | null>;
  total_rows: number;
  sample_rows: Array<Record<string, string>>;
}

interface ConfirmResponse {
  importacion_id: string;
  estado: string;
  total_filas: number;
  filas_importadas: number;
  filas_parciales: number;
  filas_error: number;
  detalle_faltantes: Array<{ fila: number; motivo: string; faltantes?: string[] }>;
}

interface ImportHistoryRow {
  id: string;
  tipo_entidad: string;
  modo: string;
  estado: string;
  total_filas: number;
  filas_importadas: number;
  filas_parciales: number;
  filas_error: number;
  created_at: string;
}

export default function ImportadorPage() {
  const [tipoEntidad, setTipoEntidad] = useState<'usuarios' | 'vehiculos' | 'escuelas_mesas'>('usuarios');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [modoParcial, setModoParcial] = useState(true);
  const [confirmResult, setConfirmResult] = useState<ConfirmResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ImportHistoryRow[]>([]);

  const loadHistory = useCallback(async () => {
    const { data } = await supabase
      .from('importaciones_excel')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(25);
    setHistory((data as ImportHistoryRow[]) ?? []);
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function handleUploadPreview(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setConfirmResult(null);
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('tipo_entidad', tipoEntidad);
      formData.append('file', file);

      const res = await fetch(`${getBackendUrl()}/api/imports/preview`, {
        method: 'POST',
        body: formData,
      });
      const json = (await res.json()) as PreviewResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Error procesando archivo');
      setPreview(json);
      setMapping(json.suggested_mapping);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmImport() {
    if (!preview) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${getBackendUrl()}/api/imports/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          importacion_id: preview.importacion_id,
          tipo_entidad: preview.tipo_entidad,
          mapeo_columnas: mapping,
          modo_parcial: modoParcial,
        }),
      });
      const json = (await res.json()) as ConfirmResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Error confirmando importación');
      setConfirmResult(json);
      setPreview(null);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Importación Dual Excel / CSV</h1>
          <p className="text-sm text-slate-400">
            Descargá la plantilla oficial o subí cualquier archivo propio con mapeo adaptativo IA
          </p>
        </div>

        <a
          href={`${getBackendUrl()}/api/imports/template`}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
        >
          <Download className="h-4 w-4" /> Descargar plantilla oficial (.xlsx)
        </a>
      </header>

      {/* Subida para preview */}
      <form
        onSubmit={handleUploadPreview}
        className="rounded-xl border border-slate-800 bg-slate-900 p-5"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Tipo de datos a importar
            </label>
            <select
              value={tipoEntidad}
              onChange={(e) =>
                setTipoEntidad(e.target.value as 'usuarios' | 'vehiculos' | 'escuelas_mesas')
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="usuarios">Personas / Roles</option>
              <option value="vehiculos">Vehículos (consumo IA automático)</option>
              <option value="escuelas_mesas">Escuelas y Mesas</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Archivo Excel (.xlsx) o CSV
            </label>
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-300"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={!file || loading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {loading ? 'Analizando...' : 'Analizar y mapear columnas'}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-800 bg-red-950/60 p-3 text-xs text-red-200">
            {error}
          </div>
        )}
      </form>

      {/* Vista previa editable del mapeo */}
      {preview && (
        <section className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Mapeo sugerido ({preview.total_rows} filas detectadas)
              </h2>
              <p className="text-xs text-slate-400">
                Verificá o corregí a qué campo interno corresponde cada columna de tu archivo
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={modoParcial}
                onChange={(e) => setModoParcial(e.target.checked)}
              />
              Permitir guardado en modo parcial (registrar campos faltantes sin bloquear)
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {preview.headers.map((header) => (
              <div
                key={header}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs"
              >
                <span className="truncate font-medium text-slate-200">{header}</span>
                <select
                  value={mapping[header] ?? ''}
                  onChange={(e) =>
                    setMapping((prev) => ({
                      ...prev,
                      [header]: e.target.value || null,
                    }))
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                >
                  <option value="">(Ignorar)</option>
                  {preview.target_fields.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Muestra de 5 filas */}
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400">
                <tr>
                  {preview.headers.map((h) => (
                    <th key={h} className="px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {preview.sample_rows.map((row, idx) => (
                  <tr key={idx}>
                    {preview.headers.map((h) => (
                      <td key={h} className="px-3 py-2 text-slate-300">
                        {row[h] || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" /> Confirmar e importar
            </button>
          </div>
        </section>
      )}

      {/* Resultado de confirmación */}
      {confirmResult && (
        <section className="rounded-xl border border-emerald-800 bg-emerald-950/30 p-5 text-xs">
          <h3 className="text-sm font-semibold text-emerald-300">
            Importación finalizada ({confirmResult.estado})
          </h3>
          <p className="mt-1 text-slate-300">
            Importadas: <strong>{confirmResult.filas_importadas}</strong> /{' '}
            {confirmResult.total_filas} • Parciales: <strong>{confirmResult.filas_parciales}</strong>{' '}
            • Errores: <strong>{confirmResult.filas_error}</strong>
          </p>
          {confirmResult.detalle_faltantes.length > 0 && (
            <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-slate-400">
              {confirmResult.detalle_faltantes.map((d, i) => (
                <li key={i}>
                  Fila {d.fila}: {d.motivo}{' '}
                  {d.faltantes?.length ? `(faltan: ${d.faltantes.join(', ')})` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Historial de importaciones */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-blue-400" />
          <h2 className="text-base font-semibold text-white">Historial de importaciones</h2>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Entidad</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Importadas / Parciales / Errores</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                    Aún no se realizaron importaciones.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3 text-slate-300">
                      {new Date(h.created_at).toLocaleString('es-AR')}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">{h.tipo_entidad}</td>
                    <td className="px-4 py-3 text-slate-300">{h.estado}</td>
                    <td className="px-4 py-3 text-slate-300">
                      {h.filas_importadas} / {h.filas_parciales} / {h.filas_error} (de {h.total_filas})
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
