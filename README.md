# Nora Elecciones (White-Label)

Sistema electoral llave en mano gestionado por el agente IA **Nora** vía WhatsApp Cloud API, con rastreo GPS continuo (PWA única), cruce automático de ubicaciones y geocercas en PostGIS, importación adaptativa de Excel/CSV y auditoría inteligente de combustible.

## Estructura del Monorepo

- `supabase-migrations/`: Migraciones SQL (`0001` a `0009`), funciones PostGIS, políticas RLS, Storage y publicación Realtime.
- `backend-nora/`: API Fastify + Workers asíncronos (Google Cloud Run) para webhook de WhatsApp (200 OK inmediato), ingesta GPS, estimación IA de consumo urbano, OCR de tickets/actas, importador adaptativo y scheduler.
- `web-dashboard/`: Dashboard de comando en tiempo real + PWA única de rastreo GPS (Next.js en Vercel) con MapLibre/OpenStreetMap por defecto.

## Guía Rápida de Clonado y Despliegue por Cliente

Cada partido/cliente opera en una instancia 100% aislada usando sus propias cuentas de **Supabase**, **Google Cloud Run**, **Vercel** y **Meta WhatsApp Cloud API**.

### 1. Clonar y configurar variables de entorno
```bash
cp .env.example .env
```
Completar en `.env` los datos de branding (`APP_CLIENT_NAME`, `APP_AGENT_NAME`, colores, timezone) y las credenciales de Supabase, Meta WhatsApp, IA (Gemini/OpenAI) y Google Cloud.

### 2. Provisionar Base de Datos en Supabase
1. Crear un nuevo proyecto en Supabase.
2. Enlazar el proyecto y aplicar las migraciones limpias:
   ```bash
   supabase link --project-ref <PROJECT_REF> --workdir supabase-migrations
   supabase db push --workdir supabase-migrations
   ```
3. Insertar la fila inicial de configuración en `organizaciones_config` y crear el usuario administrador (`coordinador`) en Supabase Auth + tabla `usuarios`.

### 3. Desplegar Backend (`backend-nora`) en Google Cloud Run
1. Configurar las colas de Cloud Tasks (`nora-whatsapp-webhook`, `nora-background-workers`) y el Cloud Scheduler para `POST /internal/scheduler/dispatch`.
2. Desplegar el contenedor en Cloud Run inyectando las variables de `.env`.
3. Configurar en Meta Developers la URL del webhook (`https://<cloud-run-url>/webhooks/whatsapp`) con `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.

### 4. Desplegar Frontend y PWA (`web-dashboard`) en Vercel
1. Conectar el repositorio apuntando al directorio raíz `web-dashboard`.
2. Cargar las variables `NEXT_PUBLIC_*` en Vercel (por defecto usa `NEXT_PUBLIC_MAP_PROVIDER="maplibre"` con OpenStreetMap, sin requerir clave paga de Mapbox).
3. Desplegar y verificar el acceso al Dashboard (`/mapa`, `/combustible`, `/importador`, `/disparos`) y a la PWA de rastreo (`/track/[token]`).
