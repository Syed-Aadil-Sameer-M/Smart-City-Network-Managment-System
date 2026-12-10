/*
# SCNMS Part 1b - Operational schema: IoT, incidents, workforce, complaints, automation, notifications

1. Purpose
Operational tables for SCNMS: IoT devices and sensor readings, the centralized incident
engine tables (incidents + incident history), workforce (teams, vehicles), work orders,
citizen complaints and feedback, notifications, audit logs, environmental/traffic records,
and automation rules.

2. New Tables
- `iot_devices`: registered devices. Columns: id, device_code (unique), name, device_type (enum), asset_id (optional link), ward_id, location, status (enum), battery_level, last_seen_at, firmware_version, metadata, created_at.
- `sensor_readings`: time-series readings. Columns: id, device_id, reading_type, value (numeric), unit, recorded_at, is_anomaly (bool), anomaly_reason.
- `incidents`: centralized incidents. Columns: id, code (unique), title, description, incident_type, severity (enum), status (enum), source (enum), asset_id, device_id, ward_id, department_id, location, reported_by_profile, assigned_team_id, sla_due_at, escalated (bool), escalation_level, resolved_at, verified_at, verification_rating, created_at, updated_at.
- `incident_history`: full audit trail per incident. Columns: id, incident_id, action, actor_profile_id, notes, payload jsonb, created_at.
- `teams`: field teams. Columns: id, name, department_id, ward_id, lead_profile_id, status, skills text[], created_at.
- `team_members`: membership. Columns: id, team_id, profile_id, role_in_team, joined_at, UNIQUE(team_id, profile_id).
- `vehicles`: fleet. Columns: id, code (unique), vehicle_type, department_id, team_id, status, capacity_kg, created_at.
- `work_orders`: maintenance tasks. Columns: id, code (unique), title, description, wo_type (enum), status (enum), priority, incident_id, asset_id, team_id, assigned_profile_id, department_id, ward_id, due_at, completed_at, completion_notes, created_by_profile, created_at, updated_at.
- `complaints`: citizen complaints. Columns: id, code (unique), citizen_profile_id, title, description, category, status (enum), incident_id, ward_id, location, photo_url, created_at, updated_at.
- `complaint_feedback`: feedback on resolution. Columns: id, complaint_id, rating (1-5), comment, created_at.
- `notifications`: user notifications. Columns: id, profile_id (recipient), title, body, notification_type, ref_table, ref_id, is_read, created_at.
- `audit_logs`: activity history. Columns: id, actor_profile_id, action, entity_type, entity_id, details jsonb, created_at.
- `environmental_readings`: air/noise/water quality records. Columns: id, station_asset_id, ward_id, metric, value, unit, recorded_at, quality_band.
- `traffic_records`: traffic snapshots. Columns: id, location_asset_id, ward_id, density_level, vehicle_count, avg_speed_kph, congestion_index, recorded_at.
- `automation_rules`: rule-based event automation. Columns: id, name, event_type, conditions jsonb, actions jsonb, is_active, run_count, last_run_at, created_at.
- `maintenance_recommendations`: predictive maintenance output. Columns: id, asset_id, recommendation, risk_level, failure_probability, basis, status, created_at.

3. Security
- RLS enabled on all tables, per-verb policies.
- Staff-only read/write for iot, incidents (citizens can read own complaints; citizens can read incidents too - transparency), workforce, automation, analytics.
- Citizens can insert complaints, read own complaints, insert feedback on own complaints.
- Citizens read own notifications.
- Explicit grants to authenticated + service_role.

4. Important Notes
- Indexes on hot paths: device readings by device+time, incidents by status/severity/ward, work orders by team/status, notifications by profile/read.
- SLA tracking uses sla_due_at + escalation flags on incidents.
*/

-- ---------- ENUMS ----------
DO $$ BEGIN
  CREATE TYPE public.device_type AS ENUM ('water_pressure','water_level','flow_meter','leak_detector','power_meter','transformer_monitor','air_quality','noise_sensor','water_quality','traffic_counter','bin_fill_sensor','temperature','weather_station');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.device_status AS ENUM ('online','offline','maintenance','faulty');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.incident_type AS ENUM ('water_leak','water_shortage','power_outage','transformer_fault','streetlight_out','traffic_accident','congestion','road_damage','bin_overflow','illegal_dumping','drainage_block','drainage_overflow','air_pollution','noise_complaint','sensor_anomaly','other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.severity AS ENUM ('low','medium','high','critical');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.incident_status AS ENUM ('open','assigned','in_progress','resolved','verified','closed','escalated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.incident_source AS ENUM ('citizen','sensor','field_officer','automation','controller');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.wo_type AS ENUM ('inspection','repair','replacement','cleaning','installation','calibration');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.wo_status AS ENUM ('pending','assigned','in_progress','completed','cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.complaint_status AS ENUM ('submitted','triaged','in_progress','resolved','rejected','reopened');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------- IOT DEVICES ----------
CREATE TABLE IF NOT EXISTS public.iot_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_code text UNIQUE NOT NULL,
  name text NOT NULL,
  device_type public.device_type NOT NULL,
  asset_id uuid REFERENCES public.assets(id),
  ward_id uuid REFERENCES public.wards(id),
  location geography(Point, 4326),
  status public.device_status NOT NULL DEFAULT 'online',
  battery_level integer CHECK (battery_level BETWEEN 0 AND 100),
  last_seen_at timestamptz,
  firmware_version text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS iot_devices_type_idx ON public.iot_devices (device_type);
CREATE INDEX IF NOT EXISTS iot_devices_asset_idx ON public.iot_devices (asset_id);
CREATE INDEX IF NOT EXISTS iot_devices_location_gix ON public.iot_devices USING gist (location);

-- ---------- SENSOR READINGS ----------
CREATE TABLE IF NOT EXISTS public.sensor_readings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES public.iot_devices(id) ON DELETE CASCADE,
  reading_type text NOT NULL,
  value numeric NOT NULL,
  unit text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  is_anomaly boolean NOT NULL DEFAULT false,
  anomaly_reason text
);

CREATE INDEX IF NOT EXISTS readings_device_time_idx ON public.sensor_readings (device_id, recorded_at DESC);

-- ---------- TEAMS ----------
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  department_id uuid REFERENCES public.departments(id),
  ward_id uuid REFERENCES public.wards(id),
  lead_profile_id uuid REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','on_assignment')),
  skills text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_in_team text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, profile_id)
);

-- ---------- VEHICLES ----------
CREATE TABLE IF NOT EXISTS public.vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('truck','water_tanker','van','utility','bus','ambulance')),
  department_id uuid REFERENCES public.departments(id),
  team_id uuid REFERENCES public.teams(id),
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','in_use','maintenance','out_of_service')),
  capacity_kg integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- INCIDENTS ----------
CREATE TABLE IF NOT EXISTS public.incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  title text NOT NULL,
  description text,
  incident_type public.incident_type NOT NULL,
  severity public.severity NOT NULL DEFAULT 'medium',
  status public.incident_status NOT NULL DEFAULT 'open',
  source public.incident_source NOT NULL DEFAULT 'automation',
  asset_id uuid REFERENCES public.assets(id),
  device_id uuid REFERENCES public.iot_devices(id),
  ward_id uuid REFERENCES public.wards(id),
  department_id uuid REFERENCES public.departments(id),
  location geography(Point, 4326),
  reported_by_profile uuid REFERENCES public.profiles(id),
  assigned_team_id uuid REFERENCES public.teams(id),
  sla_due_at timestamptz,
  sla_breached boolean NOT NULL DEFAULT false,
  escalation_level integer NOT NULL DEFAULT 0,
  resolved_at timestamptz,
  verified_at timestamptz,
  verification_rating integer CHECK (verification_rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS incidents_status_idx ON public.incidents (status);
CREATE INDEX IF NOT EXISTS incidents_severity_idx ON public.incidents (severity);
CREATE INDEX IF NOT EXISTS incidents_ward_idx ON public.incidents (ward_id);
CREATE INDEX IF NOT EXISTS incidents_dept_idx ON public.incidents (department_id);
CREATE INDEX IF NOT EXISTS incidents_sla_idx ON public.incidents (sla_due_at) WHERE sla_breached = false AND status NOT IN ('resolved','verified','closed');
CREATE INDEX IF NOT EXISTS incidents_location_gix ON public.incidents USING gist (location);

-- ---------- INCIDENT HISTORY ----------
CREATE TABLE IF NOT EXISTS public.incident_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  action text NOT NULL,
  actor_profile_id uuid REFERENCES public.profiles(id),
  notes text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS incident_history_incident_idx ON public.incident_history (incident_id, created_at);

-- ---------- WORK ORDERS ----------
CREATE TABLE IF NOT EXISTS public.work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  title text NOT NULL,
  description text,
  wo_type public.wo_type NOT NULL DEFAULT 'repair',
  status public.wo_status NOT NULL DEFAULT 'pending',
  priority public.severity NOT NULL DEFAULT 'medium',
  incident_id uuid REFERENCES public.incidents(id),
  asset_id uuid REFERENCES public.assets(id),
  team_id uuid REFERENCES public.teams(id),
  assigned_profile_id uuid REFERENCES public.profiles(id),
  department_id uuid REFERENCES public.departments(id),
  ward_id uuid REFERENCES public.wards(id),
  due_at timestamptz,
  completed_at timestamptz,
  completion_notes text,
  created_by_profile uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS work_orders_status_idx ON public.work_orders (status);
CREATE INDEX IF NOT EXISTS work_orders_team_idx ON public.work_orders (team_id);
CREATE INDEX IF NOT EXISTS work_orders_incident_idx ON public.work_orders (incident_id);
CREATE INDEX IF NOT EXISTS work_orders_asset_idx ON public.work_orders (asset_id);

-- ---------- COMPLAINTS ----------
CREATE TABLE IF NOT EXISTS public.complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  citizen_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  title text NOT NULL,
  description text,
  category text NOT NULL CHECK (category IN ('water','electricity','traffic','waste','environment','roads','streetlight','other')),
  status public.complaint_status NOT NULL DEFAULT 'submitted',
  incident_id uuid REFERENCES public.incidents(id),
  ward_id uuid REFERENCES public.wards(id),
  location geography(Point, 4326),
  photo_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS complaints_citizen_idx ON public.complaints (citizen_profile_id);
CREATE INDEX IF NOT EXISTS complaints_status_idx ON public.complaints (status);

CREATE TABLE IF NOT EXISTS public.complaint_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
  citizen_profile_id uuid REFERENCES public.profiles(id),
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (complaint_id)
);

-- ---------- NOTIFICATIONS ----------
CREATE TABLE IF NOT EXISTS public.notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text,
  notification_type text NOT NULL DEFAULT 'info',
  ref_table text,
  ref_id uuid,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_profile_idx ON public.notifications (profile_id, is_read, created_at DESC);

-- ---------- AUDIT LOGS ----------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_profile_id uuid REFERENCES public.profiles(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON public.audit_logs (entity_type, entity_id);

-- ---------- ENVIRONMENTAL READINGS ----------
CREATE TABLE IF NOT EXISTS public.environmental_readings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  station_asset_id uuid REFERENCES public.assets(id),
  ward_id uuid REFERENCES public.wards(id),
  metric text NOT NULL CHECK (metric IN ('aqi','pm25','pm10','noise_db','water_ph','water_turbidity','temperature_c','co2_ppm')),
  value numeric NOT NULL,
  unit text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  quality_band text CHECK (quality_band IN ('good','moderate','poor','hazardous'))
);

CREATE INDEX IF NOT EXISTS env_readings_metric_time_idx ON public.environmental_readings (metric, recorded_at DESC);

-- ---------- TRAFFIC RECORDS ----------
CREATE TABLE IF NOT EXISTS public.traffic_records (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  location_asset_id uuid REFERENCES public.assets(id),
  ward_id uuid REFERENCES public.wards(id),
  density_level text NOT NULL CHECK (density_level IN ('low','moderate','high','gridlock')),
  vehicle_count integer,
  avg_speed_kph numeric,
  congestion_index numeric,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS traffic_records_time_idx ON public.traffic_records (recorded_at DESC);

-- ---------- AUTOMATION RULES ----------
CREATE TABLE IF NOT EXISTS public.automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  event_type text NOT NULL,
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  run_count integer NOT NULL DEFAULT 0,
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- MAINTENANCE RECOMMENDATIONS ----------
CREATE TABLE IF NOT EXISTS public.maintenance_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  recommendation text NOT NULL,
  risk_level public.severity NOT NULL DEFAULT 'medium',
  failure_probability numeric NOT NULL DEFAULT 0.5,
  basis text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','dismissed','converted')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- RLS: STAFF TABLES ----------
ALTER TABLE public.iot_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sensor_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incident_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.environmental_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.traffic_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaint_feedback ENABLE ROW LEVEL SECURITY;

-- IoT: staff full access
DROP POLICY IF EXISTS "staff iot read" ON public.iot_devices;
CREATE POLICY "staff iot read" ON public.iot_devices FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff iot insert" ON public.iot_devices;
CREATE POLICY "staff iot insert" ON public.iot_devices FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff iot update" ON public.iot_devices;
CREATE POLICY "staff iot update" ON public.iot_devices FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff iot delete" ON public.iot_devices;
CREATE POLICY "staff iot delete" ON public.iot_devices FOR DELETE TO authenticated USING (public.has_role('super_admin') OR public.has_role('iot_admin'));

DROP POLICY IF EXISTS "staff readings read" ON public.sensor_readings;
CREATE POLICY "staff readings read" ON public.sensor_readings FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff readings insert" ON public.sensor_readings;
CREATE POLICY "staff readings insert" ON public.sensor_readings FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());

-- teams / team_members / vehicles
DROP POLICY IF EXISTS "staff teams read" ON public.teams;
CREATE POLICY "staff teams read" ON public.teams FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff teams write" ON public.teams;
CREATE POLICY "staff teams write" ON public.teams FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff teams update" ON public.teams;
CREATE POLICY "staff teams update" ON public.teams FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());

DROP POLICY IF EXISTS "staff team_members read" ON public.team_members;
CREATE POLICY "staff team_members read" ON public.team_members FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff team_members write" ON public.team_members;
CREATE POLICY "staff team_members write" ON public.team_members FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff team_members delete" ON public.team_members;
CREATE POLICY "staff team_members delete" ON public.team_members FOR DELETE TO authenticated USING (public.is_city_staff());

DROP POLICY IF EXISTS "staff vehicles read" ON public.vehicles;
CREATE POLICY "staff vehicles read" ON public.vehicles FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff vehicles write" ON public.vehicles;
CREATE POLICY "staff vehicles write" ON public.vehicles FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff vehicles update" ON public.vehicles;
CREATE POLICY "staff vehicles update" ON public.vehicles FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());

-- incidents: staff full; citizens read (city transparency)
DROP POLICY IF EXISTS "all incidents read" ON public.incidents;
CREATE POLICY "all incidents read" ON public.incidents FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "staff incidents insert" ON public.incidents;
CREATE POLICY "staff incidents insert" ON public.incidents FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff incidents update" ON public.incidents;
CREATE POLICY "staff incidents update" ON public.incidents FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());

DROP POLICY IF EXISTS "all incident history read" ON public.incident_history;
CREATE POLICY "all incident history read" ON public.incident_history FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "staff incident history insert" ON public.incident_history;
CREATE POLICY "staff incident history insert" ON public.incident_history FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());

-- work orders: staff
DROP POLICY IF EXISTS "staff wo read" ON public.work_orders;
CREATE POLICY "staff wo read" ON public.work_orders FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff wo insert" ON public.work_orders;
CREATE POLICY "staff wo insert" ON public.work_orders FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff wo update" ON public.work_orders;
CREATE POLICY "staff wo update" ON public.work_orders FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff wo delete" ON public.work_orders;
CREATE POLICY "staff wo delete" ON public.work_orders FOR DELETE TO authenticated USING (public.has_role('super_admin') OR public.has_role('operations_controller'));

-- notifications: own only
DROP POLICY IF EXISTS "own notifications read" ON public.notifications;
CREATE POLICY "own notifications read" ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = profile_id);
DROP POLICY IF EXISTS "own notifications update" ON public.notifications;
CREATE POLICY "own notifications update" ON public.notifications FOR UPDATE TO authenticated USING (auth.uid() = profile_id) WITH CHECK (auth.uid() = profile_id);

-- audit logs: staff read; system insert via service role
DROP POLICY IF EXISTS "staff audit read" ON public.audit_logs;
CREATE POLICY "staff audit read" ON public.audit_logs FOR SELECT TO authenticated USING (public.is_city_staff());

-- environmental / traffic: staff read-write, citizens read
DROP POLICY IF EXISTS "all env read" ON public.environmental_readings;
CREATE POLICY "all env read" ON public.environmental_readings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "staff env insert" ON public.environmental_readings;
CREATE POLICY "staff env insert" ON public.environmental_readings FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());

DROP POLICY IF EXISTS "all traffic read" ON public.traffic_records;
CREATE POLICY "all traffic read" ON public.traffic_records FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "staff traffic insert" ON public.traffic_records;
CREATE POLICY "staff traffic insert" ON public.traffic_records FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());

-- automation rules + recommendations: staff
DROP POLICY IF EXISTS "staff automation read" ON public.automation_rules;
CREATE POLICY "staff automation read" ON public.automation_rules FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff automation write" ON public.automation_rules;
CREATE POLICY "staff automation write" ON public.automation_rules FOR INSERT TO authenticated WITH CHECK (public.has_role('super_admin') OR public.has_role('iot_admin') OR public.has_role('operations_controller'));
DROP POLICY IF EXISTS "staff automation update" ON public.automation_rules;
CREATE POLICY "staff automation update" ON public.automation_rules FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());

DROP POLICY IF EXISTS "staff recommendations read" ON public.maintenance_recommendations;
CREATE POLICY "staff recommendations read" ON public.maintenance_recommendations FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "staff recommendations insert" ON public.maintenance_recommendations;
CREATE POLICY "staff recommendations insert" ON public.maintenance_recommendations FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());
DROP POLICY IF EXISTS "staff recommendations update" ON public.maintenance_recommendations;
CREATE POLICY "staff recommendations update" ON public.maintenance_recommendations FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());

-- complaints: citizens manage own; staff manage all
DROP POLICY IF EXISTS "citizen own complaints read" ON public.complaints;
CREATE POLICY "citizen own complaints read" ON public.complaints FOR SELECT TO authenticated USING (auth.uid() = citizen_profile_id);
DROP POLICY IF EXISTS "staff complaints read" ON public.complaints;
CREATE POLICY "staff complaints read" ON public.complaints FOR SELECT TO authenticated USING (public.is_city_staff());
DROP POLICY IF EXISTS "citizen complaints insert" ON public.complaints;
CREATE POLICY "citizen complaints insert" ON public.complaints FOR INSERT TO authenticated WITH CHECK (auth.uid() = citizen_profile_id);
DROP POLICY IF EXISTS "staff complaints update" ON public.complaints;
CREATE POLICY "staff complaints update" ON public.complaints FOR UPDATE TO authenticated USING (public.is_city_staff() OR auth.uid() = citizen_profile_id) WITH CHECK (public.is_city_staff() OR auth.uid() = citizen_profile_id);

DROP POLICY IF EXISTS "feedback read" ON public.complaint_feedback;
CREATE POLICY "feedback read" ON public.complaint_feedback FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "citizen feedback insert" ON public.complaint_feedback;
CREATE POLICY "citizen feedback insert" ON public.complaint_feedback FOR INSERT TO authenticated WITH CHECK (auth.uid() = citizen_profile_id);

-- ---------- GRANTS ----------
GRANT SELECT, INSERT, UPDATE ON public.iot_devices, public.sensor_readings, public.teams, public.team_members, public.vehicles, public.incidents, public.incident_history, public.work_orders, public.environmental_readings, public.traffic_records, public.maintenance_recommendations TO authenticated;
GRANT SELECT, DELETE ON public.iot_devices, public.work_orders TO authenticated;
GRANT SELECT, UPDATE ON public.automation_rules TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs, public.complaint_feedback TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.complaints TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
