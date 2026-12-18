import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

let geminiClient: GoogleGenAI | null = null;

function getGemini(): GoogleGenAI | null {
  if (!env.GEMINI_API_KEY) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return geminiClient;
}

export interface EstimatedConsumptionResult {
  consumo_km_l: number;
  detalle: string;
}

/**
 * Estima consumo urbano promedio (km/l) consultando a Gemini con marca, modelo, año y combustible.
 * Devuelve null si no hay API key o la respuesta no es confiable (el caller usa fallback por categoría).
 */
export async function estimateUrbanConsumptionAI(params: {
  marca: string;
  modelo: string;
  anio?: number | null;
  tipo_vehiculo: string;
  tipo_combustible: string;
}): Promise<EstimatedConsumptionResult | null> {
  const ai = getGemini();
  if (!ai) return null;

  const prompt = [
    'Sos un experto automotriz en Argentina/Latinoamérica.',
    'Estimá el consumo urbano promedio REALISTA en km por litro (o km por m3 si es GNC) para este vehículo:',
    `- Marca: ${params.marca}`,
    `- Modelo: ${params.modelo}`,
    `- Año: ${params.anio ?? 'No especificado'}`,
    `- Tipo: ${params.tipo_vehiculo}`,
    `- Combustible: ${params.tipo_combustible}`,
    'Respondé EXCLUSIVAMENTE con JSON válido: {"consumo_km_l": number, "detalle": "explicación breve de 1 línea"}.',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: env.AI_MODEL_ESTIMATION,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });

    const text = response.text?.trim();
    if (!text) return null;
    const parsed = JSON.parse(text) as { consumo_km_l?: unknown; detalle?: unknown };
    const value = Number(parsed.consumo_km_l);
    if (!Number.isFinite(value) || value < 2 || value > 80) return null;

    return {
      consumo_km_l: Math.round(value * 100) / 100,
      detalle: typeof parsed.detalle === 'string' ? parsed.detalle.slice(0, 240) : 'Estimado por IA',
    };
  } catch (err) {
    console.warn('[AI] Error estimando consumo urbano:', err);
    return null;
  }
}

export interface ParsedFuelTicket {
  litros: number | null;
  monto: number | null;
  estacion_nombre: string | null;
  confianza: 'alta' | 'media' | 'baja';
}

/**
 * Extrae litros, monto y estación de servicio desde la foto de un ticket de combustible.
 */
export async function extractFuelTicketAI(
  imageBuffer: Buffer,
  mimeType: string
): Promise<ParsedFuelTicket> {
  const ai = getGemini();
  if (!ai) {
    return { litros: null, monto: null, estacion_nombre: null, confianza: 'baja' };
  }

  const prompt = [
    'Analizá esta foto de un ticket o comprobante de carga de combustible.',
    'Extraé: litros cargados (número decimal), monto total (número decimal) y nombre/bandera de la estación (ej: YPF, Shell, Axion, Puma).',
    'Respondé EXCLUSIVAMENTE JSON válido: {"litros": number|null, "monto": number|null, "estacion_nombre": string|null, "confianza": "alta"|"media"|"baja"}.',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: env.AI_MODEL_VISION,
      contents: [
        prompt,
        {
          inlineData: {
            mimeType,
            data: imageBuffer.toString('base64'),
          },
        },
      ],
      config: { responseMimeType: 'application/json' },
    });

    const parsed = JSON.parse(response.text?.trim() || '{}') as Partial<ParsedFuelTicket>;
    return {
      litros: typeof parsed.litros === 'number' && parsed.litros > 0 ? parsed.litros : null,
      monto: typeof parsed.monto === 'number' && parsed.monto >= 0 ? parsed.monto : null,
      estacion_nombre: typeof parsed.estacion_nombre === 'string' ? parsed.estacion_nombre : null,
      confianza: parsed.confianza === 'alta' || parsed.confianza === 'media' ? parsed.confianza : 'baja',
    };
  } catch (err) {
    console.warn('[AI] Error en OCR de ticket de combustible:', err);
    return { litros: null, monto: null, estacion_nombre: null, confianza: 'baja' };
  }
}

/**
 * Transcribe un audio de WhatsApp a texto en español.
 */
export async function transcribeAudioAI(audioBuffer: Buffer, mimeType: string): Promise<string> {
  const ai = getGemini();
  if (!ai) return '[Audio recibido - IA no configurada]';

  const response = await ai.models.generateContent({
    model: env.AI_MODEL_AUDIO,
    contents: [
      'Transcribí fielmente este audio en español de una jornada electoral. Devolvé solo el texto transcripto.',
      {
        inlineData: {
          mimeType,
          data: audioBuffer.toString('base64'),
        },
      },
    ],
  });

  return response.text?.trim() || '';
}

/**
 * Genera una respuesta breve y operativa de Nora para WhatsApp.
 */
export async function generateNoraReplyAI(params: {
  rol: string;
  nombre: string;
  mensaje: string;
}): Promise<string> {
  const ai = getGemini();
  if (!ai) {
    return `Hola ${params.nombre}, recibí tu mensaje. Un coordinador ya puede verlo en el tablero.`;
  }

  const prompt = [
    `Sos ${env.APP_AGENT_NAME}, asistente operativa electoral de "${env.APP_CLIENT_NAME}".`,
    `Respondé por WhatsApp de forma muy breve (máximo 2-3 líneas), clara y cordial en español rioplatense.`,
    `Usuario: ${params.nombre} (rol: ${params.rol}).`,
    `Mensaje del usuario: "${params.mensaje}"`,
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: env.AI_MODEL_CHAT,
      contents: prompt,
    });
    return response.text?.trim() || `Recibido, ${params.nombre}. Quedó registrado.`;
  } catch {
    return `Recibido, ${params.nombre}. Quedó registrado en el sistema.`;
  }
}

/**
 * Sugiere un mapeo entre cabeceras arbitrarias de un Excel/CSV del partido
 * y nuestras columnas internas cuando la coincidencia difusa no alcanza.
 */
export async function suggestColumnMappingAI(
  sourceHeaders: string[],
  targetFields: string[]
): Promise<Record<string, string | null>> {
  const ai = getGemini();
  if (!ai || sourceHeaders.length === 0) return {};

  const prompt = [
    'Mapeá cada cabecera de un Excel electoral a uno de los campos destino permitidos (o null si no corresponde).',
    `Cabeceras origen: ${JSON.stringify(sourceHeaders)}`,
    `Campos destino permitidos: ${JSON.stringify(targetFields)}`,
    'Respondé EXCLUSIVAMENTE con un objeto JSON donde las claves sean las cabeceras origen exactas y los valores el campo destino o null.',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: env.AI_MODEL_ESTIMATION,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = JSON.parse(response.text?.trim() || '{}') as Record<string, unknown>;
    const allowed = new Set(targetFields);
    const result: Record<string, string | null> = {};
    for (const h of sourceHeaders) {
      const val = parsed[h];
      result[h] = typeof val === 'string' && allowed.has(val) ? val : null;
    }
    return result;
  } catch (err) {
    console.warn('[AI] Error sugiriendo mapeo de columnas Excel:', err);
    return {};
  }
}
