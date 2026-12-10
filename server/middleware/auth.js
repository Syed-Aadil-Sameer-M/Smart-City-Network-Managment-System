import jwt from 'jsonwebtoken';
import { Profile } from '../models/index.js';

const JWT_SECRET = process.env.JWT_SECRET || 'scnms-local-dev-secret-2026';

export const STAFF_ROLES = new Set([
  'super_admin',
  'commissioner',
  'department_head',
  'operations_controller',
  'field_officer',
  'maintenance_engineer',
  'iot_admin',
  'data_analyst',
]);

export function signToken(profile) {
  return jwt.sign(
    { sub: String(profile._id || profile.id), email: profile.email, role: profile.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const decoded = jwt.verify(token, JWT_SECRET);
    const profile = await Profile.findById(decoded.sub);
    if (!profile || !profile.is_active) {
      return res.status(401).json({ error: 'Account inactive or not found' });
    }
    req.user = profile.toJSON();
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}
