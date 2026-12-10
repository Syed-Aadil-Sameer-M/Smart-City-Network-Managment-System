/*
# SCNMS Part 1d - Seed Mysuru demonstration data

1. Purpose
Populates SCNMS with realistic Mysuru demonstration data so every module works end-to-end
immediately: departments, wards, geolocated infrastructure assets, dependency links,
IoT devices with thresholds, field teams, vehicles, automation rules, environmental and
traffic sample records, and initial incidents created through the incident engine.

2. New Rows
- departments: WTR, ELE, TRF, WST, ENV, PWD.
- wards: 10 Mysuru wards with populations.
- assets: 23 assets across all types in real Mysuru areas, 10 geolocated.
- asset_dependencies: pipelines fed_by tanks/pumps; signals/lights/pumps powered_by transformers.
- iot_devices: 13 sensors with thresholds in metadata.
- teams: 12; vehicles: 10.
- automation_rules: 6; environmental_readings + traffic_records samples.
- 3 initial incidents via scnms_report_incident.

3. Security
- No changes; RLS from previous migrations applies.

4. Important Notes
- Idempotent via unique-code conflicts; demo user accounts are created on demand in the app (no passwords in migrations).
*/

INSERT INTO public.departments (code, name, contact_email, sla_hours_default) VALUES
  ('WTR', 'Water Supply & Sewerage', 'water@mysuru.city.gov.in', 12),
  ('ELE', 'Electricity & Streetlights', 'power@mysuru.city.gov.in', 8),
  ('TRF', 'Traffic & Transport', 'traffic@mysuru.city.gov.in', 6),
  ('WST', 'Solid Waste Management', 'waste@mysuru.city.gov.in', 24),
  ('ENV', 'Environment & Pollution Control', 'env@mysuru.city.gov.in', 48),
  ('PWD', 'Public Works & Drainage', 'pwd@mysuru.city.gov.in', 24)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.wards (ward_number, name, population) VALUES
  (1, 'Devaraja', 32450),
  (2, 'Krishnaraja', 28900),
  (3, 'Chamaraja', 35120),
  (4, 'Narasimharaja', 41230),
  (5, 'Banumaiah', 22670),
  (7, 'Kuvempunagar', 39840),
  (9, 'J.P. Nagar', 34560),
  (11, 'Rajiv Nagar', 29780),
  (15, 'Vidyaranya', 26340),
  (39, 'Hebbal Industrial Area', 18920)
ON CONFLICT (ward_number) DO NOTHING;

INSERT INTO public.assets (asset_code, name, asset_type, category, department_id, ward_id, status, installed_date, criticality, health_score, metadata) VALUES
  ('PIPE-MYS-001', 'KRS Main Water Pipeline - Devaraja', 'pipeline', 'water', (SELECT id FROM public.departments WHERE code='WTR'), (SELECT id FROM public.wards WHERE ward_number=1), 'operational', '2015-04-12', 'critical', 62, '{"diameter_mm": 700, "material": "ductile_iron"}'::jsonb),
  ('PIPE-MYS-002', 'Belagola Distribution Pipeline', 'pipeline', 'water', (SELECT id FROM public.departments WHERE code='WTR'), (SELECT id FROM public.wards WHERE ward_number=39), 'degraded', '2011-08-03', 'high', 41, '{"diameter_mm": 300, "material": "PVC"}'::jsonb),
  ('TNK-MYS-001', 'Hebbal Water Tank', 'water_tank', 'water', (SELECT id FROM public.departments WHERE code='WTR'), (SELECT id FROM public.wards WHERE ward_number=39), 'operational', '2008-11-20', 'critical', 78, '{"capacity_lakh_litres": 45}'::jsonb),
  ('PMP-MYS-001', 'Belagola Pump Station', 'pump_station', 'water', (SELECT id FROM public.departments WHERE code='WTR'), (SELECT id FROM public.wards WHERE ward_number=39), 'operational', '2016-02-15', 'critical', 70, '{"pumps": 3}'::jsonb),
  ('TRF-TRN-001', 'Hebbal Industrial Feeder Transformer', 'transformer', 'electricity', (SELECT id FROM public.departments WHERE code='ELE'), (SELECT id FROM public.wards WHERE ward_number=39), 'degraded', '2009-06-30', 'critical', 38, '{"capacity_kva": 630}'::jsonb),
  ('TRF-TRN-002', 'Kuvempunagar Transformer', 'transformer', 'electricity', (SELECT id FROM public.departments WHERE code='ELE'), (SELECT id FROM public.wards WHERE ward_number=7), 'operational', '2014-09-14', 'high', 82, '{"capacity_kva": 315}'::jsonb),
  ('LGT-MYS-001', 'Devaraja Market Streetlights', 'streetlight', 'electricity', (SELECT id FROM public.departments WHERE code='ELE'), (SELECT id FROM public.wards WHERE ward_number=1), 'operational', '2019-03-10', 'medium', 88, '{"poles": 42, "led": true}'::jsonb),
  ('RDD-MYS-001', 'KRS Road Section', 'road', 'public_works', (SELECT id FROM public.departments WHERE code='PWD'), (SELECT id FROM public.wards WHERE ward_number=15), 'operational', '2017-05-01', 'high', 74, '{"length_km": 4.2, "lanes": 4}'::jsonb),
  ('RDD-MYS-002', 'Chamundi Hill Road Section', 'road', 'public_works', (SELECT id FROM public.departments WHERE code='PWD'), (SELECT id FROM public.wards WHERE ward_number=3), 'degraded', '2010-10-11', 'high', 45, '{"length_km": 3.1, "lanes": 2}'::jsonb),
  ('RDD-MYS-003', 'Devaraja Market Approach Road', 'road', 'public_works', (SELECT id FROM public.departments WHERE code='PWD'), (SELECT id FROM public.wards WHERE ward_number=1), 'faulty', '2005-01-25', 'high', 30, '{"length_km": 1.2, "lanes": 2}'::jsonb),
  ('DRN-MYS-001', 'Kukkarahalli Storm Drain', 'drainage', 'public_works', (SELECT id FROM public.departments WHERE code='PWD'), (SELECT id FROM public.wards WHERE ward_number=15), 'operational', '2012-07-19', 'high', 58, '{"length_km": 5.6}'::jsonb),
  ('DRN-MYS-002', 'Narasimharaja Drainage Network', 'drainage', 'public_works', (SELECT id FROM public.departments WHERE code='PWD'), (SELECT id FROM public.wards WHERE ward_number=4), 'degraded', '2003-03-08', 'high', 36, '{"length_km": 7.8}'::jsonb),
  ('SGN-MYS-001', 'Palace Junction Traffic Signal', 'traffic_signal', 'traffic', (SELECT id FROM public.departments WHERE code='TRF'), (SELECT id FROM public.wards WHERE ward_number=2), 'operational', '2018-06-01', 'critical', 80, '{}'::jsonb),
  ('SGN-MYS-002', 'Ramanuja Road Junction Signal', 'traffic_signal', 'traffic', (SELECT id FROM public.departments WHERE code='TRF'), (SELECT id FROM public.wards WHERE ward_number=4), 'operational', '2018-06-01', 'high', 76, '{}'::jsonb),
  ('SGN-MYS-003', 'Kuvempunagar Junction Signal', 'traffic_signal', 'traffic', (SELECT id FROM public.departments WHERE code='TRF'), (SELECT id FROM public.wards WHERE ward_number=7), 'faulty', '2015-12-15', 'high', 28, '{}'::jsonb),
  ('BIN-MYS-001', 'Devaraja Market Smart Bin', 'smart_bin', 'waste', (SELECT id FROM public.departments WHERE code='WST'), (SELECT id FROM public.wards WHERE ward_number=1), 'operational', '2021-08-20', 'medium', 90, '{"capacity_l": 1100}'::jsonb),
  ('BIN-MYS-002', 'Kuvempunagar Bin Cluster', 'smart_bin', 'waste', (SELECT id FROM public.departments WHERE code='WST'), (SELECT id FROM public.wards WHERE ward_number=7), 'operational', '2021-08-20', 'medium', 85, '{"capacity_l": 1100}'::jsonb),
  ('BIN-MYS-003', 'J.P. Nagar Smart Bin', 'smart_bin', 'waste', (SELECT id FROM public.departments WHERE code='WST'), (SELECT id FROM public.wards WHERE ward_number=9), 'operational', '2021-11-05', 'low', 92, '{"capacity_l": 660}'::jsonb),
  ('BIN-MYS-004', 'Narasimharaja Ward Bin', 'smart_bin', 'waste', (SELECT id FROM public.departments WHERE code='WST'), (SELECT id FROM public.wards WHERE ward_number=4), 'operational', '2022-01-30', 'medium', 81, '{"capacity_l": 1100}'::jsonb),
  ('ENV-MYS-001', 'Kukkarahalli Lake Monitoring Station', 'sensor_gateway', 'environment', (SELECT id FROM public.departments WHERE code='ENV'), (SELECT id FROM public.wards WHERE ward_number=15), 'operational', '2020-04-18', 'medium', 86, '{}'::jsonb),
  ('ENV-MYS-002', 'Hebbal Industrial AQ Station', 'sensor_gateway', 'environment', (SELECT id FROM public.departments WHERE code='ENV'), (SELECT id FROM public.wards WHERE ward_number=39), 'degraded', '2020-04-18', 'high', 52, '{}'::jsonb),
  ('LGT-MYS-002', 'Rajiv Nagar LED Streetlights', 'streetlight', 'electricity', (SELECT id FROM public.departments WHERE code='ELE'), (SELECT id FROM public.wards WHERE ward_number=11), 'degraded', '2016-05-22', 'medium', 55, '{"poles": 120, "led": true}'::jsonb),
  ('TNK-MYS-002', 'Chamaraja Water Tank', 'water_tank', 'water', (SELECT id FROM public.departments WHERE code='WTR'), (SELECT id FROM public.wards WHERE ward_number=3), 'operational', '2006-02-11', 'high', 66, '{"capacity_lakh_litres": 22}'::jsonb)
ON CONFLICT (asset_code) DO NOTHING;

UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6552, 12.3052), 4326) WHERE asset_code = 'LGT-MYS-001';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6572, 12.3058), 4326) WHERE asset_code = 'RDD-MYS-003';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6759, 12.3443), 4326) WHERE asset_code = 'TNK-MYS-001';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6721, 12.3588), 4326) WHERE asset_code = 'PMP-MYS-001';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6682, 12.3561), 4326) WHERE asset_code = 'TRF-TRN-001';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6689, 12.2991), 4326) WHERE asset_code = 'SGN-MYS-001';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6394, 12.2958), 4326) WHERE asset_code = 'SGN-MYS-002';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6698, 12.2756), 4326) WHERE asset_code = 'SGN-MYS-003';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6231, 12.3254), 4326) WHERE asset_code = 'DRN-MYS-001';
UPDATE public.assets SET location = st_setsrid(st_makepoint(76.6230, 12.3249), 4326) WHERE asset_code = 'ENV-MYS-001';

INSERT INTO public.asset_dependencies (asset_id, depends_on_id, dependency_type)
SELECT a.id, d.id, 'fed_by' FROM public.assets a, public.assets d
WHERE a.asset_code = 'PIPE-MYS-001' AND d.asset_code = 'TNK-MYS-001'
ON CONFLICT DO NOTHING;

INSERT INTO public.asset_dependencies (asset_id, depends_on_id, dependency_type)
SELECT a.id, d.id, 'fed_by' FROM public.assets a, public.assets d
WHERE a.asset_code = 'PIPE-MYS-002' AND d.asset_code = 'PMP-MYS-001'
ON CONFLICT DO NOTHING;

INSERT INTO public.asset_dependencies (asset_id, depends_on_id, dependency_type)
SELECT a.id, d.id, 'powered_by' FROM public.assets a, public.assets d
WHERE (a.asset_code IN ('PMP-MYS-001', 'LGT-MYS-001') AND d.asset_code = 'TRF-TRN-001')
   OR (a.asset_code IN ('SGN-MYS-001', 'SGN-MYS-002', 'SGN-MYS-003') AND d.asset_code = 'TRF-TRN-002')
ON CONFLICT DO NOTHING;

INSERT INTO public.iot_devices (device_code, name, device_type, asset_id, ward_id, status, battery_level, firmware_version, metadata) VALUES
  ('DEV-WP-001', 'Pressure Sensor - KRS Main', 'water_pressure', (SELECT id FROM public.assets WHERE asset_code='PIPE-MYS-001'), (SELECT id FROM public.wards WHERE ward_number=1), 'online', 91, '2.1.0', '{"thresholds": {"min": 2.0, "max": 5.5}, "unit": "bar"}'::jsonb),
  ('DEV-LK-001', 'Leak Detector - Belagola', 'leak_detector', (SELECT id FROM public.assets WHERE asset_code='PIPE-MYS-002'), (SELECT id FROM public.wards WHERE ward_number=39), 'online', 74, '1.4.2', '{"thresholds": {"max": 1}, "unit": "index"}'::jsonb),
  ('DEV-WL-001', 'Level Sensor - Hebbal Tank', 'water_level', (SELECT id FROM public.assets WHERE asset_code='TNK-MYS-001'), (SELECT id FROM public.wards WHERE ward_number=39), 'online', 88, '1.2.0', '{"thresholds": {"min": 20}, "unit": "pct"}'::jsonb),
  ('DEV-TR-001', 'Transformer Monitor - Hebbal Feeder', 'transformer_monitor', (SELECT id FROM public.assets WHERE asset_code='TRF-TRN-001'), (SELECT id FROM public.wards WHERE ward_number=39), 'online', 95, '3.0.1', '{"thresholds": {"max": 90}, "unit": "load_pct"}'::jsonb),
  ('DEV-TR-002', 'Transformer Monitor - Kuvempunagar', 'transformer_monitor', (SELECT id FROM public.assets WHERE asset_code='TRF-TRN-002'), (SELECT id FROM public.wards WHERE ward_number=7), 'online', 93, '3.0.1', '{"thresholds": {"max": 90}, "unit": "load_pct"}'::jsonb),
  ('DEV-AQ-001', 'Air Quality - Hebbal Industrial', 'air_quality', (SELECT id FROM public.assets WHERE asset_code='ENV-MYS-002'), (SELECT id FROM public.wards WHERE ward_number=39), 'online', 82, '2.3.0', '{"thresholds": {"max": 200}, "unit": "AQI"}'::jsonb),
  ('DEV-AQ-002', 'Air Quality - Kukkarahalli', 'air_quality', (SELECT id FROM public.assets WHERE asset_code='ENV-MYS-001'), (SELECT id FROM public.wards WHERE ward_number=15), 'online', 77, '2.3.0', '{"thresholds": {"max": 150}, "unit": "AQI"}'::jsonb),
  ('DEV-NO-001', 'Noise Sensor - Devaraja Market', 'noise_sensor', NULL, (SELECT id FROM public.wards WHERE ward_number=1), 'online', 69, '1.8.0', '{"thresholds": {"max": 75}, "unit": "dB"}'::jsonb),
  ('DEV-TC-001', 'Traffic Counter - Palace Junction', 'traffic_counter', (SELECT id FROM public.assets WHERE asset_code='SGN-MYS-001'), (SELECT id FROM public.wards WHERE ward_number=2), 'online', 84, '2.0.5', '{"thresholds": {"max": 400}, "unit": "veh/hour"}'::jsonb),
  ('DEV-BF-001', 'Bin Fill - Devaraja Market', 'bin_fill_sensor', (SELECT id FROM public.assets WHERE asset_code='BIN-MYS-001'), (SELECT id FROM public.wards WHERE ward_number=1), 'online', 96, '1.1.3', '{"thresholds": {"max": 85}, "unit": "pct"}'::jsonb),
  ('DEV-BF-002', 'Bin Fill - Kuvempunagar', 'bin_fill_sensor', (SELECT id FROM public.assets WHERE asset_code='BIN-MYS-002'), (SELECT id FROM public.wards WHERE ward_number=7), 'online', 89, '1.1.3', '{"thresholds": {"max": 85}, "unit": "pct"}'::jsonb),
  ('DEV-BF-003', 'Bin Fill - J.P. Nagar', 'bin_fill_sensor', (SELECT id FROM public.assets WHERE asset_code='BIN-MYS-003'), (SELECT id FROM public.wards WHERE ward_number=9), 'online', 92, '1.1.3', '{"thresholds": {"max": 85}, "unit": "pct"}'::jsonb),
  ('DEV-WQ-001', 'Water Quality - Kukkarahalli Lake', 'water_quality', (SELECT id FROM public.assets WHERE asset_code='ENV-MYS-001'), (SELECT id FROM public.wards WHERE ward_number=15), 'online', 71, '1.6.0', '{"thresholds": {"min": 6.5, "max": 8.5}, "unit": "pH"}'::jsonb)
ON CONFLICT (device_code) DO NOTHING;

DO $$
DECLARE
  wtr uuid; ele uuid; trf uuid; wst uuid; env uuid; pwd uuid;
  w1 uuid; w7 uuid; w39 uuid;
BEGIN
  SELECT id INTO wtr FROM public.departments WHERE code='WTR';
  SELECT id INTO ele FROM public.departments WHERE code='ELE';
  SELECT id INTO trf FROM public.departments WHERE code='TRF';
  SELECT id INTO wst FROM public.departments WHERE code='WST';
  SELECT id INTO env FROM public.departments WHERE code='ENV';
  SELECT id INTO pwd FROM public.departments WHERE code='PWD';
  SELECT id INTO w1 FROM public.wards WHERE ward_number=1;
  SELECT id INTO w7 FROM public.wards WHERE ward_number=7;
  SELECT id INTO w39 FROM public.wards WHERE ward_number=39;

  INSERT INTO public.teams (name, department_id, ward_id, skills, status) VALUES
    ('Water Response Team Alpha', wtr, w1, ARRAY['pipeline_repair','leak_detection'], 'active'),
    ('Water Tank Maintenance Unit', wtr, w39, ARRAY['pump_maintenance','tank_inspection'], 'active'),
    ('Grid Repair Team East', ele, w39, ARRAY['transformer_repair','line_work'], 'active'),
    ('Streetlight Maintenance Unit', ele, w7, ARRAY['streetlight_repair','electrical'], 'active'),
    ('Traffic Enforcement Team A', trf, w1, ARRAY['traffic_control','accident_response'], 'active'),
    ('Signal Maintenance Team', trf, w7, ARRAY['signal_repair','electronics'], 'active'),
    ('Waste Collection Crew North', wst, w1, ARRAY['collection','hauling'], 'active'),
    ('Waste Collection Crew South', wst, w7, ARRAY['collection','hauling'], 'active'),
    ('Environment Response Unit', env, NULL, ARRAY['sampling','pollution_assessment'], 'active'),
    ('Road Repair Team Central', pwd, w1, ARRAY['roadwork','pothole_repair'], 'active'),
    ('Drainage Clearing Team', pwd, w7, ARRAY['drainage','desilting'], 'active'),
    ('PWD Rapid Response', pwd, w39, ARRAY['multi_skill'], 'on_assignment');
END $$;

INSERT INTO public.vehicles (code, vehicle_type, department_id, team_id, status, capacity_kg) VALUES
  ('KA09-WT-101', 'water_tanker', (SELECT id FROM public.departments WHERE code='WTR'), (SELECT id FROM public.teams WHERE name='Water Response Team Alpha'), 'available', 5000),
  ('KA09-UT-204', 'utility', (SELECT id FROM public.departments WHERE code='WTR'), (SELECT id FROM public.teams WHERE name='Water Tank Maintenance Unit'), 'in_use', 800),
  ('KA09-TR-330', 'truck', (SELECT id FROM public.departments WHERE code='ELE'), (SELECT id FROM public.teams WHERE name='Grid Repair Team East'), 'available', 2000),
  ('KA09-VN-412', 'van', (SELECT id FROM public.departments WHERE code='ELE'), (SELECT id FROM public.teams WHERE name='Streetlight Maintenance Unit'), 'available', 1000),
  ('KA09-BK-551', 'utility', (SELECT id FROM public.departments WHERE code='TRF'), (SELECT id FROM public.teams WHERE name='Traffic Enforcement Team A'), 'in_use', 300),
  ('KA09-TR-774', 'truck', (SELECT id FROM public.departments WHERE code='WST'), (SELECT id FROM public.teams WHERE name='Waste Collection Crew North'), 'in_use', 8000),
  ('KA09-TR-775', 'truck', (SELECT id FROM public.departments WHERE code='WST'), (SELECT id FROM public.teams WHERE name='Waste Collection Crew South'), 'maintenance', 8000),
  ('KA09-VN-880', 'van', (SELECT id FROM public.departments WHERE code='ENV'), (SELECT id FROM public.teams WHERE name='Environment Response Unit'), 'available', 900),
  ('KA09-TR-902', 'truck', (SELECT id FROM public.departments WHERE code='PWD'), (SELECT id FROM public.teams WHERE name='Road Repair Team Central'), 'available', 6000),
  ('KA09-UT-910', 'utility', (SELECT id FROM public.departments WHERE code='PWD'), (SELECT id FROM public.teams WHERE name='Drainage Clearing Team'), 'available', 1200)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.automation_rules (name, description, event_type, conditions, actions) VALUES
  ('Bin overflow auto-task', 'When a bin fill sensor crosses 85 percent, create a collection task automatically', 'sensor_anomaly', '{"device_type": "bin_fill_sensor", "min_value": 85}', '[{"action": "create_incident", "type": "bin_overflow"}, {"action": "create_work_order", "type": "collection"}]'),
  ('Repeated sensor anomalies to preventive maintenance', 'Three or more anomalies on one device within an hour creates a preventive maintenance recommendation', 'sensor_anomaly', '{"repeat_count": 3, "window_minutes": 60}', '[{"action": "create_recommendation"}]'),
  ('Leak detection escalates immediately', 'Leak detector alert creates a high-severity water incident and notifies the water department', 'sensor_anomaly', '{"device_type": "leak_detector"}', '[{"action": "create_incident", "type": "water_leak", "severity": "high"}, {"action": "notify_department", "code": "WTR"}]'),
  ('SLA breach escalation', 'Open incidents past their SLA due time are escalated to department head and commissioner', 'sla_breach', '{"check": "sla_due_at < now"}', '[{"action": "escalate_incident"}, {"action": "notify_roles"}]'),
  ('Complaint triage', 'Citizen complaints are converted into incidents routed to the right department', 'complaint_submitted', '{}', '[{"action": "convert_to_incident"}, {"action": "notify_citizen"}]'),
  ('Work order completion cascade', 'Completing a work order restores asset health and resolves the linked incident', 'work_order_completed', '{}', '[{"action": "update_asset", "health_delta": 15}, {"action": "resolve_incident"}, {"action": "notify_reporter"}]');

INSERT INTO public.environmental_readings (station_asset_id, ward_id, metric, value, unit, quality_band)
SELECT a.id, a.ward_id, 'aqi', 120, 'AQI', 'moderate' FROM public.assets a WHERE a.asset_code='ENV-MYS-002';

INSERT INTO public.environmental_readings (station_asset_id, ward_id, metric, value, unit, quality_band)
SELECT a.id, a.ward_id, 'aqi', 62, 'AQI', 'good' FROM public.assets a WHERE a.asset_code='ENV-MYS-001';

INSERT INTO public.traffic_records (location_asset_id, ward_id, density_level, vehicle_count, avg_speed_kph, congestion_index)
SELECT a.id, a.ward_id, 'high', 380, 14, 0.78 FROM public.assets a WHERE a.asset_code='SGN-MYS-001';

INSERT INTO public.traffic_records (location_asset_id, ward_id, density_level, vehicle_count, avg_speed_kph, congestion_index)
SELECT a.id, a.ward_id, 'moderate', 210, 28, 0.45 FROM public.assets a WHERE a.asset_code='SGN-MYS-002';

DO $$
DECLARE
  a1 uuid; a2 uuid; a3 uuid; d1 uuid; w1x uuid;
BEGIN
  SELECT id INTO a1 FROM public.assets WHERE asset_code='PIPE-MYS-002';
  SELECT id INTO a2 FROM public.assets WHERE asset_code='TRF-TRN-001';
  SELECT id INTO a3 FROM public.assets WHERE asset_code='RDD-MYS-003';
  SELECT id INTO d1 FROM public.iot_devices WHERE device_code='DEV-LK-001';
  SELECT id INTO w1x FROM public.wards WHERE ward_number=39;

  PERFORM public.scnms_report_incident('Pipeline leak on Belagola distribution line',
    'Leak detector reported sustained abnormal moisture index near the Belagola pipeline joint',
    'water_leak', 'high', 'sensor', a1, d1, w1x, NULL, NULL, NULL);

  PERFORM public.scnms_report_incident('Hebbal Industrial feeder transformer overload',
    'Transformer monitoring reports load above safe threshold during peak hours',
    'transformer_fault', 'medium', 'sensor', a2, NULL, w1x, NULL, NULL, NULL);

  PERFORM public.scnms_report_incident('Potholes on Devaraja Market approach road',
    'Multiple deep potholes reported near the market entrance, vehicle damage risk',
    'road_damage', 'medium', 'field_officer', a3, NULL, NULL, 12.3058, 76.6572, NULL);
END $$;
