'use client';

import { Battery, MapPin, Pause, Play, Radio, Wifi, WifiOff } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchGpsConfig, sendGpsPing, type GpsConfigResponse, type GpsPingRequest } from '@/lib/api';

const clientName = process.env.NEXT_PUBLIC_APP_CLIENT_NAME || 'Nora Elecciones';
const agentName = process.env.NEXT_PUBLIC_APP_AGENT_NAME || 'Nora';

const ROLE_LABELS: Record<string, string> = {
  chofer: 'Chofer / Vehículo',
  puntero: 'Puntero',
  fiscal_general: 'Fiscal General',
  fiscal_mesa: 'Fiscal de Mesa',
  presidente_mesa: 'Presidente de Mesa',
  logistica_refrigerio: 'Logística / Refrigerio',
  coordinador: 'Coordinador',
};

export default function TrackingPwaPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || '';

  const [config, setConfig] = useState<GpsConfigResponse | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);
  const [online, setOnline] = useState(true);
  const [batteryPct, setBatteryPct] = useState<number | null>(null);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('Listo para iniciar');
  const [pendingCount, setPendingCount] = useState<number>(0);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const offlineQueueRef = useRef<GpsPingRequest[]>([]);

  // Registrar Service Worker para soporte offline básico
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  // Estado de red y batería
  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; addEventListener: (e: string, cb: () => void) => void }>;
    };
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((bat) => {
          setBatteryPct(Math.round(bat.level * 100));
          bat.addEventListener('levelchange', () => setBatteryPct(Math.round(bat.level * 100)));
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Cargar configuración de rastreo por token
  useEffect(() => {
    if (!token) return;
    fetchGpsConfig(token)
      .then((cfg) => {
        setConfig(cfg);
        setConfigError(null);
      })
      .catch((err: Error) => {
        setConfigError(err.message);
      });
  }, [token]);

  const flushOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || offlineQueueRef.current.length === 0) return;
    const batch = [...offlineQueueRef.current];
    offlineQueueRef.current = [];
    setPendingCount(0);

    for (const item of batch) {
      try {
        await sendGpsPing(item);
      } catch {
        offlineQueueRef.current.push(item);
      }
    }
    setPendingCount(offlineQueueRef.current.length);
  }, []);

  const captureAndSend = useCallback(() => {
    if (!token || !navigator.geolocation) {
      setStatusMsg('Este dispositivo no soporta geolocalización.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        setAccuracyM(Math.round(accuracy));

        const payload: GpsPingRequest = {
          tracking_token: token,
          lat: latitude,
          lng: longitude,
          precision_m: Math.round(accuracy),
          velocidad_kmh: typeof speed === 'number' && speed >= 0 ? Math.round(speed * 3.6 * 10) / 10 : null,
          rumbo: typeof heading === 'number' && heading >= 0 ? Math.round(heading) : null,
          bateria_pct: batteryPct,
          registrado_at: new Date().toISOString(),
        };

        if (!navigator.onLine) {
          offlineQueueRef.current.push(payload);
          setPendingCount(offlineQueueRef.current.length);
          setStatusMsg('Sin señal: posición guardada en cola local');
          return;
        }

        try {
          await flushOfflineQueue();
          await sendGpsPing(payload);
          setLastSentAt(new Date().toLocaleTimeString('es-AR'));
          setStatusMsg('Ubicación enviada correctamente');
        } catch {
          offlineQueueRef.current.push(payload);
          setPendingCount(offlineQueueRef.current.length);
          setStatusMsg('Reintentando envío en el próximo ciclo...');
        }
      },
      (geoErr) => {
        setStatusMsg(`Error GPS: ${geoErr.message}`);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  }, [batteryPct, flushOfflineQueue, token]);

  useEffect(() => {
    if (!tracking || !config) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    captureAndSend();
    timerRef.current = setInterval(captureAndSend, Math.max(5, config.intervalo_sec) * 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [tracking, config, captureAndSend]);

  if (configError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
        <div className="max-w-sm rounded-2xl border border-red-800 bg-slate-900 p-6 text-center">
          <h1 className="text-lg font-bold text-red-400">Enlace inválido</h1>
          <p className="mt-2 text-sm text-slate-300">{configError}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-between bg-slate-950 p-5">
      <div>
        <header className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {clientName} • {agentName}
            </p>
            <h1 className="text-lg font-bold text-white">
              {config ? config.nombre_completo : 'Cargando perfil...'}
            </h1>
            {config && (
              <span className="mt-1 inline-block rounded-full bg-brand/20 px-2.5 py-0.5 text-xs font-medium text-blue-300">
                {ROLE_LABELS[config.rol] ?? config.rol} • cada {config.intervalo_sec}s
              </span>
            )}
          </div>
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-full ${
              tracking ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Radio className={tracking ? 'h-5 w-5 animate-pulse' : 'h-5 w-5'} />
          </div>
        </header>

        <section className="mt-4 grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-center">
            {online ? (
              <Wifi className="mx-auto h-5 w-5 text-emerald-400" />
            ) : (
              <WifiOff className="mx-auto h-5 w-5 text-amber-400" />
            )}
            <p className="mt-1 text-xs text-slate-400">Red</p>
            <p className="text-sm font-semibold text-white">{online ? 'Online' : 'Offline'}</p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-center">
            <Battery className="mx-auto h-5 w-5 text-blue-400" />
            <p className="mt-1 text-xs text-slate-400">Batería</p>
            <p className="text-sm font-semibold text-white">
              {batteryPct !== null ? `${batteryPct}%` : '—'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-center">
            <MapPin className="mx-auto h-5 w-5 text-violet-400" />
            <p className="mt-1 text-xs text-slate-400">Precisión</p>
            <p className="text-sm font-semibold text-white">
              {accuracyM !== null ? `±${accuracyM}m` : '—'}
            </p>
          </div>
        </section>

        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-300">
          <p className="font-medium text-white">{statusMsg}</p>
          {lastSentAt && <p className="mt-1 text-xs text-slate-400">Último envío: {lastSentAt}</p>}
          {pendingCount > 0 && (
            <p className="mt-1 text-xs text-amber-400">
              Pendientes en cola offline: {pendingCount}
            </p>
          )}
        </div>
      </div>

      <div className="mt-8 pb-4">
        <button
          type="button"
          disabled={!config}
          onClick={() => setTracking((prev) => !prev)}
          className={`flex w-full items-center justify-center gap-3 rounded-2xl px-6 py-5 text-lg font-bold text-white shadow-lg transition disabled:opacity-50 ${
            tracking
              ? 'bg-amber-600 hover:bg-amber-500'
              : 'bg-emerald-600 hover:bg-emerald-500'
          }`}
        >
          {tracking ? (
            <>
              <Pause className="h-6 w-6" /> Pausar recorrido
            </>
          ) : (
            <>
              <Play className="h-6 w-6" /> Iniciar recorrido GPS
            </>
          )}
        </button>
        <p className="mt-3 text-center text-xs text-slate-500">
          Mantené esta pestaña abierta durante tu turno para que {agentName} registre tu posición.
        </p>
      </div>
    </main>
  );
}
