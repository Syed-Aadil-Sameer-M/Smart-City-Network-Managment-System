import express from 'express';
import { Complaint, Incident, IotDevice, Ward, WorkOrder } from '../models/index.js';
import { STAFF_ROLES, requireAuth, resolveUserScope } from '../middleware/auth.js';
import { hasPermission } from '../config/rbac.js';
import { isValidObjectIdString, sanitizeText } from '../middleware/security.js';
import {
  assignIncident,
  autoAssignTeam,
  completeWorkOrder,
  convertComplaint,
  escalateBreachedIncidents,
  generateRecommendations,
  getCommandCenterStats,
  getGeoPoints,
  ingestReading,
  reportIncident,
} from '../services/engine.js';

const router = express.Router();

function isEntityInScope(doc, scope) {
  if (!doc) return false;
  if (!scope || scope.level === 'city') return true;
  if (scope.level === 'citizen') return false;

  if (scope.zone_id) {
    const matchesZone =
      doc.zone_id === scope.zone_id ||
      (doc.ward_id && scope.zone_ward_ids.includes(doc.ward_id));
    if (!matchesZone) return false;
  }
  if (scope.department_id && doc.department_id && doc.department_id !== scope.department_id) {
    return false;
  }
  if (scope.level === 'field') {
    const teamMatch =
      (doc.assigned_team_id && scope.team_ids.includes(doc.assigned_team_id)) ||
      (doc.team_id && scope.team_ids.includes(doc.team_id));
    const wardMatch = scope.ward_id && doc.ward_id === scope.ward_id;
    const deptMatch = scope.department_id && doc.department_id === scope.department_id;
    const selfMatch =
      doc.reported_by_profile === scope.user_id ||
      doc.assigned_profile_id === scope.user_id;
    return Boolean(teamMatch || wardMatch || deptMatch || selfMatch);
  }
  return true;
}

router.post('/:name', requireAuth, async (req, res) => {
  try {
    const { name } = req.params;
    const p = req.body || {};
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;

    switch (name) {
      case 'scnms_command_center': {
        if (!STAFF_ROLES.has(req.user.role)) {
          return res.status(403).json({ error: 'Forbidden: staff access required' });
        }
        const data = await getCommandCenterStats(scope);
        return res.json({ data });
      }

      case 'scnms_geo_points': {
        if (!STAFF_ROLES.has(req.user.role)) {
          return res.status(403).json({ error: 'Forbidden: staff access required' });
        }
        const data = await getGeoPoints(p.p_table, scope);
        return res.json({ data });
      }

      case 'scnms_report_incident': {
        if (!hasPermission(req.user, 'incidents.create')) {
          return res.status(403).json({ error: 'Forbidden: missing incidents.create permission' });
        }
        if (scope.zone_id && p.p_ward && isValidObjectIdString(String(p.p_ward))) {
          const ward = await Ward.findById(p.p_ward);
          if (ward && ward.zone_id && ward.zone_id !== scope.zone_id) {
            return res.status(403).json({ error: 'Forbidden: cannot report incident outside your zone' });
          }
        }
        const id = await reportIncident({
          title: sanitizeText(p.p_title, 200),
          description: p.p_description ? sanitizeText(p.p_description, 2000) : null,
          incident_type: p.p_type,
          severity: p.p_sev,
          source: p.p_source || 'controller',
          asset_id: p.p_asset || null,
          device_id: p.p_device || null,
          ward_id: p.p_ward || scope.ward_id || null,
          zone_id: scope.zone_id || null,
          lat: p.p_lat ?? null,
          lng: p.p_lng ?? null,
          actor_id: req.user.id,
        });
        return res.json({ data: id });
      }

      case 'scnms_ingest_reading': {
        if (!hasPermission(req.user, 'iot.edit') && !hasPermission(req.user, 'iot.simulate')) {
          return res.status(403).json({ error: 'Forbidden: missing IoT ingestion permission' });
        }
        if (!isValidObjectIdString(String(p.p_device))) {
          return res.status(400).json({ error: 'Invalid device ID' });
        }
        const dev = await IotDevice.findById(p.p_device);
        if (!dev) return res.status(404).json({ error: 'Device not found' });
        if (!isEntityInScope(dev, scope)) {
          return res.status(403).json({ error: 'Forbidden: device is outside your zone/scope' });
        }
        const data = await ingestReading(p.p_device, Number(p.p_value), p.p_unit);
        return res.json({ data });
      }

      case 'scnms_escalate_breached_incidents': {
        if (!hasPermission(req.user, 'sla.run')) {
          return res.status(403).json({ error: 'Forbidden: missing sla.run permission' });
        }
        const count = await escalateBreachedIncidents();
        return res.json({ data: count });
      }

      case 'scnms_auto_assign_team': {
        if (!hasPermission(req.user, 'incidents.assign')) {
          return res.status(403).json({ error: 'Forbidden: missing incidents.assign permission' });
        }
        if (!isValidObjectIdString(String(p.p_incident))) {
          return res.status(400).json({ error: 'Invalid incident ID' });
        }
        const inc = await Incident.findById(p.p_incident);
        if (!inc) return res.status(404).json({ error: 'Incident not found' });
        if (!isEntityInScope(inc, scope)) {
          return res.status(403).json({ error: 'Forbidden: incident is outside your zone/department scope' });
        }
        const teamId = await autoAssignTeam(p.p_incident);
        return res.json({ data: teamId });
      }

      case 'scnms_assign_incident': {
        if (!hasPermission(req.user, 'incidents.assign')) {
          return res.status(403).json({ error: 'Forbidden: missing incidents.assign permission' });
        }
        if (!isValidObjectIdString(String(p.p_incident))) {
          return res.status(400).json({ error: 'Invalid incident ID' });
        }
        const inc = await Incident.findById(p.p_incident);
        if (!inc) return res.status(404).json({ error: 'Incident not found' });
        if (!isEntityInScope(inc, scope)) {
          return res.status(403).json({ error: 'Forbidden: incident is outside your zone/department scope' });
        }
        await assignIncident(p.p_incident, p.p_team, req.user.id);
        return res.json({ data: null });
      }

      case 'scnms_complete_work_order': {
        if (!hasPermission(req.user, 'work_orders.complete')) {
          return res.status(403).json({ error: 'Forbidden: missing work_orders.complete permission' });
        }
        if (!isValidObjectIdString(String(p.p_wo))) {
          return res.status(400).json({ error: 'Invalid work order ID' });
        }
        const wo = await WorkOrder.findById(p.p_wo);
        if (!wo) return res.status(404).json({ error: 'Work order not found' });
        if (!isEntityInScope(wo, scope)) {
          return res.status(403).json({ error: 'Forbidden: work order is outside your zone/department/team scope' });
        }
        await completeWorkOrder(p.p_wo, sanitizeText(p.p_notes || '', 2000), req.user.id);
        return res.json({ data: null });
      }

      case 'scnms_convert_complaint': {
        if (!hasPermission(req.user, 'complaints.triage')) {
          return res.status(403).json({ error: 'Forbidden: missing complaints.triage permission' });
        }
        if (!isValidObjectIdString(String(p.p_complaint))) {
          return res.status(400).json({ error: 'Invalid complaint ID' });
        }
        const cmp = await Complaint.findById(p.p_complaint);
        if (!cmp) return res.status(404).json({ error: 'Complaint not found' });
        if (!isEntityInScope(cmp, scope)) {
          return res.status(403).json({ error: 'Forbidden: complaint is outside your zone scope' });
        }
        const id = await convertComplaint(p.p_complaint, req.user.id);
        return res.json({ data: id });
      }

      case 'scnms_generate_recommendations': {
        if (!hasPermission(req.user, 'analytics.generate')) {
          return res.status(403).json({ error: 'Forbidden: missing analytics.generate permission' });
        }
        const count = await generateRecommendations();
        return res.json({ data: count });
      }

      default:
        return res.status(404).json({ error: `Unknown RPC: ${name}` });
    }
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
