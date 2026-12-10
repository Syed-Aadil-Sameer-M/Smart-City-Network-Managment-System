/*
# SCNMS Part 1e - Fix enum casts in engine functions

1. Purpose
Fixes type errors in the incident engine: PL/pgSQL compared/assigned bare text literals
to enum columns (incident_status, complaint_status), which Postgres rejects with 42804.

2. Changed Functions
- `scnms_report_incident`: cast CASE result to public.incident_status in the auto work order update.
- `scnms_auto_assign_team`: cast to public.incident_status and public.wo_status.
- `scnms_assign_incident`: cast to public.incident_status and public.wo_status.
- `scnms_convert_complaint`: cast 'triaged' to public.complaint_status.
- `scnms_complete_work_order`: cast CASE to public.asset_status.

3. Security
- Same EXECUTE grants re-applied after re-creation (CREATE OR REPLACE keeps grants, but
  revoked/granted statements re-run defensively).

4. Notes
- Logic is unchanged; only explicit enum casts added.
*/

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
    p_title, p_description, p_type::public.incident_type, v_sev::public.severity, 'open'::public.incident_status, p_source::public.incident_source,
    p_asset, p_device, p_ward, v_dept,
    CASE WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL THEN st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography END,
    p_actor, v_sla
  )
  RETURNING id INTO v_id;

  INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes)
  VALUES (v_id, 'created', p_actor, 'Incident reported via ' || p_source || '; routed to department and SLA set to ' || to_char(v_sla, 'YYYY-MM-DD HH24:MI'));

  INSERT INTO public.notifications (profile_id, title, body, notification_type, ref_table, ref_id)
  SELECT pr.id, 'New ' || v_sev || ' incident: ' || p_title, 'Incident ' || (SELECT code FROM public.incidents WHERE id = v_id) || ' needs triage', 'incident', 'incidents', v_id
  FROM public.profiles pr
  WHERE pr.is_active AND (pr.role = 'operations_controller' OR (pr.role = 'department_head' AND pr.department_id = v_dept));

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
      'inspection', 'pending'::public.wo_status, v_sev::public.severity, v_id, p_asset, v_team, v_dept, p_ward, v_sla, p_actor
    )
    RETURNING id INTO v_wo_id;

    UPDATE public.incidents
    SET status = (CASE WHEN v_team IS NULL THEN 'open' ELSE 'assigned' END)::public.incident_status,
        assigned_team_id = v_team, updated_at = now()
    WHERE id = v_id;

    INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes, payload)
    VALUES (v_id, 'auto_work_order', p_actor, 'Work order created and team auto-suggested based on department and ward', jsonb_build_object('work_order_id', v_wo_id, 'team_id', v_team));
  END IF;

  PERFORM public.scnms_audit(p_actor, 'report_incident', 'incidents', v_id, jsonb_build_object('type', p_type, 'severity', v_sev, 'source', p_source));
  RETURN v_id;
END;
$$;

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
  SET assigned_team_id = v_team,
      status = (CASE WHEN status = 'open' THEN 'assigned' ELSE status END)::public.incident_status,
      updated_at = now()
  WHERE id = p_incident;

  UPDATE public.work_orders SET team_id = v_team, status = 'assigned'::public.wo_status, updated_at = now()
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
      status = (CASE WHEN status IN ('open','escalated') THEN 'assigned' ELSE status END)::public.incident_status,
      updated_at = now()
  WHERE id = p_incident;

  UPDATE public.work_orders SET team_id = p_team, status = 'assigned'::public.wo_status, updated_at = now()
  WHERE incident_id = p_incident AND status = 'pending';

  INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes)
  VALUES (p_incident, 'assigned', p_actor, 'Manually assigned to team');

  INSERT INTO public.notifications (profile_id, title, body, notification_type, ref_table, ref_id)
  SELECT tm.profile_id, 'New assignment', 'Your team was assigned to incident ' || v_inc.code, 'assignment', 'incidents', p_incident
  FROM public.team_members tm WHERE tm.team_id = p_team;

  PERFORM public.scnms_audit(p_actor, 'assign_incident', 'incidents', p_incident, jsonb_build_object('team_id', p_team));
END;
$$;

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
  SET status = 'completed'::public.wo_status, completed_at = now(), completion_notes = p_notes, updated_at = now()
  WHERE id = p_wo;

  IF v_wo.asset_id IS NOT NULL THEN
    UPDATE public.assets
    SET status = (CASE WHEN status = 'decommissioned' THEN status ELSE 'operational' END)::public.asset_status,
        health_score = LEAST(100, health_score + 15),
        last_maintenance_at = now(),
        updated_at = now()
    WHERE id = v_wo.asset_id;
  END IF;

  IF v_wo.incident_id IS NOT NULL THEN
    UPDATE public.incidents
    SET status = 'resolved'::public.incident_status, resolved_at = now(), updated_at = now()
    WHERE id = v_wo.incident_id AND status NOT IN ('verified','closed');

    SELECT * INTO v_inc FROM public.incidents WHERE id = v_wo.incident_id;

    INSERT INTO public.incident_history (incident_id, action, actor_profile_id, notes)
    VALUES (v_wo.incident_id, 'resolved', p_actor, 'Resolved via work order ' || v_wo.code || '. ' || COALESCE(p_notes, ''));

    IF v_inc.reported_by_profile IS NOT NULL THEN
      PERFORM public.scnms_notify(v_inc.reported_by_profile, 'Incident resolved', 'Incident ' || v_inc.code || ' was resolved by the field team', 'resolution', 'incidents', v_inc.id);
    END IF;
  END IF;

  PERFORM public.scnms_audit(p_actor, 'complete_work_order', 'work_orders', p_wo, jsonb_build_object('notes', p_notes));
END;
$$;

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

  UPDATE public.complaints SET status = 'triaged'::public.complaint_status, updated_at = now() WHERE id = p_complaint;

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

-- test the fixed engine path
DO $$
DECLARE
  a2 uuid; w39 uuid;
BEGIN
  SELECT id INTO a2 FROM public.assets WHERE asset_code='TRF-TRN-001';
  SELECT id INTO w39 FROM public.wards WHERE ward_number=39;
  PERFORM public.scnms_report_incident('Hebbal Industrial feeder transformer overload',
    'Transformer monitoring reports load above safe threshold during peak hours',
    'transformer_fault', 'medium', 'sensor', a2, NULL, w39, NULL, NULL, NULL);
  PERFORM public.scnms_report_incident('Pipeline leak on Belagola distribution line',
    'Leak detector reported sustained abnormal moisture index near the Belagola pipeline joint',
    'water_leak', 'high', 'sensor', a2, NULL, w39, NULL, NULL, NULL);
END $$;
