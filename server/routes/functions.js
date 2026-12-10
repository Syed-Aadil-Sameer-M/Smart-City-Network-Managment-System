import express from 'express';
import bcrypt from 'bcryptjs';
import { IotDevice, Profile } from '../models/index.js';
import { requireAuth } from '../middleware/auth.js';
import {
  auditLog,
  escalateBreachedIncidents,
  generateRecommendations,
  ingestReading,
} from '../services/engine.js';

const router = express.Router();

router.post('/admin-create-user', requireAuth, async (req, res) => {
  try {
    if (!['super_admin', 'commissioner'].includes(req.user.role)) {
      return res
        .status(403)
        .json({ error: 'Only Super Administrator or City Commissioner can create users' });
    }
    const { email, password, full_name, role, department_id, ward_id } = req.body || {};
    if (!email || !password || !full_name || !role) {
      return res
        .status(400)
        .json({ error: 'email, password, full_name and role are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const exists = await Profile.findOne({ email: String(email).toLowerCase().trim() });
    if (exists) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const password_hash = await bcrypt.hash(password, 10);
    const created = await Profile.create({
      email: String(email).toLowerCase().trim(),
      password_hash,
      full_name,
      role,
      department_id: department_id || null,
      ward_id: ward_id || null,
      is_active: true,
    });

    await auditLog(req.user.id, 'create_user', 'profiles', String(created._id), { email, role });
    res.json({ ok: true, user_id: String(created._id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/simulate-telemetry', requireAuth, async (_req, res) => {
  try {
    const devices = await IotDevice.find({ status: 'online' });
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

router.post('/sla-tick', requireAuth, async (_req, res) => {
  try {
    const escalated = await escalateBreachedIncidents();
    const recommendations = await generateRecommendations();
    res.json({ escalated, recommendations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
