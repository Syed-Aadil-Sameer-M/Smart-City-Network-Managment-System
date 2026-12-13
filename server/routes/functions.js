import express from 'express';
import bcrypt from 'bcryptjs';
import { IotDevice, Organization, Profile, Ward, nextCode } from '../models/index.js';
import { requireAuth, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { ROLE_LABELS, ROLES, canManageTargetRole } from '../config/rbac.js';
import {
  isValidEmail,
  isValidObjectIdString,
  isValidPhone,
  isValidUsername,
  sanitizeText,
  validatePasswordStrength,
} from '../middleware/security.js';
import {
  auditLog,
  escalateBreachedIncidents,
  generateRecommendations,
  ingestReading,
} from '../services/engine.js';

const router = express.Router();

router.post('/admin-create-user', requireAuth, requirePermission('users.create'), async (req, res) => {
  try {
    const {
      email,
      username,
      password,
      full_name,
      role,
      designation = '',
      phone = '',
      organization_id = null,
      zone_id = null,
      department_id = null,
      ward_id = null,
      status = 'active',
    } = req.body || {};

    if (!email || !password || !full_name || !role) {
      return res.status(400).json({ error: 'email, password, full_name and role are required' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const derivedUsername = username
      ? String(username).trim().toLowerCase()
      : normalizedEmail.split('@')[0].replace(/[^a-z0-9._-]/g, '');
    if (!isValidUsername(derivedUsername)) {
      return res.status(400).json({ error: 'Username must be 3-32 characters (a-z, 0-9, ., _, -)' });
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({ error: 'Invalid phone number' });
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) return res.status(400).json({ error: pwErr });

    if (!ROLES.includes(role)) {
      return res.status(400).json({ error: 'Invalid role specified' });
    }
    if (!canManageTargetRole(req.user.role, role)) {
      return res.status(403).json({
        error: `Forbidden: ${ROLE_LABELS[req.user.role]} cannot create a ${ROLE_LABELS[role]} account`,
      });
    }

    const scope = await resolveUserScope(req.user);
    let resolvedZoneId = zone_id && isValidObjectIdString(String(zone_id)) ? String(zone_id) : null;
    if (scope.level === 'zone') {
      if (resolvedZoneId && resolvedZoneId !== scope.zone_id) {
        return res.status(403).json({ error: 'Forbidden: cannot create user outside your assigned zone' });
      }
      resolvedZoneId = scope.zone_id;
    }

    let resolvedWardId = null;
    if (ward_id && isValidObjectIdString(String(ward_id))) {
      const w = await Ward.findById(ward_id);
      if (!w) return res.status(400).json({ error: 'Ward not found' });
      if (scope.level === 'zone' && w.zone_id !== scope.zone_id) {
        return res.status(403).json({ error: 'Forbidden: ward is outside your assigned zone' });
      }
      resolvedWardId = String(w._id);
      if (!resolvedZoneId && w.zone_id) resolvedZoneId = String(w.zone_id);
    }

    const [emailExists, usernameExists] = await Promise.all([
      Profile.findOne({ email: normalizedEmail }),
      Profile.findOne({ username: derivedUsername }),
    ]);
    if (emailExists) {
      return res.status(409).json({ error: 'User with this email already exists' });
    }
    if (usernameExists) {
      return res.status(409).json({ error: 'User with this username already exists' });
    }

    const org = organization_id && isValidObjectIdString(String(organization_id))
      ? await Organization.findById(organization_id)
      : await Organization.findOne({ is_active: true });

    const allowedStatus = ['active', 'pending', 'suspended'].includes(status) ? status : 'active';
    const password_hash = await bcrypt.hash(password, 12);
    const user_code = await nextCode('profile', 'USR');

    const created = await Profile.create({
      user_code,
      username: derivedUsername,
      email: normalizedEmail,
      password_hash,
      full_name: sanitizeText(full_name, 120),
      role,
      designation: sanitizeText(designation, 120) || ROLE_LABELS[role] || 'Staff',
      organization_id: org ? String(org._id) : null,
      zone_id: resolvedZoneId,
      department_id: department_id || null,
      ward_id: resolvedWardId,
      phone: sanitizeText(phone, 24) || null,
      status: allowedStatus,
      is_active: allowedStatus === 'active',
      approved_by: allowedStatus === 'active' ? req.user.id : null,
      approved_at: allowedStatus === 'active' ? new Date() : null,
    });

    await auditLog(req.user.id, 'create_user', 'profiles', String(created._id), {
      email: normalizedEmail,
      username: derivedUsername,
      role,
      zone_id: resolvedZoneId,
    });
    res.status(201).json({ ok: true, user_id: String(created._id), user: created.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/simulate-telemetry', requireAuth, requirePermission('iot.simulate'), async (req, res) => {
  try {
    const scope = await resolveUserScope(req.user);
    const devFilter = { status: 'online' };
    if (scope.zone_id) {
      devFilter.$or = [
        { zone_id: scope.zone_id },
        ...(scope.zone_ward_ids.length ? [{ ward_id: { $in: scope.zone_ward_ids } }] : []),
      ];
    }
    const devices = await IotDevice.find(devFilter);
    if (!devices.length) {
      return res.json({ processed: 0, anomalies: 0, details: [] });
    }

    let anomalies = 0;
    const details = [];

    for (const dev of devices) {
      const meta = dev.metadata || {};
      const min = meta?.thresholds?.min != null ? Number(meta.thresholds.min) : null;
      const max = meta?.thresholds?.max != null ? Number(meta.thresholds.max) : null;

      let value;
      if (min != null && max != null) {
        const mid = (min + max) / 2;
        value = Math.round((mid + (Math.random() * (max - min) * 0.9 - (max - min) * 0.45)) * 10) / 10;
      } else if (max != null) {
        value =
          Math.random() < 0.75
            ? Math.round(Math.random() * max * 10) / 10
            : Math.round(max * (1 + Math.random() * 0.3) * 10) / 10;
      } else if (min != null) {
        value =
          Math.random() < 0.8
            ? Math.round((min + Math.random() * min * 0.5) * 10) / 10
            : Math.round(min * (0.5 + Math.random() * 0.4) * 10) / 10;
      } else {
        value = Math.round(Math.random() * 100 * 10) / 10;
      }

      const result = await ingestReading(String(dev._id), value, meta?.unit ?? null);
      if (result.anomaly) anomalies += 1;
      details.push({
        device: dev.device_code,
        value,
        anomaly: result.anomaly,
        incident: result.incident_id ?? undefined,
      });
    }

    res.json({ processed: devices.length, anomalies, details });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sla-tick', requireAuth, requirePermission('sla.run'), async (_req, res) => {
  try {
    const escalated = await escalateBreachedIncidents();
    const recommendations = await generateRecommendations();
    res.json({ escalated, recommendations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
