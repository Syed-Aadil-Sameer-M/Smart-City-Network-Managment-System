/*
# SCNMS Part 1f - Geo point reader and command center dashboard RPCs

1. Purpose
- `scnms_geo_points(p_table)`: returns lat/lng coordinates for GIS visualization of
  assets, incidents, complaints or IoT devices. PostGIS geography columns are not
  selectable through the Data API as numbers, so this function converts them with
  st_y / st_x. Coordinates are read with PostGIS, so the GIS map can plot them.
- `scnms_command_center()`: single call returning all Command Center statistics,
  computed live from the database (no hardcoded numbers):
    asset counts by status, open incidents by severity, SLA breaches, unassigned
    incidents, open work orders, average asset health, online/offline devices,
    latest readings per category, ward-wise incident counts, department workload.

2. Changed Objects
- New functions only; no table changes.

3. Security
- Both are SECURITY DEFINER (read across many tables). EXECUTE revoked from public/anon,
  granted to authenticated (staff use) and service_role.
  Note: scnms_geo_points is granted to authenticated only; citizens use the app's
  incident map which reads through the same function - authenticated includes citizens.
*/

CREATE OR REPLACE FUNCTION public.scnms_geo_points(p_table text)
RETURNS TABLE (id uuid, label text, lat double precision, lng double precision, kind text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF p_table = 'assets' THEN
    RETURN QUERY
    SELECT a.id, a.asset_code || ' - ' || a.name, st_y(a.location::geometry), st_x(a.location::geometry), a.asset_type::text
    FROM public.assets a WHERE a.location IS NOT NULL;
  ELSIF p_table = 'incidents' THEN
    RETURN QUERY
    SELECT i.id, i.code || ' - ' || i.title, st_y(i.location::geometry), st_x(i.location::geometry), i.severity::text
    FROM public.incidents i WHERE i.location IS NOT NULL;
  ELSIF p_table = 'complaints' THEN
    RETURN QUERY
    SELECT c.id, c.code || ' - ' || c.title, st_y(c.location::geometry), st_x(c.location::geometry), c.category
    FROM public.complaints c WHERE c.location IS NOT NULL;
  ELSIF p_table = 'iot_devices' THEN
    RETURN QUERY
    SELECT d.id, d.device_code || ' - ' || d.name, st_y(d.location::geometry), st_x(d.location::geometry), d.device_type::text
    FROM public.iot_devices d WHERE d.location IS NOT NULL;
  ELSE
    RAISE EXCEPTION 'unsupported table %', p_table;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.scnms_command_center()
RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'assets', (SELECT jsonb_build_object(
        'total', count(*),
        'operational', count(*) FILTER (WHERE status = 'operational'),
        'degraded', count(*) FILTER (WHERE status = 'degraded'),
        'faulty', count(*) FILTER (WHERE status = 'faulty'),
        'under_maintenance', count(*) FILTER (WHERE status = 'under_maintenance'),
        'avg_health', ROUND(AVG(health_score))
      ) FROM public.assets),
    'incidents', (SELECT jsonb_build_object(
        'open_total', count(*) FILTER (WHERE status NOT IN ('resolved','verified','closed')),
        'critical', count(*) FILTER (WHERE severity = 'critical' AND status NOT IN ('resolved','verified','closed')),
        'high', count(*) FILTER (WHERE severity = 'high' AND status NOT IN ('resolved','verified','closed')),
        'sla_breached', count(*) FILTER (WHERE sla_breached AND status NOT IN ('resolved','verified','closed')),
        'unassigned', count(*) FILTER (WHERE assigned_team_id IS NULL AND status NOT IN ('resolved','verified','closed')),
        'resolved_today', count(*) FILTER (WHERE resolved_at::date = current_date)
      ) FROM public.incidents),
    'work_orders', (SELECT jsonb_build_object(
        'pending', count(*) FILTER (WHERE status = 'pending'),
        'assigned', count(*) FILTER (WHERE status = 'assigned'),
        'in_progress', count(*) FILTER (WHERE status = 'in_progress'),
        'completed_total', count(*) FILTER (WHERE status = 'completed')
      ) FROM public.work_orders),
    'devices', (SELECT jsonb_build_object(
        'total', count(*),
        'online', count(*) FILTER (WHERE status = 'online'),
        'offline', count(*) FILTER (WHERE status = 'offline'),
        'faulty', count(*) FILTER (WHERE status = 'faulty'),
        'anomalies_24h', (SELECT count(*) FROM public.sensor_readings WHERE is_anomaly AND recorded_at > now() - interval '24 hours')
      ) FROM public.iot_devices),
    'complaints', (SELECT jsonb_build_object(
        'open', count(*) FILTER (WHERE status IN ('submitted','triaged','in_progress','reopened')),
        'total', count(*)
      ) FROM public.complaints),
    'ward_incidents', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('ward', w.ward_number, 'name', w.name, 'open_incidents', cnt) ORDER BY cnt DESC), '[]'::jsonb)
      FROM public.wards w
      LEFT JOIN LATERAL (
        SELECT count(*) AS cnt FROM public.incidents i
        WHERE i.ward_id = w.id AND i.status NOT IN ('resolved','verified','closed')
      ) c ON true
    ),
    'department_load', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'code', d.code, 'name', d.name, 'sla_hours', d.sla_hours_default,
        'open_incidents', open_cnt, 'pending_work_orders', wo_cnt
      ) ORDER BY d.code), '[]'::jsonb)
      FROM public.departments d
      LEFT JOIN LATERAL (
        SELECT count(*) AS open_cnt FROM public.incidents i WHERE i.department_id = d.id AND i.status NOT IN ('resolved','verified','closed')
      ) i ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS wo_cnt FROM public.work_orders wo WHERE wo.department_id = d.id AND wo.status IN ('pending','assigned','in_progress')
      ) wo ON true
    ),
    'latest_readings', (
      SELECT COALESCE(jsonb_object_agg(r.reading_type, jsonb_build_object('value', r.value, 'unit', r.unit, 'at', r.recorded_at)), '{}'::jsonb)
      FROM (
        SELECT DISTINCT ON (device_id) device_id, reading_type, value, unit, recorded_at
        FROM public.sensor_readings
        ORDER BY device_id, recorded_at DESC
      ) r
    )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.scnms_geo_points(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_command_center() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.scnms_geo_points(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_command_center() TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_geo_points(text), public.scnms_command_center() TO service_role;
