import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const databaseName = `scnms_test_operation_requests_${randomUUID().replace(/-/g, '')}`;
process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/${databaseName}`;
process.env.JWT_SECRET = 'scnms-operation-request-test-secret-123456';
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';

const { connectDB } = await import('../config/db.js');
const { seedDatabase } = await import('../seed.js');
const { createApp } = await import('../index.js');
const { Notification, OperationRequest, OperationRequestHistory, Zone, Department, Team } = await import('../models/index.js');

let server;
let baseUrl;
let databaseCreated = false;

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}

async function login(identifier) {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { identifier, password: 'Demo@1234' },
  });
  assert.equal(result.status, 200);
  return result.body.token;
}

before(async () => {
  await connectDB();
  databaseCreated = true;
  await mongoose.connection.dropDatabase();
  await seedDatabase();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (databaseCreated) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('Zone-to-zone request completes with notifications and restricted transitions', async () => {
  const central = await Zone.findOne({ code: 'ZN-CENTRAL' });
  const north = await Zone.findOne({ code: 'ZN-NORTH' });
  const water = await Department.findOne({ code: 'WTR' });
  const team = await Team.findOne({ zone_id: String(north._id), department_id: String(water._id) });
  const wrongZoneTeam = await Team.findOne({ zone_id: String(central._id), department_id: String(water._id) });
  assert.ok(central && north && water && team && wrongZoneTeam);

  const centralToken = await login('zone_central');
  const northToken = await login('zone_north');
  const engineerToken = await login('engineer');
  const unrelatedDepartmentToken = await login('field');

  const create = await request('/api/operation-requests', {
    method: 'POST',
    token: centralToken,
    body: {
      title: 'North zone pump support',
      description: 'Request a crew to inspect and repair the pump station.',
      source_zone_id: String(central._id),
      source_department_id: String(water._id),
      destination_zone_id: String(north._id),
      destination_department_id: String(water._id),
      category: 'water_support',
      priority: 'high',
      required_resources: 'One pump technician and inspection tools',
      reason: 'Pump capacity has dropped during a service disruption.',
      expected_completion_date: new Date(Date.now() + 86400000).toISOString(),
    },
  });
  assert.equal(create.status, 201);
  const requestId = create.body.request.id;
  assert.match(create.body.request.request_code, /^OPR-/);
  assert.equal(create.body.request.status, 'pending_approval');

  const invalidAttachment = await request(`/api/operation-requests/${requestId}/attachments`, {
    method: 'POST',
    token: centralToken,
    body: {
      attachments: [{
        file_name: 'fake.png',
        mime_type: 'image/png',
        data_url: 'data:image/png;base64,ZmFrZQ==',
        attachment_type: 'supporting',
      }],
    },
  });
  assert.equal(invalidAttachment.status, 400);
  const validAttachment = await request(`/api/operation-requests/${requestId}/attachments`, {
    method: 'POST',
    token: centralToken,
    body: {
      attachments: [{
        file_name: 'pump-inspection.json',
        mime_type: 'application/json',
        data_url: 'data:application/json;base64,eyJ0ZXN0Ijp0cnVlfQ==',
        attachment_type: 'supporting',
      }],
    },
  });
  assert.equal(validAttachment.status, 201);
  const attachmentId = validAttachment.body.attachments[0].id;
  const downloadedAttachment = await fetch(
    `${baseUrl}/api/operation-requests/${requestId}/attachments/${attachmentId}`,
    { headers: { Authorization: `Bearer ${centralToken}` } }
  );
  assert.equal(downloadedAttachment.status, 200);
  assert.equal(await downloadedAttachment.text(), '{"test":true}');

  const incoming = await request('/api/operation-requests?direction=incoming', { token: northToken });
  const outgoing = await request('/api/operation-requests?direction=outgoing', { token: centralToken });
  assert.equal(incoming.status, 200);
  assert.equal(outgoing.status, 200);
  assert.ok(incoming.body.data.some((item) => item.id === requestId));
  assert.ok(outgoing.body.data.some((item) => item.id === requestId));
  const unrelatedDepartmentView = await request(`/api/operation-requests/${requestId}`, { token: unrelatedDepartmentToken });
  assert.equal(unrelatedDepartmentView.status, 403);
  const unrelatedDepartmentList = await request('/api/operation-requests', { token: unrelatedDepartmentToken });
  assert.equal(unrelatedDepartmentList.status, 200);
  assert.equal(unrelatedDepartmentList.body.data.some((item) => item.id === requestId), false);

  const recipient = await mongoose.model('Profile').findOne({ username: 'zone_north' });
  assert.ok(await Notification.exists({
    profile_id: String(recipient._id),
    ref_table: 'operation_requests',
    ref_id: requestId,
  }));

  const selfApprove = await request(`/api/operation-requests/${requestId}/approve`, {
    method: 'POST',
    token: centralToken,
    body: {},
  });
  assert.equal(selfApprove.status, 403);
  const fieldApprove = await request(`/api/operation-requests/${requestId}/approve`, {
    method: 'POST',
    token: engineerToken,
    body: {},
  });
  assert.equal(fieldApprove.status, 403);

  const approve = await request(`/api/operation-requests/${requestId}/approve`, {
    method: 'POST',
    token: northToken,
    body: { notes: 'Approved for urgent pump inspection.' },
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.body.request.status, 'approved');

  const crossZoneTeamAssign = await request(`/api/operation-requests/${requestId}/assign`, {
    method: 'POST',
    token: northToken,
    body: { team_id: String(wrongZoneTeam._id) },
  });
  assert.equal(crossZoneTeamAssign.status, 400);
  const assign = await request(`/api/operation-requests/${requestId}/assign`, {
    method: 'POST',
    token: northToken,
    body: { team_id: String(team._id), notes: 'Water response team assigned.' },
  });
  assert.equal(assign.status, 200);
  assert.equal(assign.body.request.status, 'assigned');

  for (const [action, body, expectedStatus] of [
    ['accept', {}, 'assigned'],
    ['start', {}, 'in_progress'],
    ['progress', { progress_percent: 60, notes: 'Pump inspection is underway.' }, 'in_progress'],
    ['complete', { notes: 'Pump repairs are complete.' }, 'completed'],
  ]) {
    const result = await request(`/api/operation-requests/${requestId}/${action}`, {
      method: 'POST',
      token: northToken,
      body,
    });
    assert.equal(result.status, 200, `${action}: ${result.body.error || ''}`);
    assert.equal(result.body.request.status, expectedStatus);
  }

  const verify = await request(`/api/operation-requests/${requestId}/verify`, {
    method: 'POST',
    token: centralToken,
    body: { notes: 'Completion verified at the site.', rating: 5 },
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.request.status, 'verified');

  const close = await request(`/api/operation-requests/${requestId}/close`, {
    method: 'POST',
    token: centralToken,
    body: { notes: 'Closing after verification.' },
  });
  assert.equal(close.status, 200);
  assert.equal(close.body.request.status, 'closed');

  const detail = await request(`/api/operation-requests/${requestId}`, { token: northToken });
  assert.equal(detail.status, 200);
  assert.equal(detail.body.history.length >= 8, true);
  assert.equal(detail.body.attachments.length, 1);
  assert.equal(detail.body.attachments[0].data_url, undefined);
  assert.ok(detail.body.history.some((entry) => entry.action === 'progress_update'));

  const history = await OperationRequestHistory.find({ request_id: requestId });
  assert.ok(history.some((entry) => entry.action === 'submitted'));
  assert.ok(history.some((entry) => entry.action === 'approved'));
  assert.ok(history.some((entry) => entry.action === 'assigned'));
  assert.ok(history.some((entry) => entry.action === 'completed'));
  assert.ok(history.some((entry) => entry.action === 'verified'));
  assert.ok(await OperationRequest.exists({ _id: requestId, status: 'closed' }));
  assert.ok(await Notification.exists({ ref_id: requestId, title: new RegExp('completed', 'i') }));
});

test('Request for information, rejection, escalation and cancellation are persisted', async () => {
  const central = await Zone.findOne({ code: 'ZN-CENTRAL' });
  const north = await Zone.findOne({ code: 'ZN-NORTH' });
  const centralToken = await login('zone_central');
  const northToken = await login('zone_north');

  const createRequest = async (title) => {
    const result = await request('/api/operation-requests', {
      method: 'POST',
      token: centralToken,
      body: {
        title,
        description: 'Inter-zone support request for workflow testing.',
        source_zone_id: String(central._id),
        destination_zone_id: String(north._id),
        category: 'other',
        priority: 'medium',
        reason: 'Confirm the complete request lifecycle.',
        expected_completion_date: new Date(Date.now() + 86400000).toISOString(),
      },
    });
    assert.equal(result.status, 201);
    return result.body.request;
  };

  const infoRequest = await createRequest('Request information lifecycle');
  const info = await request(`/api/operation-requests/${infoRequest.id}/request-info`, {
    method: 'POST', token: northToken, body: { notes: 'Please provide the affected asset location.' },
  });
  assert.equal(info.status, 200);
  assert.equal(info.body.request.status, 'info_requested');
  const provided = await request(`/api/operation-requests/${infoRequest.id}/provide-info`, {
    method: 'POST', token: centralToken, body: { notes: 'The asset is at the north pump station.' },
  });
  assert.equal(provided.status, 200);
  assert.equal(provided.body.request.status, 'pending_approval');
  const rejected = await request(`/api/operation-requests/${infoRequest.id}/reject`, {
    method: 'POST', token: northToken, body: { reason: 'The requested equipment is unavailable.' },
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.request.status, 'rejected');

  const escalatedRequest = await createRequest('Escalate and cancel lifecycle');
  const escalation = await request(`/api/operation-requests/${escalatedRequest.id}/escalate`, {
    method: 'POST', token: centralToken, body: { reason: 'Urgent city-wide service impact.' },
  });
  assert.equal(escalation.status, 200);
  assert.equal(escalation.body.request.escalation_level, 1);
  const cancelled = await request(`/api/operation-requests/${escalatedRequest.id}/cancel`, {
    method: 'POST', token: centralToken, body: { reason: 'Service restored by local team.' },
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.request.status, 'cancelled');

  const history = await OperationRequestHistory.find({
    request_id: { $in: [infoRequest.id, escalatedRequest.id] },
  });
  assert.ok(history.some((entry) => entry.action === 'info_requested'));
  assert.ok(history.some((entry) => entry.action === 'info_provided'));
  assert.ok(history.some((entry) => entry.action === 'rejected'));
  assert.ok(history.some((entry) => entry.action === 'escalated'));
  assert.ok(history.some((entry) => entry.action === 'cancelled'));
  assert.ok(await Notification.exists({ ref_id: infoRequest.id, title: new RegExp('rejected', 'i') }));
});

test('Request validation rejects invalid destination zones and unauthenticated access', async () => {
  const centralToken = await login('zone_central');
  const zones = await Zone.find().sort({ code: 1 });
  const unauthenticated = await request('/api/operation-requests');
  assert.equal(unauthenticated.status, 401);

  const sameZone = await request('/api/operation-requests', {
    method: 'POST',
    token: centralToken,
    body: {
      title: 'Invalid same-zone request',
      description: 'Must not route back to the requesting zone.',
      source_zone_id: String(zones[0]._id),
      destination_zone_id: String(zones[0]._id),
      category: 'other',
      priority: 'low',
      reason: 'Test same-zone restriction.',
      expected_completion_date: new Date(Date.now() + 86400000).toISOString(),
    },
  });
  assert.equal(sameZone.status, 400);
});
