'use client';

import { AlertTriangle, Car, School, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LiveMap, type MapActor, type MapSchool } from '@/components/map/LiveMap';
import { supabase } from '@/lib/supabase-client';

const FILTER_ROLES = [
  { key: 'chofer', label: 'Choferes', color: 'bg-blue-500' },
  { key: 'puntero', label: 'Punteros', color: 'bg-amber-500' },
  { key: 'fiscal_general', label: 'Fiscales Gral.', color: 'bg-purple-500' },
  { key: 'fiscal_mesa', label: 'Fiscales Mesa', color: 'bg-emerald-500' },
  { key: 'presidente_mesa', label: 'Pres. Mesa', color: 'bg-cyan-500' },
  { key: 'logistica_refrigerio', label: 'Logística', color: 'bg-pink-500' },
] as const;

interface ActiveIncident {
  id: string;
  tipo: string;
  prioridad: string;
  descripcion: string;
  created_at: string;
}

function parseGeoPoint(raw: unknown): { lat: number; lng: number } | null {
  if (!raw) return null;
  if (typeof raw === 'object' && raw !== null && 'coordinates' in raw) {
    const coords = (raw as { coordinates: unknown }).coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      return { lng: Number(coords[0]), lat: Number(coords[1]) };
    }
  }
  if (typeof raw === 'string') {
    const match = raw.match(/POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
    if (match) return { lng: Number(match[1]), lat: Number(match[2]) };
  }
  return null;
}

export default function LiveMapPage() {
  const [actors, setActors] = useState<MapActor[]>([]);
  const [schools, setSchools] = useState<MapSchool[]>([]);
  const [incidents, setIncidents] = useState<ActiveIncident[]>([]);
  const [vehicleCount, setVehicleCount] = useState(0);
  const [selectedRoles, setSelectedRoles] = useState<Set<string>>(
    () => new Set(FILTER_ROLES.map((r) => r.key))
  );

  const loadInitialData = useCallback(async () => {
    const [{ data: usersData }, { data: schoolsData }, { data: incData }, { count: vehCount }] =
      await Promise.all([
        supabase
          .from('usuarios')
          .select('id, nombre_completo, rol, ultima_posicion, ultima_conexion_at')
          .eq('activo', true)
          .not('ultima_posicion', 'is', null),
        supabase
          .from('escuelas')
          .select('id, nombre, ubicacion, radio_geocerca_m')
          .eq('activa', true),
        supabase
          .from('incidentes')
          .select('id, tipo, prioridad, descripcion, created_at')
          .in('estado', ['abierto', 'en_curso'])
          .order('created_at', { ascending: false })
          .limit(10),
        supabase.from('vehiculos').select('id', { count: 'exact', head: true }).eq('activo', true),
      ]);

    const parsedActors: MapActor[] = [];
    for (const u of usersData ?? []) {
      const pt = parseGeoPoint(u.ultima_posicion);
      if (pt) {
        parsedActors.push({
          id: u.id,
          nombre_completo: u.nombre_completo,
          rol: u.rol,
          lat: pt.lat,
          lng: pt.lng,
          ultima_conexion_at: u.ultima_conexion_at,
        });
      }
    }
    setActors(parsedActors);

    const parsedSchools: MapSchool[] = [];
    for (const s of schoolsData ?? []) {
      const pt = parseGeoPoint(s.ubicacion);
      if (pt) {
        parsedSchools.push({
          id: s.id,
          nombre: s.nombre,
          lat: pt.lat,
          lng: pt.lng,
          radio_geocerca_m: s.radio_geocerca_m,
        });
      }
    }
    setSchools(parsedSchools);
    setIncidents((incData as ActiveIncident[]) ?? []);
    setVehicleCount(vehCount ?? 0);
  }, []);

  useEffect(() => {
    void loadInitialData();

    const channel = supabase
      .channel('dashboard-live-map')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'usuarios' }, () => {
        void loadInitialData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vehiculos' }, () => {
        void loadInitialData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'escuelas' }, () => {
        void loadInitialData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'incidentes' }, () => {
        void loadInitialData();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadInitialData]);

  const filteredActors = useMemo(
    () => actors.filter((a) => selectedRoles.has(a.rol)),
    [actors, selectedRoles]
  );

  function toggleRole(roleKey: string) {
    setSelectedRoles((prev) => {
      const next = new Set(prev);
      if (next.has(roleKey)) next.delete(roleKey);
      else next.add(roleKey);
      return next;
    });
  }

  return (
    <div className="flex h-screen flex-col p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Mapa Operativo en Vivo</h1>
          <p className="text-xs text-slate-400">
            MapLibre GL + OpenStreetMap • Actualización en tiempo real (Supabase Realtime)
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
            <Users className="h-4 w-4 text-emerald-400" />
            <span>{filteredActors.length} actores GPS</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
            <Car className="h-4 w-4 text-blue-400" />
            <span>{vehicleCount} vehículos</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
            <School className="h-4 w-4 text-indigo-400" />
            <span>{schools.length} escuelas</span>
          </div>
        </div>
      </header>

      {/* Filtros por rol */}
      <div className="mb-3 flex flex-wrap gap-2">
        {FILTER_ROLES.map((r) => {
          const active = selectedRoles.has(r.key);
          return (
            <button
              key={r.key}
              type="button"
              onClick={() => toggleRole(r.key)}
              className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition ${
                active
                  ? 'border-slate-600 bg-slate-800 text-white'
                  : 'border-slate-800 bg-slate-950 text-slate-500'
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${r.color}`} />
              {r.label}
            </button>
          );
        })}
      </div>

      {/* Mapa + Panel lateral de alertas activas */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-4">
        <div className="min-h-[420px] lg:col-span-3">
          <LiveMap actors={filteredActors} schools={schools} />
        </div>

        <aside className="flex flex-col rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Alertas activas ({incidents.length})</h2>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto">
            {incidents.length === 0 ? (
              <p className="text-xs text-slate-500">Sin alertas abiertas en este momento.</p>
            ) : (
              incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase text-amber-400">{inc.tipo}</span>
                    <span className="text-slate-500">
                      {new Date(inc.created_at).toLocaleTimeString('es-AR')}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-300">{inc.descripcion}</p>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
