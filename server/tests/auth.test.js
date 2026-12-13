import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/scnms_test_auth';
process.env.JWT_SECRET = 'scnms-test-suite-secret-key-9876543210';
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';

const { connectDB } = await import('../config/db.js');
const { seedDatabase } = await import('../seed.js');
const { createApp } = await import('../index.js');
const { Profile, Zone, Ward, Department, Complaint, Incident, AuditLog } = await import('../models/index.js');

let server;
let baseUrl;

async function req(path, { method = 'GET', token = null, body = undefined } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, body: json };
}

before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  await seedDatabase();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('Security headers & health endpoint do not leak sensitive info', async () => {
  const res = await req('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.uri, undefined);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});

test('Registration, bcrypt hashing, duplicate prevention, and account approval policy', async () => {
  const wards = await Ward.find().sort({ ward_number: 1 });
  const ward1 = wards.find((w) => w.ward_number === 1);
  assert.ok(ward1);

  // Reject privileged self-registration
  const privRes = await req('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Bad Actor',
      username: 'badadmin',
      email: 'badadmin@example.com',
      password: 'Password@123',
      confirm_password: 'Password@123',
      role: 'super_admin',
    },
  });
  assert.equal(privRes.status, 403);

  // Citizen registration activates immediately and persists hashed password
  const citRes = await req('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Citizen Test One',
      username: 'citizen.one',
      email: 'citizen.one@example.com',
      phone: '+91 9900112233',
      password: 'Password@123',
      confirm_password: 'Password@123',
      role: 'citizen',
      ward_id: String(ward1._id),
    },
  });
  assert.equal(citRes.status, 201);
  assert.equal(citRes.body.pending_approval, false);
  assert.ok(citRes.body.token);
  assert.equal(citRes.body.user.role, 'citizen');
  assert.equal(citRes.body.user.password_hash, undefined);

  const stored = await Profile.findOne({ email: 'citizen.one@example.com' });
  assert.ok(stored.password_hash.startsWith('$2'));
  assert.notEqual(stored.password_hash, 'Password@123');
  assert.equal(stored.zone_id, ward1.zone_id);

  // Duplicate email & duplicate username prevention
  const dupEmail = await req('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Dup Email',
      username: 'uniqueuser99',
      email: 'citizen.one@example.com',
      password: 'Password@123',
      confirm_password: 'Password@123',
      role: 'citizen',
    },
  });
  assert.equal(dupEmail.status, 409);

  const dupUser = await req('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Dup User',
      username: 'citizen.one',
      email: 'different@example.com',
      password: 'Password@123',
      confirm_password: 'Password@123',
      role: 'citizen',
    },
  });
  assert.equal(dupUser.status, 409);

  // Staff self-registration creates pending account that cannot log in until approved
  const staffReq = await req('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Pending Field Officer',
      username: 'pending.officer',
      email: 'pending.officer@scnms.in',
      password: 'Password@123',
      confirm_password: 'Password@123',
      role: 'field_officer',
      ward_id: String(ward1._id),
    },
  });
  assert.equal(staffReq.status, 201);
  assert.equal(staffReq.body.pending_approval, true);
  assert.equal(staffReq.body.token, undefined);

  const pendingLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'pending.officer', password: 'Password@123' },
  });
  assert.equal(pendingLogin.status, 403);
});

test('Username/email login, wrong password handling, brute-force lockout, logout & password reset', async () => {
  // Login via username
  const loginRes = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'citizen.one', password: 'Password@123' },
  });
  assert.equal(loginRes.status, 200);
  const firstToken = loginRes.body.token;
  assert.ok(firstToken);

  // Logout revokes token immediately
  const logoutRes = await req('/api/auth/logout', { method: 'POST', token: firstToken });
  assert.equal(logoutRes.status, 200);
  const afterLogoutMe = await req('/api/auth/me', { token: firstToken });
  assert.equal(afterLogoutMe.status, 401);

  // Incorrect password and brute-force lockout after 5 failures
  for (let i = 1; i <= 4; i++) {
    const bad = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'citizen.one@example.com', password: 'WrongPassword@1' },
    });
    assert.equal(bad.status, 401);
  }
  const lockedRes = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'citizen.one@example.com', password: 'WrongPassword@1' },
  });
  assert.equal(lockedRes.status, 423);

  // Forgot & Reset password unlocks account, revokes sessions, and enforces new password
  const forgot = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'citizen.one' },
  });
  assert.equal(forgot.status, 200);
  assert.ok(forgot.body.dev_reset_token);

  const reset = await req('/api/auth/reset-password', {
    method: 'POST',
    body: {
      identifier: 'citizen.one',
      token: forgot.body.dev_reset_token,
      new_password: 'NewPassword@456',
      confirm_password: 'NewPassword@456',
    },
  });
  assert.equal(reset.status, 200);

  const oldPwLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'citizen.one', password: 'Password@123' },
  });
  assert.equal(oldPwLogin.status, 401);

  const newPwLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'citizen.one', password: 'NewPassword@456' },
  });
  assert.equal(newPwLogin.status, 200);
});

test('RBAC, unauthorized API rejection, IDOR, NoSQL injection & self-privilege escalation prevention', async () => {
  // Unauthenticated access blocked
  const unauth = await req('/api/users');
  assert.equal(unauth.status, 401);

  const citLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'citizen', password: 'Demo@1234' },
  });
  assert.equal(citLogin.status, 200);
  const citToken = citLogin.body.token;
  const citId = citLogin.body.user.id;

  const citOneLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'citizen.one', password: 'NewPassword@456' },
  });
  const citOneToken = citOneLogin.body.token;

  // Citizen cannot access staff endpoints or internal tables
  assert.equal((await req('/api/users', { token: citToken })).status, 403);
  assert.equal((await req('/api/functions/sla-tick', { method: 'POST', token: citToken })).status, 403);
  assert.equal(
    (await req('/api/data/query/incidents', { method: 'POST', token: citToken, body: { action: 'select' } })).status,
    403
  );
  assert.equal(
    (await req('/api/data/query/audit_logs', { method: 'POST', token: citToken, body: { action: 'select' } })).status,
    403
  );

  // Citizen cannot escalate own role via profile update
  const escalateRes = await req('/api/data/query/profiles', {
    method: 'POST',
    token: citToken,
    body: {
      action: 'update',
      filters: [{ op: 'eq', col: 'id', val: citId }],
      payload: { role: 'super_admin', is_active: true },
    },
  });
  assert.equal(escalateRes.status, 403);

  // Citizen complaint isolation (IDOR prevention)
  const createCmp = await req('/api/data/query/complaints', {
    method: 'POST',
    token: citToken,
    body: {
      action: 'insert',
      payload: { title: 'Citizen Lakshmi Water Issue', category: 'water' },
    },
  });
  assert.equal(createCmp.status, 200);
  const cmpId = createCmp.body.data.id;

  const otherView = await req('/api/data/query/complaints', {
    method: 'POST',
    token: citOneToken,
    body: { action: 'select', filters: [{ op: 'eq', col: 'id', val: cmpId }] },
  });
  assert.equal(otherView.status, 200);
  assert.equal(otherView.body.data.length, 0);

  // NoSQL injection attempt in login or query filter fails safely
  const nosqlLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: { $ne: null }, password: { $ne: null } },
  });
  assert.equal(nosqlLogin.status, 400);

  const nosqlQuery = await req('/api/data/query/complaints', {
    method: 'POST',
    token: citOneToken,
    body: {
      action: 'select',
      filters: [{ op: 'eq', col: 'citizen_profile_id', val: { $ne: null } }],
    },
  });
  assert.equal(nosqlQuery.status, 200);
  assert.equal(nosqlQuery.body.data.length, 0);
});

test('Cross-zone data access prevention and User Management Dashboard lifecycle', async () => {
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'admin', password: 'Demo@1234' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.token;

  const zoneAdminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'zone_central', password: 'Demo@1234' },
  });
  assert.equal(zoneAdminLogin.status, 200);
  const zoneAdminToken = zoneAdminLogin.body.token;

  const [centralZone, northZone, waterDept, ward39] = await Promise.all([
    Zone.findOne({ code: 'ZN-CENTRAL' }),
    Zone.findOne({ code: 'ZN-NORTH' }),
    Department.findOne({ code: 'WTR' }),
    Ward.findOne({ ward_number: 39 }),
  ]);

  // Zone admin for Central Zone should NOT see North Zone incidents or users
  const zoneIncidents = await req('/api/data/query/incidents', {
    method: 'POST',
    token: zoneAdminToken,
    body: { action: 'select' },
  });
  assert.equal(zoneIncidents.status, 200);
  const northLeak = await Incident.findOne({ ward_id: String(ward39._id) });
  assert.ok(northLeak);
  assert.equal(
    zoneIncidents.body.data.some((i) => i.id === String(northLeak._id)),
    false
  );

  // Direct cross-zone RPC auto-assign by Central Zone Admin on North Zone incident must return 403
  const crossZoneAssign = await req('/api/rpc/scnms_auto_assign_team', {
    method: 'POST',
    token: zoneAdminToken,
    body: { p_incident: String(northLeak._id) },
  });
  assert.equal(crossZoneAssign.status, 403);

  // Super Admin creates a user, edits them, assigns role, zone, department, permissions, resets password, deactivates
  const createdUser = await req('/api/users', {
    method: 'POST',
    token: adminToken,
    body: {
      full_name: 'Managed Staff User',
      username: 'managed.staff',
      email: 'managed.staff@scnms.in',
      phone: '+91 9876501234',
      password: 'UserPass@123',
      role: 'field_officer',
      designation: 'Zone Field Engineer',
      zone_id: String(centralZone._id),
    },
  });
  assert.equal(createdUser.status, 201);
  const targetId = createdUser.body.user_id;

  // Edit user
  const editRes = await req(`/api/users/${targetId}`, {
    method: 'PATCH',
    token: adminToken,
    body: { full_name: 'Managed Staff Updated', designation: 'Senior Field Supervisor' },
  });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.body.user.full_name, 'Managed Staff Updated');

  // Assign Role
  const roleRes = await req(`/api/users/${targetId}/role`, {
    method: 'PATCH',
    token: adminToken,
    body: { role: 'supervisor' },
  });
  assert.equal(roleRes.status, 200);
  assert.equal(roleRes.body.user.role, 'supervisor');

  // Assign Zone & Department
  const zoneRes = await req(`/api/users/${targetId}/zone`, {
    method: 'PATCH',
    token: adminToken,
    body: { zone_id: String(northZone._id) },
  });
  assert.equal(zoneRes.status, 200);
  assert.equal(zoneRes.body.user.zone_id, String(northZone._id));

  const deptRes = await req(`/api/users/${targetId}/department`, {
    method: 'PATCH',
    token: adminToken,
    body: { department_id: String(waterDept._id) },
  });
  assert.equal(deptRes.status, 200);
  assert.equal(deptRes.body.user.department_id, String(waterDept._id));

  // Manage Permissions
  const permRes = await req(`/api/users/${targetId}/permissions`, {
    method: 'PATCH',
    token: adminToken,
    body: { granted: ['analytics.export'], revoked: ['work_orders.create'] },
  });
  assert.equal(permRes.status, 200);
  assert.ok(permRes.body.user.permissions.includes('analytics.export'));
  assert.equal(permRes.body.user.permissions.includes('work_orders.create'), false);

  // View Details
  const detailsRes = await req(`/api/users/${targetId}`, { token: adminToken });
  assert.equal(detailsRes.status, 200);
  assert.equal(detailsRes.body.zone.code, 'ZN-NORTH');
  assert.equal(detailsRes.body.department.code, 'WTR');

  // Log in as managed user, then admin deactivates them -> old token immediately rejected!
  const targetLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'managed.staff', password: 'UserPass@123' },
  });
  assert.equal(targetLogin.status, 200);
  const targetToken = targetLogin.body.token;

  const deactRes = await req(`/api/users/${targetId}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'suspended' },
  });
  assert.equal(deactRes.status, 200);
  assert.equal(deactRes.body.user.status, 'suspended');

  const revokedMe = await req('/api/auth/me', { token: targetToken });
  assert.equal(revokedMe.status, 403);

  // Reactivate and Admin Reset Password
  const reactRes = await req(`/api/users/${targetId}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'active' },
  });
  assert.equal(reactRes.status, 200);

  const resetPw = await req(`/api/users/${targetId}/reset-password`, {
    method: 'POST',
    token: adminToken,
    body: { new_password: 'AdminReset@789' },
  });
  assert.equal(resetPw.status, 200);

  const loginAfterAdminReset = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'managed.staff', password: 'AdminReset@789' },
  });
  assert.equal(loginAfterAdminReset.status, 200);

  // Verify audit logs persisted sensitive actions
  const audits = await AuditLog.find({ entity_id: targetId });
  assert.ok(audits.length >= 6);
});
