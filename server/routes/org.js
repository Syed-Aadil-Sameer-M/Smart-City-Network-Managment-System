import express from 'express';
import { Department, Organization, Profile, Team, Ward, Zone } from '../models/index.js';
import { requireAuth, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { isValidObjectIdString, sanitizeText } from '../middleware/security.js';
import { auditLog } from '../services/engine.js';

const router = express.Router();

router.get('/hierarchy', requireAuth, async (req, res) => {
  try {
    const scope = await resolveUserScope(req.user);
    const zoneFilter = scope.zone_id ? { _id: scope.zone_id } : {};
    const wardFilter = scope.zone_id ? { zone_id: scope.zone_id } : {};
    const deptFilter = scope.department_id ? { _id: scope.department_id } : {};
    const teamFilter = {};
    if (scope.zone_id) {
      teamFilter.$or = [
        { zone_id: scope.zone_id },
        ...(scope.zone_ward_ids.length ? [{ ward_id: { $in: scope.zone_ward_ids } }] : []),
      ];
    }
    if (scope.department_id) {
      teamFilter.department_id = scope.department_id;
    }

    const [organizations, zones, wards, departments, teams] = await Promise.all([
      Organization.find().sort({ name: 1 }),
      Zone.find(zoneFilter).sort({ code: 1 }),
      Ward.find(wardFilter).sort({ ward_number: 1 }),
      Department.find(deptFilter).sort({ code: 1 }),
      Team.find(teamFilter).sort({ name: 1 }),
    ]);

    res.json({
      organizations: organizations.map((o) => o.toJSON()),
      zones: zones.map((z) => z.toJSON()),
      wards: wards.map((w) => w.toJSON()),
      departments: departments.map((d) => d.toJSON()),
      teams: teams.map((t) => t.toJSON()),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/zones', requireAuth, requirePermission('zones.manage'), async (req, res) => {
  try {
    const { code, name, description = '', organization_id = null, admin_profile_id = null } = req.body || {};
    if (typeof code !== 'string' || !code.trim() || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'Zone code and name are required' });
    }
    const normCode = sanitizeText(code, 24).toUpperCase();
    const exists = await Zone.findOne({ code: normCode });
    if (exists) return res.status(409).json({ error: 'A zone with this code already exists' });

    const org = organization_id && isValidObjectIdString(String(organization_id))
      ? await Organization.findById(organization_id)
      : await Organization.findOne({ is_active: true });

    let adminId = null;
    if (admin_profile_id && isValidObjectIdString(String(admin_profile_id))) {
      const admin = await Profile.findById(admin_profile_id);
      if (admin) adminId = String(admin._id);
    }

    const zone = await Zone.create({
      code: normCode,
      name: sanitizeText(name, 100),
      description: sanitizeText(description, 250) || null,
      organization_id: org ? String(org._id) : null,
      admin_profile_id: adminId,
      is_active: true,
    });

    await auditLog(req.user.id, 'create_zone', 'zones', String(zone._id), { code: normCode, name: zone.name });
    res.status(201).json({ zone: zone.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/zones/:id', requireAuth, requirePermission('zones.manage'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid zone ID' });
    const zone = await Zone.findById(req.params.id);
    if (!zone) return res.status(404).json({ error: 'Zone not found' });

    const { name, description, admin_profile_id, is_active } = req.body || {};
    const updates = {};
    if (typeof name === 'string' && name.trim()) updates.name = sanitizeText(name, 100);
    if (description !== undefined) updates.description = sanitizeText(description, 250) || null;
    if (admin_profile_id !== undefined) {
      updates.admin_profile_id = admin_profile_id && isValidObjectIdString(String(admin_profile_id))
        ? String(admin_profile_id)
        : null;
    }
    if (typeof is_active === 'boolean') updates.is_active = is_active;

    const updated = await Zone.findByIdAndUpdate(zone._id, { $set: updates }, { new: true });
    await auditLog(req.user.id, 'update_zone', 'zones', String(zone._id), updates);
    res.json({ zone: updated.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/wards/:id/zone', requireAuth, requirePermission('wards.manage'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid ward ID' });
    const ward = await Ward.findById(req.params.id);
    if (!ward) return res.status(404).json({ error: 'Ward not found' });

    const { zone_id } = req.body || {};
    let newZoneId = null;
    if (zone_id) {
      if (!isValidObjectIdString(String(zone_id))) return res.status(400).json({ error: 'Invalid zone ID' });
      const zone = await Zone.findById(zone_id);
      if (!zone) return res.status(404).json({ error: 'Zone not found' });
      newZoneId = String(zone._id);
    }

    ward.zone_id = newZoneId;
    await ward.save();
    await auditLog(req.user.id, 'assign_ward_zone', 'wards', String(ward._id), { zone_id: newZoneId });
    res.json({ ward: ward.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
