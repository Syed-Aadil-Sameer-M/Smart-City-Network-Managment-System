import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import {
  Department,
  Organization,
  PasswordResetToken,
  Profile,
  Ward,
  Zone,
  nextCode,
} from '../models/index.js';
import {
  createSessionToken,
  requireAuth,
  revokeAllUserSessions,
  revokeSessionByJti,
} from '../middleware/auth.js';
import {
  createRateLimiter,
  isValidEmail,
  isValidObjectIdString,
  isValidPhone,
  isValidUsername,
  sanitizeText,
  validatePasswordStrength,
} from '../middleware/security.js';
import {
  PUBLIC_SELF_REGISTER_APPROVAL_ROLES,
  PUBLIC_SELF_REGISTER_INSTANT_ROLES,
  ROLE_LABELS,
} from '../config/rbac.js';
import { auditLog, notifyUser } from '../services/engine.js';

const router = express.Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;

const loginLimiter = createRateLimiter({
  name: 'login',
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many login attempts. Please wait 15 minutes before trying again.',
  keyGenerator: (req) => {
    const id = typeof req.body?.identifier === 'string'
      ? req.body.identifier
      : typeof req.body?.email === 'string'
        ? req.body.email
        : '';
    return `${req.ip || 'ip'}:${id.toLowerCase().trim()}`;
  },
});

const authSensitiveLimiter = createRateLimiter({
  name: 'auth-sensitive',
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many requests. Please wait a few minutes and try again.',
});

function hashResetToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

router.get('/public-options', async (_req, res) => {
  try {
    const [organizations, zones, wards, departments] = await Promise.all([
      Organization.find({ is_active: true }).sort({ name: 1 }),
      Zone.find({ is_active: true }).sort({ code: 1 }),
      Ward.find().sort({ ward_number: 1 }),
      Department.find().sort({ code: 1 }),
    ]);
    res.json({
      organizations: organizations.map((o) => o.toJSON()),
      zones: zones.map((z) => z.toJSON()),
      wards: wards.map((w) => w.toJSON()),
      departments: departments.map((d) => d.toJSON()),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const rawIdentifier = req.body?.identifier ?? req.body?.email ?? req.body?.username;
    const rawPassword = req.body?.password;

    if (typeof rawIdentifier !== 'string' || typeof rawPassword !== 'string' || !rawIdentifier.trim() || !rawPassword) {
      return res.status(400).json({ error: 'Username/email and password are required' });
    }

    const identifier = rawIdentifier.trim().toLowerCase();
    const profile = await Profile.findOne({
      $or: [{ email: identifier }, { username: identifier }],
    });

    if (!profile) {
      return res.status(401).json({ error: 'Invalid login credentials' });
    }

    if (profile.locked_until && profile.locked_until > new Date()) {
      const waitMins = Math.ceil((profile.locked_until.getTime() - Date.now()) / 60000);
      await auditLog(String(profile._id), 'login_blocked_locked', 'profiles', String(profile._id), {
        identifier,
        ip: req.ip,
      });
      return res.status(423).json({
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${waitMins} minute(s).`,
      });
    }

    const valid = await bcrypt.compare(rawPassword, profile.password_hash);
    if (!valid) {
      const nextAttempts = (profile.failed_login_attempts || 0) + 1;
      const updates = { failed_login_attempts: nextAttempts };
      if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
        updates.locked_until = new Date(Date.now() + LOCK_DURATION_MS);
      }
      await Profile.findByIdAndUpdate(profile._id, { $set: updates });
      await auditLog(String(profile._id), 'login_failed', 'profiles', String(profile._id), {
        attempts: nextAttempts,
        locked: Boolean(updates.locked_until),
        ip: req.ip,
      });
      if (updates.locked_until) {
        return res.status(423).json({
          error: 'Account locked for 15 minutes after too many failed password attempts.',
        });
      }
      return res.status(401).json({ error: 'Invalid login credentials' });
    }

    const status = profile.status || (profile.is_active ? 'active' : 'suspended');
    if (status === 'pending') {
      return res.status(403).json({
        error: 'Your staff account is pending administrator approval.',
      });
    }
    if (status !== 'active' || !profile.is_active) {
      return res.status(403).json({ error: 'Account is deactivated or suspended' });
    }

    profile.failed_login_attempts = 0;
    profile.locked_until = null;
    profile.last_login_at = new Date();
    await profile.save();

    const { token } = await createSessionToken(profile, req);
    await auditLog(String(profile._id), 'login_success', 'profiles', String(profile._id), {
      ip: req.ip,
      role: profile.role,
    });

    res.json({ token, user: profile.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/register', authSensitiveLimiter, async (req, res) => {
  try {
    const {
      full_name,
      username,
      email,
      phone = '',
      password,
      confirm_password,
      role = 'citizen',
      designation = '',
      ward_id = null,
      department_id = null,
      zone_id = null,
    } = req.body || {};

    if (typeof full_name !== 'string' || sanitizeText(full_name, 120).length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters' });
    }
    if (!isValidUsername(username)) {
      return res.status(400).json({
        error: 'Username must be 3-32 characters (lowercase letters, numbers, ., _, -)',
      });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({ error: 'Please provide a valid phone number' });
    }

    const pwError = validatePasswordStrength(password);
    if (pwError) {
      return res.status(400).json({ error: pwError });
    }
    if (password !== confirm_password) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    const requestedRole = typeof role === 'string' ? role.trim() : 'citizen';
    const isInstantRole = PUBLIC_SELF_REGISTER_INSTANT_ROLES.has(requestedRole);
    const isApprovalRole = PUBLIC_SELF_REGISTER_APPROVAL_ROLES.has(requestedRole);

    if (!isInstantRole && !isApprovalRole) {
      return res.status(403).json({
        error: 'Self-registration is not permitted for administrative or privileged roles. Contact your administrator.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedUsername = username.trim().toLowerCase();

    const [emailExists, usernameExists] = await Promise.all([
      Profile.findOne({ email: normalizedEmail }),
      Profile.findOne({ username: normalizedUsername }),
    ]);
    if (emailExists) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    if (usernameExists) {
      return res.status(409).json({ error: 'This username is already taken' });
    }

    let resolvedWardId = null;
    let resolvedZoneId = null;
    let resolvedDeptId = null;

    if (ward_id && isValidObjectIdString(String(ward_id))) {
      const ward = await Ward.findById(ward_id);
      if (!ward) return res.status(400).json({ error: 'Selected ward does not exist' });
      resolvedWardId = String(ward._id);
      resolvedZoneId = ward.zone_id || null;
    }

    if (!resolvedZoneId && zone_id && isValidObjectIdString(String(zone_id))) {
      const zone = await Zone.findById(zone_id);
      if (!zone) return res.status(400).json({ error: 'Selected zone does not exist' });
      resolvedZoneId = String(zone._id);
    }

    if (isApprovalRole && department_id && isValidObjectIdString(String(department_id))) {
      const dept = await Department.findById(department_id);
      if (!dept) return res.status(400).json({ error: 'Selected department does not exist' });
      resolvedDeptId = String(dept._id);
    }

    const org = await Organization.findOne({ is_active: true });
    const password_hash = await bcrypt.hash(password, 12);
    const user_code = await nextCode('profile', 'USR');

    const status = isInstantRole ? 'active' : 'pending';
    const is_active = isInstantRole;

    const created = await Profile.create({
      user_code,
      username: normalizedUsername,
      email: normalizedEmail,
      password_hash,
      full_name: sanitizeText(full_name, 120),
      role: requestedRole,
      designation: sanitizeText(designation, 120) || ROLE_LABELS[requestedRole] || 'User',
      organization_id: org ? String(org._id) : null,
      zone_id: resolvedZoneId,
      department_id: resolvedDeptId,
      ward_id: resolvedWardId,
      phone: sanitizeText(phone, 24) || null,
      status,
      is_active,
      last_login_at: isInstantRole ? new Date() : null,
    });

    await auditLog(String(created._id), 'register_account', 'profiles', String(created._id), {
      role: requestedRole,
      status,
      username: normalizedUsername,
    });

    if (!isInstantRole) {
      const approvers = await Profile.find({
        is_active: true,
        status: 'active',
        $or: [
          { role: { $in: ['super_admin', 'commissioner'] } },
          ...(resolvedZoneId ? [{ role: 'zone_admin', zone_id: resolvedZoneId }] : []),
        ],
      });
      await Promise.all(
        approvers.map((admin) =>
          notifyUser(
            String(admin._id),
            'Staff account approval required',
            `${created.full_name} (@${created.username}) requested a ${ROLE_LABELS[requestedRole]} account`,
            'info',
            'profiles',
            String(created._id)
          )
        )
      );

      return res.status(201).json({
        pending_approval: true,
        message: 'Account request submitted. An administrator must approve and activate your staff account before you can sign in.',
        user: created.toJSON(),
      });
    }

    const { token } = await createSessionToken(created, req);
    return res.status(201).json({
      pending_approval: false,
      token,
      user: created.toJSON(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.user });
});

router.post('/logout', requireAuth, async (req, res) => {
  try {
    await revokeSessionByJti(req.auth?.jti);
    await auditLog(req.user.id, 'logout', 'profiles', req.user.id, { jti: req.auth?.jti });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/logout-all', requireAuth, async (req, res) => {
  try {
    await revokeAllUserSessions(req.user.id);
    await auditLog(req.user.id, 'logout_all_sessions', 'profiles', req.user.id, {});
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/change-password', requireAuth, async (req, res) => {
  try {
    const { current_password, new_password, confirm_password } = req.body || {};
    if (typeof current_password !== 'string' || !current_password) {
      return res.status(400).json({ error: 'Current password is required' });
    }
    const pwErr = validatePasswordStrength(new_password);
    if (pwErr) return res.status(400).json({ error: pwErr });
    if (new_password !== confirm_password) {
      return res.status(400).json({ error: 'New passwords do not match' });
    }
    if (current_password === new_password) {
      return res.status(400).json({ error: 'New password must be different from current password' });
    }

    const profile = await Profile.findById(req.user.id);
    if (!profile) return res.status(404).json({ error: 'Account not found' });

    const matches = await bcrypt.compare(current_password, profile.password_hash);
    if (!matches) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    profile.password_hash = await bcrypt.hash(new_password, 12);
    await profile.save();

    // Revoke all previous sessions & issue a fresh token for this active device
    await revokeAllUserSessions(profile._id);
    const updated = await Profile.findById(profile._id);
    const { token } = await createSessionToken(updated, req);

    await auditLog(req.user.id, 'change_password', 'profiles', req.user.id, {});
    res.json({ ok: true, token, user: updated.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/forgot-password', authSensitiveLimiter, async (req, res) => {
  try {
    const rawIdentifier = req.body?.identifier ?? req.body?.email ?? req.body?.username;
    if (typeof rawIdentifier !== 'string' || !rawIdentifier.trim()) {
      return res.status(400).json({ error: 'Email or username is required' });
    }
    const identifier = rawIdentifier.trim().toLowerCase();
    const profile = await Profile.findOne({
      $or: [{ email: identifier }, { username: identifier }],
    });

    const genericMsg = 'If a matching account exists, a password reset code has been generated (valid for 15 minutes).';

    if (!profile || profile.status === 'suspended' || !profile.is_active) {
      return res.json({ ok: true, message: genericMsg });
    }

    // Invalidate any prior unused tokens for this user
    await PasswordResetToken.updateMany(
      { user_id: String(profile._id), used_at: null },
      { $set: { used_at: new Date() } }
    );

    const rawToken = crypto.randomBytes(16).toString('hex');
    await PasswordResetToken.create({
      user_id: String(profile._id),
      token_hash: hashResetToken(rawToken),
      expires_at: new Date(Date.now() + RESET_TTL_MS),
      requested_ip: req.ip || null,
    });

    await auditLog(String(profile._id), 'forgot_password_requested', 'profiles', String(profile._id), {
      ip: req.ip,
    });

    const allowDevPreview = process.env.NODE_ENV !== 'production' && process.env.HIDE_RESET_PREVIEW !== 'true';
    res.json({
      ok: true,
      message: genericMsg,
      ...(allowDevPreview ? { dev_reset_token: rawToken } : {}),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/reset-password', authSensitiveLimiter, async (req, res) => {
  try {
    const { identifier, token, new_password, confirm_password } = req.body || {};
    if (typeof identifier !== 'string' || typeof token !== 'string' || !identifier.trim() || !token.trim()) {
      return res.status(400).json({ error: 'Account identifier and reset token are required' });
    }
    const pwErr = validatePasswordStrength(new_password);
    if (pwErr) return res.status(400).json({ error: pwErr });
    if (new_password !== confirm_password) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    const normId = identifier.trim().toLowerCase();
    const profile = await Profile.findOne({
      $or: [{ email: normId }, { username: normId }],
    });
    if (!profile) {
      return res.status(400).json({ error: 'Invalid or expired password reset token' });
    }

    const tokenHash = hashResetToken(token.trim());
    const resetDoc = await PasswordResetToken.findOne({
      user_id: String(profile._id),
      token_hash: tokenHash,
      used_at: null,
      expires_at: { $gt: new Date() },
    });

    if (!resetDoc) {
      return res.status(400).json({ error: 'Invalid or expired password reset token' });
    }

    resetDoc.used_at = new Date();
    await resetDoc.save();

    profile.password_hash = await bcrypt.hash(new_password, 12);
    profile.failed_login_attempts = 0;
    profile.locked_until = null;
    await profile.save();

    await revokeAllUserSessions(profile._id);
    await auditLog(String(profile._id), 'password_reset_completed', 'profiles', String(profile._id), {
      ip: req.ip,
    });

    res.json({ ok: true, message: 'Password reset successful. You may now sign in with your new password.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
