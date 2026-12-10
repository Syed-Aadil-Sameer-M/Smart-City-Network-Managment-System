import express from 'express';
import bcrypt from 'bcryptjs';
import { Profile } from '../models/index.js';
import { requireAuth, signToken } from '../middleware/auth.js';

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const profile = await Profile.findOne({ email: String(email).toLowerCase().trim() });
    if (!profile) {
      return res.status(401).json({ error: 'Invalid login credentials' });
    }
    const valid = await bcrypt.compare(password, profile.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid login credentials' });
    }
    if (!profile.is_active) {
      return res.status(403).json({ error: 'Account is deactivated' });
    }
    const token = signToken(profile);
    res.json({ token, user: profile.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.user });
});

router.post('/logout', (_req, res) => {
  res.json({ ok: true });
});

export default router;
