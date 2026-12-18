import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  // Identidad white-label
  APP_CLIENT_NAME: z.string().default('Frente Electoral'),
  APP_AGENT_NAME: z.string().default('Nora'),
  APP_TIMEZONE: z.string().default('America/Argentina/Buenos_Aires'),
  APP_LOCALE: z.string().default('es-AR'),

  // Servidor y URLs
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  BACKEND_PUBLIC_URL: z.string().url().default('http://localhost:8080'),
  DASHBOARD_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  PWA_TRACKING_BASE_URL: z.string().url().default('http://localhost:3000/track'),

  // Supabase
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_STORAGE_BUCKET_ACTAS: z.string().default('actas-escrutinio'),
  SUPABASE_STORAGE_BUCKET_TICKETS: z.string().default('tickets-combustible'),
  SUPABASE_STORAGE_BUCKET_AUDIOS: z.string().default('audios-whatsapp'),
  SUPABASE_STORAGE_BUCKET_IMPORTS: z.string().default('excel-imports'),

  // WhatsApp Cloud API (Meta)
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(''),
  WHATSAPP_ACCESS_TOKEN: z.string().default(''),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().default('nora-verify-token'),
  WHATSAPP_APP_SECRET: z.string().default(''),
  WHATSAPP_TEMPLATE_GPS_INVITE: z.string().default('inicio_jornada_gps'),
  WHATSAPP_DISPATCH_RATE_LIMIT_PER_SEC: z.coerce.number().int().positive().default(15),

  // Inteligencia Artificial
  AI_PROVIDER: z.enum(['gemini', 'openai']).default('gemini'),
  GEMINI_API_KEY: z.string().default(''),
  AI_MODEL_CHAT: z.string().default('gemini-2.5-flash'),
  AI_MODEL_VISION: z.string().default('gemini-2.5-flash'),
  AI_MODEL_AUDIO: z.string().default('gemini-2.5-flash'),
  AI_MODEL_ESTIMATION: z.string().default('gemini-2.5-flash'),

  // Colas asíncronas
  QUEUE_DRIVER: z.enum(['memory', 'cloud_tasks']).default('memory'),
  GCP_PROJECT_ID: z.string().default(''),
  GCP_REGION: z.string().default('southamerica-east1'),
  GCP_CLOUD_TASKS_QUEUE_WEBHOOK: z.string().default('nora-whatsapp-webhook'),
  GCP_CLOUD_TASKS_QUEUE_WORKERS: z.string().default('nora-background-workers'),
  GCP_TASKS_SERVICE_ACCOUNT_EMAIL: z.string().default(''),
  INTERNAL_WORKER_SECRET: z.string().min(8).default('dev-internal-worker-secret'),

  // Motor GPS, Odómetro y Cruces
  GPS_INTERVAL_VEHICULO_SEC: z.coerce.number().int().positive().default(15),
  GPS_INTERVAL_PUNTERO_SEC: z.coerce.number().int().positive().default(30),
  GPS_INTERVAL_FISCAL_GENERAL_SEC: z.coerce.number().int().positive().default(45),
  GPS_INTERVAL_LOGISTICA_SEC: z.coerce.number().int().positive().default(30),
  GPS_INTERVAL_FISCAL_MESA_SEC: z.coerce.number().int().positive().default(180),

  ODOMETER_MIN_DISTANCE_METERS: z.coerce.number().nonnegative().default(25),
  ODOMETER_MIN_SPEED_KMH: z.coerce.number().nonnegative().default(4),
  ODOMETER_MAX_ACCURACY_METERS: z.coerce.number().positive().default(50),

  GEOFENCE_SCHOOL_RADIUS_METERS: z.coerce.number().int().positive().default(100),
  ENCOUNTER_RADIUS_METERS: z.coerce.number().int().positive().default(60),
  ENCOUNTER_MIN_DURATION_SEC: z.coerce.number().int().nonnegative().default(45),
  VISIT_MIN_DURATION_SEC: z.coerce.number().int().nonnegative().default(120),
  VEHICLE_STOP_ALERT_MINUTES: z.coerce.number().int().positive().default(20),

  // Módulo de Combustible
  FUEL_DEVIATION_ALERT_PERCENT: z.coerce.number().nonnegative().default(25),
  FUEL_STATION_MATCH_RADIUS_METERS: z.coerce.number().positive().default(150),
  FUEL_DEFAULT_KML_AUTO: z.coerce.number().positive().default(10.5),
  FUEL_DEFAULT_KML_SEDAN: z.coerce.number().positive().default(10.0),
  FUEL_DEFAULT_KML_PICKUP: z.coerce.number().positive().default(7.5),
  FUEL_DEFAULT_KML_UTILITARIO: z.coerce.number().positive().default(8.5),
  FUEL_DEFAULT_KML_MOTO: z.coerce.number().positive().default(30.0),
});

export type Env = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Error en variables de entorno:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env: Env = parsed.data;
