import {
  Asset,
  AuditLog,
  Complaint,
  Department,
  Incident,
  IncidentHistory,
  IotDevice,
  MaintenanceRecommendation,
  Notification,
  Profile,
  SensorReading,
  Team,
  TeamMember,
  Ward,
  WorkOrder,
  nextCode,
} from '../models/index.js';

const INCIDENT_DEPT_MAP = {
  water_leak: 'WTR',
  water_shortage: 'WTR',
  power_outage: 'ELE',
  transformer_fault: 'ELE',
  streetlight_out: 'ELE',
  traffic_accident: 'TRF',
  congestion: 'TRF',
  road_damage: 'PWD',
  bin_overflow: 'WST',
  illegal_dumping: 'WST',
  drainage_block: 'PWD',
  drainage_overflow: 'PWD',
  air_pollution: 'ENV',
  noise_complaint: 'ENV',
};

const DEVICE_INCIDENT_MAP = {
  leak_detector: 'water_leak',
  water_pressure: 'water_leak',
  flow_meter: 'water_leak',
  water_level: 'water_shortage',
  power_meter: 'power_outage',
  transformer_monitor: 'transformer_fault',
  air_quality: 'air_pollution',
  noise_sensor: 'noise_complaint',
  traffic_counter: 'congestion',
  bin_fill_sensor: 'bin_overflow',
};

const COMPLAINT_INCIDENT_MAP = {
  water: 'water_shortage',
  electricity: 'power_outage',
  traffic: 'congestion',
  waste: 'bin_overflow',
  environment: 'air_pollution',
  roads: 'road_damage',
  streetlight: 'streetlight_out',
};

export function slaHours(severity) {
  if (severity === 'critical') return 2;
  if (severity === 'high') return 6;
  if (severity === 'medium') return 24;
  return 48;
}

export async function notifyUser(profileId, title, body, notificationType = 'info', refTable = null, refId = null) {
  if (!profileId) return;
  await Notification.create({
    profile_id: profileId,
    title,
    body,
    notification_type: notificationType,
    ref_table: refTable,
    ref_id: refId ? String(refId) : null,
  });
}

export async function auditLog(actorProfileId, action, entityType, entityId = null, details = {}) {
  await AuditLog.create({
    actor_profile_id: actorProfileId ? String(actorProfileId) : null,
    action,
    entity_type: entityType,
    entity_id: entityId ? String(entityId) : null,
    details,
  });
}

export async function getIncidentDepartmentId(incidentType) {
  const code = INCIDENT_DEPT_MAP[incidentType] || 'PWD';
  const dept = await Department.findOne({ code });
  return dept ? String(dept._id) : null;
}

async function pickBestTeam(departmentId, wardId) {
  const teams = await Team.find({
    department_id: departmentId,
    status: { $ne: 'inactive' },
  });
  if (!teams.length) return null;

  const openWOs = await WorkOrder.aggregate([
    { $match: { status: { $in: ['pending', 'assigned', 'in_progress'] }, team_id: { $ne: null } } },
    { $group: { _id: '$team_id', count: { $sum: 1 } } },
  ]);
  const loadMap = new Map(openWOs.map((r) => [String(r._id), r.count]));

  teams.sort((a, b) => {
    const aWard = a.ward_id === wardId ? 0 : a.ward_id == null ? 1 : 2;
    const bWard = b.ward_id === wardId ? 0 : b.ward_id == null ? 1 : 2;
    if (aWard !== bWard) return aWard - bWard;
    return (loadMap.get(String(a._id)) || 0) - (loadMap.get(String(b._id)) || 0);
  });

  return String(teams[0]._id);
}

async function resolveZoneId({ ward_id = null, asset_id = null, device_id = null } = {}) {
  if (ward_id) {
    const w = await Ward.findById(ward_id).select('zone_id');
    if (w?.zone_id) return String(w.zone_id);
  }
  if (asset_id) {
    const a = await Asset.findById(asset_id).select('zone_id ward_id');
    if (a?.zone_id) return String(a.zone_id);
    if (a?.ward_id) {
      const w = await Ward.findById(a.ward_id).select('zone_id');
      if (w?.zone_id) return String(w.zone_id);
    }
  }
  if (device_id) {
    const d = await IotDevice.findById(device_id).select('zone_id ward_id');
    if (d?.zone_id) return String(d.zone_id);
    if (d?.ward_id) {
      const w = await Ward.findById(d.ward_id).select('zone_id');
      if (w?.zone_id) return String(w.zone_id);
    }
  }
  return null;
}

export async function reportIncident({
  title,
  description = null,
  incident_type,
  severity = 'medium',
  source = 'automation',
  asset_id = null,
  device_id = null,
  ward_id = null,
  zone_id = null,
  lat = null,
  lng = null,
  actor_id = null,
}) {
  const sev = severity || 'medium';
  const deptId = await getIncidentDepartmentId(incident_type);
  const resolvedZoneId = zone_id || (await resolveZoneId({ ward_id, asset_id, device_id }));
  const slaDue = new Date(Date.now() + slaHours(sev) * 3600 * 1000);
  const code = await nextCode('incident', 'INC');

  const inc = await Incident.create({
    code,
    title,
    description,
    incident_type,
    severity: sev,
    status: 'open',
    source,
    asset_id: asset_id || null,
    device_id: device_id || null,
    ward_id: ward_id || null,
    zone_id: resolvedZoneId,
    department_id: deptId,
    lat: lat ?? null,
    lng: lng ?? null,
    reported_by_profile: actor_id || null,
    sla_due_at: slaDue,
  });

  const incId = String(inc._id);

  await IncidentHistory.create({
    incident_id: incId,
    action: 'created',
    actor_profile_id: actor_id || null,
    notes: `Incident reported via ${source}; routed to department and SLA set to ${slaDue.toISOString().slice(0, 16).replace('T', ' ')}`,
  });

  const recipients = await Profile.find({
    is_active: true,
    $or: [
      { role: 'operations_controller' },
      { role: 'department_head', department_id: deptId },
    ],
  });
  await Promise.all(
    recipients.map((pr) =>
      notifyUser(
        String(pr._id),
        `New ${sev} incident: ${title}`,
        `Incident ${code} needs triage`,
        'incident',
        'incidents',
        incId
      )
    )
  );

  if (sev === 'critical' || sev === 'high') {
    const teamId = await pickBestTeam(deptId, ward_id);
    const woCode = await nextCode('work_order', 'WO');
    const wo = await WorkOrder.create({
      code: woCode,
      title: `Response task: ${title}`,
      wo_type: 'inspection',
      status: 'pending',
      priority: sev,
      incident_id: incId,
      asset_id: asset_id || null,
      team_id: teamId,
      department_id: deptId,
      zone_id: resolvedZoneId,
      ward_id: ward_id || null,
      due_at: slaDue,
      created_by_profile: actor_id || null,
    });

    await Incident.findByIdAndUpdate(incId, {
      status: teamId ? 'assigned' : 'open',
      assigned_team_id: teamId,
    });

    await IncidentHistory.create({
      incident_id: incId,
      action: 'auto_work_order',
      actor_profile_id: actor_id || null,
      notes: 'Work order created and team auto-suggested based on department and ward',
      payload: { work_order_id: String(wo._id), team_id: teamId },
    });
  }

  await auditLog(actor_id, 'report_incident', 'incidents', incId, {
    type: incident_type,
    severity: sev,
    source,
  });

  return incId;
}

export async function ingestReading(deviceId, value, unit = null) {
  const dev = await IotDevice.findById(deviceId);
  if (!dev) throw new Error(`device ${deviceId} not found`);

  const thresholds = dev.metadata?.thresholds || {};
  const min = thresholds.min != null && thresholds.min !== '' ? Number(thresholds.min) : null;
  const max = thresholds.max != null && thresholds.max !== '' ? Number(thresholds.max) : null;

  let isAnomaly = false;
  let anomalyReason = null;

  if ((min != null && value < min) || (max != null && value > max)) {
    isAnomaly = true;
    anomalyReason =
      max != null && value > max
        ? `value ${value} above max threshold ${max}`
        : `value ${value} below min threshold ${min}`;
  }

  if (dev.device_type === 'bin_fill_sensor' && value >= 85) {
    isAnomaly = true;
    anomalyReason = `bin fill level ${value}% exceeds overflow threshold 85%`;
  }

  await SensorReading.create({
    device_id: String(dev._id),
    reading_type: dev.device_type,
    value,
    unit: unit ?? dev.metadata?.unit ?? '',
    is_anomaly: isAnomaly,
    anomaly_reason: anomalyReason,
  });

  await IotDevice.findByIdAndUpdate(dev._id, { last_seen_at: new Date() });

  if (!isAnomaly) {
    return { anomaly: false, incident_created: false };
  }

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentAnomalies = await SensorReading.countDocuments({
    device_id: String(dev._id),
    is_anomaly: true,
    recorded_at: { $gt: oneHourAgo },
  });

  const existingOpen = await Incident.findOne({
    device_id: String(dev._id),
    status: { $nin: ['resolved', 'verified', 'closed'] },
  });
  if (existingOpen) {
    return {
      anomaly: true,
      incident_created: false,
      reason: 'open incident already exists for device',
    };
  }

  let incidentId = null;
  if (dev.device_type === 'bin_fill_sensor' || recentAnomalies >= 3) {
    const incType = DEVICE_INCIDENT_MAP[dev.device_type] || 'sensor_anomaly';
    const sev =
      dev.device_type === 'bin_fill_sensor'
        ? 'medium'
        : recentAnomalies >= 5
          ? 'high'
          : 'medium';

    incidentId = await reportIncident({
      title: `${dev.name}: abnormal reading`,
      description: anomalyReason,
      incident_type: incType,
      severity: sev,
      source: 'sensor',
      asset_id: dev.asset_id,
      device_id: String(dev._id),
      ward_id: dev.ward_id,
    });

    if (recentAnomalies >= 3 && dev.asset_id) {
      const existingRec = await MaintenanceRecommendation.findOne({
        asset_id: dev.asset_id,
        status: 'open',
      });
      if (!existingRec) {
        await MaintenanceRecommendation.create({
          asset_id: dev.asset_id,
          recommendation: `Repeated sensor abnormalities (${recentAnomalies} in the last hour) on ${dev.name} - schedule preventive inspection`,
          risk_level: recentAnomalies >= 5 ? 'high' : 'medium',
          failure_probability: Math.min(0.95, 0.2 + recentAnomalies * 0.15),
          basis: 'sensor anomaly pattern',
        });
      }
    }
  }

  return {
    anomaly: true,
    incident_created: Boolean(incidentId),
    incident_id: incidentId,
    recent_anomalies: recentAnomalies,
  };
}

export async function escalateBreachedIncidents() {
  const breached = await Incident.find({
    sla_due_at: { $lt: new Date() },
    sla_breached: false,
    status: { $nin: ['resolved', 'verified', 'closed'] },
  });

  let count = 0;
  for (const inc of breached) {
    await Incident.findByIdAndUpdate(inc._id, {
      sla_breached: true,
      $inc: { escalation_level: 1 },
      status: 'escalated',
    });

    await IncidentHistory.create({
      incident_id: String(inc._id),
      action: 'sla_escalated',
      notes: 'SLA breached - incident escalated to department head and commissioner',
    });

    const recipients = await Profile.find({
      is_active: true,
      $or: [
        { role: { $in: ['operations_controller', 'commissioner', 'super_admin'] } },
        { role: 'department_head', department_id: inc.department_id },
      ],
    });
    await Promise.all(
      recipients.map((pr) =>
        notifyUser(
          String(pr._id),
          `SLA breached: ${inc.title}`,
          `Incident ${inc.code} has breached its SLA and was escalated`,
          'escalation',
          'incidents',
          String(inc._id)
        )
      )
    );
    count += 1;
  }

  return count;
}

export async function autoAssignTeam(incidentId) {
  const inc = await Incident.findById(incidentId);
  if (!inc) throw new Error(`incident ${incidentId} not found`);

  const teamId = await pickBestTeam(inc.department_id, inc.ward_id);
  if (!teamId) throw new Error('no available team for this department');

  await Incident.findByIdAndUpdate(incidentId, {
    assigned_team_id: teamId,
    status: inc.status === 'open' ? 'assigned' : inc.status,
  });

  await WorkOrder.updateMany(
    { incident_id: String(incidentId), status: 'pending' },
    { team_id: teamId, status: 'assigned' }
  );

  await IncidentHistory.create({
    incident_id: String(incidentId),
    action: 'assigned',
    notes: 'Team auto-assigned based on department, ward match and workload',
    payload: { team_id: teamId },
  });

  const members = await TeamMember.find({ team_id: teamId });
  await Promise.all(
    members.map((tm) =>
      notifyUser(
        tm.profile_id,
        'New assignment',
        `Your team was assigned to incident ${inc.code}`,
        'assignment',
        'incidents',
        String(incidentId)
      )
    )
  );

  return teamId;
}

export async function assignIncident(incidentId, teamId, actorId = null) {
  const inc = await Incident.findById(incidentId);
  if (!inc) throw new Error('incident not found');

  const nextStatus = ['open', 'escalated'].includes(inc.status) ? 'assigned' : inc.status;
  await Incident.findByIdAndUpdate(incidentId, {
    assigned_team_id: teamId,
    status: nextStatus,
  });

  await WorkOrder.updateMany(
    { incident_id: String(incidentId), status: 'pending' },
    { team_id: teamId, status: 'assigned' }
  );

  await IncidentHistory.create({
    incident_id: String(incidentId),
    action: 'assigned',
    actor_profile_id: actorId || null,
    notes: 'Manually assigned to team',
  });

  const members = await TeamMember.find({ team_id: teamId });
  await Promise.all(
    members.map((tm) =>
      notifyUser(
        tm.profile_id,
        'New assignment',
        `Your team was assigned to incident ${inc.code}`,
        'assignment',
        'incidents',
        String(incidentId)
      )
    )
  );

  await auditLog(actorId, 'assign_incident', 'incidents', incidentId, { team_id: teamId });
}

export async function completeWorkOrder(woId, notes = '', actorId = null) {
  const wo = await WorkOrder.findById(woId);
  if (!wo) throw new Error('work order not found');
  if (wo.status === 'completed') throw new Error('work order already completed');

  await WorkOrder.findByIdAndUpdate(woId, {
    status: 'completed',
    completed_at: new Date(),
    completion_notes: notes,
  });

  if (wo.asset_id) {
    const asset = await Asset.findById(wo.asset_id);
    if (asset) {
      await Asset.findByIdAndUpdate(wo.asset_id, {
        status: asset.status === 'decommissioned' ? asset.status : 'operational',
        health_score: Math.min(100, (asset.health_score || 0) + 15),
        last_maintenance_at: new Date(),
      });
    }
  }

  if (wo.incident_id) {
    const inc = await Incident.findById(wo.incident_id);
    if (inc && !['verified', 'closed'].includes(inc.status)) {
      await Incident.findByIdAndUpdate(wo.incident_id, {
        status: 'resolved',
        resolved_at: new Date(),
      });
    }

    await IncidentHistory.create({
      incident_id: wo.incident_id,
      action: 'resolved',
      actor_profile_id: actorId || null,
      notes: `Resolved via work order ${wo.code}. ${notes || ''}`,
    });

    if (inc?.reported_by_profile) {
      await notifyUser(
        inc.reported_by_profile,
        'Incident resolved',
        `Incident ${inc.code} was resolved by the field team`,
        'resolution',
        'incidents',
        String(inc._id)
      );
    }
  }

  await auditLog(actorId, 'complete_work_order', 'work_orders', woId, { notes });
}

export async function convertComplaint(complaintId, actorId = null) {
  const c = await Complaint.findById(complaintId);
  if (!c) throw new Error('complaint not found');

  const incType = COMPLAINT_INCIDENT_MAP[c.category] || 'other';
  await Complaint.findByIdAndUpdate(complaintId, { status: 'triaged' });

  const incId = await reportIncident({
    title: `Citizen complaint: ${c.title}`,
    description: c.description,
    incident_type: incType,
    severity: 'medium',
    source: 'citizen',
    ward_id: c.ward_id,
    zone_id: c.zone_id,
    lat: c.lat,
    lng: c.lng,
    actor_id: actorId,
  });

  await Incident.findByIdAndUpdate(incId, { reported_by_profile: c.citizen_profile_id });
  await Complaint.findByIdAndUpdate(complaintId, { incident_id: incId });

  await notifyUser(
    c.citizen_profile_id,
    'Complaint registered',
    'Your complaint was registered as incident and routed to the concerned department',
    'complaint',
    'complaints',
    String(complaintId)
  );

  return incId;
}

export async function generateRecommendations() {
  const assets = await Asset.find({ status: { $ne: 'decommissioned' } });
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const todayStr = new Date().toISOString().slice(0, 10);
  let count = 0;

  for (const a of assets) {
    const assetId = String(a._id);
    const hasOpen = await MaintenanceRecommendation.findOne({ asset_id: assetId, status: 'open' });
    if (hasOpen) continue;

    const recentIncidents = await Incident.countDocuments({
      asset_id: assetId,
      created_at: { $gt: thirtyDaysAgo },
    });

    const overdue = a.next_maintenance_due && a.next_maintenance_due < todayStr;
    if (a.health_score < 40 || overdue || recentIncidents >= 3) {
      const riskLevel =
        a.criticality === 'critical' || a.health_score < 25
          ? 'critical'
          : a.health_score < 40
            ? 'high'
            : 'medium';

      await MaintenanceRecommendation.create({
        asset_id: assetId,
        recommendation: `Asset ${a.name}: health score ${a.health_score} with ${recentIncidents} incidents in 30 days - schedule preventive maintenance`,
        risk_level: riskLevel,
        failure_probability: Math.round(((100 - a.health_score) / 100) * 100) / 100,
        basis: 'health score and incident history',
      });
      count += 1;
    }
  }

  return count;
}

function buildScopeMongoQuery(scope, table) {
  if (!scope || scope.level === 'city') return {};
  if (scope.level === 'citizen') return { _id: null };

  const ors = [];
  if (scope.zone_id) {
    const zoneClauses = [{ zone_id: scope.zone_id }];
    if (Array.isArray(scope.zone_ward_ids) && scope.zone_ward_ids.length > 0) {
      zoneClauses.push({ ward_id: { $in: scope.zone_ward_ids } });
    }
    ors.push(...zoneClauses);
  }

  const query = {};
  if (ors.length > 0) {
    query.$or = ors;
  }

  if (scope.department_id && ['assets', 'incidents', 'work_orders', 'teams'].includes(table)) {
    query.department_id = scope.department_id;
  }

  if (scope.level === 'field') {
    const fieldOrs = [];
    if (Array.isArray(scope.team_ids) && scope.team_ids.length > 0) {
      if (table === 'incidents') fieldOrs.push({ assigned_team_id: { $in: scope.team_ids } });
      if (table === 'work_orders') fieldOrs.push({ team_id: { $in: scope.team_ids } });
    }
    if (scope.ward_id) fieldOrs.push({ ward_id: scope.ward_id });
    if (scope.department_id && ['assets', 'incidents', 'work_orders'].includes(table)) {
      fieldOrs.push({ department_id: scope.department_id });
    }
    if (table === 'incidents') fieldOrs.push({ reported_by_profile: scope.user_id });
    if (table === 'work_orders') fieldOrs.push({ assigned_profile_id: scope.user_id });
    if (fieldOrs.length > 0) {
      return { $and: [query, { $or: fieldOrs }] };
    }
  }

  return query;
}

export async function getGeoPoints(table, scope = null) {
  const scopeFilter = buildScopeMongoQuery(scope, table);
  if (table === 'assets') {
    const rows = await Asset.find({ ...scopeFilter, lat: { $ne: null }, lng: { $ne: null } });
    return rows.map((a) => ({
      id: String(a._id),
      label: `${a.asset_code} - ${a.name}`,
      lat: a.lat,
      lng: a.lng,
      kind: a.asset_type,
    }));
  }
  if (table === 'incidents') {
    const rows = await Incident.find({ ...scopeFilter, lat: { $ne: null }, lng: { $ne: null } });
    return rows.map((i) => ({
      id: String(i._id),
      label: `${i.code} - ${i.title}`,
      lat: i.lat,
      lng: i.lng,
      kind: i.severity,
    }));
  }
  if (table === 'complaints') {
    const rows = await Complaint.find({ ...scopeFilter, lat: { $ne: null }, lng: { $ne: null } });
    return rows.map((c) => ({
      id: String(c._id),
      label: `${c.code} - ${c.title}`,
      lat: c.lat,
      lng: c.lng,
      kind: c.category,
    }));
  }
  if (table === 'iot_devices') {
    const rows = await IotDevice.find({ ...scopeFilter, lat: { $ne: null }, lng: { $ne: null } });
    return rows.map((d) => ({
      id: String(d._id),
      label: `${d.device_code} - ${d.name}`,
      lat: d.lat,
      lng: d.lng,
      kind: d.device_type,
    }));
  }
  throw new Error(`unsupported table ${table}`);
}

export async function getCommandCenterStats(scope = null) {
  const assetFilter = buildScopeMongoQuery(scope, 'assets');
  const incFilter = buildScopeMongoQuery(scope, 'incidents');
  const woFilter = buildScopeMongoQuery(scope, 'work_orders');
  const devFilter = buildScopeMongoQuery(scope, 'iot_devices');
  const cmpFilter = buildScopeMongoQuery(scope, 'complaints');
  const wardFilter = scope?.zone_id ? { zone_id: scope.zone_id } : {};
  const deptFilter = scope?.department_id ? { _id: scope.department_id } : {};

  const [assets, incidents, workOrders, devices, complaints, wards, departments] = await Promise.all([
    Asset.find(assetFilter),
    Incident.find(incFilter),
    WorkOrder.find(woFilter),
    IotDevice.find(devFilter),
    Complaint.find(cmpFilter),
    Ward.find(wardFilter).sort({ ward_number: 1 }),
    Department.find(deptFilter).sort({ code: 1 }),
  ]);

  const closedStatuses = new Set(['resolved', 'verified', 'closed']);
  const openIncidents = incidents.filter((i) => !closedStatuses.has(i.status));
  const todayStr = new Date().toISOString().slice(0, 10);

  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
  const scopedDeviceIds = devices.map((d) => String(d._id));
  const readingMatch = scope && scope.level !== 'city'
    ? { device_id: { $in: scopedDeviceIds } }
    : {};

  const anomalies24h = await SensorReading.countDocuments({
    ...readingMatch,
    is_anomaly: true,
    recorded_at: { $gt: dayAgo },
  });

  const latestPipeline = [];
  if (scope && scope.level !== 'city') {
    latestPipeline.push({ $match: readingMatch });
  }
  latestPipeline.push(
    { $sort: { recorded_at: -1 } },
    {
      $group: {
        _id: '$device_id',
        reading_type: { $first: '$reading_type' },
        value: { $first: '$value' },
        unit: { $first: '$unit' },
        recorded_at: { $first: '$recorded_at' },
      },
    }
  );
  const latestReadingsArr = await SensorReading.aggregate(latestPipeline);

  const latestReadings = {};
  for (const r of latestReadingsArr) {
    latestReadings[r.reading_type] = { value: r.value, unit: r.unit, at: r.recorded_at };
  }

  const wardIncidents = wards
    .map((w) => ({
      ward: w.ward_number,
      name: w.name,
      open_incidents: openIncidents.filter((i) => i.ward_id === String(w._id)).length,
    }))
    .sort((a, b) => b.open_incidents - a.open_incidents);

  const departmentLoad = departments.map((d) => {
    const deptId = String(d._id);
    return {
      code: d.code,
      name: d.name,
      sla_hours: d.sla_hours_default,
      open_incidents: openIncidents.filter((i) => i.department_id === deptId).length,
      pending_work_orders: workOrders.filter(
        (wo) => wo.department_id === deptId && ['pending', 'assigned', 'in_progress'].includes(wo.status)
      ).length,
    };
  });

  const avgHealth = assets.length
    ? Math.round(assets.reduce((acc, a) => acc + (a.health_score || 0), 0) / assets.length)
    : 0;

  return {
    assets: {
      total: assets.length,
      operational: assets.filter((a) => a.status === 'operational').length,
      degraded: assets.filter((a) => a.status === 'degraded').length,
      faulty: assets.filter((a) => a.status === 'faulty').length,
      under_maintenance: assets.filter((a) => a.status === 'under_maintenance').length,
      avg_health: avgHealth,
    },
    incidents: {
      open_total: openIncidents.length,
      critical: openIncidents.filter((i) => i.severity === 'critical').length,
      high: openIncidents.filter((i) => i.severity === 'high').length,
      sla_breached: openIncidents.filter((i) => i.sla_breached).length,
      unassigned: openIncidents.filter((i) => !i.assigned_team_id).length,
      resolved_today: incidents.filter(
        (i) => i.resolved_at && new Date(i.resolved_at).toISOString().slice(0, 10) === todayStr
      ).length,
    },
    work_orders: {
      pending: workOrders.filter((w) => w.status === 'pending').length,
      assigned: workOrders.filter((w) => w.status === 'assigned').length,
      in_progress: workOrders.filter((w) => w.status === 'in_progress').length,
      completed_total: workOrders.filter((w) => w.status === 'completed').length,
    },
    devices: {
      total: devices.length,
      online: devices.filter((d) => d.status === 'online').length,
      offline: devices.filter((d) => d.status === 'offline').length,
      faulty: devices.filter((d) => d.status === 'faulty').length,
      anomalies_24h: anomalies24h,
    },
    complaints: {
      open: complaints.filter((c) => ['submitted', 'triaged', 'in_progress', 'reopened'].includes(c.status)).length,
      total: complaints.length,
    },
    ward_incidents: wardIncidents,
    department_load: departmentLoad,
    latest_readings: latestReadings,
  };
}
