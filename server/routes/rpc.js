import express from 'express';
import { requireAuth } from '../middleware/auth.js';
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

router.post('/:name', requireAuth, async (req, res) => {
  try {
    const { name } = req.params;
    const p = req.body || {};

    switch (name) {
      case 'scnms_command_center': {
        const data = await getCommandCenterStats();
        return res.json({ data });
      }
      case 'scnms_geo_points': {
        const data = await getGeoPoints(p.p_table);
        return res.json({ data });
      }
      case 'scnms_report_incident': {
        const id = await reportIncident({
          title: p.p_title,
          description: p.p_description,
          incident_type: p.p_type,
          severity: p.p_sev,
          source: p.p_source,
          asset_id: p.p_asset,
          device_id: p.p_device,
          ward_id: p.p_ward,
          lat: p.p_lat,
          lng: p.p_lng,
          actor_id: p.p_actor || req.user.id,
        });
        return res.json({ data: id });
      }
      case 'scnms_ingest_reading': {
        const data = await ingestReading(p.p_device, Number(p.p_value), p.p_unit);
        return res.json({ data });
      }
      case 'scnms_escalate_breached_incidents': {
        const count = await escalateBreachedIncidents();
        return res.json({ data: count });
      }
      case 'scnms_auto_assign_team': {
        const teamId = await autoAssignTeam(p.p_incident);
        return res.json({ data: teamId });
      }
      case 'scnms_assign_incident': {
        await assignIncident(p.p_incident, p.p_team, p.p_actor || req.user.id);
        return res.json({ data: null });
      }
      case 'scnms_complete_work_order': {
        await completeWorkOrder(p.p_wo, p.p_notes, p.p_actor || req.user.id);
        return res.json({ data: null });
      }
      case 'scnms_convert_complaint': {
        const id = await convertComplaint(p.p_complaint, p.p_actor || req.user.id);
        return res.json({ data: id });
      }
      case 'scnms_generate_recommendations': {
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
