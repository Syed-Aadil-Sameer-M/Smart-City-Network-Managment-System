/*
# SCNMS Part 1c - Incident engine and event-driven automation functions

1. Purpose
The centralized business-logic layer of SCNMS. These functions implement the
interconnected workflows: incident reporting with automatic department routing and SLA,
sensor ingestion with anomaly detection and automatic incident creation, SLA escalation,
smart team assignment, work order completion cascading back to assets and incidents,
complaint-to-incident conversion, and predictive maintenance recommendations.

2. New Functions (all in public schema)
- `scnms_notify`: insert a notification for a user.
- `scnms_audit`: append to the audit log.
- `scnms_incident_department(type)`: route incident type -> department.
- `scnms_sla_hours(severity)`: severity -> SLA hours (critical 2, high 6, medium 24, low 48).
- `scnms_report_incident(...)`: create incident + history + route to department + SLA + notify + auto work order for high/critical.
- `scnms_ingest_reading(device, value, unit)`: store reading, detect threshold anomalies, create incident after repeated anomalies or bin overflow.
- `scnms_escalate_breached_incidents()`: SLA breach escalation with notifications.
- `scnms_auto_assign_team(incident)`: recommend/assign best team (department + ward match).
- `scnms_assign_incident(incident, team, actor)`: manual assignment with history + notifications.
- `scnms_complete_work_order(wo, notes, actor)`: complete WO, restore asset health, resolve linked incident, notify.
- `scnms_convert_complaint(complaint, actor)`: convert citizen complaint into an incident.
- `scnms_generate_recommendations()`: rule-based predictive maintenance recommendations.

3. New Sequences
- `scnms_incident_seq`, `scnms_wo_seq`, `scnms_complaint_seq` for human-readable codes.

4. Security
- Functions are SECURITY DEFINER so the engine can write history/notifications.
- EXECUTE revoked from public/anon, granted to authenticated (staff actions run through app).
- All underlying table grants were given in previous migrations; service_role retains full access.

5. Important Notes
- Sensor anomaly incidents are de-duplicated per device while one is still open.
- Thresholds come from iot_devices.metadata->'thresholds' {min, max}.
- Completing a work order heals the asset (+15 health, capped at 100) and resolves the linked incident.
*/

-- ---------- SEQUENCES ----------
CREATE SEQUENCE IF NOT EXISTS public.scnms_incident_seq;
CREATE SEQUENCE IF NOT EXISTS public.scnms_wo_seq;
CREATE SEQUENCE IF NOT EXISTS public.scnms_complaint_seq;

-- ---------- HELPERS ----------
CREATE OR REPLACE FUNCTION public.scnms_notify(p_profile uuid, p_title text, p_body text, p_type text, p_ref_table text, p_ref_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO public.notifications (profile_id, title, body, notification_type, ref_table, ref_id)
  VALUES (p_profile, p_title, p_body, p_type, p_ref_table, p_ref_id);
$$;

CREATE OR REPLACE FUNCTION public.scnms_audit(p_actor uuid, p_action text, p_entity text, p_entity_id uuid, p_details jsonb)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO public.audit_logs (actor_profile_id, action, entity_type, entity_id, details)
  VALUES (p_actor, p_action, p_entity, p_entity_id, COALESCE(p_details, '{}'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.scnms_incident_department(p_type text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT d.id FROM public.departments d
  WHERE d.code = CASE p_type
    WHEN 'water_leak' THEN 'WTR'
    WHEN 'water_shortage' THEN 'WTR'
    WHEN 'power_outage' THEN 'ELE'
    WHEN 'transformer_fault' THEN 'ELE'
    WHEN 'streetlight_out' THEN 'ELE'
    WHEN 'traffic_accident' THEN 'TRF'
    WHEN 'congestion' THEN 'TRF'
    WHEN 'road_damage' THEN 'PWD'
    WHEN 'bin_overflow' THEN 'WST'
    WHEN 'illegal_dumping' THEN 'WST'
    WHEN 'drainage_block' THEN 'PWD'
    WHEN 'drainage_overflow' THEN 'PWD'
    WHEN 'air_pollution' THEN 'ENV'
    WHEN 'noise_complaint' THEN 'ENV'
    ELSE 'PWD'
  END
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.scnms_sla_hours(p_severity text)
RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_severity WHEN 'critical' THEN 2 WHEN 'high' THEN 6 WHEN 'medium' THEN 24 ELSE 48 END;
$$;

-- ---------- REPORT INCIDENT ----------
CREATE OR REPLACE FUNCTION public.scnms_report_incident(
  p_title text, p_description text, p_type text, p_sev text, p_source text,
  p_asset uuid, p_device uuid, p_ward uuid, p_lat double precision, p_lng double precision,
  p_actor uuid
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_dept uuid;
  v_sla timestamptz;
  v_sev text := COALESCE(p_sev, 'medium');
  v_wo_id uuid;
  v_team uuid;
BEGIN
  v_dept := public.scnms_incident_department(p_type);
  v_sla := now() + (public.scnms_sla_hours(v_sev) || ' hours')::interval;

  INSERT INTO public.incidents (code, title, description, incident_type, severity, status, source,
    asset_id, device_id, ward_id, department_id, location, reported_by_profile, sla_due_at)
  VALUES (
    'INC-' || lpad(nextval('public.scnms_incident_seq')::text, 6, '0'),
    p_title, p_description, p_type::public.incident_type, v_sev::public.severity, 'open', p_source::public.incident_source,
    p_asset, p_device, p_ward, v_dept,
    CASE WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL THEN st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography END,
    p_actor, v_sla
  )
  RETURNING id INTO v_id;

  INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes)
  VALUES (v_id, 'created', p_actor, 'Incident reported via ' || p_source || '; routed to department and SLA set to ' || to_char(v_sla, 'YYYY-MM-DD HH24:MI'));

  -- notify operations controllers and the department head
  INSERT INTO public.notifications (profile_id, title, body, notification_type, ref_table, ref_id)
  SELECT pr.id, 'New ' || v_sev || ' incident: ' || p_title, 'Incident ' || (SELECT code FROM public.incidents WHERE id = v_id) || ' needs triage', 'incident', 'incidents', v_id
  FROM public.profiles pr
  WHERE pr.is_active AND (pr.role = 'operations_controller' OR (pr.role = 'department_head' AND pr.department_id = v_dept));

  -- auto work order for high/critical severity
  IF v_sev IN ('critical', 'high') THEN
    v_team := NULL;
    SELECT t.id INTO v_team
    FROM public.teams t
    WHERE t.department_id = v_dept AND t.status <> 'inactive'
    ORDER BY CASE WHEN t.ward_id = p_ward THEN 0 ELSE 1 END, t.ward_id IS NULL
    LIMIT 1;

    INSERT INTO public.work_orders (code, title, wo_type, status, priority, incident_id, asset_id, team_id, department_id, ward_id, due_at, created_by_profile)
    VALUES (
      'WO-' || lpad(nextval('public.scnms_wo_seq')::text, 6, '0'),
      'Response task: ' || p_title,
      'inspection', 'pending', v_sev::public.severity, v_id, p_asset, v_team, v_dept, p_ward, v_sla, p_actor
    )
    RETURNING id INTO v_wo_id;

    UPDATE public.incidents SET status = CASE WHEN v_team IS NULL THEN 'open' ELSE 'assigned' END, assigned_team_id = v_team, updated_at = now()
    WHERE id = v_id;

    INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes, payload)
    VALUES (v_id, 'auto_work_order', p_actor, 'Work order created and team auto-suggested based on department and ward', jsonb_build_object('work_order_id', v_wo_id, 'team_id', v_team));
  END IF;

  PERFORM public.scnms_audit(p_actor, 'report_incident', 'incidents', v_id, jsonb_build_object('type', p_type, 'severity', v_sev, 'source', p_source));
  RETURN v_id;
END;
$$;

-- ---------- SENSOR INGESTION ----------
CREATE OR REPLACE FUNCTION public.scnms_ingest_reading(p_device uuid, p_value numeric, p_unit text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dev record;
  v_min numeric;
  v_max numeric;
  v_anomaly boolean := false;
  v_reason text := NULL;
  v_recent_anomalies integer := 0;
  v_incident uuid := NULL;
  v_type text;
  v_ward uuid;
BEGIN
  SELECT * INTO v_dev FROM public.iot_devices WHERE id = p_device;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'device % not found', p_device;
  END IF;

  v_min := NULLIF(v_dev.metadata->'thresholds'->>'min', '')::numeric;
  v_max := NULLIF(v_dev.metadata->'thresholds'->>'max', '')::numeric;

  IF (v_min IS NOT NULL AND p_value < v_min) OR (v_max IS NOT NULL AND p_value > v_max) THEN
    v_anomaly := true;
    v_reason := CASE
      WHEN v_max IS NOT NULL AND p_value > v_max THEN 'value ' || p_value || ' above max threshold ' || v_max
      ELSE 'value ' || p_value || ' below min threshold ' || v_min
    END;
  END IF;

  -- smart bin special case: fill level >= 85% counts as overflow anomaly
  IF v_dev.device_type = 'bin_fill_sensor' AND p_value >= 85 THEN
    v_anomaly := true;
    v_reason := 'bin fill level ' || p_value || '% exceeds overflow threshold 85%';
  END IF;

  INSERT INTO public.sensor_readings (device_id, reading_type, value, unit, is_anomaly, anomaly_reason)
  VALUES (p_device, v_dev.device_type::text, p_value, COALESCE(p_unit, ''), v_anomaly, v_reason);

  UPDATE public.iot_devices SET last_seen_at = now() WHERE id = p_device;

  IF NOT v_anomaly THEN
    RETURN jsonb_build_object('anomaly', false, 'incident_created', false);
  END IF;

  SELECT count(*)::int INTO v_recent_anomalies
  FROM public.sensor_readings
  WHERE device_id = p_device AND is_anomaly AND recorded_at > now() - interval '60 minutes';

  -- map device type to incident type
  v_type := CASE v_dev.device_type::text
    WHEN 'leak_detector' THEN 'water_leak'
    WHEN 'water_pressure' THEN 'water_leak'
    WHEN 'flow_meter' THEN 'water_leak'
    WHEN 'water_level' THEN 'water_shortage'
    WHEN 'power_meter' THEN 'power_outage'
    WHEN 'transformer_monitor' THEN 'transformer_fault'
    WHEN 'air_quality' THEN 'air_pollution'
    WHEN 'noise_sensor' THEN 'noise_complaint'
    WHEN 'traffic_counter' THEN 'congestion'
    WHEN 'bin_fill_sensor' THEN 'bin_overflow'
    ELSE 'sensor_anomaly'
  END;

  -- de-duplicate: skip if an open incident already exists for this device
  IF EXISTS (SELECT 1 FROM public.incidents WHERE device_id = p_device AND status NOT IN ('resolved','verified','closed')) THEN
    RETURN jsonb_build_object('anomaly', true, 'incident_created', false, 'reason', 'open incident already exists for device');
  END IF;

  -- trigger: bin overflow immediate; other types need 3+ anomalies in an hour
  IF v_dev.device_type = 'bin_fill_sensor' OR v_recent_anomalies >= 3 THEN
    v_ward := v_dev.ward_id;
    v_incident := public.scnms_report_incident(
      v_dev.name || ': abnormal reading', v_reason, v_type,
      CASE WHEN v_dev.device_type = 'bin_fill_sensor' THEN 'medium'
           WHEN v_recent_anomalies >= 5 THEN 'high' ELSE 'medium' END,
      'sensor', v_dev.asset_id, p_device, v_ward, NULL, NULL, NULL
    );

    -- repeated anomalies feed predictive maintenance
    IF v_recent_anomalies >= 3 AND v_dev.asset_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.maintenance_recommendations WHERE asset_id = v_dev.asset_id AND status = 'open') THEN
      INSERT INTO public.maintenance_recommendations (asset_id, recommendation, risk_level, failure_probability, basis)
      VALUES (
        v_dev.asset_id,
        'Repeated sensor abnormalities (' || v_recent_anomalies || ' in the last hour) on ' || v_dev.name || ' - schedule preventive inspection',
        CASE WHEN v_recent_anomalies >= 5 THEN 'high'::public.severity ELSE 'medium'::public.severity END,
        LEAST(0.95, 0.2 + v_recent_anomalies * 0.15),
        'sensor anomaly pattern'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object('anomaly', true, 'incident_created', (v_incident IS NOT NULL), 'incident_id', v_incident, 'recent_anomalies', v_recent_anomalies);
END;
$$;

-- ---------- SLA ESCALATION ----------
CREATE OR REPLACE FUNCTION public.scnms_escalate_breached_incidents()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT i.id, i.code, i.department_id, i.title
    FROM public.incidents i
    WHERE i.sla_due_at < now()
      AND i.sla_breached = false
      AND i.status NOT IN ('resolved','verified','closed')
  LOOP
    UPDATE public.incidents
    SET sla_breached = true, escalation_level = escalation_level + 1, status = 'escalated', updated_at = now()
    WHERE id = v_rec.id;

    INSERT INTO public.incident_history (incident_id, action, notes)
    VALUES (v_rec.id, 'sla_escalated', 'SLA breached - incident escalated to department head and commissioner');

    INSERT INTO public.notifications (profile_id, title, body, notification_type, ref_table, ref_id)
    SELECT pr.id, 'SLA breached: ' || v_rec.title, 'Incident ' || v_rec.code || ' has breached its SLA and was escalated', 'escalation', 'incidents', v_rec.id
    FROM public.profiles pr
    WHERE pr.is_active AND (
      pr.role IN ('operations_controller', 'commissioner', 'super_admin')
      OR (pr.role = 'department_head' AND pr.department_id = v_rec.department_id)
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- ---------- TEAM ASSIGNMENT ----------
CREATE OR REPLACE FUNCTION public.scnms_auto_assign_team(p_incident uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_inc record;
  v_team uuid;
BEGIN
  SELECT * INTO v_inc FROM public.incidents WHERE id = p_incident;
  IF NOT FOUND THEN RAISE EXCEPTION 'incident % not found', p_incident; END IF;

  SELECT t.id INTO v_team
  FROM public.teams t
  WHERE t.department_id = v_inc.department_id AND t.status = 'active'
  ORDER BY CASE WHEN t.ward_id = v_inc.ward_id THEN 0 WHEN t.ward_id IS NULL THEN 1 ELSE 2 END,
           (SELECT count(*) FROM public.work_orders wo WHERE wo.team_id = t.id AND wo.status IN ('pending','assigned','in_progress'))
  LIMIT 1;

  IF v_team IS NULL THEN RAISE EXCEPTION 'no available team for this department'; END IF;

  UPDATE public.incidents
  SET assigned_team_id = v_team, status = CASE WHEN status = 'open' THEN 'assigned' ELSE status END, updated_at = now()
  WHERE id = p_incident;

  UPDATE public.work_orders SET team_id = v_team, status = 'assigned', updated_at = now()
  WHERE incident_id = p_incident AND status = 'pending';

  INSERT INTO public.incident_history (incident_id, action, notes, payload)
  VALUES (p_incident, 'assigned', 'Team auto-assigned based on department, ward match and workload', jsonb_build_object('team_id', v_team));

  INSERT INTO public.notifications (profile_id, title, body, notification_type, ref_table, ref_id)
  SELECT tm.profile_id, 'New assignment', 'Your team was assigned to incident ' || v_inc.code, 'assignment', 'incidents', p_incident
  FROM public.team_members tm WHERE tm.team_id = v_team;

  RETURN v_team;
END;
$$;

CREATE OR REPLACE FUNCTION public.scnms_assign_incident(p_incident uuid, p_team uuid, p_actor uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_inc record;
BEGIN
  SELECT * INTO v_inc FROM public.incidents WHERE id = p_incident;
  IF NOT FOUND THEN RAISE EXCEPTION 'incident not found'; END IF;

  UPDATE public.incidents
  SET assigned_team_id = p_team,
      status = CASE WHEN status IN ('open','escalated') THEN 'assigned' ELSE status END,
      updated_at = now()
  WHERE id = p_incident;

  UPDATE public.work_orders SET team_id = p_team, status = 'assigned', updated_at = now()
  WHERE incident_id = p_incident AND status = 'pending';

  INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes)
  VALUES (p_incident, 'assigned', p_actor, 'Manually assigned to team');

  INSERT INTO public.notifications (profile_id, title, body, notification_type, ref_table, ref_id)
  SELECT tm.profile_id, 'New assignment', 'Your team was assigned to incident ' || v_inc.code, 'assignment', 'incidents', p_incident
  FROM public.team_members tm WHERE tm.team_id = p_team;

  PERFORM public.scnms_audit(p_actor, 'assign_incident', 'incidents', p_incident, jsonb_build_object('team_id', p_team));
END;
$$;

-- ---------- WORK ORDER COMPLETION ----------
CREATE OR REPLACE FUNCTION public.scnms_complete_work_order(p_wo uuid, p_notes text, p_actor uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_wo record;
  v_inc record;
BEGIN
  SELECT * INTO v_wo FROM public.work_orders WHERE id = p_wo;
  IF NOT FOUND THEN RAISE EXCEPTION 'work order not found'; END IF;
  IF v_wo.status = 'completed' THEN RAISE EXCEPTION 'work order already completed'; END IF;

  UPDATE public.work_orders
  SET status = 'completed', completed_at = now(), completion_notes = p_notes, updated_at = now()
  WHERE id = p_wo;

  -- heal the asset
  IF v_wo.asset_id IS NOT NULL THEN
    UPDATE public.assets
    SET status = CASE WHEN status = 'decommissioned' THEN status ELSE 'operational' END,
        health_score = LEAST(100, health_score + 15),
        last_maintenance_at = now(),
        updated_at = now()
    WHERE id = v_wo.asset_id;
  END IF;

  -- resolve the linked incident
  IF v_wo.incident_id IS NOT NULL THEN
    UPDATE public.incidents
    SET status = 'resolved', resolved_at = now(), updated_at = now()
    WHERE id = v_wo.incident_id AND status NOT IN ('verified','closed');

    SELECT * INTO v_inc FROM public.incidents WHERE id = v_wo.incident_id;

    INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes)
    VALUES (v_wo.incident_id, 'resolved', p_actor, 'Resolved via work order ' || v_wo.code || '. ' || COALESCE(p_notes, ''));

    -- notify the original reporter
    IF v_inc.reported_by_profile IS NOT NULL THEN
      PERFORM public.scnms_notify(v_inc.reported_by_profile, 'Incident resolved', 'Incident ' || v_inc.code || ' was resolved by the field team', 'resolution', 'incidents', v_inc.id);
    END IF;
  END IF;

  PERFORM public.scnms_audit(p_actor, 'complete_work_order', 'work_orders', p_wo, jsonb_build_object('notes', p_notes));
END;
$$;

-- ---------- COMPLAINT -> INCIDENT ----------
CREATE OR REPLACE FUNCTION public.scnms_convert_complaint(p_complaint uuid, p_actor uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_c record;
  v_type text;
  v_incident uuid;
BEGIN
  SELECT * INTO v_c FROM public.complaints WHERE id = p_complaint;
  IF NOT FOUND THEN RAISE EXCEPTION 'complaint not found'; END IF;

  v_type := CASE v_c.category
    WHEN 'water' THEN 'water_shortage'
    WHEN 'electricity' THEN 'power_outage'
    WHEN 'traffic' THEN 'congestion'
    WHEN 'waste' THEN 'bin_overflow'
    WHEN 'environment' THEN 'air_pollution'
    WHEN 'roads' THEN 'road_damage'
    WHEN 'streetlight' THEN 'streetlight_out'
    ELSE 'other'
  END;

  UPDATE public.complaints SET status = 'triaged', updated_at = now() WHERE id = p_complaint;

  v_incident := public.scnms_report_incident(
    'Citizen complaint: ' || v_c.title, v_c.description, v_type, 'medium', 'citizen',
    NULL, NULL, v_c.ward_id,
    (SELECT CASE WHEN v_c.location IS NOT NULL THEN st_y(v_c.location::geometry) END),
    (SELECT CASE WHEN v_c.location IS NOT NULL THEN st_x(v_c.location::geometry) END),
    p_actor
  );

  UPDATE public.incidents SET reported_by_profile = v_c.citizen_profile_id WHERE id = v_incident;
  UPDATE public.complaints SET incident_id = v_incident, updated_at = now() WHERE id = p_complaint;

  PERFORM public.scnms_notify(v_c.citizen_profile_id, 'Complaint registered', 'Your complaint was registered as incident and routed to the concerned department', 'complaint', 'complaints', p_complaint);

  RETURN v_incident;
END;
$$;

-- ---------- PREDICTIVE MAINTENANCE ----------
CREATE OR REPLACE FUNCTION public.scnms_generate_recommendations()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT a.id, a.name, a.health_score, a.criticality,
      (SELECT count(*)::int FROM public.incidents i WHERE i.asset_id = a.id AND i.created_at > now() - interval '30 days') AS recent_incidents
    FROM public.assets a
    WHERE a.status <> 'decommissioned'
      AND NOT EXISTS (SELECT 1 FROM public.maintenance_recommendations mr WHERE mr.asset_id = a.id AND mr.status = 'open')
      AND (a.health_score < 40 OR a.next_maintenance_due < current_date OR
           (SELECT count(*) FROM public.incidents i WHERE i.asset_id = a.id AND i.created_at > now() - interval '30 days') >= 3)
  LOOP
    INSERT INTO public.maintenance_recommendations (asset_id, recommendation, risk_level, failure_probability, basis)
    VALUES (
      v_rec.id,
      'Asset ' || v_rec.name || ': health score ' || v_rec.health_score || ' with ' || v_rec.recent_incidents || ' incidents in 30 days - schedule preventive maintenance',
      CASE WHEN v_rec.criticality = 'critical' OR v_rec.health_score < 25 THEN 'critical'::public.severity
           WHEN v_rec.health_score < 40 THEN 'high'::public.severity ELSE 'medium'::public.severity END,
      ROUND((100 - v_rec.health_score) / 100.0, 2),
      'health score and incident history'
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- ---------- EXECUTE GRANTS ----------
REVOKE EXECUTE ON FUNCTION public.scnms_notify(uuid, text, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_audit(uuid, text, text, uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_report_incident(text, text, text, text, text, uuid, uuid, uuid, double precision, double precision, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_ingest_reading(uuid, numeric, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_escalate_breached_incidents() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_auto_assign_team(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_assign_incident(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_complete_work_order(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_convert_complaint(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.scnms_generate_recommendations() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.scnms_notify(uuid, text, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_audit(uuid, text, text, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_report_incident(text, text, text, text, text, uuid, uuid, uuid, double precision, double precision, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_ingest_reading(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_escalate_breached_incidents() TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_auto_assign_team(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_assign_incident(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_complete_work_order(uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_convert_complaint(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scnms_generate_recommendations() TO authenticated;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
GRANT USAGE ON SEQUENCE public.scnms_incident_seq, public.scnms_wo_seq, public.scnms_complaint_seq TO authenticated, service_role;
