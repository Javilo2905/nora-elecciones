-- ============================================================================
-- 0009_realtime_publication.sql
-- Habilitación de Supabase Realtime para el Dashboard de comando en vivo
-- ============================================================================

ALTER PUBLICATION supabase_realtime ADD TABLE
  public.usuarios,
  public.vehiculos,
  public.visitas_escuelas,
  public.cruces_interacciones,
  public.viajes,
  public.cargas_combustible,
  public.incidentes,
  public.actas;
