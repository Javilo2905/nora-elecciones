import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { enqueueTask } from '../lib/queue.js';
import { supabase } from '../lib/supabase.js';
import {
  buildOfficialTemplateWorkbook,
  normalizePhoneE164,
  parseSpreadsheetBuffer,
  ROLES_VALIDOS,
  suggestColumnMapping,
  TARGET_FIELDS,
  TIPOS_COMBUSTIBLE,
  TIPOS_VEHICULO,
  type ImportEntityType,
} from '../services/excel-mapper.service.js';
import { getFallbackConsumptionByCategory } from '../workers/vehicle-consumption.worker.js';

const confirmImportSchema = z.object({
  importacion_id: z.string().uuid(),
  tipo_entidad: z.enum(['usuarios', 'vehiculos', 'escuelas_mesas']),
  mapeo_columnas: z.record(z.string(), z.string().nullable()),
  modo_parcial: z.boolean().default(true),
});

export async function importsRoutes(app: FastifyInstance): Promise<void> {
  // 1. Descarga de plantilla oficial .xlsx con hojas Personas, Vehiculos y Escuelas_Mesas
  app.get('/api/imports/template', async (_request, reply) => {
    const buffer = await buildOfficialTemplateWorkbook();
    return reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', 'attachment; filename="plantilla_nora_elecciones.xlsx"')
      .send(buffer);
  });

  // 2. Preview de importación adaptativa: sube archivo al bucket, lee cabeceras y sugiere mapeo
  app.post('/api/imports/preview', async (request, reply) => {
    const file = await request.file();
    if (!file) {
      return reply.code(400).send({ error: 'Debe adjuntar un archivo .xlsx o .csv' });
    }

    const tipoField = file.fields?.tipo_entidad;
    const rawTipo =
      tipoField && 'value' in tipoField ? String(tipoField.value) : 'usuarios';
    const tipoEntidad: ImportEntityType =
      rawTipo === 'vehiculos' || rawTipo === 'escuelas_mesas' ? rawTipo : 'usuarios';

    const buffer = await file.toBuffer();
    const filename = file.filename || 'import.xlsx';
    const storagePath = `uploads/${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

    await supabase.storage
      .from(env.SUPABASE_STORAGE_BUCKET_IMPORTS)
      .upload(storagePath, buffer, {
        contentType: file.mimetype || 'application/octet-stream',
        upsert: false,
      });

    const { headers, rows } = await parseSpreadsheetBuffer(buffer, filename);
    if (headers.length === 0) {
      return reply.code(400).send({ error: 'El archivo no contiene cabeceras legibles' });
    }

    const suggestedMapping = await suggestColumnMapping(headers, tipoEntidad);

    const { data: importRecord, error } = await supabase
      .from('importaciones_excel')
      .insert({
        tipo_entidad: tipoEntidad,
        modo: 'adaptativo_ia',
        archivo_url: `${env.SUPABASE_STORAGE_BUCKET_IMPORTS}/${storagePath}`,
        mapeo_columnas_json: suggestedMapping,
        estado: 'pendiente_mapeo',
        total_filas: rows.length,
      })
      .select('id')
      .single();

    if (error || !importRecord) {
      return reply.code(500).send({ error: error?.message ?? 'Error registrando importación' });
    }

    return {
      importacion_id: importRecord.id,
      tipo_entidad: tipoEntidad,
      headers,
      target_fields: TARGET_FIELDS[tipoEntidad],
      suggested_mapping: suggestedMapping,
      total_rows: rows.length,
      sample_rows: rows.slice(0, 5),
    };
  });

  // 3. Confirmación e inserción (con modo parcial y estimación IA en background para vehículos)
  app.post('/api/imports/confirm', async (request, reply) => {
    const parsed = confirmImportSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const { importacion_id, tipo_entidad, mapeo_columnas, modo_parcial } = parsed.data;

    const { data: importRow, error: fetchErr } = await supabase
      .from('importaciones_excel')
      .select('id, archivo_url')
      .eq('id', importacion_id)
      .single();

    if (fetchErr || !importRow?.archivo_url) {
      return reply.code(404).send({ error: 'Importación o archivo no encontrado' });
    }

    const storageKey = importRow.archivo_url.replace(`${env.SUPABASE_STORAGE_BUCKET_IMPORTS}/`, '');
    const { data: blob, error: dlErr } = await supabase.storage
      .from(env.SUPABASE_STORAGE_BUCKET_IMPORTS)
      .download(storageKey);

    if (dlErr || !blob) {
      return reply.code(500).send({ error: 'No se pudo descargar el archivo desde Storage' });
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    const { rows } = await parseSpreadsheetBuffer(buffer, storageKey);

    await supabase
      .from('importaciones_excel')
      .update({ estado: 'procesando', mapeo_columnas_json: mapeo_columnas })
      .eq('id', importacion_id);

    let filasImportadas = 0;
    let filasParciales = 0;
    let filasError = 0;
    const detalleFaltantes: Array<{ fila: number; motivo: string; faltantes?: string[] }> = [];

    // Invertir mapeo: targetField -> sourceHeader
    const targetToSource = new Map<string, string>();
    for (const [src, dst] of Object.entries(mapeo_columnas)) {
      if (dst) targetToSource.set(dst, src);
    }

    const getVal = (row: Record<string, string>, field: string): string => {
      const src = targetToSource.get(field);
      return src ? (row[src] ?? '').trim() : '';
    };

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const rowNum = idx + 2;

      if (tipo_entidad === 'usuarios') {
        const nombre = getVal(row, 'nombre_completo');
        const telRaw = getVal(row, 'telefono_e164');
        const rolRaw = getVal(row, 'rol').toLowerCase();
        const dni = getVal(row, 'dni') || null;
        const telefono = normalizePhoneE164(telRaw);

        if (!nombre || !telefono) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: 'Falta nombre o teléfono válido E.164' });
          continue;
        }

        const rolValido = (ROLES_VALIDOS as readonly string[]).includes(rolRaw)
          ? rolRaw
          : 'fiscal_mesa';
        const faltantes: string[] = [];
        if (!(ROLES_VALIDOS as readonly string[]).includes(rolRaw)) faltantes.push('rol');
        if (!dni) faltantes.push('dni');

        if (!modo_parcial && faltantes.length > 0) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: 'Campos incompletos', faltantes });
          continue;
        }

        const { error: upErr } = await supabase.from('usuarios').upsert(
          {
            nombre_completo: nombre,
            telefono_e164: telefono,
            rol: rolValido,
            dni,
            campos_faltantes: faltantes,
          },
          { onConflict: 'telefono_e164' }
        );

        if (upErr) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: upErr.message });
        } else {
          filasImportadas++;
          if (faltantes.length > 0) {
            filasParciales++;
            detalleFaltantes.push({ fila: rowNum, motivo: 'Guardado parcial', faltantes });
          }
        }
      } else if (tipo_entidad === 'vehiculos') {
        const marca = getVal(row, 'marca');
        const modelo = getVal(row, 'modelo');
        const anioRaw = getVal(row, 'anio');
        const tipoVehRaw = getVal(row, 'tipo_vehiculo').toLowerCase();
        const tipoCombRaw = getVal(row, 'tipo_combustible').toLowerCase();
        const patente = getVal(row, 'patente') || null;
        const consumoRaw = getVal(row, 'consumo_km_l');

        if (!marca || !modelo) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: 'Falta marca o modelo' });
          continue;
        }

        const tipoVehiculo = (TIPOS_VEHICULO as readonly string[]).includes(tipoVehRaw)
          ? tipoVehRaw
          : 'auto';
        const tipoCombustible = (TIPOS_COMBUSTIBLE as readonly string[]).includes(tipoCombRaw)
          ? tipoCombRaw
          : 'nafta';

        const anioNum = anioRaw ? Number(anioRaw) : null;
        const anio = anioNum && anioNum >= 1960 && anioNum <= 2100 ? anioNum : null;
        const consumoNum = consumoRaw ? Number(consumoRaw.replace(',', '.')) : null;
        const isManual = consumoNum !== null && Number.isFinite(consumoNum) && consumoNum > 0;

        const faltantes: string[] = [];
        if (!anio) faltantes.push('anio');
        if (!patente) faltantes.push('patente');

        const { data: insertedVeh, error: insErr } = await supabase
          .from('vehiculos')
          .insert({
            marca,
            modelo,
            anio,
            tipo_vehiculo: tipoVehiculo,
            tipo_combustible: tipoCombustible,
            patente,
            consumo_km_l: isManual ? consumoNum : getFallbackConsumptionByCategory(tipoVehiculo),
            consumo_origen: isManual ? 'manual' : 'promedio_categoria',
            campos_faltantes: faltantes,
          })
          .select('id')
          .single();

        if (insErr || !insertedVeh) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: insErr?.message ?? 'Error al insertar vehículo' });
        } else {
          filasImportadas++;
          if (faltantes.length > 0) filasParciales++;
          // Disparar worker de estimación IA si no se cargó consumo manual
          if (!isManual) {
            await enqueueTask('vehicle-consumption', { vehiculoId: insertedVeh.id });
          }
        }
      } else {
        // escuelas_mesas
        const ciudadNombre = getVal(row, 'ciudad') || 'Sin ciudad';
        const nombreEscuela = getVal(row, 'nombre_escuela');
        const lat = Number(getVal(row, 'lat').replace(',', '.'));
        const lng = Number(getVal(row, 'lng').replace(',', '.'));
        const direccion = getVal(row, 'direccion') || null;
        const radio = Number(getVal(row, 'radio_geocerca_m')) || env.GEOFENCE_SCHOOL_RADIUS_METERS;

        if (!nombreEscuela || !Number.isFinite(lat) || !Number.isFinite(lng)) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: 'Falta nombre de escuela o coordenadas lat/lng válidas' });
          continue;
        }

        // Asegurar ciudad
        let { data: ciudad } = await supabase
          .from('ciudades')
          .select('id')
          .eq('nombre', ciudadNombre)
          .limit(1)
          .maybeSingle();

        if (!ciudad) {
          const { data: createdCiudad } = await supabase
            .from('ciudades')
            .insert({ nombre: ciudadNombre })
            .select('id')
            .single();
          ciudad = createdCiudad;
        }

        if (!ciudad) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: 'No se pudo resolver la ciudad' });
          continue;
        }

        const { error: escErr } = await supabase.from('escuelas').insert({
          ciudad_id: ciudad.id,
          nombre: nombreEscuela,
          direccion,
          ubicacion: `SRID=4326;POINT(${lng} ${lat})`,
          radio_geocerca_m: radio,
        });

        if (escErr) {
          filasError++;
          detalleFaltantes.push({ fila: rowNum, motivo: escErr.message });
        } else {
          filasImportadas++;
        }
      }
    }

    const estadoFinal =
      filasError === rows.length && rows.length > 0
        ? 'error'
        : filasParciales > 0 || filasError > 0
        ? 'completado_parcial'
        : 'completado';

    await supabase
      .from('importaciones_excel')
      .update({
        estado: estadoFinal,
        filas_importadas: filasImportadas,
        filas_parciales: filasParciales,
        filas_error: filasError,
        detalle_faltantes_json: detalleFaltantes.slice(0, 200),
      })
      .eq('id', importacion_id);

    return {
      importacion_id,
      estado: estadoFinal,
      total_filas: rows.length,
      filas_importadas: filasImportadas,
      filas_parciales: filasParciales,
      filas_error: filasError,
      detalle_faltantes: detalleFaltantes.slice(0, 50),
    };
  });
}
