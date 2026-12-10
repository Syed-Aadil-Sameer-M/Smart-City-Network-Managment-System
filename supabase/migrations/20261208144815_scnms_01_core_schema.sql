/*
# SCNMS Part 1a - Core schema: departments, wards, profiles, assets, dependencies

1. Purpose
Foundational schema for the Smart City Network Management System (SCNMS), using Mysuru,
Karnataka as the demonstration city. Creates the organizational backbone (departments,
wards), user profiles with the 9 city roles, infrastructure assets with geospatial
locations and health scoring, and asset dependency tracking.

2. New Tables
- `departments`: city departments. Columns: id, code (unique), name, head_user_id, contact_email, sla_hours_default, created_at.
- `wards`: Mysuru wards. Columns: id, ward_number (unique), name, boundaries (JSON), population, created_at.
- `profiles`: linked 1:1 to auth.users. Columns: id (= auth user id), email, full_name, role (9 roles), department_id, ward_id, phone, is_active, created_at.
- `assets`: infrastructure assets. Columns: id, asset_code, name, asset_type, category, department_id, ward_id, location (PostGIS point), status, installed_date, criticality, health_score (0-100), last_maintenance_at, next_maintenance_due, metadata (JSONB), timestamps.
- `asset_dependencies`: edges between assets. Columns: id, asset_id, depends_on_id, dependency_type, created_at.

3. Modified Tables
- None. auth.users is referenced by profiles.id foreign key only.

4. Security
- RLS enabled on all 5 tables with separate per-verb policies.
- departments, wards, assets, dependencies: staff read/write; admin-limited deletes.
- profiles: users read/update their own; staff read all; users insert own on signup.
- Explicit grants to authenticated and service_role.

5. Important Notes
- Roles use enum `user_role` (9 roles); asset types/status use enums.
- Helper functions `is_city_staff()` / `has_role(text)` are STABLE SECURITY DEFINER.
- GiST index on assets.location for geospatial queries.
- Requires the postgis extension (enabled separately).
*/

-- ---------- ENUMS ----------
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM (
    'super_admin', 'commissioner', 'department_head', 'operations_controller',
    'field_officer', 'maintenance_engineer', 'iot_admin', 'data_analyst', 'citizen'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.asset_type AS ENUM (
    'road', 'pipeline', 'transformer', 'streetlight', 'drainage', 'water_tank',
    'traffic_signal', 'smart_bin', 'pump_station', 'sensor_gateway'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.asset_status AS ENUM ('operational', 'degraded', 'under_maintenance', 'faulty', 'decommissioned');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------- DEPARTMENTS (FK to profiles added after profiles exists) ----------
CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  head_user_id uuid,
  contact_email text,
  sla_hours_default integer NOT NULL DEFAULT 24,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- WARDS ----------
CREATE TABLE IF NOT EXISTS public.wards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ward_number integer UNIQUE NOT NULL,
  name text NOT NULL,
  boundaries jsonb,
  population integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- PROFILES ----------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text UNIQUE NOT NULL,
  full_name text NOT NULL,
  role public.user_role NOT NULL DEFAULT 'citizen',
  department_id uuid REFERENCES public.departments(id),
  ward_id uuid REFERENCES public.wards(id),
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.departments DROP CONSTRAINT IF EXISTS departments_head_user_id_fkey;
ALTER TABLE public.departments ADD CONSTRAINT departments_head_user_id_fkey FOREIGN KEY (head_user_id) REFERENCES public.profiles(id);

-- ---------- HELPER FUNCTIONS ----------
CREATE OR REPLACE FUNCTION public.has_role(r text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role::text = r AND is_active
  );
$$;

CREATE OR REPLACE FUNCTION public.is_city_staff()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role::text IN ('super_admin','commissioner','department_head','operations_controller',
                         'field_officer','maintenance_engineer','iot_admin','data_analyst')
      AND is_active
  );
$$;

-- ---------- ASSETS ----------
CREATE TABLE IF NOT EXISTS public.assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_code text UNIQUE NOT NULL,
  name text NOT NULL,
  asset_type public.asset_type NOT NULL,
  category text NOT NULL CHECK (category IN ('water','electricity','traffic','waste','environment','public_works')),
  department_id uuid REFERENCES public.departments(id),
  ward_id uuid REFERENCES public.wards(id),
  location geography(Point, 4326),
  status public.asset_status NOT NULL DEFAULT 'operational',
  installed_date date,
  criticality text NOT NULL DEFAULT 'medium' CHECK (criticality IN ('low','medium','high','critical')),
  health_score integer NOT NULL DEFAULT 100 CHECK (health_score BETWEEN 0 AND 100),
  last_maintenance_at timestamptz,
  next_maintenance_due date,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assets_location_gix ON public.assets USING gist (location);
CREATE INDEX IF NOT EXISTS assets_type_idx ON public.assets (asset_type);
CREATE INDEX IF NOT EXISTS assets_ward_idx ON public.assets (ward_id);
CREATE INDEX IF NOT EXISTS assets_dept_idx ON public.assets (department_id);
CREATE INDEX IF NOT EXISTS assets_status_idx ON public.assets (status);

-- ---------- ASSET DEPENDENCIES ----------
CREATE TABLE IF NOT EXISTS public.asset_dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  depends_on_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  dependency_type text NOT NULL DEFAULT 'supported_by' CHECK (dependency_type IN ('powered_by','fed_by','part_of','supported_by')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, depends_on_id)
);

CREATE INDEX IF NOT EXISTS asset_deps_asset_idx ON public.asset_dependencies (asset_id);
CREATE INDEX IF NOT EXISTS asset_deps_depends_idx ON public.asset_dependencies (depends_on_id);

-- ---------- RLS ----------
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_dependencies ENABLE ROW LEVEL SECURITY;

-- profiles policies
DROP POLICY IF EXISTS "read own profile" ON public.profiles;
CREATE POLICY "read own profile" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "staff read all profiles" ON public.profiles;
CREATE POLICY "staff read all profiles" ON public.profiles FOR SELECT TO authenticated USING (public.is_city_staff());

DROP POLICY IF EXISTS "update own profile" ON public.profiles;
CREATE POLICY "update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "users insert own profile" ON public.profiles;
CREATE POLICY "users insert own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

-- departments policies
DROP POLICY IF EXISTS "staff read departments" ON public.departments;
CREATE POLICY "staff read departments" ON public.departments FOR SELECT TO authenticated USING (public.is_city_staff());

DROP POLICY IF EXISTS "admin write departments" ON public.departments;
CREATE POLICY "admin write departments" ON public.departments FOR INSERT TO authenticated WITH CHECK (public.has_role('super_admin') OR public.has_role('commissioner'));

DROP POLICY IF EXISTS "admin update departments" ON public.departments;
CREATE POLICY "admin update departments" ON public.departments FOR UPDATE TO authenticated USING (public.has_role('super_admin') OR public.has_role('commissioner')) WITH CHECK (true);

-- wards policies (citizens read wards for location-based reporting)
DROP POLICY IF EXISTS "staff read wards" ON public.wards;
CREATE POLICY "staff read wards" ON public.wards FOR SELECT TO authenticated USING (public.is_city_staff());

DROP POLICY IF EXISTS "all read wards" ON public.wards;
CREATE POLICY "all read wards" ON public.wards FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "admin write wards" ON public.wards;
CREATE POLICY "admin write wards" ON public.wards FOR INSERT TO authenticated WITH CHECK (public.has_role('super_admin') OR public.has_role('commissioner'));

-- assets policies
DROP POLICY IF EXISTS "staff read assets" ON public.assets;
CREATE POLICY "staff read assets" ON public.assets FOR SELECT TO authenticated USING (public.is_city_staff());

DROP POLICY IF EXISTS "staff insert assets" ON public.assets;
CREATE POLICY "staff insert assets" ON public.assets FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());

DROP POLICY IF EXISTS "staff update assets" ON public.assets;
CREATE POLICY "staff update assets" ON public.assets FOR UPDATE TO authenticated USING (public.is_city_staff()) WITH CHECK (public.is_city_staff());

DROP POLICY IF EXISTS "admin delete assets" ON public.assets;
CREATE POLICY "admin delete assets" ON public.assets FOR DELETE TO authenticated USING (public.has_role('super_admin') OR public.has_role('commissioner'));

-- dependency policies
DROP POLICY IF EXISTS "staff read dependencies" ON public.asset_dependencies;
CREATE POLICY "staff read dependencies" ON public.asset_dependencies FOR SELECT TO authenticated USING (public.is_city_staff());

DROP POLICY IF EXISTS "staff insert dependencies" ON public.asset_dependencies;
CREATE POLICY "staff insert dependencies" ON public.asset_dependencies FOR INSERT TO authenticated WITH CHECK (public.is_city_staff());

DROP POLICY IF EXISTS "staff delete dependencies" ON public.asset_dependencies;
CREATE POLICY "staff delete dependencies" ON public.asset_dependencies FOR DELETE TO authenticated USING (public.is_city_staff());

-- ---------- GRANTS ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.wards TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.asset_dependencies TO authenticated;
GRANT SELECT, UPDATE, INSERT ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments, public.wards, public.assets, public.asset_dependencies, public.profiles TO service_role;
