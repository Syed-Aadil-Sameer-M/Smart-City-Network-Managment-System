import express from 'express';
import bcrypt from 'bcryptjs';
import {
  AuditLog,
  Department,
  Organization,
  Profile,
  UserSession,
  Ward,
  Zone,
  nextCode,
} from '../models/index.js';
import {
  requireAuth,
  requirePermission,
  resolveUserScope,
  revokeAllUserSessions,
} from '../middleware/auth.js';
import {
  isValidEmail,
  isValidObjectIdString,
  isValidPhone,
  isValidUsername,
  sanitizeText,
  validatePasswordStrength,
} from '../middleware/security.js';
import {
  ALL_PERMISSIONS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  ROLES,
  canManageTargetRole,
  hasPermission,
  isValidPermissionList,
} from '../config/rbac.js';
import { auditLog, notifyUser } from '../services/engine.js';

const router = express.Router();

async function canAccessUserInScope(actor, scope, targetProfile) {
  if (!targetProfile) return false;
  if (String(targetProfile._id) === actor.id) return true;
  if (scope.level === 'city') return true;
  if (scope.level === 'zone') {
    if (!scope.zone_id) return false;
    return (
      targetProfile.zone_id === scope.zone_id ||
      (targetProfile.ward_id && scope.zone_ward_ids.includes(targetProfile.ward_id))
    );
  }
  if (scope.level === 'department') {
    const deptMatch = scope.department_id && targetProfile.department_id === scope.department_id;
    if (!deptMatch) return false;
    if (scope.zone_id) {
      return (
        targetProfile.zone_id === scope.zone_id ||
        (targetProfile.ward_id && scope.zone_ward_ids.includes(targetProfile.ward_id))
      );
    }
    return true;
  }
  if (scope.level === 'zone_dept') {
    const zoneMatch =
      targetProfile.zone_id === scope.zone_id ||
      (targetProfile.ward_id && scope.zone_ward_ids.includes(targetProfile.ward_id));
    const deptMatch = targetProfile.department_id === scope.department_id;
    return Boolean(zoneMatch && deptMatch);
  }
  return false;
}

function buildUserScopeFilter(actor, scope) {
  if (scope.level === 'city') return {};
  if (scope.level === 'zone') {
    if (!scope.zone_id) return { _id: actor.id };
    const ors = [{ zone_id: scope.zone_id }];
    if (scope.zone_ward_ids.length) {
      ors.push({ ward_id: { $in: scope.zone_ward_ids } });
    }
    return { $or: ors };
  }
  if (scope.level === 'department') {
    const filter = { department_id: scope.department_id || '__none__' };
    if (scope.zone_id) {
      filter.$or = [
        { zone_id: scope.zone_id },
        ...(scope.zone_ward_ids.length ? [{ ward_id: { $in: scope.zone_ward_ids } }] : []),
      ];
    }
    return filter;
  }
  if (scope.level === 'zone_dept') {
    return {
      department_id: scope.department_id,
      $or: [
        { zone_id: scope.zone_id },
        ...(scope.zone_ward_ids.length ? [{ ward_id: { $in: scope.zone_ward_ids } }] : []),
      ],
    };
  }
  return { _id: actor.id };
}

router.get('/meta/permissions', requireAuth, (_req, res) => {
  res.json({
    roles: ROLES.map((r) => ({ id: r, label: ROLE_LABELS[r] || r })),
    all_permissions: ALL_PERMISSIONS,
    role_permissions: ROLE_PERMISSIONS,
  });
});

router.get('/', requireAuth, requirePermission('users.view'), async (req, res) => {
  try {
    const scope = await resolveUserScope(req.user);
    const filter = buildUserScopeFilter(req.user, scope);
    const docs = await Profile.find(filter).sort({ created_at: -1 });
    res.json({ data: docs.map((d) => d.toJSON()) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', requireAuth, requirePermission('users.view'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your authorized scope' });
    }

    const [org, zone, dept, ward, activeSessions, recentLogs] = await Promise.all([
      target.organization_id ? Organization.findById(target.organization_id) : null,
      target.zone_id ? Zone.findById(target.zone_id) : null,
      target.department_id ? Department.findById(target.department_id) : null,
      target.ward_id ? Ward.findById(target.ward_id) : null,
      UserSession.countDocuments({
        user_id: String(target._id),
        revoked_at: null,
        expires_at: { $gt: new Date() },
      }),
      AuditLog.find({
        $or: [{ entity_id: String(target._id) }, { actor_profile_id: String(target._id) }],
      })
        .sort({ created_at: -1 })
        .limit(15),
    ]);

    res.json({
      user: target.toJSON(),
      organization: org ? org.toJSON() : null,
      zone: zone ? zone.toJSON() : null,
      department: dept ? dept.toJSON() : null,
      ward: ward ? ward.toJSON() : null,
      role_default_permissions: ROLE_PERMISSIONS[target.role] || [],
      active_sessions: activeSessions,
      recent_audit_logs: recentLogs.map((l) => l.toJSON()),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', requireAuth, requirePermission('users.create'), async (req, res) => {
  try {
    const {
      full_name,
      username,
      email,
      phone = '',
      password,
      role = 'field_officer',
      designation = '',
      organization_id = null,
      zone_id = null,
      department_id = null,
      ward_id = null,
      status = 'active',
    } = req.body || {};

    if (typeof full_name !== 'string' || sanitizeText(full_name, 120).length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const derivedUsername = username
      ? String(username).trim().toLowerCase()
      : normalizedEmail.split('@')[0].replace(/[^a-z0-9._-]/g, '');
    if (!isValidUsername(derivedUsername)) {
      return res.status(400).json({
        error: 'Username must be 3-32 characters (lowercase letters, numbers, ., _, -)',
      });
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({ error: 'Invalid phone number format' });
    }

    const pwErr = validatePasswordStrength(password);
    if (pwErr) return res.status(400).json({ error: pwErr });

    if (!ROLES.includes(role)) {
      return res.status(400).json({ error: 'Invalid role specified' });
    }
    if (!canManageTargetRole(req.user.role, role)) {
      return res.status(403).json({
        error: `Forbidden: your role (${ROLE_LABELS[req.user.role]}) cannot create a ${ROLE_LABELS[role]} account`,
      });
    }

    const scope = await resolveUserScope(req.user);
    let finalZoneId = zone_id && isValidObjectIdString(String(zone_id)) ? String(zone_id) : null;
    if (scope.level === 'zone') {
      if (finalZoneId && finalZoneId !== scope.zone_id) {
        return res.status(403).json({ error: 'Forbidden: cannot create users outside your assigned zone' });
      }
      finalZoneId = scope.zone_id;
    }

    let finalWardId = null;
    if (ward_id && isValidObjectIdString(String(ward_id))) {
      const ward = await Ward.findById(ward_id);
      if (!ward) return res.status(400).json({ error: 'Selected ward not found' });
      if (scope.level === 'zone' && ward.zone_id !== scope.zone_id) {
        return res.status(403).json({ error: 'Forbidden: selected ward belongs to another zone' });
      }
      finalWardId = String(ward._id);
      if (!finalZoneId && ward.zone_id) finalZoneId = String(ward.zone_id);
    }

    let finalDeptId = null;
    if (department_id && isValidObjectIdString(String(department_id))) {
      const dept = await Department.findById(department_id);
      if (!dept) return res.status(400).json({ error: 'Selected department not found' });
      finalDeptId = String(dept._id);
    }

    const [emailExists, usernameExists] = await Promise.all([
      Profile.findOne({ email: normalizedEmail }),
      Profile.findOne({ username: derivedUsername }),
    ]);
    if (emailExists) return res.status(409).json({ error: 'User with this email already exists' });
    if (usernameExists) return res.status(409).json({ error: 'User with this username already exists' });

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
      zone_id: finalZoneId,
      department_id: finalDeptId,
      ward_id: finalWardId,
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
      zone_id: finalZoneId,
      department_id: finalDeptId,
      status: allowedStatus,
    });

    res.status(201).json({ ok: true, user_id: String(created._id), user: created.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', requireAuth, requirePermission('users.edit'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }
    if (String(target._id) !== req.user.id && !canManageTargetRole(req.user.role, target.role)) {
      return res.status(403).json({ error: 'Forbidden: cannot edit a higher-ranked account' });
    }

    const { full_name, username, email, phone, designation, ward_id } = req.body || {};
    const updates = {};

    if (full_name !== undefined) {
      if (typeof full_name !== 'string' || sanitizeText(full_name, 120).length < 2) {
        return res.status(400).json({ error: 'Full name must be at least 2 characters' });
      }
      updates.full_name = sanitizeText(full_name, 120);
    }

    if (username !== undefined) {
      if (!isValidUsername(username)) {
        return res.status(400).json({ error: 'Invalid username format' });
      }
      const normU = username.trim().toLowerCase();
      const dup = await Profile.findOne({ username: normU, _id: { $ne: target._id } });
      if (dup) return res.status(409).json({ error: 'Username is already taken' });
      updates.username = normU;
    }

    if (email !== undefined) {
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Invalid email address' });
      }
      const normE = email.trim().toLowerCase();
      const dup = await Profile.findOne({ email: normE, _id: { $ne: target._id } });
      if (dup) return res.status(409).json({ error: 'Email is already in use' });
      updates.email = normE;
    }

    if (phone !== undefined) {
      if (!isValidPhone(phone)) return res.status(400).json({ error: 'Invalid phone number' });
      updates.phone = sanitizeText(phone, 24) || null;
    }

    if (designation !== undefined) {
      updates.designation = sanitizeText(designation, 120) || null;
    }

    if (ward_id !== undefined) {
      if (!ward_id) {
        updates.ward_id = null;
      } else if (isValidObjectIdString(String(ward_id))) {
        const ward = await Ward.findById(ward_id);
        if (!ward) return res.status(400).json({ error: 'Selected ward not found' });
        if (scope.level === 'zone' && ward.zone_id !== scope.zone_id) {
          return res.status(403).json({ error: 'Forbidden: selected ward belongs to another zone' });
        }
        updates.ward_id = String(ward._id);
      } else {
        return res.status(400).json({ error: 'Invalid ward ID' });
      }
    }

    const updated = await Profile.findByIdAndUpdate(target._id, { $set: updates }, { new: true });
    await auditLog(req.user.id, 'edit_user', 'profiles', String(target._id), {
      updated_fields: Object.keys(updates),
    });

    res.json({ user: updated.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/role', requireAuth, requirePermission('users.assign_role'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    if (req.params.id === req.user.id) {
      return res.status(403).json({ error: 'Users cannot modify their own role or elevate privileges' });
    }
    const { role, designation } = req.body || {};
    if (!ROLES.includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }

    if (!canManageTargetRole(req.user.role, target.role) || !canManageTargetRole(req.user.role, role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient rank to assign this role' });
    }

    const prevRole = target.role;
    target.role = role;
    if (typeof designation === 'string' && designation.trim()) {
      target.designation = sanitizeText(designation, 120);
    } else if (!target.designation || target.designation === ROLE_LABELS[prevRole]) {
      target.designation = ROLE_LABELS[role] || target.designation;
    }
    await target.save();
    await revokeAllUserSessions(target._id);

    await auditLog(req.user.id, 'assign_role', 'profiles', String(target._id), {
      from_role: prevRole,
      to_role: role,
    });

    const refreshed = await Profile.findById(target._id);
    res.json({ user: refreshed.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/zone', requireAuth, requirePermission('users.assign_scope'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    if (req.params.id === req.user.id && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'Users cannot reassign their own zone scope' });
    }
    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }
    if (!canManageTargetRole(req.user.role, target.role)) {
      return res.status(403).json({ error: 'Forbidden: cannot modify zone for higher-ranked user' });
    }

    const { zone_id, ward_id } = req.body || {};
    let newZoneId = null;
    if (zone_id) {
      if (!isValidObjectIdString(String(zone_id))) {
        return res.status(400).json({ error: 'Invalid zone ID' });
      }
      const zone = await Zone.findById(zone_id);
      if (!zone) return res.status(404).json({ error: 'Zone not found' });
      if (scope.level === 'zone' && String(zone._id) !== scope.zone_id) {
        return res.status(403).json({ error: 'Forbidden: zone administrators cannot move users to another zone' });
      }
      newZoneId = String(zone._id);
    } else if (scope.level === 'zone') {
      return res.status(403).json({ error: 'Forbidden: zone administrators cannot clear zone isolation' });
    }

    let newWardId = target.ward_id;
    if (ward_id !== undefined) {
      if (!ward_id) {
        newWardId = null;
      } else if (isValidObjectIdString(String(ward_id))) {
        const ward = await Ward.findById(ward_id);
        if (!ward) return res.status(404).json({ error: 'Ward not found' });
        if (newZoneId && ward.zone_id && ward.zone_id !== newZoneId) {
          return res.status(400).json({ error: 'Selected ward does not belong to the selected zone' });
        }
        newWardId = String(ward._id);
      } else {
        return res.status(400).json({ error: 'Invalid ward ID' });
      }
    }

    const prevZone = target.zone_id;
    target.zone_id = newZoneId;
    target.ward_id = newWardId;
    await target.save();
    await revokeAllUserSessions(target._id);

    await auditLog(req.user.id, 'assign_zone', 'profiles', String(target._id), {
      from_zone_id: prevZone,
      to_zone_id: newZoneId,
      ward_id: newWardId,
    });

    const refreshed = await Profile.findById(target._id);
    res.json({ user: refreshed.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/department', requireAuth, requirePermission('users.assign_scope'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    if (req.params.id === req.user.id && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'Users cannot reassign their own department scope' });
    }
    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }
    if (!canManageTargetRole(req.user.role, target.role)) {
      return res.status(403).json({ error: 'Forbidden: cannot modify department for higher-ranked user' });
    }

    const { department_id } = req.body || {};
    let newDeptId = null;
    if (department_id) {
      if (!isValidObjectIdString(String(department_id))) {
        return res.status(400).json({ error: 'Invalid department ID' });
      }
      const dept = await Department.findById(department_id);
      if (!dept) return res.status(404).json({ error: 'Department not found' });
      newDeptId = String(dept._id);
    }

    const prevDept = target.department_id;
    target.department_id = newDeptId;
    await target.save();
    await revokeAllUserSessions(target._id);

    await auditLog(req.user.id, 'assign_department', 'profiles', String(target._id), {
      from_department_id: prevDept,
      to_department_id: newDeptId,
    });

    const refreshed = await Profile.findById(target._id);
    res.json({ user: refreshed.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/status', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    const { status } = req.body || {};
    if (!['active', 'pending', 'suspended'].includes(status)) {
      return res.status(400).json({ error: 'Status must be active, pending, or suspended' });
    }

    if (req.params.id === req.user.id) {
      return res.status(403).json({ error: 'You cannot deactivate or alter your own account status' });
    }

    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const needsApprove = target.status === 'pending' && status === 'active';
    const hasPerm = needsApprove
      ? hasPermission(req.user, 'users.approve') || hasPermission(req.user, 'users.activate')
      : hasPermission(req.user, 'users.activate');
    if (!hasPerm) {
      return res.status(403).json({ error: 'Forbidden: missing account activation permission' });
    }

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }
    if (!canManageTargetRole(req.user.role, target.role)) {
      return res.status(403).json({ error: 'Forbidden: cannot alter status of higher-ranked user' });
    }

    if (target.role === 'super_admin' && status !== 'active') {
      const otherActiveAdmins = await Profile.countDocuments({
        role: 'super_admin',
        status: 'active',
        is_active: true,
        _id: { $ne: target._id },
      });
      if (otherActiveAdmins === 0) {
        return res.status(400).json({ error: 'Cannot deactivate the last active Super Administrator' });
      }
    }

    const prevStatus = target.status;
    target.status = status;
    target.is_active = status === 'active';
    if (status === 'active') {
      target.failed_login_attempts = 0;
      target.locked_until = null;
      if (prevStatus === 'pending') {
        target.approved_by = req.user.id;
        target.approved_at = new Date();
      }
    }
    await target.save();

    if (status !== 'active') {
      await revokeAllUserSessions(target._id);
    } else if (prevStatus === 'pending') {
      await notifyUser(
        String(target._id),
        'Account approved',
        'Your SCNMS account has been approved and activated.',
        'info',
        'profiles',
        String(target._id)
      );
    }

    await auditLog(req.user.id, 'update_user_status', 'profiles', String(target._id), {
      from_status: prevStatus,
      to_status: status,
    });

    const refreshed = await Profile.findById(target._id);
    res.json({ user: refreshed.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/reset-password', requireAuth, requirePermission('users.reset_password'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    const { new_password } = req.body || {};
    const pwErr = validatePasswordStrength(new_password);
    if (pwErr) return res.status(400).json({ error: pwErr });

    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }
    if (String(target._id) !== req.user.id && !canManageTargetRole(req.user.role, target.role)) {
      return res.status(403).json({ error: 'Forbidden: cannot reset password for higher-ranked user' });
    }

    target.password_hash = await bcrypt.hash(new_password, 12);
    target.failed_login_attempts = 0;
    target.locked_until = null;
    await target.save();

    await revokeAllUserSessions(target._id);
    await auditLog(req.user.id, 'admin_reset_password', 'profiles', String(target._id), {
      target_email: target.email,
    });

    res.json({ ok: true, message: 'Password reset and active sessions revoked' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/permissions', requireAuth, requirePermission('users.manage_permissions'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    if (req.params.id === req.user.id) {
      return res.status(403).json({ error: 'Users cannot modify their own permissions' });
    }

    const { granted = [], revoked = [] } = req.body || {};
    if (!isValidPermissionList(granted) || !isValidPermissionList(revoked)) {
      return res.status(400).json({ error: 'Invalid permission identifiers supplied' });
    }

    // Prevent granting permissions the actor themselves does not possess
    const actorPerms = new Set(req.user.permissions || []);
    for (const p of granted) {
      if (!actorPerms.has(p)) {
        return res.status(403).json({ error: `Forbidden: cannot grant permission '${p}' you do not possess` });
      }
    }

    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }
    if (!canManageTargetRole(req.user.role, target.role)) {
      return res.status(403).json({ error: 'Forbidden: cannot manage permissions for higher-ranked user' });
    }

    // Deduplicate: a permission cannot be simultaneously granted and revoked
    const revokedSet = new Set(revoked);
    const cleanGranted = [...new Set(granted)].filter((p) => !revokedSet.has(p));
    const cleanRevoked = [...revokedSet];

    target.permissions_override = {
      granted: cleanGranted,
      revoked: cleanRevoked,
    };
    await target.save();
    await revokeAllUserSessions(target._id);

    await auditLog(req.user.id, 'manage_user_permissions', 'profiles', String(target._id), {
      granted: cleanGranted,
      revoked: cleanRevoked,
    });

    const refreshed = await Profile.findById(target._id);
    res.json({ user: refreshed.toJSON() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/revoke-sessions', requireAuth, requirePermission('users.activate'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    const target = await Profile.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const scope = await resolveUserScope(req.user);
    if (!(await canAccessUserInScope(req.user, scope, target))) {
      return res.status(403).json({ error: 'Forbidden: user is outside your zone/scope' });
    }
    if (String(target._id) !== req.user.id && !canManageTargetRole(req.user.role, target.role)) {
      return res.status(403).json({ error: 'Forbidden: cannot revoke sessions for higher-ranked user' });
    }

    await revokeAllUserSessions(target._id);
    await auditLog(req.user.id, 'revoke_user_sessions', 'profiles', String(target._id), {});
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
