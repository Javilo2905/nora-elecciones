const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8080').replace(
  /\/$/,
  ''
);

export interface GpsConfigResponse {
  usuario_id: string;
  nombre_completo: string;
  rol: string;
  intervalo_sec: number;
}

export interface GpsPingRequest {
  tracking_token: string;
  lat: number;
  lng: number;
  precision_m?: number | null;
  velocidad_kmh?: number | null;
  rumbo?: number | null;
  bateria_pct?: number | null;
  registrado_at?: string;
}

export async function fetchGpsConfig(token: string): Promise<GpsConfigResponse> {
  const res = await fetch(`${BACKEND_URL}/api/gps/config/${encodeURIComponent(token)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Enlace de rastreo inválido o inactivo');
  }
  return res.json() as Promise<GpsConfigResponse>;
}

export async function sendGpsPing(payload: GpsPingRequest): Promise<void> {
  const res = await fetch(`${BACKEND_URL}/api/gps/ping`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Error enviando posición GPS (${res.status})`);
  }
}

export function getBackendUrl(): string {
  return BACKEND_URL;
}
