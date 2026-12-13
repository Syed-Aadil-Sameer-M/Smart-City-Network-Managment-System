import bcrypt from 'bcryptjs';
import {
  Asset,
  AssetDependency,
  AutomationRule,
  Complaint,
  Department,
  EnvironmentalReading,
  Incident,
  IotDevice,
  Organization,
  Profile,
  SensorReading,
  Team,
  TeamMember,
  TrafficRecord,
  Vehicle,
  Ward,
  WorkOrder,
  Zone,
  nextCode,
} from './models/index.js';
import { reportIncident } from './services/engine.js';

const WARD_ZONE_MAP = {
  1: 'ZN-CENTRAL',
  2: 'ZN-CENTRAL',
  3: 'ZN-CENTRAL',
  5: 'ZN-CENTRAL',
  4: 'ZN-EAST',
  7: 'ZN-SOUTH',
  9: 'ZN-SOUTH',
  15: 'ZN-SOUTH',
  11: 'ZN-NORTH',
  39: 'ZN-NORTH',
};

const DESIGNATION_BY_ROLE = {
  super_admin: 'Chief Systems & Network Administrator',
  commissioner: 'Municipal Commissioner',
  zone_admin: 'Zonal Commissioner / Zone Administrator',
  department_head: 'Department Head',
  operations_controller: 'Command Center Operations Controller',
  supervisor: 'Field Operations Supervisor',
  field_officer: 'Field Operations Officer',
  maintenance_engineer: 'Infrastructure Maintenance Engineer',
  iot_admin: 'IoT Telemetry & Network Administrator',
  data_analyst: 'Urban Data & SLA Analyst',
  citizen: 'Registered Citizen',
};

export async function seedDatabase() {
  let org = await Organization.findOne({ code: 'MMC' });
  if (!org) {
    org = await Organization.create({
      code: 'MMC',
      name: 'Mysuru Municipal Corporation',
      city: 'Mysuru',
      state: 'Karnataka',
      contact_email: 'commissioner@mysuru.city.gov.in',
      is_active: true,
    });
  }
  const orgId = String(org._id);

  if ((await Zone.countDocuments()) === 0) {
    await Zone.insertMany([
      {
        code: 'ZN-CENTRAL',
        name: 'Central Heritage Zone',
        description: 'Devaraja, Krishnaraja, Chamaraja & Banumaiah core civic wards',
        organization_id: orgId,
      },
      {
        code: 'ZN-NORTH',
        name: 'North Industrial Zone',
        description: 'Hebbal Industrial Area & Rajiv Nagar utility corridor',
        organization_id: orgId,
      },
      {
        code: 'ZN-SOUTH',
        name: 'South Residential Zone',
        description: 'Kuvempunagar, J.P. Nagar & Vidyaranya residential wards',
        organization_id: orgId,
      },
      {
        code: 'ZN-EAST',
        name: 'East Civic Zone',
        description: 'Narasimharaja & eastern drainage corridor',
        organization_id: orgId,
      },
    ]);
  }
  const zones = new Map((await Zone.find()).map((z) => [z.code, String(z._id)]));

  const deptCount = await Department.countDocuments();
  if (deptCount === 0) {
    await Department.insertMany([
      { code: 'WTR', name: 'Water Supply & Sewerage', organization_id: orgId, contact_email: 'water@mysuru.city.gov.in', sla_hours_default: 12 },
      { code: 'ELE', name: 'Electricity & Streetlights', organization_id: orgId, contact_email: 'power@mysuru.city.gov.in', sla_hours_default: 8 },
      { code: 'TRF', name: 'Traffic & Transport', organization_id: orgId, contact_email: 'traffic@mysuru.city.gov.in', sla_hours_default: 6 },
      { code: 'WST', name: 'Solid Waste Management', organization_id: orgId, contact_email: 'waste@mysuru.city.gov.in', sla_hours_default: 24 },
      { code: 'ENV', name: 'Environment & Pollution Control', organization_id: orgId, contact_email: 'env@mysuru.city.gov.in', sla_hours_default: 48 },
      { code: 'PWD', name: 'Public Works & Drainage', organization_id: orgId, contact_email: 'pwd@mysuru.city.gov.in', sla_hours_default: 24 },
    ]);
  } else {
    await Department.updateMany({ organization_id: null }, { $set: { organization_id: orgId } });
  }

  const wardCount = await Ward.countDocuments();
  if (wardCount === 0) {
    await Ward.insertMany([
      { ward_number: 1, name: 'Devaraja', population: 32450, organization_id: orgId, zone_id: zones.get('ZN-CENTRAL') },
      { ward_number: 2, name: 'Krishnaraja', population: 28900, organization_id: orgId, zone_id: zones.get('ZN-CENTRAL') },
      { ward_number: 3, name: 'Chamaraja', population: 35120, organization_id: orgId, zone_id: zones.get('ZN-CENTRAL') },
      { ward_number: 4, name: 'Narasimharaja', population: 41230, organization_id: orgId, zone_id: zones.get('ZN-EAST') },
      { ward_number: 5, name: 'Banumaiah', population: 22670, organization_id: orgId, zone_id: zones.get('ZN-CENTRAL') },
      { ward_number: 7, name: 'Kuvempunagar', population: 39840, organization_id: orgId, zone_id: zones.get('ZN-SOUTH') },
      { ward_number: 9, name: 'J.P. Nagar', population: 34560, organization_id: orgId, zone_id: zones.get('ZN-SOUTH') },
      { ward_number: 11, name: 'Rajiv Nagar', population: 29780, organization_id: orgId, zone_id: zones.get('ZN-NORTH') },
      { ward_number: 15, name: 'Vidyaranya', population: 26340, organization_id: orgId, zone_id: zones.get('ZN-SOUTH') },
      { ward_number: 39, name: 'Hebbal Industrial Area', population: 18920, organization_id: orgId, zone_id: zones.get('ZN-NORTH') },
    ]);
  } else {
    for (const w of await Ward.find()) {
      const targetZone = w.zone_id || zones.get(WARD_ZONE_MAP[w.ward_number] || 'ZN-CENTRAL') || null;
      if (!w.zone_id || !w.organization_id) {
        await Ward.findByIdAndUpdate(w._id, {
          organization_id: w.organization_id || orgId,
          zone_id: targetZone,
        });
      }
    }
  }

  const depts = new Map((await Department.find()).map((d) => [d.code, String(d._id)]));
  const wardDocs = await Ward.find();
  const wards = new Map(wardDocs.map((w) => [w.ward_number, String(w._id)]));
  const wardToZone = new Map(wardDocs.map((w) => [String(w._id), w.zone_id || null]));

  if ((await Profile.countDocuments()) === 0) {
    const hash = await bcrypt.hash('Demo@1234', 10);
    const demoUsers = [
      { email: 'admin@scnms.in', username: 'admin', full_name: 'City Administrator', role: 'super_admin', designation: DESIGNATION_BY_ROLE.super_admin },
      { email: 'commissioner@scnms.in', username: 'commissioner', full_name: 'City Commissioner', role: 'commissioner', designation: DESIGNATION_BY_ROLE.commissioner },
      { email: 'zone.central@scnms.in', username: 'zone_central', full_name: 'Central Zone Administrator', role: 'zone_admin', zone: 'ZN-CENTRAL', designation: 'Zone Administrator (Central)' },
      { email: 'zone.north@scnms.in', username: 'zone_north', full_name: 'North Zone Administrator', role: 'zone_admin', zone: 'ZN-NORTH', designation: 'Zone Administrator (North)' },
      { email: 'water.head@scnms.in', username: 'water.head', full_name: 'Water Dept Head', role: 'department_head', dept: 'WTR', designation: 'Head of Water Supply' },
      { email: 'power.head@scnms.in', username: 'power.head', full_name: 'Electricity Dept Head', role: 'department_head', dept: 'ELE', designation: 'Head of Electricity' },
      { email: 'controller@scnms.in', username: 'controller', full_name: 'Operations Controller', role: 'operations_controller', designation: DESIGNATION_BY_ROLE.operations_controller },
      { email: 'field@scnms.in', username: 'field', full_name: 'Field Officer Ravi', role: 'field_officer', dept: 'PWD', ward: 1, zone: 'ZN-CENTRAL', designation: DESIGNATION_BY_ROLE.field_officer },
      { email: 'engineer@scnms.in', username: 'engineer', full_name: 'Maintenance Engineer Suresh', role: 'maintenance_engineer', dept: 'WTR', zone: 'ZN-NORTH', designation: DESIGNATION_BY_ROLE.maintenance_engineer },
      { email: 'iot@scnms.in', username: 'iot', full_name: 'IoT Administrator', role: 'iot_admin', designation: DESIGNATION_BY_ROLE.iot_admin },
      { email: 'analyst@scnms.in', username: 'analyst', full_name: 'Data Analyst', role: 'data_analyst', designation: DESIGNATION_BY_ROLE.data_analyst },
      { email: 'citizen@scnms.in', username: 'citizen', full_name: 'Citizen Lakshmi', role: 'citizen', ward: 1, zone: 'ZN-CENTRAL', designation: DESIGNATION_BY_ROLE.citizen },
    ];
    for (const u of demoUsers) {
      const userCode = await nextCode('profile', 'USR');
      const wardId = u.ward ? wards.get(u.ward) ?? null : null;
      const zoneId = u.zone ? zones.get(u.zone) ?? null : (wardId ? wardToZone.get(wardId) ?? null : null);
      await Profile.create({
        user_code: userCode,
        username: u.username,
        email: u.email,
        password_hash: hash,
        full_name: u.full_name,
        role: u.role,
        designation: u.designation,
        organization_id: orgId,
        zone_id: zoneId,
        department_id: u.dept ? depts.get(u.dept) ?? null : null,
        ward_id: wardId,
        status: 'active',
        is_active: true,
      });
    }
  } else {
    // Backfill new profile fields safely on existing records without overwriting custom values
    for (const p of await Profile.find()) {
      const updates = {};
      if (!p.user_code) updates.user_code = await nextCode('profile', 'USR');
      if (!p.username && p.email) {
        const base = p.email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'user';
        let candidate = base;
        let suffix = 1;
        while (await Profile.exists({ username: candidate, _id: { $ne: p._id } })) {
          candidate = `${base}${suffix++}`;
        }
        updates.username = candidate;
      }
      if (!p.designation) updates.designation = DESIGNATION_BY_ROLE[p.role] || 'Staff Member';
      if (!p.organization_id) updates.organization_id = orgId;
      if (!p.zone_id && p.ward_id && wardToZone.get(p.ward_id)) {
        updates.zone_id = wardToZone.get(p.ward_id);
      }
      if (!p.status) {
        updates.status = p.is_active ? 'active' : 'suspended';
      }
      if (Object.keys(updates).length) {
        await Profile.findByIdAndUpdate(p._id, { $set: updates });
      }
    }

    // Ensure demo Zone Admin users exist for Central & North zones if missing
    const ensureZoneAdmins = [
      { email: 'zone.central@scnms.in', username: 'zone_central', full_name: 'Central Zone Administrator', zoneCode: 'ZN-CENTRAL', designation: 'Zone Administrator (Central)' },
      { email: 'zone.north@scnms.in', username: 'zone_north', full_name: 'North Zone Administrator', zoneCode: 'ZN-NORTH', designation: 'Zone Administrator (North)' },
    ];
    for (const za of ensureZoneAdmins) {
      const exists = await Profile.exists({ email: za.email });
      if (!exists) {
        const hash = await bcrypt.hash('Demo@1234', 10);
        const userCode = await nextCode('profile', 'USR');
        await Profile.create({
          user_code: userCode,
          username: za.username,
          email: za.email,
          password_hash: hash,
          full_name: za.full_name,
          role: 'zone_admin',
          designation: za.designation,
          organization_id: orgId,
          zone_id: zones.get(za.zoneCode) ?? null,
          status: 'active',
          is_active: true,
        });
      }
    }
  }

  if ((await Asset.countDocuments()) === 0) {
    await Asset.insertMany([
      { asset_code: 'PIPE-MYS-001', name: 'KRS Main Water Pipeline - Devaraja', asset_type: 'pipeline', category: 'water', department_id: depts.get('WTR'), ward_id: wards.get(1), status: 'operational', installed_date: '2015-04-12', criticality: 'critical', health_score: 62, metadata: { diameter_mm: 700, material: 'ductile_iron' } },
      { asset_code: 'PIPE-MYS-002', name: 'Belagola Distribution Pipeline', asset_type: 'pipeline', category: 'water', department_id: depts.get('WTR'), ward_id: wards.get(39), status: 'degraded', installed_date: '2011-08-03', criticality: 'high', health_score: 41, metadata: { diameter_mm: 300, material: 'PVC' } },
      { asset_code: 'TNK-MYS-001', name: 'Hebbal Water Tank', asset_type: 'water_tank', category: 'water', department_id: depts.get('WTR'), ward_id: wards.get(39), status: 'operational', installed_date: '2008-11-20', criticality: 'critical', health_score: 78, lat: 12.3443, lng: 76.6759, metadata: { capacity_lakh_litres: 45 } },
      { asset_code: 'PMP-MYS-001', name: 'Belagola Pump Station', asset_type: 'pump_station', category: 'water', department_id: depts.get('WTR'), ward_id: wards.get(39), status: 'operational', installed_date: '2016-02-15', criticality: 'critical', health_score: 70, lat: 12.3588, lng: 76.6721, metadata: { pumps: 3 } },
      { asset_code: 'TRF-TRN-001', name: 'Hebbal Industrial Feeder Transformer', asset_type: 'transformer', category: 'electricity', department_id: depts.get('ELE'), ward_id: wards.get(39), status: 'degraded', installed_date: '2009-06-30', criticality: 'critical', health_score: 38, lat: 12.3561, lng: 76.6682, metadata: { capacity_kva: 630 } },
      { asset_code: 'TRF-TRN-002', name: 'Kuvempunagar Transformer', asset_type: 'transformer', category: 'electricity', department_id: depts.get('ELE'), ward_id: wards.get(7), status: 'operational', installed_date: '2014-09-14', criticality: 'high', health_score: 82, metadata: { capacity_kva: 315 } },
      { asset_code: 'LGT-MYS-001', name: 'Devaraja Market Streetlights', asset_type: 'streetlight', category: 'electricity', department_id: depts.get('ELE'), ward_id: wards.get(1), status: 'operational', installed_date: '2019-03-10', criticality: 'medium', health_score: 88, lat: 12.3052, lng: 76.6552, metadata: { poles: 42, led: true } },
      { asset_code: 'RDD-MYS-001', name: 'KRS Road Section', asset_type: 'road', category: 'public_works', department_id: depts.get('PWD'), ward_id: wards.get(15), status: 'operational', installed_date: '2017-05-01', criticality: 'high', health_score: 74, metadata: { length_km: 4.2, lanes: 4 } },
      { asset_code: 'RDD-MYS-002', name: 'Chamundi Hill Road Section', asset_type: 'road', category: 'public_works', department_id: depts.get('PWD'), ward_id: wards.get(3), status: 'degraded', installed_date: '2010-10-11', criticality: 'high', health_score: 45, metadata: { length_km: 3.1, lanes: 2 } },
      { asset_code: 'RDD-MYS-003', name: 'Devaraja Market Approach Road', asset_type: 'road', category: 'public_works', department_id: depts.get('PWD'), ward_id: wards.get(1), status: 'faulty', installed_date: '2005-01-25', criticality: 'high', health_score: 30, lat: 12.3058, lng: 76.6572, metadata: { length_km: 1.2, lanes: 2 } },
      { asset_code: 'DRN-MYS-001', name: 'Kukkarahalli Storm Drain', asset_type: 'drainage', category: 'public_works', department_id: depts.get('PWD'), ward_id: wards.get(15), status: 'operational', installed_date: '2012-07-19', criticality: 'high', health_score: 58, lat: 12.3254, lng: 76.6231, metadata: { length_km: 5.6 } },
      { asset_code: 'DRN-MYS-002', name: 'Narasimharaja Drainage Network', asset_type: 'drainage', category: 'public_works', department_id: depts.get('PWD'), ward_id: wards.get(4), status: 'degraded', installed_date: '2003-03-08', criticality: 'high', health_score: 36, metadata: { length_km: 7.8 } },
      { asset_code: 'SGN-MYS-001', name: 'Palace Junction Traffic Signal', asset_type: 'traffic_signal', category: 'traffic', department_id: depts.get('TRF'), ward_id: wards.get(2), status: 'operational', installed_date: '2018-06-01', criticality: 'critical', health_score: 80, lat: 12.2991, lng: 76.6689 },
      { asset_code: 'SGN-MYS-002', name: 'Ramanuja Road Junction Signal', asset_type: 'traffic_signal', category: 'traffic', department_id: depts.get('TRF'), ward_id: wards.get(4), status: 'operational', installed_date: '2018-06-01', criticality: 'high', health_score: 76, lat: 12.2958, lng: 76.6394 },
      { asset_code: 'SGN-MYS-003', name: 'Kuvempunagar Junction Signal', asset_type: 'traffic_signal', category: 'traffic', department_id: depts.get('TRF'), ward_id: wards.get(7), status: 'faulty', installed_date: '2015-12-15', criticality: 'high', health_score: 28, lat: 12.2756, lng: 76.6698 },
      { asset_code: 'BIN-MYS-001', name: 'Devaraja Market Smart Bin', asset_type: 'smart_bin', category: 'waste', department_id: depts.get('WST'), ward_id: wards.get(1), status: 'operational', installed_date: '2021-08-20', criticality: 'medium', health_score: 90, metadata: { capacity_l: 1100 } },
      { asset_code: 'BIN-MYS-002', name: 'Kuvempunagar Bin Cluster', asset_type: 'smart_bin', category: 'waste', department_id: depts.get('WST'), ward_id: wards.get(7), status: 'operational', installed_date: '2021-08-20', criticality: 'medium', health_score: 85, metadata: { capacity_l: 1100 } },
      { asset_code: 'BIN-MYS-003', name: 'J.P. Nagar Smart Bin', asset_type: 'smart_bin', category: 'waste', department_id: depts.get('WST'), ward_id: wards.get(9), status: 'operational', installed_date: '2021-11-05', criticality: 'low', health_score: 92, metadata: { capacity_l: 660 } },
      { asset_code: 'BIN-MYS-004', name: 'Narasimharaja Ward Bin', asset_type: 'smart_bin', category: 'waste', department_id: depts.get('WST'), ward_id: wards.get(4), status: 'operational', installed_date: '2022-01-30', criticality: 'medium', health_score: 81, metadata: { capacity_l: 1100 } },
      { asset_code: 'ENV-MYS-001', name: 'Kukkarahalli Lake Monitoring Station', asset_type: 'sensor_gateway', category: 'environment', department_id: depts.get('ENV'), ward_id: wards.get(15), status: 'operational', installed_date: '2020-04-18', criticality: 'medium', health_score: 86, lat: 12.3249, lng: 76.6230 },
      { asset_code: 'ENV-MYS-002', name: 'Hebbal Industrial AQ Station', asset_type: 'sensor_gateway', category: 'environment', department_id: depts.get('ENV'), ward_id: wards.get(39), status: 'degraded', installed_date: '2020-04-18', criticality: 'high', health_score: 52 },
      { asset_code: 'LGT-MYS-002', name: 'Rajiv Nagar LED Streetlights', asset_type: 'streetlight', category: 'electricity', department_id: depts.get('ELE'), ward_id: wards.get(11), status: 'degraded', installed_date: '2016-05-22', criticality: 'medium', health_score: 55, metadata: { poles: 120, led: true } },
      { asset_code: 'TNK-MYS-002', name: 'Chamaraja Water Tank', asset_type: 'water_tank', category: 'water', department_id: depts.get('WTR'), ward_id: wards.get(3), status: 'operational', installed_date: '2006-02-11', criticality: 'high', health_score: 66, metadata: { capacity_lakh_litres: 22 } },
    ]);
  }

  const assets = new Map((await Asset.find()).map((a) => [a.asset_code, String(a._id)]));

  const additionalAssets = [
    { asset_code: 'ENV-MYS-003', name: 'J.P. Nagar Air Quality Station', asset_type: 'sensor_gateway', category: 'environment', department_id: depts.get('ENV'), ward_id: wards.get(9), status: 'operational', installed_date: '2022-06-15', criticality: 'medium', health_score: 91, lat: 12.2871, lng: 76.6474 },
    { asset_code: 'BIN-MYS-005', name: 'J.P. Nagar Smart Bin', asset_type: 'smart_bin', category: 'waste', department_id: depts.get('WST'), ward_id: wards.get(9), status: 'operational', installed_date: '2022-08-10', criticality: 'medium', health_score: 94, metadata: { capacity_l: 660 } },
  ];
  for (const asset of additionalAssets) {
    await Asset.updateOne({ asset_code: asset.asset_code }, { $setOnInsert: asset }, { upsert: true });
  }
  for (const asset of await Asset.find({ asset_code: { $in: additionalAssets.map((a) => a.asset_code) } })) {
    assets.set(asset.asset_code, String(asset._id));
  }

  if ((await AssetDependency.countDocuments()) === 0) {
    await AssetDependency.insertMany([
      { asset_id: assets.get('PIPE-MYS-001'), depends_on_id: assets.get('TNK-MYS-001'), dependency_type: 'fed_by' },
      { asset_id: assets.get('PIPE-MYS-002'), depends_on_id: assets.get('PMP-MYS-001'), dependency_type: 'fed_by' },
      { asset_id: assets.get('PMP-MYS-001'), depends_on_id: assets.get('TRF-TRN-001'), dependency_type: 'powered_by' },
      { asset_id: assets.get('LGT-MYS-001'), depends_on_id: assets.get('TRF-TRN-001'), dependency_type: 'powered_by' },
      { asset_id: assets.get('SGN-MYS-001'), depends_on_id: assets.get('TRF-TRN-002'), dependency_type: 'powered_by' },
      { asset_id: assets.get('SGN-MYS-002'), depends_on_id: assets.get('TRF-TRN-002'), dependency_type: 'powered_by' },
      { asset_id: assets.get('SGN-MYS-003'), depends_on_id: assets.get('TRF-TRN-002'), dependency_type: 'powered_by' },
    ]);
  }

  if ((await IotDevice.countDocuments()) === 0) {
    await IotDevice.insertMany([
      { device_code: 'DEV-WP-001', name: 'Pressure Sensor - KRS Main', device_type: 'water_pressure', asset_id: assets.get('PIPE-MYS-001'), ward_id: wards.get(1), status: 'online', battery_level: 91, firmware_version: '2.1.0', metadata: { thresholds: { min: 2.0, max: 5.5 }, unit: 'bar' } },
      { device_code: 'DEV-LK-001', name: 'Leak Detector - Belagola', device_type: 'leak_detector', asset_id: assets.get('PIPE-MYS-002'), ward_id: wards.get(39), status: 'online', battery_level: 74, firmware_version: '1.4.2', metadata: { thresholds: { max: 1 }, unit: 'index' } },
      { device_code: 'DEV-WL-001', name: 'Level Sensor - Hebbal Tank', device_type: 'water_level', asset_id: assets.get('TNK-MYS-001'), ward_id: wards.get(39), status: 'online', battery_level: 88, firmware_version: '1.2.0', metadata: { thresholds: { min: 20 }, unit: 'pct' } },
      { device_code: 'DEV-TR-001', name: 'Transformer Monitor - Hebbal Feeder', device_type: 'transformer_monitor', asset_id: assets.get('TRF-TRN-001'), ward_id: wards.get(39), status: 'online', battery_level: 95, firmware_version: '3.0.1', metadata: { thresholds: { max: 90 }, unit: 'load_pct' } },
      { device_code: 'DEV-TR-002', name: 'Transformer Monitor - Kuvempunagar', device_type: 'transformer_monitor', asset_id: assets.get('TRF-TRN-002'), ward_id: wards.get(7), status: 'online', battery_level: 93, firmware_version: '3.0.1', metadata: { thresholds: { max: 90 }, unit: 'load_pct' } },
      { device_code: 'DEV-AQ-001', name: 'Air Quality - Hebbal Industrial', device_type: 'air_quality', asset_id: assets.get('ENV-MYS-002'), ward_id: wards.get(39), status: 'online', battery_level: 82, firmware_version: '2.3.0', metadata: { thresholds: { max: 200 }, unit: 'AQI' } },
      { device_code: 'DEV-AQ-002', name: 'Air Quality - Kukkarahalli', device_type: 'air_quality', asset_id: assets.get('ENV-MYS-001'), ward_id: wards.get(15), status: 'online', battery_level: 77, firmware_version: '2.3.0', metadata: { thresholds: { max: 150 }, unit: 'AQI' } },
      { device_code: 'DEV-NO-001', name: 'Noise Sensor - Devaraja Market', device_type: 'noise_sensor', asset_id: null, ward_id: wards.get(1), status: 'online', battery_level: 69, firmware_version: '1.8.0', metadata: { thresholds: { max: 75 }, unit: 'dB' } },
      { device_code: 'DEV-TC-001', name: 'Traffic Counter - Palace Junction', device_type: 'traffic_counter', asset_id: assets.get('SGN-MYS-001'), ward_id: wards.get(2), status: 'online', battery_level: 84, firmware_version: '2.0.5', metadata: { thresholds: { max: 400 }, unit: 'veh/hour' } },
      { device_code: 'DEV-BF-001', name: 'Bin Fill - Devaraja Market', device_type: 'bin_fill_sensor', asset_id: assets.get('BIN-MYS-001'), ward_id: wards.get(1), status: 'online', battery_level: 96, firmware_version: '1.1.3', metadata: { thresholds: { max: 85 }, unit: 'pct' } },
      { device_code: 'DEV-BF-002', name: 'Bin Fill - Kuvempunagar', device_type: 'bin_fill_sensor', asset_id: assets.get('BIN-MYS-002'), ward_id: wards.get(7), status: 'online', battery_level: 89, firmware_version: '1.1.3', metadata: { thresholds: { max: 85 }, unit: 'pct' } },
      { device_code: 'DEV-BF-003', name: 'Bin Fill - J.P. Nagar', device_type: 'bin_fill_sensor', asset_id: assets.get('BIN-MYS-003'), ward_id: wards.get(9), status: 'online', battery_level: 92, firmware_version: '1.1.3', metadata: { thresholds: { max: 85 }, unit: 'pct' } },
      { device_code: 'DEV-WQ-001', name: 'Water Quality - Kukkarahalli Lake', device_type: 'water_quality', asset_id: assets.get('ENV-MYS-001'), ward_id: wards.get(15), status: 'online', battery_level: 71, firmware_version: '1.6.0', metadata: { thresholds: { min: 6.5, max: 8.5 }, unit: 'pH' } },
    ]);
  }

  const additionalDevices = [
    { device_code: 'DEV-AQ-003', name: 'Air Quality - J.P. Nagar', device_type: 'air_quality', asset_id: assets.get('ENV-MYS-003'), ward_id: wards.get(9), status: 'online', battery_level: 87, firmware_version: '2.3.0', metadata: { thresholds: { max: 180 }, unit: 'AQI' } },
    { device_code: 'DEV-BF-004', name: 'Bin Fill - J.P. Nagar', device_type: 'bin_fill_sensor', asset_id: assets.get('BIN-MYS-005'), ward_id: wards.get(9), status: 'online', battery_level: 90, firmware_version: '1.1.3', metadata: { thresholds: { max: 85 }, unit: 'pct' } },
  ];
  for (const device of additionalDevices) {
    await IotDevice.updateOne({ device_code: device.device_code }, { $setOnInsert: device }, { upsert: true });
  }
  for (const device of await IotDevice.find({ device_code: { $in: additionalDevices.map((d) => d.device_code) } })) {
    const hasReading = await SensorReading.exists({ device_id: String(device._id) });
    if (!hasReading) {
      await SensorReading.create({
        device_id: String(device._id),
        reading_type: device.device_type,
        value: device.device_type === 'air_quality' ? 84 : 67,
        unit: device.metadata?.unit ?? '',
        is_anomaly: false,
      });
    }
  }

  if ((await Team.countDocuments()) === 0) {
    await Team.insertMany([
      { name: 'Water Response Team Alpha', department_id: depts.get('WTR'), ward_id: wards.get(1), skills: ['pipeline_repair', 'leak_detection'], status: 'active' },
      { name: 'Water Tank Maintenance Unit', department_id: depts.get('WTR'), ward_id: wards.get(39), skills: ['pump_maintenance', 'tank_inspection'], status: 'active' },
      { name: 'Grid Repair Team East', department_id: depts.get('ELE'), ward_id: wards.get(39), skills: ['transformer_repair', 'line_work'], status: 'active' },
      { name: 'Streetlight Maintenance Unit', department_id: depts.get('ELE'), ward_id: wards.get(7), skills: ['streetlight_repair', 'electrical'], status: 'active' },
      { name: 'Traffic Enforcement Team A', department_id: depts.get('TRF'), ward_id: wards.get(1), skills: ['traffic_control', 'accident_response'], status: 'active' },
      { name: 'Signal Maintenance Team', department_id: depts.get('TRF'), ward_id: wards.get(7), skills: ['signal_repair', 'electronics'], status: 'active' },
      { name: 'Waste Collection Crew North', department_id: depts.get('WST'), ward_id: wards.get(1), skills: ['collection', 'hauling'], status: 'active' },
      { name: 'Waste Collection Crew South', department_id: depts.get('WST'), ward_id: wards.get(7), skills: ['collection', 'hauling'], status: 'active' },
      { name: 'Environment Response Unit', department_id: depts.get('ENV'), ward_id: null, skills: ['sampling', 'pollution_assessment'], status: 'active' },
      { name: 'Road Repair Team Central', department_id: depts.get('PWD'), ward_id: wards.get(1), skills: ['roadwork', 'pothole_repair'], status: 'active' },
      { name: 'Drainage Clearing Team', department_id: depts.get('PWD'), ward_id: wards.get(7), skills: ['drainage', 'desilting'], status: 'active' },
      { name: 'PWD Rapid Response', department_id: depts.get('PWD'), ward_id: wards.get(39), skills: ['multi_skill'], status: 'on_assignment' },
    ]);
  }

  const teams = new Map((await Team.find()).map((t) => [t.name, String(t._id)]));

  if ((await Vehicle.countDocuments()) === 0) {
    await Vehicle.insertMany([
      { code: 'KA09-WT-101', vehicle_type: 'water_tanker', department_id: depts.get('WTR'), team_id: teams.get('Water Response Team Alpha'), status: 'available', capacity_kg: 5000 },
      { code: 'KA09-UT-204', vehicle_type: 'utility', department_id: depts.get('WTR'), team_id: teams.get('Water Tank Maintenance Unit'), status: 'in_use', capacity_kg: 800 },
      { code: 'KA09-TR-330', vehicle_type: 'truck', department_id: depts.get('ELE'), team_id: teams.get('Grid Repair Team East'), status: 'available', capacity_kg: 2000 },
      { code: 'KA09-VN-412', vehicle_type: 'van', department_id: depts.get('ELE'), team_id: teams.get('Streetlight Maintenance Unit'), status: 'available', capacity_kg: 1000 },
      { code: 'KA09-BK-551', vehicle_type: 'utility', department_id: depts.get('TRF'), team_id: teams.get('Traffic Enforcement Team A'), status: 'in_use', capacity_kg: 300 },
      { code: 'KA09-TR-774', vehicle_type: 'truck', department_id: depts.get('WST'), team_id: teams.get('Waste Collection Crew North'), status: 'in_use', capacity_kg: 8000 },
      { code: 'KA09-TR-775', vehicle_type: 'truck', department_id: depts.get('WST'), team_id: teams.get('Waste Collection Crew South'), status: 'maintenance', capacity_kg: 8000 },
      { code: 'KA09-VN-880', vehicle_type: 'van', department_id: depts.get('ENV'), team_id: teams.get('Environment Response Unit'), status: 'available', capacity_kg: 900 },
      { code: 'KA09-TR-902', vehicle_type: 'truck', department_id: depts.get('PWD'), team_id: teams.get('Road Repair Team Central'), status: 'available', capacity_kg: 6000 },
      { code: 'KA09-UT-910', vehicle_type: 'utility', department_id: depts.get('PWD'), team_id: teams.get('Drainage Clearing Team'), status: 'available', capacity_kg: 1200 },
    ]);
  }

  if ((await AutomationRule.countDocuments()) === 0) {
    await AutomationRule.insertMany([
      { name: 'Bin overflow auto-task', description: 'When a bin fill sensor crosses 85 percent, create a collection task automatically', event_type: 'sensor_anomaly', conditions: { device_type: 'bin_fill_sensor', min_value: 85 }, actions: [{ action: 'create_incident', type: 'bin_overflow' }, { action: 'create_work_order', type: 'collection' }] },
      { name: 'Repeated sensor anomalies to preventive maintenance', description: 'Three or more anomalies on one device within an hour creates a preventive maintenance recommendation', event_type: 'sensor_anomaly', conditions: { repeat_count: 3, window_minutes: 60 }, actions: [{ action: 'create_recommendation' }] },
      { name: 'Leak detection escalates immediately', description: 'Leak detector alert creates a high-severity water incident and notifies the water department', event_type: 'sensor_anomaly', conditions: { device_type: 'leak_detector' }, actions: [{ action: 'create_incident', type: 'water_leak', severity: 'high' }, { action: 'notify_department', code: 'WTR' }] },
      { name: 'SLA breach escalation', description: 'Open incidents past their SLA due time are escalated to department head and commissioner', event_type: 'sla_breach', conditions: { check: 'sla_due_at < now' }, actions: [{ action: 'escalate_incident' }, { action: 'notify_roles' }] },
      { name: 'Complaint triage', description: 'Citizen complaints are converted into incidents routed to the right department', event_type: 'complaint_submitted', conditions: {}, actions: [{ action: 'convert_to_incident' }, { action: 'notify_citizen' }] },
      { name: 'Work order completion cascade', description: 'Completing a work order restores asset health and resolves the linked incident', event_type: 'work_order_completed', conditions: {}, actions: [{ action: 'update_asset', health_delta: 15 }, { action: 'resolve_incident' }, { action: 'notify_reporter' }] },
    ]);
  }

  if ((await EnvironmentalReading.countDocuments()) === 0) {
    await EnvironmentalReading.insertMany([
      { station_asset_id: assets.get('ENV-MYS-002'), ward_id: wards.get(39), metric: 'aqi', value: 120, unit: 'AQI', quality_band: 'moderate' },
      { station_asset_id: assets.get('ENV-MYS-001'), ward_id: wards.get(15), metric: 'aqi', value: 62, unit: 'AQI', quality_band: 'good' },
    ]);
  }

  if ((await TrafficRecord.countDocuments()) === 0) {
    await TrafficRecord.insertMany([
      { location_asset_id: assets.get('SGN-MYS-001'), ward_id: wards.get(2), density_level: 'high', vehicle_count: 380, avg_speed_kph: 14, congestion_index: 0.78 },
      { location_asset_id: assets.get('SGN-MYS-002'), ward_id: wards.get(4), density_level: 'moderate', vehicle_count: 210, avg_speed_kph: 28, congestion_index: 0.45 },
    ]);
  }

  if ((await Incident.countDocuments()) === 0) {
    const dev = await IotDevice.findOne({ device_code: 'DEV-LK-001' });
    await reportIncident({
      title: 'Pipeline leak on Belagola distribution line',
      description: 'Leak detector reported sustained abnormal moisture index near the Belagola pipeline joint',
      incident_type: 'water_leak',
      severity: 'high',
      source: 'sensor',
      asset_id: assets.get('PIPE-MYS-002'),
      device_id: dev ? String(dev._id) : null,
      ward_id: wards.get(39),
    });

    await reportIncident({
      title: 'Hebbal Industrial feeder transformer overload',
      description: 'Transformer monitoring reports load above safe threshold during peak hours',
      incident_type: 'transformer_fault',
      severity: 'medium',
      source: 'sensor',
      asset_id: assets.get('TRF-TRN-001'),
      ward_id: wards.get(39),
    });

    await reportIncident({
      title: 'Potholes on Devaraja Market approach road',
      description: 'Multiple deep potholes reported near the market entrance, vehicle damage risk',
      incident_type: 'road_damage',
      severity: 'medium',
      source: 'field_officer',
      asset_id: assets.get('RDD-MYS-003'),
      ward_id: wards.get(1),
      lat: 12.3058,
      lng: 76.6572,
    });
  }

  // Backfill zone_id on operational records from ward_id where missing
  for (const Model of [Asset, IotDevice, Team, Incident, WorkOrder, Complaint]) {
    const docs = await Model.find({ zone_id: null, ward_id: { $ne: null } });
    for (const doc of docs) {
      const zId = wardToZone.get(String(doc.ward_id)) || null;
      if (zId) {
        await Model.findByIdAndUpdate(doc._id, { $set: { zone_id: zId } });
      }
    }
  }

  // Ensure demo field officer & maintenance engineer belong to teams for team-scoped visibility
  if ((await TeamMember.countDocuments()) === 0) {
    const [fieldUser, engUser] = await Promise.all([
      Profile.findOne({ email: 'field@scnms.in' }),
      Profile.findOne({ email: 'engineer@scnms.in' }),
    ]);
    const roadTeam = teams.get('Road Repair Team Central');
    const waterTeam = teams.get('Water Tank Maintenance Unit');
    if (fieldUser && roadTeam) {
      await TeamMember.updateOne(
        { team_id: roadTeam, profile_id: String(fieldUser._id) },
        { $setOnInsert: { team_id: roadTeam, profile_id: String(fieldUser._id), role_in_team: 'Field Lead' } },
        { upsert: true }
      );
    }
    if (engUser && waterTeam) {
      await TeamMember.updateOne(
        { team_id: waterTeam, profile_id: String(engUser._id) },
        { $setOnInsert: { team_id: waterTeam, profile_id: String(engUser._id), role_in_team: 'Maintenance Lead' } },
        { upsert: true }
      );
    }
  }

  console.log('Seed check complete.');
}
