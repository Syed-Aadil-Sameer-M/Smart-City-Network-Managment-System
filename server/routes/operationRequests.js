import express from 'express';
import {
  Department,
  OperationRequest,
  OperationRequestAttachment,
  OperationRequestHistory,
  Profile,
  Team,
  TeamMember,
  Ward,
  Zone,
  nextCode,
} from '../models/index.js';
import { requireAuth, requirePermission, resolveUserScope } from '../middleware/auth.js';
import { hasPermission } from '../config/rbac.js';
import { isValidObjectIdString, sanitizeText } from '../middleware/security.js';
import { auditLog, notifyUser } from '../services/engine.js';

const router = express.Router();

const CATEGORIES = new Set([
  'water_support',
  'power_restoration',
  'traffic_diversion',
  'waste_clearance',
  'drainage_emergency',
  'equipment_loan',
  'workforce_backup',
  'environmental_inspection',
  'infrastructure_repair',
  'other',
]);

const PRIORITIES = new Set(['low', 'medium', 'high', 'critical']);

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
]);

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_UPLOAD = 5;
const MAX_ATTACHMENTS_PER_REQUEST = 15;

function isCityExecutive(user) {
  return (
    ['super_admin', 'commissioner'].includes(user.role) ||
    (user.role === 'operations_controller' && !user.zone_id && !user.department_id)
  );
}

function canViewRequest(user, scope, reqDoc) {
  if (!reqDoc) return false;
  if (user.role === 'citizen') return false;
  if (isCityExecutive(user)) return true;
  if (reqDoc.requested_by_user_id === user.id) return true;
  if (reqDoc.assigned_personnel_id === user.id) return true;
  if (reqDoc.assigned_team_id && scope.team_ids.includes(reqDoc.assigned_team_id)) return true;
  if (scope.zone_id) {
    const sourceMatches =
      reqDoc.source_zone_id === scope.zone_id &&
      (!scope.department_id || !reqDoc.source_department_id || reqDoc.source_department_id === scope.department_id);
    const destinationMatches =
      reqDoc.destination_zone_id === scope.zone_id &&
      (!scope.department_id || !reqDoc.destination_department_id || reqDoc.destination_department_id === scope.department_id);
    if (sourceMatches || destinationMatches) return true;
  }
  if (
    scope.department_id &&
    !scope.zone_id &&
    (reqDoc.source_department_id === scope.department_id || reqDoc.destination_department_id === scope.department_id)
  ) {
    return true;
  }
  return false;
}

function canApproveOrReject(user, reqDoc) {
  if (!hasPermission(user, 'op_requests.approve')) return false;
  if (reqDoc.requested_by_user_id === user.id && user.role !== 'super_admin') return false;
  if (isCityExecutive(user)) return true;
  if (
    user.zone_id &&
    user.zone_id === reqDoc.destination_zone_id &&
    (!user.department_id || !reqDoc.destination_department_id || user.department_id === reqDoc.destination_department_id)
  ) return true;
  if (!user.zone_id && user.role === 'department_head' && user.department_id === reqDoc.destination_department_id) {
    return true;
  }
  return false;
}

function canAssignInDestination(user, reqDoc) {
  if (!hasPermission(user, 'op_requests.assign')) return false;
  if (isCityExecutive(user)) return true;
  if (
    user.zone_id &&
    user.zone_id === reqDoc.destination_zone_id &&
    (!user.department_id || !reqDoc.destination_department_id || user.department_id === reqDoc.destination_department_id)
  ) return true;
  if (!user.zone_id && user.role === 'department_head' && user.department_id === reqDoc.destination_department_id) {
    return true;
  }
  return false;
}

function canExecuteInDestination(user, scope, reqDoc) {
  if (!hasPermission(user, 'op_requests.execute')) return false;
  if (isCityExecutive(user)) return true;
  if (reqDoc.assigned_personnel_id === user.id) return true;
  if (reqDoc.assigned_team_id && scope.team_ids.includes(reqDoc.assigned_team_id)) return true;
  if (
    user.zone_id &&
    user.zone_id === reqDoc.destination_zone_id &&
    (!user.department_id || !reqDoc.destination_department_id || user.department_id === reqDoc.destination_department_id)
  ) return true;
  if (!user.zone_id && user.role === 'department_head' && user.department_id === reqDoc.destination_department_id) {
    return true;
  }
  return false;
}

function canVerifyOrClose(user, reqDoc) {
  if (!hasPermission(user, 'op_requests.verify')) return false;
  if (isCityExecutive(user)) return true;
  if (reqDoc.requested_by_user_id === user.id) return true;
  if (
    user.zone_id &&
    user.zone_id === reqDoc.source_zone_id &&
    (!user.department_id || !reqDoc.source_department_id || user.department_id === reqDoc.source_department_id)
  ) return true;
  if (!user.zone_id && user.role === 'department_head' && user.department_id === reqDoc.source_department_id) {
    return true;
  }
  return false;
}

function canCancelRequest(user, reqDoc, scope) {
  const isRequester = reqDoc.requested_by_user_id === user.id;
  if (!isRequester && !hasPermission(user, 'op_requests.cancel')) return false;
  if (isCityExecutive(user) || isRequester) return true;
  if (
    scope?.zone_id &&
    scope.zone_id === reqDoc.source_zone_id &&
    (!scope.department_id || !reqDoc.source_department_id || scope.department_id === reqDoc.source_department_id)
  ) {
    return true;
  }
  if (!scope?.zone_id && scope?.department_id && scope.department_id === reqDoc.source_department_id) {
    return true;
  }
  return false;
}

function validateAttachmentItem(att) {
  if (!att || typeof att !== 'object') {
    return { error: 'Invalid attachment payload' };
  }
  const rawName = sanitizeText(att.file_name || 'attachment', 120).replace(/[\\/:*?"<>|]/g, '_');
  if (!rawName) return { error: 'Attachment file name is required' };

  const mime = typeof att.mime_type === 'string' ? att.mime_type.trim().toLowerCase() : '';
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    return {
      error: `Unsupported attachment file type '${mime || 'unknown'}'. Allowed: PNG, JPEG, WEBP, PDF, TXT, CSV, JSON`,
    };
  }

  const dataUrl = typeof att.data_url === 'string' ? att.data_url.trim() : '';
  const prefix = `data:${mime};base64,`;
  if (!dataUrl.startsWith(prefix)) {
    return { error: 'Attachment data must be a valid base64 data URL matching its MIME type' };
  }
  const base64Part = dataUrl.slice(prefix.length);
  if (!base64Part || !/^[A-Za-z0-9+/=]+$/.test(base64Part)) {
    return { error: 'Malformed base64 attachment content' };
  }
  const decodedBytes = Buffer.from(base64Part, 'base64').length;
  const bytes = Buffer.from(base64Part, 'base64');
  if (bytes.toString('base64') !== base64Part) {
    return { error: 'Malformed base64 attachment content' };
  }
  if (decodedBytes <= 0 || decodedBytes > MAX_ATTACHMENT_BYTES) {
    return { error: `Attachment '${rawName}' must be between 1 byte and 2 MB` };
  }

  const hasPrefix = (prefixBytes) =>
    bytes.length >= prefixBytes.length && bytes.subarray(0, prefixBytes.length).equals(prefixBytes);
  const contentMatches = {
    'image/png': hasPrefix(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/jpeg': hasPrefix(Buffer.from([0xff, 0xd8, 0xff])),
    'image/webp':
      bytes.length >= 12 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP',
    'application/pdf': bytes.toString('ascii', 0, 5) === '%PDF-',
  };
  if (mime in contentMatches && !contentMatches[mime]) {
    return { error: `Attachment content does not match the declared ${mime} type` };
  }
  if (['text/plain', 'text/csv', 'application/json'].includes(mime)) {
    const text = bytes.toString('utf8');
    if (text.includes('\u0000') || !Buffer.from(text, 'utf8').equals(bytes)) {
      return { error: 'Text attachments must contain valid UTF-8 text' };
    }
    if (mime === 'application/json') {
      try {
        JSON.parse(text);
      } catch {
        return { error: 'JSON attachment content is not valid JSON' };
      }
    }
  }

  const attachmentType = att.attachment_type === 'evidence' ? 'evidence' : 'supporting';
  return {
    value: {
      file_name: rawName,
      mime_type: mime,
      size_bytes: decodedBytes,
      data_url: dataUrl,
      attachment_type: attachmentType,
      notes: att.notes ? sanitizeText(att.notes, 300) : null,
    },
  };
}

async function recordHistory(requestId, action, fromStatus, toStatus, user, notes = null, metadata = {}) {
  await OperationRequestHistory.create({
    request_id: String(requestId),
    action,
    from_status: fromStatus,
    to_status: toStatus,
    actor_profile_id: user.id,
    actor_name: user.full_name,
    actor_role: user.role,
    actor_zone_id: user.zone_id || null,
    notes: notes ? sanitizeText(notes, 1000) : null,
    metadata,
  });
}

async function notifyRecipients({ zoneIds = [], departmentIds = [], userIds = [], title, body, type = 'info', refId, excludeUserId = null }) {
  const orClauses = [];
  const validZones = zoneIds.filter(Boolean);
  const validDepts = departmentIds.filter(Boolean);
  const validUsers = userIds.filter(Boolean);

  if (validUsers.length) {
    orClauses.push({ _id: { $in: validUsers } });
  }
  if (validZones.length) {
    orClauses.push({
      zone_id: { $in: validZones },
      role: { $in: ['zone_admin', 'operations_controller', 'department_head', 'supervisor'] },
    });
  }
  if (validDepts.length) {
    orClauses.push({
      department_id: { $in: validDepts },
      role: { $in: ['department_head'] },
    });
  }

  if (!orClauses.length) return;

  const recipients = await Profile.find({
    is_active: true,
    status: 'active',
    $or: orClauses,
  }).select('_id');

  const uniqueIds = [...new Set(recipients.map((r) => String(r._id)))].filter((id) => id !== excludeUserId);
  await Promise.all(
    uniqueIds.map((uid) => notifyUser(uid, title, body, type, 'operation_requests', String(refId)))
  );
}

async function enrichRequests(docs) {
  if (!docs.length) return [];
  const [zones, depts, wards, teams, profiles, attAgg] = await Promise.all([
    Zone.find(),
    Department.find(),
    Ward.find(),
    Team.find(),
    Profile.find().select('full_name username role designation'),
    OperationRequestAttachment.aggregate([
      { $match: { request_id: { $in: docs.map((d) => String(d._id || d.id)) } } },
      { $group: { _id: '$request_id', count: { $sum: 1 } } },
    ]),
  ]);

  const zMap = new Map(zones.map((z) => [String(z._id), { id: String(z._id), code: z.code, name: z.name }]));
  const dMap = new Map(depts.map((d) => [String(d._id), { id: String(d._id), code: d.code, name: d.name }]));
  const wMap = new Map(wards.map((w) => [String(w._id), { id: String(w._id), ward_number: w.ward_number, name: w.name }]));
  const tMap = new Map(teams.map((t) => [String(t._id), { id: String(t._id), name: t.name, zone_id: t.zone_id, department_id: t.department_id }]));
  const pMap = new Map(profiles.map((p) => [String(p._id), { id: String(p._id), full_name: p.full_name, username: p.username, role: p.role }]));
  const cMap = new Map(attAgg.map((a) => [String(a._id), a.count]));

  return docs.map((raw) => {
    const r = typeof raw.toJSON === 'function' ? raw.toJSON() : raw;
    return {
      ...r,
      source_zone: zMap.get(r.source_zone_id) || null,
      destination_zone: zMap.get(r.destination_zone_id) || null,
      source_department: r.source_department_id ? dMap.get(r.source_department_id) || null : null,
      destination_department: r.destination_department_id ? dMap.get(r.destination_department_id) || null : null,
      source_ward: r.source_ward_id ? wMap.get(r.source_ward_id) || null : null,
      destination_ward: r.destination_ward_id ? wMap.get(r.destination_ward_id) || null : null,
      assigned_team: r.assigned_team_id ? tMap.get(r.assigned_team_id) || null : null,
      assigned_personnel: r.assigned_personnel_id ? pMap.get(r.assigned_personnel_id) || null : null,
      attachment_count: cMap.get(r.id) || 0,
    };
  });
}

router.get('/meta', requireAuth, requirePermission('op_requests.view'), async (req, res) => {
  try {
    const scope = await resolveUserScope(req.user);
    const teamFilter = {};
    const personnelFilter = { is_active: true, status: 'active', role: { $ne: 'citizen' } };
    if (scope.zone_id) {
      teamFilter.$or = [
        { zone_id: scope.zone_id },
        ...(scope.zone_ward_ids.length ? [{ ward_id: { $in: scope.zone_ward_ids } }] : []),
      ];
      personnelFilter.zone_id = scope.zone_id;
    } else if (scope.department_id) {
      teamFilter.department_id = scope.department_id;
      personnelFilter.department_id = scope.department_id;
    }

    const [zones, departments, wards, teams, staff] = await Promise.all([
      Zone.find({ is_active: true }).sort({ code: 1 }),
      Department.find().sort({ code: 1 }),
      Ward.find().sort({ ward_number: 1 }),
      Team.find({ ...teamFilter, status: { $ne: 'inactive' } }).sort({ name: 1 }),
      Profile.find(personnelFilter)
        .select('full_name username role zone_id department_id designation')
        .sort({ full_name: 1 }),
    ]);

    res.json({
      zones: zones.map((z) => z.toJSON()),
      departments: departments.map((d) => d.toJSON()),
      wards: wards.map((w) => w.toJSON()),
      teams: teams.map((t) => t.toJSON()),
      personnel: staff.map((p) => p.toJSON()),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/', requireAuth, requirePermission('op_requests.view'), async (req, res) => {
  try {
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    const {
      direction = 'all',
      zone_id = '',
      department_id = '',
      status = '',
      priority = '',
      from_date = '',
      to_date = '',
      search = '',
    } = req.query;

    const filter = {};
    const clauses = [];

    if (!isCityExecutive(req.user)) {
      const accessOrs = [
        { requested_by_user_id: req.user.id },
        { assigned_personnel_id: req.user.id },
      ];
      if (scope.team_ids.length) {
        accessOrs.push({ assigned_team_id: { $in: scope.team_ids } });
      }
      if (scope.zone_id) {
        accessOrs.push({ source_zone_id: scope.zone_id });
        accessOrs.push({ destination_zone_id: scope.zone_id });
      } else if (scope.department_id) {
        accessOrs.push({ source_department_id: scope.department_id });
        accessOrs.push({ destination_department_id: scope.department_id });
      }
      clauses.push({ $or: accessOrs });
    }

    if (direction === 'incoming') {
      if (scope.zone_id) {
        clauses.push({ destination_zone_id: scope.zone_id });
      } else if (zone_id && isValidObjectIdString(String(zone_id))) {
        clauses.push({ destination_zone_id: String(zone_id) });
      } else if (scope.department_id) {
        clauses.push({ destination_department_id: scope.department_id });
      }
    } else if (direction === 'outgoing') {
      if (scope.zone_id) {
        clauses.push({ source_zone_id: scope.zone_id });
      } else if (zone_id && isValidObjectIdString(String(zone_id))) {
        clauses.push({ source_zone_id: String(zone_id) });
      } else if (scope.department_id) {
        clauses.push({ source_department_id: scope.department_id });
      }
    }

    if (zone_id && isValidObjectIdString(String(zone_id))) {
      clauses.push({
        $or: [{ source_zone_id: String(zone_id) }, { destination_zone_id: String(zone_id) }],
      });
    }
    if (department_id && isValidObjectIdString(String(department_id))) {
      clauses.push({
        $or: [{ source_department_id: String(department_id) }, { destination_department_id: String(department_id) }],
      });
    }
    if (status && typeof status === 'string') {
      clauses.push({ status: status.trim() });
    }
    if (priority && PRIORITIES.has(String(priority))) {
      clauses.push({ priority: String(priority) });
    }
    if (from_date || to_date) {
      const dateRange = {};
      if (from_date) {
        const d = new Date(String(from_date));
        if (!Number.isNaN(d.getTime())) dateRange.$gte = d;
      }
      if (to_date) {
        const d = new Date(String(to_date));
        if (!Number.isNaN(d.getTime())) {
          d.setHours(23, 59, 59, 999);
          dateRange.$lte = d;
        }
      }
      if (Object.keys(dateRange).length) clauses.push({ submitted_at: dateRange });
    }

    if (clauses.length === 1) Object.assign(filter, clauses[0]);
    else if (clauses.length > 1) filter.$and = clauses;

    const docs = await OperationRequest.find(filter).sort({ created_at: -1 }).limit(300);
    const visibleDocs = docs.filter((doc) => canViewRequest(req.user, scope, doc));
    let rows = await enrichRequests(visibleDocs);

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((r) =>
        `${r.request_code} ${r.title} ${r.description} ${r.requested_by_name} ${r.source_zone?.name ?? ''} ${r.destination_zone?.name ?? ''}`
          .toLowerCase()
          .includes(q)
      );
    }

    res.json({ data: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', requireAuth, requirePermission('op_requests.view'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      return res.status(400).json({ error: 'Invalid operation request ID' });
    }
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });

    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    if (!canViewRequest(req.user, scope, doc)) {
      return res.status(403).json({ error: 'Forbidden: operation request is outside your zone/scope' });
    }

    const [enriched] = await enrichRequests([doc]);
    const [history, attachments] = await Promise.all([
      OperationRequestHistory.find({ request_id: String(doc._id) }).sort({ created_at: 1 }),
      OperationRequestAttachment.find({ request_id: String(doc._id) })
        .select('-data_url')
        .sort({ created_at: -1 }),
    ]);

    res.json({
      request: enriched,
      history: history.map((h) => h.toJSON()),
      attachments: attachments.map((a) => a.toJSON()),
      capabilities: {
        can_approve: canApproveOrReject(req.user, doc) && ['pending_approval', 'info_requested'].includes(doc.status),
        can_reject: canApproveOrReject(req.user, doc) && ['pending_approval', 'info_requested'].includes(doc.status),
        can_request_info: canApproveOrReject(req.user, doc) && doc.status === 'pending_approval',
        can_provide_info:
          doc.status === 'info_requested' &&
          (doc.requested_by_user_id === req.user.id ||
            (scope.zone_id &&
              scope.zone_id === doc.source_zone_id &&
              (!scope.department_id || !doc.source_department_id || scope.department_id === doc.source_department_id)) ||
            (!scope.zone_id && scope.department_id === doc.source_department_id) ||
            isCityExecutive(req.user)),
        can_assign: canAssignInDestination(req.user, doc) && ['approved', 'assigned'].includes(doc.status),
        can_accept: canExecuteInDestination(req.user, scope, doc) && doc.status === 'assigned' && !doc.accepted_at,
        can_start: canExecuteInDestination(req.user, scope, doc) && doc.status === 'assigned',
        can_update_progress: canExecuteInDestination(req.user, scope, doc) && ['assigned', 'in_progress'].includes(doc.status),
        can_upload_evidence:
          (canExecuteInDestination(req.user, scope, doc) ||
            doc.requested_by_user_id === req.user.id ||
            canVerifyOrClose(req.user, doc)) &&
          !['closed', 'cancelled', 'rejected'].includes(doc.status),
        can_complete: canExecuteInDestination(req.user, scope, doc) && doc.status === 'in_progress',
        can_verify: canVerifyOrClose(req.user, doc) && doc.status === 'completed',
        can_close: canVerifyOrClose(req.user, doc) && doc.status === 'verified',
        can_escalate:
          hasPermission(req.user, 'op_requests.escalate') &&
          canViewRequest(req.user, scope, doc) &&
          !['closed', 'cancelled', 'rejected'].includes(doc.status),
        can_cancel:
          canCancelRequest(req.user, doc, scope) &&
          ['submitted', 'pending_approval', 'info_requested', 'approved', 'assigned'].includes(doc.status),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/attachments/:attachmentId', requireAuth, requirePermission('op_requests.view'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id) || !isValidObjectIdString(req.params.attachmentId)) {
      return res.status(400).json({ error: 'Invalid request or attachment ID' });
    }
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    if (!canViewRequest(req.user, scope, doc)) {
      return res.status(403).json({ error: 'Forbidden: operation request is outside your zone/scope' });
    }
    const attachment = await OperationRequestAttachment.findOne({
      _id: req.params.attachmentId,
      request_id: String(doc._id),
    });
    if (!attachment) return res.status(404).json({ error: 'Attachment not found' });

    const encodedContent = attachment.data_url.slice(attachment.data_url.indexOf(',') + 1);
    const bytes = Buffer.from(encodedContent, 'base64');
    res.setHeader('Content-Type', attachment.mime_type);
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(attachment.file_name)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(bytes);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/', requireAuth, requirePermission('op_requests.create'), async (req, res) => {
  try {
    const {
      title,
      description,
      source_zone_id,
      source_department_id = null,
      source_ward_id = null,
      destination_zone_id,
      destination_department_id = null,
      destination_ward_id = null,
      category = 'other',
      priority = 'medium',
      required_resources = '',
      reason,
      expected_completion_date,
      linked_incident_id = null,
      attachments = [],
    } = req.body || {};

    const cleanTitle = sanitizeText(title, 180);
    const cleanDesc = sanitizeText(description, 2500);
    const cleanReason = sanitizeText(reason, 1000);
    if (cleanTitle.length < 3) return res.status(400).json({ error: 'Request title is required (min 3 chars)' });
    if (cleanDesc.length < 5) return res.status(400).json({ error: 'Request description is required (min 5 chars)' });
    if (cleanReason.length < 3) return res.status(400).json({ error: 'Reason for request is required' });
    if (!CATEGORIES.has(category)) return res.status(400).json({ error: 'Invalid operation category' });
    if (!PRIORITIES.has(priority)) return res.status(400).json({ error: 'Invalid priority level' });

    const isDateOnly =
      typeof expected_completion_date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(expected_completion_date);
    const expDate = isDateOnly
      ? new Date(`${expected_completion_date}T00:00:00`)
      : new Date(expected_completion_date);
    if (!expected_completion_date || Number.isNaN(expDate.getTime())) {
      return res.status(400).json({ error: 'Valid expected completion date is required' });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (isDateOnly ? expDate.getTime() < today.getTime() : expDate.getTime() < Date.now()) {
      return res.status(400).json({ error: 'Expected completion date cannot be in the past' });
    }

    // Enforce backend-authoritative requesting zone when user is zone-scoped
    let finalSourceZoneId = req.user.zone_id || source_zone_id || null;
    if (req.user.zone_id && source_zone_id && source_zone_id !== req.user.zone_id && !isCityExecutive(req.user)) {
      return res.status(403).json({ error: 'Forbidden: cannot send request on behalf of another zone' });
    }
    if (!finalSourceZoneId || !isValidObjectIdString(String(finalSourceZoneId))) {
      return res.status(400).json({ error: 'Valid requesting zone is required' });
    }
    if (!destination_zone_id || !isValidObjectIdString(String(destination_zone_id))) {
      return res.status(400).json({ error: 'Valid destination zone is required' });
    }
    if (String(finalSourceZoneId) === String(destination_zone_id)) {
      return res.status(400).json({ error: 'Destination zone must be different from requesting zone' });
    }

    const [srcZone, dstZone] = await Promise.all([
      Zone.findById(finalSourceZoneId),
      Zone.findById(destination_zone_id),
    ]);
    if (!srcZone) return res.status(404).json({ error: 'Requesting zone not found' });
    if (!dstZone) return res.status(404).json({ error: 'Destination zone not found' });
    if (!srcZone.is_active || !dstZone.is_active) {
      return res.status(400).json({ error: 'Requests can only be sent between active zones' });
    }

    let finalSourceDeptId = req.user.department_id || source_department_id || null;
    if (finalSourceDeptId) {
      if (!isValidObjectIdString(String(finalSourceDeptId))) {
        return res.status(400).json({ error: 'Invalid source department ID' });
      }
      const d = await Department.findById(finalSourceDeptId);
      if (!d) return res.status(404).json({ error: 'Source department not found' });
      if (d.zone_id && d.zone_id !== String(srcZone._id)) {
        return res.status(400).json({ error: 'Requesting department does not belong to the requesting zone' });
      }
      finalSourceDeptId = String(d._id);
    }

    let finalDestDeptId = destination_department_id || null;
    if (finalDestDeptId) {
      if (!isValidObjectIdString(String(finalDestDeptId))) {
        return res.status(400).json({ error: 'Invalid destination department ID' });
      }
      const d = await Department.findById(finalDestDeptId);
      if (!d) return res.status(404).json({ error: 'Destination department not found' });
      if (d.zone_id && d.zone_id !== String(dstZone._id)) {
        return res.status(400).json({ error: 'Destination department does not belong to the destination zone' });
      }
      finalDestDeptId = String(d._id);
    }

    let finalSourceWardId = null;
    const sourceWardId = source_ward_id || req.user.ward_id || null;
    if (sourceWardId) {
      if (!isValidObjectIdString(String(sourceWardId))) {
        return res.status(400).json({ error: 'Invalid requesting ward ID' });
      }
      const sourceWard = await Ward.findById(sourceWardId);
      if (!sourceWard) return res.status(404).json({ error: 'Requesting ward not found' });
      if (sourceWard.zone_id && sourceWard.zone_id !== String(srcZone._id)) {
        return res.status(400).json({ error: 'Requesting ward does not belong to the requesting zone' });
      }
      finalSourceWardId = String(sourceWard._id);
    }

    let finalDestinationWardId = null;
    if (destination_ward_id) {
      if (!isValidObjectIdString(String(destination_ward_id))) {
        return res.status(400).json({ error: 'Invalid destination ward ID' });
      }
      const destinationWard = await Ward.findById(destination_ward_id);
      if (!destinationWard) return res.status(404).json({ error: 'Destination ward not found' });
      if (destinationWard.zone_id && destinationWard.zone_id !== String(dstZone._id)) {
        return res.status(400).json({ error: 'Destination ward does not belong to the destination zone' });
      }
      finalDestinationWardId = String(destinationWard._id);
    }

    const validatedAttachments = [];
    if (Array.isArray(attachments)) {
      if (attachments.length > MAX_ATTACHMENTS_PER_UPLOAD) {
        return res.status(400).json({ error: `Maximum ${MAX_ATTACHMENTS_PER_UPLOAD} attachments allowed per submission` });
      }
      for (const att of attachments) {
        const v = validateAttachmentItem({ ...att, attachment_type: 'supporting' });
        if (v.error) return res.status(400).json({ error: v.error });
        validatedAttachments.push(v.value);
      }
    }

    const requestCode = await nextCode('operation_request', 'OPR');
    const created = await OperationRequest.create({
      request_code: requestCode,
      title: cleanTitle,
      description: cleanDesc,
      category,
      priority,
      status: 'pending_approval',
      source_zone_id: String(srcZone._id),
      source_department_id: finalSourceDeptId,
      source_ward_id: finalSourceWardId,
      destination_zone_id: String(dstZone._id),
      destination_department_id: finalDestDeptId,
      destination_ward_id: finalDestinationWardId,
      requested_by_user_id: req.user.id,
      requested_by_name: req.user.full_name,
      required_resources: sanitizeText(required_resources, 1000),
      reason: cleanReason,
      expected_completion_date: expDate,
      linked_incident_id: linked_incident_id && isValidObjectIdString(String(linked_incident_id)) ? String(linked_incident_id) : null,
      submitted_at: new Date(),
    });

    const reqId = String(created._id);

    if (validatedAttachments.length) {
      await OperationRequestAttachment.insertMany(
        validatedAttachments.map((a) => ({
          request_id: reqId,
          uploaded_by_user_id: req.user.id,
          uploaded_by_name: req.user.full_name,
          ...a,
        }))
      );
    }

    await recordHistory(reqId, 'submitted', null, 'submitted', req.user, `Submitted from ${srcZone.name} to ${dstZone.name}`);
    await recordHistory(reqId, 'pending_approval', 'submitted', 'pending_approval', req.user, `Routed to ${dstZone.name} for approval`);

    await notifyRecipients({
      zoneIds: [String(dstZone._id)],
      departmentIds: finalDestDeptId ? [finalDestDeptId] : [],
      title: `New incoming operation request (${requestCode})`,
      body: `${srcZone.name} requested ${cleanTitle} [${priority.toUpperCase()}]`,
      type: priority === 'critical' ? 'escalation' : 'assignment',
      refId: reqId,
      excludeUserId: req.user.id,
    });

    await auditLog(req.user.id, 'create_operation_request', 'operation_requests', reqId, {
      request_code: requestCode,
      source_zone_id: String(srcZone._id),
      destination_zone_id: String(dstZone._id),
      priority,
    });

    const [enriched] = await enrichRequests([created]);
    res.status(201).json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/approve', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    if (!canApproveOrReject(req.user, doc)) {
      return res.status(403).json({
        error: 'Forbidden: only authorized personnel in the receiving zone (other than the requester) can approve this request',
      });
    }
    if (!['pending_approval', 'info_requested'].includes(doc.status)) {
      return res.status(409).json({ error: `Cannot approve request in status '${doc.status}'` });
    }

    const notes = sanitizeText(req.body?.notes || '', 1000);
    const prev = doc.status;
    doc.status = 'approved';
    doc.approved_by_user_id = req.user.id;
    doc.approved_at = new Date();
    doc.approval_notes = notes || null;
    await doc.save();

    await recordHistory(doc._id, 'approved', prev, 'approved', req.user, notes || 'Request approved by receiving zone');
    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `Operation request ${doc.request_code} approved`,
      body: `${req.user.full_name} approved "${doc.title}"`,
      type: 'info',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'approve_operation_request', 'operation_requests', String(doc._id), {
      request_code: doc.request_code,
    });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/reject', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    if (!canApproveOrReject(req.user, doc)) {
      return res.status(403).json({
        error: 'Forbidden: only authorized personnel in the receiving zone can reject this request',
      });
    }
    if (!['pending_approval', 'info_requested'].includes(doc.status)) {
      return res.status(409).json({ error: `Cannot reject request in status '${doc.status}'` });
    }

    const reason = sanitizeText(req.body?.reason || req.body?.notes || '', 1000);
    if (reason.length < 3) {
      return res.status(400).json({ error: 'A rejection reason is required' });
    }

    const prev = doc.status;
    doc.status = 'rejected';
    doc.rejected_by_user_id = req.user.id;
    doc.rejected_at = new Date();
    doc.rejection_reason = reason;
    await doc.save();

    await recordHistory(doc._id, 'rejected', prev, 'rejected', req.user, reason);
    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `Operation request ${doc.request_code} rejected`,
      body: `${req.user.full_name} rejected "${doc.title}": ${reason}`,
      type: 'escalation',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'reject_operation_request', 'operation_requests', String(doc._id), {
      request_code: doc.request_code,
      reason,
    });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/request-info', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    if (!canApproveOrReject(req.user, doc)) {
      return res.status(403).json({ error: 'Forbidden: only receiving zone approvers can request additional info' });
    }
    if (doc.status !== 'pending_approval') {
      return res.status(409).json({ error: `Cannot request info in status '${doc.status}'` });
    }

    const note = sanitizeText(req.body?.notes || req.body?.message || '', 1000);
    if (note.length < 3) return res.status(400).json({ error: 'Please specify what additional information is needed' });

    const prev = doc.status;
    doc.status = 'info_requested';
    doc.info_request_note = note;
    await doc.save();

    await recordHistory(doc._id, 'info_requested', prev, 'info_requested', req.user, note);
    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `More information requested for ${doc.request_code}`,
      body: note,
      type: 'info',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'request_info_operation_request', 'operation_requests', String(doc._id), { note });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/provide-info', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });

    const scope = await resolveUserScope(req.user);
    const allowed =
      doc.requested_by_user_id === req.user.id ||
      canViewRequest(req.user, scope, doc) &&
        (isCityExecutive(req.user) ||
          (scope.zone_id &&
            scope.zone_id === doc.source_zone_id &&
            (!scope.department_id || !doc.source_department_id || scope.department_id === doc.source_department_id)) ||
          (!scope.zone_id && scope.department_id === doc.source_department_id));
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden: only the requesting zone can respond to information requests' });
    }
    if (doc.status !== 'info_requested') {
      return res.status(409).json({ error: `Cannot provide info in status '${doc.status}'` });
    }

    const note = sanitizeText(req.body?.notes || '', 1500);
    if (note.length < 3) return res.status(400).json({ error: 'Please provide the requested response details' });

    const prev = doc.status;
    doc.status = 'pending_approval';
    doc.description = `${doc.description}\n\n[Clarification ${new Date().toISOString().slice(0, 10)}]: ${note}`;
    await doc.save();

    await recordHistory(doc._id, 'info_provided', prev, 'pending_approval', req.user, note);
    await notifyRecipients({
      zoneIds: [doc.destination_zone_id],
      departmentIds: doc.destination_department_id ? [doc.destination_department_id] : [],
      title: `Clarification received for ${doc.request_code}`,
      body: `${req.user.full_name} updated "${doc.title}" for re-review`,
      type: 'info',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'provide_info_operation_request', 'operation_requests', String(doc._id), { note });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/assign', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    if (!canAssignInDestination(req.user, doc)) {
      return res.status(403).json({ error: 'Forbidden: only authorized personnel in the receiving zone can assign teams' });
    }
    if (!['approved', 'assigned'].includes(doc.status)) {
      return res.status(409).json({ error: `Request must be approved before assigning a team (current: '${doc.status}')` });
    }

    const { team_id = null, assigned_personnel_id = null, notes = '' } = req.body || {};
    if (!team_id && !assigned_personnel_id) {
      return res.status(400).json({ error: 'Please select a team or personnel to assign' });
    }

    let resolvedTeam = null;
    if (team_id) {
      if (!isValidObjectIdString(String(team_id))) return res.status(400).json({ error: 'Invalid team ID' });
      resolvedTeam = await Team.findById(team_id);
      if (!resolvedTeam) return res.status(404).json({ error: 'Team not found' });
      let resolvedTeamZoneId = resolvedTeam.zone_id || null;
      if (!resolvedTeamZoneId && resolvedTeam.ward_id) {
        const teamWard = await Ward.findById(resolvedTeam.ward_id).select('zone_id');
        resolvedTeamZoneId = teamWard?.zone_id || null;
      }
      if (resolvedTeamZoneId !== doc.destination_zone_id) {
        return res.status(400).json({ error: 'Selected team belongs to a different zone than the destination zone' });
      }
      if (doc.destination_department_id && resolvedTeam.department_id !== doc.destination_department_id) {
        return res.status(400).json({ error: 'Selected team does not belong to the destination department' });
      }
    }

    let resolvedPerson = null;
    if (assigned_personnel_id) {
      if (!isValidObjectIdString(String(assigned_personnel_id))) return res.status(400).json({ error: 'Invalid personnel ID' });
      resolvedPerson = await Profile.findById(assigned_personnel_id);
      if (!resolvedPerson || !resolvedPerson.is_active || resolvedPerson.status !== 'active' || resolvedPerson.role === 'citizen') {
        return res.status(404).json({ error: 'Assigned staff member not found or inactive' });
      }
      let resolvedPersonZoneId = resolvedPerson.zone_id || null;
      if (!resolvedPersonZoneId && resolvedPerson.ward_id) {
        const personWard = await Ward.findById(resolvedPerson.ward_id).select('zone_id');
        resolvedPersonZoneId = personWard?.zone_id || null;
      }
      if (resolvedPersonZoneId !== doc.destination_zone_id) {
        return res.status(400).json({ error: 'Assigned personnel must belong to the destination zone' });
      }
      if (doc.destination_department_id && resolvedPerson.department_id !== doc.destination_department_id) {
        return res.status(400).json({ error: 'Assigned personnel must belong to the destination department' });
      }
    }

    const prev = doc.status;
    doc.status = 'assigned';
    doc.assigned_team_id = resolvedTeam ? String(resolvedTeam._id) : doc.assigned_team_id;
    doc.assigned_personnel_id = resolvedPerson ? String(resolvedPerson._id) : doc.assigned_personnel_id;
    doc.assigned_by_user_id = req.user.id;
    doc.assigned_at = new Date();
    await doc.save();

    const summary = [
      resolvedTeam ? `Team: ${resolvedTeam.name}` : null,
      resolvedPerson ? `Lead: ${resolvedPerson.full_name}` : null,
      notes ? sanitizeText(notes, 400) : null,
    ]
      .filter(Boolean)
      .join(' · ');

    await recordHistory(doc._id, 'assigned', prev, 'assigned', req.user, summary || 'Team assigned', {
      team_id: doc.assigned_team_id,
      assigned_personnel_id: doc.assigned_personnel_id,
    });

    const teamMemberRows = doc.assigned_team_id
      ? await TeamMember.find({ team_id: doc.assigned_team_id }).select('profile_id')
      : [];
    const notifyIds = [
      doc.requested_by_user_id,
      doc.assigned_personnel_id,
      ...teamMemberRows.map((m) => m.profile_id),
    ].filter(Boolean);

    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: notifyIds,
      title: `Team assigned to ${doc.request_code}`,
      body: summary || `Request "${doc.title}" assigned for execution`,
      type: 'assignment',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });

    await auditLog(req.user.id, 'assign_operation_request', 'operation_requests', String(doc._id), {
      team_id: doc.assigned_team_id,
      assigned_personnel_id: doc.assigned_personnel_id,
    });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/accept', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    if (!canExecuteInDestination(req.user, scope, doc)) {
      return res.status(403).json({ error: 'Forbidden: only assigned team or receiving zone personnel can accept' });
    }
    if (doc.status !== 'assigned') {
      return res.status(409).json({ error: `Request must be in 'assigned' status to accept (current: '${doc.status}')` });
    }

    doc.accepted_by_user_id = req.user.id;
    doc.accepted_at = new Date();
    if (!doc.assigned_personnel_id) doc.assigned_personnel_id = req.user.id;
    await doc.save();

    const notes = sanitizeText(req.body?.notes || '', 500) || `Accepted by ${req.user.full_name}`;
    await recordHistory(doc._id, 'accepted', 'assigned', 'assigned', req.user, notes);
    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `Operation request ${doc.request_code} accepted`,
      body: `${req.user.full_name} accepted the assignment for "${doc.title}"`,
      type: 'assignment',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'accept_operation_request', 'operation_requests', String(doc._id), {});

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/start', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    if (!canExecuteInDestination(req.user, scope, doc)) {
      return res.status(403).json({ error: 'Forbidden: only assigned team or receiving zone personnel can start operation' });
    }
    if (doc.status !== 'assigned') {
      return res.status(409).json({ error: `Request must be in 'assigned' status to start (current: '${doc.status}')` });
    }

    doc.status = 'in_progress';
    doc.started_at = new Date();
    if (!doc.accepted_at) {
      doc.accepted_by_user_id = req.user.id;
      doc.accepted_at = new Date();
    }
    if (doc.progress_percent < 10) doc.progress_percent = 10;
    await doc.save();

    const notes = sanitizeText(req.body?.notes || '', 500) || 'Operation started in receiving zone';
    await recordHistory(doc._id, 'started', 'assigned', 'in_progress', req.user, notes);
    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `Operation started for ${doc.request_code}`,
      body: `${req.user.full_name} started work on "${doc.title}"`,
      type: 'info',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'start_operation_request', 'operation_requests', String(doc._id), {});

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/progress', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    if (!canExecuteInDestination(req.user, scope, doc)) {
      return res.status(403).json({ error: 'Forbidden: only assigned team or receiving zone personnel can update progress' });
    }
    if (!['assigned', 'in_progress'].includes(doc.status)) {
      return res.status(409).json({ error: `Cannot update progress in status '${doc.status}'` });
    }

    const pct = Number(req.body?.progress_percent);
    if (Number.isNaN(pct) || pct < 0 || pct > 100) {
      return res.status(400).json({ error: 'progress_percent must be between 0 and 100' });
    }
    const notes = sanitizeText(req.body?.notes || '', 1000);
    if (notes.length < 2) {
      return res.status(400).json({ error: 'Progress update notes are required' });
    }

    const prev = doc.status;
    if (doc.status === 'assigned') {
      doc.status = 'in_progress';
      if (!doc.started_at) doc.started_at = new Date();
    }
    doc.progress_percent = Math.round(pct);
    doc.latest_progress_note = notes;
    await doc.save();

    await recordHistory(doc._id, 'progress_update', prev, doc.status, req.user, `${doc.progress_percent}% — ${notes}`, {
      progress_percent: doc.progress_percent,
    });
    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `Progress update on ${doc.request_code} (${doc.progress_percent}%)`,
      body: notes,
      type: 'info',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'progress_operation_request', 'operation_requests', String(doc._id), {
      progress_percent: doc.progress_percent,
    });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/attachments', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;

    const canUpload =
      canExecuteInDestination(req.user, scope, doc) ||
      doc.requested_by_user_id === req.user.id ||
      canVerifyOrClose(req.user, doc);
    if (!canUpload) {
      return res.status(403).json({ error: 'Forbidden: you are not authorized to upload attachments for this request' });
    }
    if (['closed', 'cancelled', 'rejected'].includes(doc.status)) {
      return res.status(409).json({ error: `Cannot upload attachments when request is '${doc.status}'` });
    }

    const existingCount = await OperationRequestAttachment.countDocuments({ request_id: String(doc._id) });
    const items = Array.isArray(req.body?.attachments) ? req.body.attachments : req.body?.file_name ? [req.body] : [];
    if (!items.length) return res.status(400).json({ error: 'At least one attachment is required' });
    if (items.length > MAX_ATTACHMENTS_PER_UPLOAD || existingCount + items.length > MAX_ATTACHMENTS_PER_REQUEST) {
      return res.status(400).json({ error: `Attachment limit exceeded (max ${MAX_ATTACHMENTS_PER_REQUEST} per request)` });
    }

    const validated = [];
    for (const item of items) {
      const v = validateAttachmentItem(item);
      if (v.error) return res.status(400).json({ error: v.error });
      validated.push(v.value);
    }

    const created = await OperationRequestAttachment.insertMany(
      validated.map((v) => ({
        request_id: String(doc._id),
        uploaded_by_user_id: req.user.id,
        uploaded_by_name: req.user.full_name,
        ...v,
      }))
    );

    const names = validated.map((v) => v.file_name).join(', ');
    await recordHistory(doc._id, 'evidence_uploaded', doc.status, doc.status, req.user, `Uploaded: ${names}`);
    await auditLog(req.user.id, 'upload_operation_request_attachment', 'operation_requests', String(doc._id), {
      files: validated.map((v) => v.file_name),
    });

    res.status(201).json({ attachments: created.map((a) => a.toJSON()) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/complete', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    if (!canExecuteInDestination(req.user, scope, doc)) {
      return res.status(403).json({ error: 'Forbidden: only assigned team or receiving zone personnel can complete operation' });
    }
    if (doc.status !== 'in_progress') {
      return res.status(409).json({ error: `Request must be 'in_progress' to mark completed (current: '${doc.status}')` });
    }

    const notes = sanitizeText(req.body?.notes || '', 1500);
    doc.status = 'completed';
    doc.progress_percent = 100;
    doc.completed_by_user_id = req.user.id;
    doc.completed_at = new Date();
    doc.completion_notes = notes || 'Operation marked completed';
    await doc.save();

    await recordHistory(doc._id, 'completed', 'in_progress', 'completed', req.user, doc.completion_notes);
    await notifyRecipients({
      zoneIds: [doc.source_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `Operation completed: ${doc.request_code}`,
      body: `${req.user.full_name} marked "${doc.title}" as completed. Ready for verification.`,
      type: 'resolution',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'complete_operation_request', 'operation_requests', String(doc._id), {
      notes: doc.completion_notes,
    });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/verify', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    if (!canVerifyOrClose(req.user, doc)) {
      return res.status(403).json({
        error: 'Forbidden: only authorized personnel in the requesting zone or city leadership can verify completion',
      });
    }
    if (doc.status !== 'completed') {
      return res.status(409).json({ error: `Request must be 'completed' before verification (current: '${doc.status}')` });
    }

    const notes = sanitizeText(req.body?.notes || '', 1000) || 'Completion verified';
    const rawRating = req.body?.rating != null ? Number(req.body.rating) : 5;
    const rating = Math.min(5, Math.max(1, Number.isNaN(rawRating) ? 5 : Math.round(rawRating)));

    doc.status = 'verified';
    doc.verified_by_user_id = req.user.id;
    doc.verified_at = new Date();
    doc.verification_notes = notes;
    doc.verification_rating = rating;
    await doc.save();

    await recordHistory(doc._id, 'verified', 'completed', 'verified', req.user, `${notes} (Rating: ${rating}/5)`, { rating });
    await notifyRecipients({
      zoneIds: [doc.destination_zone_id],
      userIds: [doc.completed_by_user_id, doc.assigned_personnel_id].filter(Boolean),
      title: `Completion verified for ${doc.request_code}`,
      body: `${req.user.full_name} verified "${doc.title}" (${rating}/5)`,
      type: 'resolution',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'verify_operation_request', 'operation_requests', String(doc._id), { rating });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/close', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    if (!canVerifyOrClose(req.user, doc)) {
      return res.status(403).json({
        error: 'Forbidden: only authorized personnel in the requesting zone or city leadership can close this request',
      });
    }
    if (doc.status !== 'verified') {
      return res.status(409).json({ error: `Request must be 'verified' before closing (current: '${doc.status}')` });
    }

    const notes = sanitizeText(req.body?.notes || '', 500) || 'Request closed';
    doc.status = 'closed';
    doc.closed_by_user_id = req.user.id;
    doc.closed_at = new Date();
    await doc.save();

    await recordHistory(doc._id, 'closed', 'verified', 'closed', req.user, notes);
    await notifyRecipients({
      zoneIds: [doc.destination_zone_id],
      userIds: [doc.requested_by_user_id],
      title: `Operation request ${doc.request_code} closed`,
      body: `${req.user.full_name} closed "${doc.title}"`,
      type: 'info',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'close_operation_request', 'operation_requests', String(doc._id), {});

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/escalate', requireAuth, requirePermission('op_requests.escalate'), async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    if (!canViewRequest(req.user, scope, doc)) {
      return res.status(403).json({ error: 'Forbidden: request is outside your zone/scope' });
    }
    if (['closed', 'cancelled', 'rejected'].includes(doc.status)) {
      return res.status(409).json({ error: `Cannot escalate request in status '${doc.status}'` });
    }

    const reason = sanitizeText(req.body?.reason || req.body?.notes || '', 1000) || 'Escalated for urgent leadership attention';
    doc.is_escalated = true;
    doc.escalation_level = (doc.escalation_level || 0) + 1;
    doc.escalated_at = new Date();
    doc.escalation_reason = reason;
    await doc.save();

    await recordHistory(doc._id, 'escalated', doc.status, doc.status, req.user, `Escalation #${doc.escalation_level}: ${reason}`, {
      escalation_level: doc.escalation_level,
    });

    const executives = await Profile.find({
      is_active: true,
      status: 'active',
      role: { $in: ['super_admin', 'commissioner'] },
    }).select('_id');

    await notifyRecipients({
      zoneIds: [doc.source_zone_id, doc.destination_zone_id],
      userIds: [doc.requested_by_user_id, ...executives.map((e) => String(e._id))],
      title: `Escalated: Operation request ${doc.request_code} (L${doc.escalation_level})`,
      body: `${req.user.full_name} escalated "${doc.title}": ${reason}`,
      type: 'escalation',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });

    await auditLog(req.user.id, 'escalate_operation_request', 'operation_requests', String(doc._id), {
      escalation_level: doc.escalation_level,
      reason,
    });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/cancel', requireAuth, async (req, res) => {
  try {
    if (!isValidObjectIdString(req.params.id)) return res.status(400).json({ error: 'Invalid request ID' });
    const doc = await OperationRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Operation request not found' });
    const scope = await resolveUserScope(req.user);
    if (!canCancelRequest(req.user, doc, scope)) {
      return res.status(403).json({ error: 'Forbidden: only the requester or requesting zone admin can cancel' });
    }
    if (!['submitted', 'pending_approval', 'info_requested', 'approved', 'assigned'].includes(doc.status)) {
      return res.status(409).json({ error: `Cannot cancel request in status '${doc.status}'` });
    }

    const reason = sanitizeText(req.body?.reason || req.body?.notes || '', 1000) || 'Cancelled by requesting zone';
    const prev = doc.status;
    doc.status = 'cancelled';
    doc.cancelled_by_user_id = req.user.id;
    doc.cancelled_at = new Date();
    doc.cancellation_reason = reason;
    await doc.save();

    await recordHistory(doc._id, 'cancelled', prev, 'cancelled', req.user, reason);
    await notifyRecipients({
      zoneIds: [doc.destination_zone_id],
      userIds: [doc.assigned_personnel_id].filter(Boolean),
      title: `Operation request ${doc.request_code} cancelled`,
      body: `${req.user.full_name} cancelled "${doc.title}": ${reason}`,
      type: 'info',
      refId: String(doc._id),
      excludeUserId: req.user.id,
    });
    await auditLog(req.user.id, 'cancel_operation_request', 'operation_requests', String(doc._id), { reason });

    const [enriched] = await enrichRequests([doc]);
    res.json({ request: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
