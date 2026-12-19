'use client';

import maplibregl from 'maplibre-gl';
import { useEffect, useRef } from 'react';

export interface MapActor {
  id: string;
  nombre_completo: string;
  rol: string;
  lat: number;
  lng: number;
  ultima_conexion_at: string | null;
}

export interface MapSchool {
  id: string;
  nombre: string;
  lat: number;
  lng: number;
  radio_geocerca_m: number;
}

const ROLE_COLORS: Record<string, string> = {
  chofer: '#3b82f6',
  puntero: '#f59e0b',
  fiscal_general: '#a855f7',
  fiscal_mesa: '#10b981',
  presidente_mesa: '#06b6d4',
  logistica_refrigerio: '#ec4899',
  coordinador: '#f8fafc',
};

const ENV_LAT = process.env.NEXT_PUBLIC_DEFAULT_MAP_LAT
  ? Number(process.env.NEXT_PUBLIC_DEFAULT_MAP_LAT)
  : null;
const ENV_LNG = process.env.NEXT_PUBLIC_DEFAULT_MAP_LNG
  ? Number(process.env.NEXT_PUBLIC_DEFAULT_MAP_LNG)
  : null;
const ENV_ZOOM = process.env.NEXT_PUBLIC_DEFAULT_MAP_ZOOM
  ? Number(process.env.NEXT_PUBLIC_DEFAULT_MAP_ZOOM)
  : null;

// Vista inicial neutra (Argentina) hasta que el GPS real o los actores/escuelas centren el mapa
const FALLBACK_LAT = ENV_LAT ?? -38.4161;
const FALLBACK_LNG = ENV_LNG ?? -63.6167;
const FALLBACK_ZOOM = ENV_ZOOM ?? 4;

export function LiveMap({
  actors,
  schools,
}: {
  actors: MapActor[];
  schools: MapSchool[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const hasCenteredOnGpsRef = useRef(false);
  const hasFittedDataRef = useRef(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '© OpenStreetMap contributors',
          },
        },
        layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
      },
      center: [FALLBACK_LNG, FALLBACK_LAT],
      zoom: FALLBACK_ZOOM,
    });

    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showAccuracyCircle: true,
    });
    map.addControl(geolocate, 'top-right');

    geolocate.on('geolocate', () => {
      hasCenteredOnGpsRef.current = true;
    });

    map.on('load', () => {
      if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        geolocate.trigger();
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Actualizar marcadores de escuelas y actores en vivo
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    // Escuelas
    for (const esc of schools) {
      const el = document.createElement('div');
      el.className =
        'flex h-7 w-7 items-center justify-center rounded-md border-2 border-white bg-indigo-700 text-[11px] font-bold text-white shadow-md';
      el.textContent = 'E';
      el.title = `${esc.nombre} (Geocerca ${esc.radio_geocerca_m}m)`;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([esc.lng, esc.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 16 }).setHTML(
            `<div style="color:#0f172a;font-size:12px;"><strong>${esc.nombre}</strong><br/>Geocerca: ${esc.radio_geocerca_m} m</div>`
          )
        )
        .addTo(map);
      markersRef.current.push(marker);
    }

    // Actores GPS
    for (const actor of actors) {
      const color = ROLE_COLORS[actor.rol] ?? '#94a3b8';
      const el = document.createElement('div');
      el.style.width = '16px';
      el.style.height = '16px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = color;
      el.style.border = '2px solid #ffffff';
      el.style.boxShadow = '0 0 8px rgba(0,0,0,0.45)';

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([actor.lng, actor.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 12 }).setHTML(
            `<div style="color:#0f172a;font-size:12px;"><strong>${actor.nombre_completo}</strong><br/>Rol: ${actor.rol}<br/>Últ. señal: ${
              actor.ultima_conexion_at ? new Date(actor.ultima_conexion_at).toLocaleTimeString('es-AR') : '—'
            }</div>`
          )
        )
        .addTo(map);
      markersRef.current.push(marker);
    }

    // Si hay actores o escuelas y todavía no se centró por GPS, ajustar encuadre a los datos reales
    if (!hasCenteredOnGpsRef.current && !hasFittedDataRef.current) {
      const points: [number, number][] = [
        ...schools.map((s): [number, number] => [s.lng, s.lat]),
        ...actors.map((a): [number, number] => [a.lng, a.lat]),
      ];
      if (points.length === 1) {
        map.flyTo({ center: points[0], zoom: 14 });
        hasFittedDataRef.current = true;
      } else if (points.length > 1) {
        const bounds = new maplibregl.LngLatBounds(points[0], points[0]);
        for (const pt of points.slice(1)) bounds.extend(pt);
        map.fitBounds(bounds, { padding: 60, maxZoom: 15 });
        hasFittedDataRef.current = true;
      }
    }
  }, [actors, schools]);

  return <div ref={containerRef} className="h-full w-full rounded-xl border border-slate-800" />;
}
