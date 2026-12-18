import ExcelJS from 'exceljs';
import { suggestColumnMappingAI } from '../lib/ai.js';

export type ImportEntityType = 'usuarios' | 'vehiculos' | 'escuelas_mesas';

export const ROLES_VALIDOS = [
  'fiscal_general',
  'fiscal_mesa',
  'presidente_mesa',
  'puntero',
  'chofer',
  'logistica_refrigerio',
  'coordinador',
] as const;

export const TIPOS_VEHICULO = ['auto', 'sedan', 'pickup', 'utilitario', 'moto'] as const;
export const TIPOS_COMBUSTIBLE = ['nafta', 'diesel', 'gnc'] as const;

export const TARGET_FIELDS: Record<ImportEntityType, string[]> = {
  usuarios: ['nombre_completo', 'telefono_e164', 'rol', 'dni', 'ciudad', 'circuito', 'escuela', 'numero_mesa'],
  vehiculos: [
    'marca',
    'modelo',
    'anio',
    'tipo_vehiculo',
    'tipo_combustible',
    'patente',
    'chofer_telefono',
    'consumo_km_l',
    'capacidad_pasajeros',
  ],
  escuelas_mesas: ['ciudad', 'circuito', 'nombre_escuela', 'direccion', 'lat', 'lng', 'radio_geocerca_m', 'mesas'],
};

const FUZZY_SYNONYMS: Record<string, string[]> = {
  nombre_completo: ['nombre', 'apellido y nombre', 'nombre y apellido', 'persona', 'fiscal', 'chofer', 'puntero', 'full name'],
  telefono_e164: ['telefono', 'tel', 'celular', 'whatsapp', 'cel', 'movil', 'phone', 'numero'],
  rol: ['rol', 'cargo', 'funcion', 'tipo', 'perfil'],
  dni: ['dni', 'documento', 'doc', 'cuil'],
  ciudad: ['ciudad', 'localidad', 'municipio', 'partido'],
  circuito: ['circuito', 'seccion', 'zona'],
  escuela: ['escuela', 'establecimiento', 'colegio', 'lugar'],
  numero_mesa: ['mesa', 'nro mesa', 'numero mesa', 'n mesa'],
  marca: ['marca', 'fabricante', 'brand'],
  modelo: ['modelo', 'model', 'vehiculo'],
  anio: ['anio', 'año', 'year', 'modelo año'],
  tipo_vehiculo: ['tipo vehiculo', 'tipo_vehiculo', 'categoria', 'carroceria', 'tipo'],
  tipo_combustible: ['combustible', 'tipo combustible', 'tipo_combustible', 'nafta/diesel'],
  patente: ['patente', 'dominio', 'placa', 'matricula'],
  chofer_telefono: ['telefono chofer', 'tel chofer', 'chofer telefono', 'whatsapp chofer', 'celular chofer'],
  consumo_km_l: ['consumo', 'km/l', 'kml', 'consumo_km_l', 'rendimiento'],
  capacidad_pasajeros: ['capacidad', 'pasajeros', 'asientos', 'plazas'],
  nombre_escuela: ['escuela', 'nombre escuela', 'establecimiento', 'colegio'],
  direccion: ['direccion', 'domicilio', 'calle'],
  lat: ['lat', 'latitud', 'latitude'],
  lng: ['lng', 'lon', 'long', 'longitud', 'longitude'],
  radio_geocerca_m: ['radio', 'geocerca', 'radio_m', 'radio_geocerca_m'],
  mesas: ['mesas', 'numeros mesa', 'rango mesas', 'cant mesas'],
};

/**
 * Genera el archivo Excel oficial (.xlsx) con 3 hojas preconfiguradas y validaciones desplegables.
 */
export async function buildOfficialTemplateWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Nora Elecciones';
  wb.created = new Date();

  // 1. Hoja Personas
  const wsPersonas = wb.addWorksheet('Personas');
  wsPersonas.columns = [
    { header: 'nombre_completo', key: 'nombre_completo', width: 28 },
    { header: 'telefono_e164', key: 'telefono_e164', width: 20 },
    { header: 'rol', key: 'rol', width: 22 },
    { header: 'dni', key: 'dni', width: 15 },
    { header: 'ciudad', key: 'ciudad', width: 20 },
    { header: 'circuito', key: 'circuito', width: 16 },
    { header: 'escuela', key: 'escuela', width: 28 },
    { header: 'numero_mesa', key: 'numero_mesa', width: 14 },
  ];
  wsPersonas.getRow(1).font = { bold: true };
  for (let r = 2; r <= 500; r++) {
    wsPersonas.getCell(`C${r}`).dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [`"${ROLES_VALIDOS.join(',')}"`],
    };
  }

  // 2. Hoja Vehiculos (sin exigir consumo_km_l manual; opcional)
  const wsVehiculos = wb.addWorksheet('Vehiculos');
  wsVehiculos.columns = [
    { header: 'marca', key: 'marca', width: 18 },
    { header: 'modelo', key: 'modelo', width: 20 },
    { header: 'anio', key: 'anio', width: 10 },
    { header: 'tipo_vehiculo', key: 'tipo_vehiculo', width: 16 },
    { header: 'tipo_combustible', key: 'tipo_combustible', width: 18 },
    { header: 'patente', key: 'patente', width: 14 },
    { header: 'chofer_telefono', key: 'chofer_telefono', width: 20 },
    { header: 'consumo_km_l', key: 'consumo_km_l', width: 16 },
    { header: 'capacidad_pasajeros', key: 'capacidad_pasajeros', width: 20 },
  ];
  wsVehiculos.getRow(1).font = { bold: true };
  for (let r = 2; r <= 300; r++) {
    wsVehiculos.getCell(`D${r}`).dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [`"${TIPOS_VEHICULO.join(',')}"`],
    };
    wsVehiculos.getCell(`E${r}`).dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [`"${TIPOS_COMBUSTIBLE.join(',')}"`],
    };
  }

  // 3. Hoja Escuelas_Mesas
  const wsEscuelas = wb.addWorksheet('Escuelas_Mesas');
  wsEscuelas.columns = [
    { header: 'ciudad', key: 'ciudad', width: 20 },
    { header: 'circuito', key: 'circuito', width: 16 },
    { header: 'nombre_escuela', key: 'nombre_escuela', width: 32 },
    { header: 'direccion', key: 'direccion', width: 32 },
    { header: 'lat', key: 'lat', width: 14 },
    { header: 'lng', key: 'lng', width: 14 },
    { header: 'radio_geocerca_m', key: 'radio_geocerca_m', width: 18 },
    { header: 'mesas', key: 'mesas', width: 22 },
  ];
  wsEscuelas.getRow(1).font = { bold: true };

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/**
 * Lee un archivo .xlsx o .csv en memoria y devuelve cabeceras y filas como objetos clave-valor.
 */
export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  filename: string
): Promise<{ headers: string[]; rows: Array<Record<string, string>> }> {
  const isCsv = filename.toLowerCase().endsWith('.csv');

  if (isCsv) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { headers: [], rows: [] };
    const delimiter = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(delimiter).map((h) => h.trim().replace(/^"|"$/g, ''));
    const rows: Array<Record<string, string>> = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      rows.push(obj);
    }
    return { headers, rows };
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<ExcelJS.Xlsx['load']>[0]);
  const ws = wb.worksheets[0];
  if (!ws) return { headers: [], rows: [] };

  const headers: string[] = [];
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    headers[colNumber - 1] = String(cell.value ?? '').trim();
  });

  const rows: Array<Record<string, string>> = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const obj: Record<string, string> = {};
    let hasAnyValue = false;
    headers.forEach((h, idx) => {
      if (!h) return;
      const val = row.getCell(idx + 1).text?.trim() ?? '';
      if (val) hasAnyValue = true;
      obj[h] = val;
    });
    if (hasAnyValue) rows.push(obj);
  });

  return { headers: headers.filter(Boolean), rows };
}

/**
 * Sugiere el mapeo de cabeceras combinando coincidencia difusa local + IA de respaldo.
 */
export async function suggestColumnMapping(
  sourceHeaders: string[],
  entityType: ImportEntityType
): Promise<Record<string, string | null>> {
  const targetFields = TARGET_FIELDS[entityType];
  const mapping: Record<string, string | null> = {};
  const unresolved: string[] = [];

  for (const header of sourceHeaders) {
    const normalized = normalizeText(header);
    let matched: string | null = null;

    for (const field of targetFields) {
      if (normalized === normalizeText(field)) {
        matched = field;
        break;
      }
      const synonyms = FUZZY_SYNONYMS[field] ?? [];
      if (synonyms.some((s) => normalized === normalizeText(s) || normalized.includes(normalizeText(s)))) {
        matched = field;
        break;
      }
    }

    mapping[header] = matched;
    if (!matched) unresolved.push(header);
  }

  if (unresolved.length > 0) {
    const aiSuggestions = await suggestColumnMappingAI(unresolved, targetFields);
    for (const h of unresolved) {
      if (aiSuggestions[h]) {
        mapping[h] = aiSuggestions[h];
      }
    }
  }

  return mapping;
}

/**
 * Normaliza teléfonos a formato E.164 (por defecto agrega +549 si viene número argentino local de 10 dígitos).
 */
export function normalizePhoneE164(raw: string, defaultCountryPrefix = '+549'): string | null {
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+') && digits.length >= 10 && digits.length <= 16) {
    return digits;
  }
  const onlyDigits = digits.replace(/\+/g, '');
  if (onlyDigits.length === 10) {
    return `${defaultCountryPrefix}${onlyDigits}`;
  }
  if (onlyDigits.length >= 11 && onlyDigits.length <= 15) {
    return `+${onlyDigits}`;
  }
  return null;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
