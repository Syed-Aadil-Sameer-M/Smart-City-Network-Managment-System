import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Profile, TeamMember, UserSession, Ward } from '../models/index.js';
import { STAFF_ROLES, hasAnyPermission, hasPermission } from '../config/rbac.js';

export { STAFF_ROLES };

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '12h';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be configured with at least 16 characters in production');
  }
  return secret || 'scnms-local-dev-secret-2026-change-me';
}

export async function createSessionToken(profile, req = null) {
  const jti = crypto.randomUUID();
  const userId = String(profile._id || profile.id);
  const tokenVersion = Number(profile.token_version || 0);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await UserSession.create({
    jti,
    user_id: userId,
    token_version: tokenVersion,
    ip: req?.ip || req?.headers?.['x-forwarded-for'] || null,
    user_agent: req?.headers?.['user-agent'] ? String(req.headers['user-agent']).slice(0, 250) : null,
    expires_at: expiresAt,
  });

  const token = jwt.sign(
    {
      sub: userId,
      jti,
      tv: tokenVersion,
    },
    getJwtSecret(),
    { expiresIn: JWT_EXPIRES_IN }
  );

  return { token, jti, expiresAt };
}

export async function revokeSessionByJti(jti) {
  if (!jti) return;
  await UserSession.updateOne(
    { jti, revoked_at: null },
    { $set: { revoked_at: new Date() } }
  );
}

export async function revokeAllUserSessions(userId) {
  if (!userId) return;
  await Promise.all([
    UserSession.updateMany(
      { user_id: String(userId), revoked_at: null },
      { $set: { revoked_at: new Date() } }
    ),
    Profile.findByIdAndUpdate(userId, { $inc: { token_version: 1 } }),
  ]);
}

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized: authentication token required' });
    }

    const decoded = jwt.verify(token, getJwtSecret());
    if (!decoded?.sub || !decoded?.jti) {
      return res.status(401).json({ error: 'Invalid authentication token' });
    }

    const [profile, session] = await Promise.all([
      Profile.findById(decoded.sub),
      UserSession.findOne({ jti: decoded.jti, user_id: String(decoded.sub) }),
    ]);

    if (!profile) {
      return res.status(401).json({ error: 'Account not found' });
    }

    const status = profile.status || (profile.is_active ? 'active' : 'suspended');
    if (status !== 'active' || !profile.is_active) {
      return res.status(403).json({
        error: status === 'pending'
          ? 'Account is pending administrative approval'
          : 'Account is suspended or deactivated',
      });
    }

    if (!session || session.revoked_at || session.expires_at <= new Date()) {
      return res.status(401).json({ error: 'Session has expired or been revoked' });
    }

    if (Number(decoded.tv ?? 0) !== Number(profile.token_version ?? 0)) {
      return res.status(401).json({ error: 'Session invalidated due to account security update' });
    }

    req.user = profile.toJSON();
    req.auth = { jti: decoded.jti, expiresAt: session.expires_at };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (!hasPermission(req.user, permission)) {
      return res.status(403).json({ error: `Forbidden: missing permission '${permission}'` });
    }
    return next();
  };
}

export function requireAnyPermission(permissions) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (!hasAnyPermission(req.user, permissions)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions' });
    }
    return next();
  };
}

export function requireStaff(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!STAFF_ROLES.has(req.user.role)) {
    return res.status(403).json({ error: 'Forbidden: staff access required' });
  }
  return next();
}

/**
 * Resolves the authoritative backend geographical & organizational scope for a user.
 * Never trusts client-provided role/zone/department claims.
 */
export async function resolveUserScope(user) {
  const role = user.role;
  const zoneId = user.zone_id || null;
  const departmentId = user.department_id || null;
  const wardId = user.ward_id || null;

  let zoneWardIds = [];
  if (zoneId) {
    const wards = await Ward.find({ zone_id: zoneId }).select('_id');
    zoneWardIds = wards.map((w) => String(w._id));
  }

  let teamIds = [];
  if (['field_officer', 'maintenance_engineer', 'supervisor'].includes(role)) {
    const memberships = await TeamMember.find({ profile_id: user.id }).select('team_id');
    teamIds = memberships.map((m) => String(m.team_id));
  }

  if (role === 'citizen') {
    return {
      level: 'citizen',
      zone_id: zoneId,
      department_id: null,
      ward_id: wardId,
      zone_ward_ids: zoneWardIds,
      team_ids: [],
    };
  }

  if (['super_admin', 'commissioner'].includes(role)) {
    return {
      level: 'city',
      zone_id: null,
      department_id: null,
      ward_id: null,
      zone_ward_ids: [],
      team_ids: [],
    };
  }

  if (role === 'zone_admin') {
    return {
      level: 'zone',
      zone_id: zoneId,
      department_id: null,
      ward_id: wardId,
      zone_ward_ids: zoneWardIds,
      team_ids: [],
    };
  }

  if (role === 'department_head') {
    return {
      level: 'department',
      zone_id: zoneId,
      department_id: departmentId,
      ward_id: wardId,
      zone_ward_ids: zoneWardIds,
      team_ids: [],
    };
  }

  if (['field_officer', 'maintenance_engineer'].includes(role)) {
    return {
      level: 'field',
      zone_id: zoneId,
      department_id: departmentId,
      ward_id: wardId,
      zone_ward_ids: zoneWardIds,
      team_ids: teamIds,
    };
  }

  // operations_controller, supervisor, iot_admin, data_analyst:
  // If assigned to a zone or department, restrict to that scope; otherwise city-wide within their role permissions.
  if (zoneId || departmentId) {
    return {
      level: zoneId && departmentId ? 'zone_dept' : zoneId ? 'zone' : 'department',
      zone_id: zoneId,
      department_id: departmentId,
      ward_id: wardId,
      zone_ward_ids: zoneWardIds,
      team_ids: teamIds,
    };
  }

  return {
    level: 'city',
    zone_id: null,
    department_id: null,
    ward_id: null,
    zone_ward_ids: [],
    team_ids: [],
  };
}
