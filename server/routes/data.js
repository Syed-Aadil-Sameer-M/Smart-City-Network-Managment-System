import express from 'express';
import {
  Asset,
  Complaint,
  Department,
  Incident,
  IotDevice,
  Profile,
  TABLE_MODELS,
  Ward,
  nextCode,
} from '../models/index.js';
import { requireAuth, resolveUserScope } from '../middleware/auth.js';
import { hasAnyPermission, hasPermission } from '../config/rbac.js';
import { isValidObjectIdString, sanitizeText } from '../middleware/security.js';
import { auditLog } from '../services/engine.js';

const router = express.Router();

const TABLE_PERMS = {
  organizations: { read: ['zones.view'], write: ['zones.manage'], delete: ['zones.manage'] },
  zones: { read: ['zones.view'], write: ['zones.manage'], delete: ['zones.manage'] },
  departments: { read: ['departments.view'], write: ['departments.manage'], delete: ['departments.manage'] },
  wards: { read: ['wards.view'], write: ['wards.manage'], delete: ['wards.manage'] },
  profiles: { read: ['users.view'], write: ['users.edit'], delete: [] },
  assets: { read: ['assets.view'], create: ['assets.create'], write: ['assets.edit'], delete: ['assets.delete'] },
  asset_dependencies: { read: ['assets.view'], write: ['assets.edit'], delete: ['assets.delete'] },
  iot_devices: { read: ['iot.view'], create: ['iot.create'], write: ['iot.edit'], delete: ['iot.delete'] },
  sensor_readings: { read: ['iot.view'], create: ['iot.edit'], write: ['iot.edit'], delete: ['iot.delete'] },
  teams: { read: ['teams.view'], write: ['teams.manage'], delete: ['teams.manage'] },
  team_members: { read: ['teams.view'], write: ['teams.manage'], delete: ['teams.manage'] },
  vehicles: { read: ['teams.view'], write: ['teams.manage'], delete: ['teams.manage'] },
  incidents: { read: ['incidents.view'], create: ['incidents.create'], write: ['incidents.edit'], delete: ['incidents.delete'] },
  incident_history: { read: ['incidents.view'], create: ['incidents.edit', 'incidents.verify'], write: [], delete: [] },
  work_orders: { read: ['work_orders.view'], create: ['work_orders.create'], write: ['work_orders.edit', 'work_orders.assign', 'work_orders.complete'], delete: ['work_orders.delete'] },
  complaints: { read: ['complaints.view'], create: ['complaints.create'], write: ['complaints.triage', 'complaints.reject', 'complaints.approve'], delete: ['complaints.reject'] },
  complaint_feedback: { read: ['complaints.view'], create: ['complaints.feedback'], write: [], delete: [] },
  notifications: { read: [], write: [], delete: [] },
  audit_logs: { read: ['audit.view'], create: [], write: [], delete: [] },
  environmental_readings: { read: ['analytics.view', 'assets.view'], write: ['iot.edit'], delete: ['iot.delete'] },
  traffic_records: { read: ['analytics.view', 'assets.view'], write: ['iot.edit'], delete: ['iot.delete'] },
  automation_rules: { read: ['automation.view'], write: ['automation.manage'], delete: ['automation.manage'] },
  maintenance_recommendations: { read: ['analytics.view'], write: ['analytics.generate'], delete: ['analytics.generate'] },
};

const SAFE_SELF_PROFILE_FIELDS = new Set(['phone', 'full_name']);

function isPrimitive(val) {
  return val === null || ['string', 'number', 'boolean'].includes(typeof val);
}

function buildMongoFilter(filters = [], Model) {
  const query = {};
  const allowedPaths = new Set(['_id', ...Object.keys(Model.schema.paths)]);
  for (const f of filters) {
    if (!f || typeof f.col !== 'string') continue;
    if (f.col.startsWith('$') || f.col.includes('.')) continue;
    if (f.col === 'password_hash' || f.col === 'token_version') continue;
    const col = f.col === 'id' ? '_id' : f.col;
    if (!allowedPaths.has(col)) continue;

    if (f.op === 'eq') {
      if (!isPrimitive(f.val)) continue;
      if (col === '_id' && f.val && !isValidObjectIdString(String(f.val))) {
        query._id = null;
      } else {
        query[col] = f.val;
      }
    } else if (f.op === 'in') {
      const vals = Array.isArray(f.val) ? f.val.filter(isPrimitive) : [];
      query[col] = { $in: vals };
    } else if (f.op === 'not') {
      if (f.operator === 'is' && f.val === null) {
        query[col] = { $ne: null };
      } else if (f.operator === 'in') {
        let vals = f.val;
        if (typeof vals === 'string') {
          vals = vals
            .replace(/^\(|\)$/g, '')
            .split(',')
            .map((s) => s.trim().replace(/^["']|["']$/g, ''))
            .filter(Boolean);
        }
        query[col] = { $nin: Array.isArray(vals) ? vals.filter(isPrimitive) : [] };
      }
    }
  }
  return query;
}

function combineAnd(a, b) {
  const aKeys = Object.keys(a || {});
  const bKeys = Object.keys(b || {});
  if (!aKeys.length) return b || {};
  if (!bKeys.length) return a || {};
  return { $and: [a, b] };
}

async function buildTableScopeFilter(table, user, scope) {
  if (table === 'notifications') {
    return { profile_id: user.id };
  }

  if (table === 'profiles') {
    if (!hasPermission(user, 'users.view')) {
      return { _id: user.id };
    }
    if (scope.level === 'city') return {};
    if (scope.level === 'zone') {
      const ors = [{ _id: user.id }];
      if (scope.zone_id) ors.push({ zone_id: scope.zone_id });
      if (scope.zone_ward_ids.length) ors.push({ ward_id: { $in: scope.zone_ward_ids } });
      return { $or: ors };
    }
    if (scope.level === 'department') {
      const filter = scope.department_id ? { department_id: scope.department_id } : { _id: user.id };
      if (scope.zone_id) {
        filter.$or = [
          { zone_id: scope.zone_id },
          ...(scope.zone_ward_ids.length ? [{ ward_id: { $in: scope.zone_ward_ids } }] : []),
        ];
      }
      return { $or: [{ _id: user.id }, filter] };
    }
    return { _id: user.id };
  }

  if (scope.level === 'citizen') {
    if (table === 'complaints') return { citizen_profile_id: user.id };
    if (table === 'complaint_feedback') return { citizen_profile_id: user.id };
    if (['departments', 'wards', 'zones', 'organizations'].includes(table)) return {};
    return null;
  }

  if (scope.level === 'city') return {};

  if (['organizations', 'departments'].includes(table)) {
    return {};
  }

  if (table === 'zones') {
    return scope.zone_id ? { _id: scope.zone_id } : {};
  }

  if (table === 'wards') {
    return scope.zone_id ? { zone_id: scope.zone_id } : {};
  }

  const zoneOrs = [];
  if (scope.zone_id) {
    zoneOrs.push({ zone_id: scope.zone_id });
    if (scope.zone_ward_ids.length) {
      zoneOrs.push({ ward_id: { $in: scope.zone_ward_ids } });
    }
  }

  if (['assets', 'iot_devices', 'teams', 'vehicles', 'incidents', 'work_orders', 'complaints'].includes(table)) {
    const clauses = [];
    if (zoneOrs.length) clauses.push({ $or: zoneOrs });
    if (scope.department_id && ['assets', 'teams', 'vehicles', 'incidents', 'work_orders'].includes(table)) {
      clauses.push({ department_id: scope.department_id });
    }
    if (scope.level === 'field') {
      const fieldOrs = [];
      if (scope.team_ids.length) {
        if (table === 'incidents') fieldOrs.push({ assigned_team_id: { $in: scope.team_ids } });
        if (table === 'work_orders') fieldOrs.push({ team_id: { $in: scope.team_ids } });
        if (table === 'teams') fieldOrs.push({ _id: { $in: scope.team_ids } });
        if (table === 'vehicles') fieldOrs.push({ team_id: { $in: scope.team_ids } });
      }
      if (scope.ward_id && ['assets', 'iot_devices', 'incidents', 'work_orders', 'complaints'].includes(table)) {
        fieldOrs.push({ ward_id: scope.ward_id });
      }
      if (scope.department_id && ['assets', 'incidents', 'work_orders'].includes(table)) {
        fieldOrs.push({ department_id: scope.department_id });
      }
      if (table === 'incidents') fieldOrs.push({ reported_by_profile: user.id });
      if (table === 'work_orders') fieldOrs.push({ assigned_profile_id: user.id });
      if (fieldOrs.length) clauses.push({ $or: fieldOrs });
    }
    if (!clauses.length) return {};
    return clauses.length === 1 ? clauses[0] : { $and: clauses };
  }

  if (['environmental_readings', 'traffic_records'].includes(table)) {
    if (scope.zone_ward_ids.length) {
      return { ward_id: { $in: scope.zone_ward_ids } };
    }
    return {};
  }

  if (table === 'sensor_readings') {
    const devScope = await buildTableScopeFilter('iot_devices', user, scope);
    if (!devScope || !Object.keys(devScope).length) return {};
    const devs = await IotDevice.find(devScope).select('_id');
    return { device_id: { $in: devs.map((d) => String(d._id)) } };
  }

  if (table === 'incident_history') {
    const incScope = await buildTableScopeFilter('incidents', user, scope);
    if (!incScope || !Object.keys(incScope).length) return {};
    const incs = await Incident.find(incScope).select('_id');
    return { incident_id: { $in: incs.map((i) => String(i._id)) } };
  }

  if (table === 'maintenance_recommendations') {
    const assetScope = await buildTableScopeFilter('assets', user, scope);
    if (!assetScope || !Object.keys(assetScope).length) return {};
    const assets = await Asset.find(assetScope).select('_id');
    return { asset_id: { $in: assets.map((a) => String(a._id)) } };
  }

  if (table === 'audit_logs') {
    if (scope.level === 'zone' && scope.zone_id) {
      const zoneUsers = await Profile.find({
        $or: [
          { zone_id: scope.zone_id },
          ...(scope.zone_ward_ids.length ? [{ ward_id: { $in: scope.zone_ward_ids } }] : []),
        ],
      }).select('_id');
      return { actor_profile_id: { $in: zoneUsers.map((u) => String(u._id)) } };
    }
    if (scope.level === 'department' && scope.department_id) {
      const deptUsers = await Profile.find({ department_id: scope.department_id }).select('_id');
      return { actor_profile_id: { $in: deptUsers.map((u) => String(u._id)) } };
    }
  }

  return {};
}

async function enrichRelations(table, rows, selectStr = '') {
  if (!selectStr || !rows.length) return rows;

  if (table === 'incidents' && (selectStr.includes('departments(') || selectStr.includes('wards('))) {
    const [depts, wards] = await Promise.all([Department.find(), Ward.find()]);
    const deptMap = new Map(depts.map((d) => [String(d._id), { code: d.code, name: d.name }]));
    const wardMap = new Map(wards.map((w) => [String(w._id), { ward_number: w.ward_number, name: w.name }]));
    return rows.map((r) => ({
      ...r,
      departments: r.department_id ? deptMap.get(r.department_id) ?? null : null,
      wards: r.ward_id ? wardMap.get(r.ward_id) ?? null : null,
    }));
  }

  if (table === 'team_members' && selectStr.includes('profiles(')) {
    const profiles = await Profile.find();
    const pMap = new Map(profiles.map((p) => [String(p._id), { full_name: p.full_name, role: p.role }]));
    return rows.map((r) => ({
      ...r,
      profiles: r.profile_id ? pMap.get(r.profile_id) ?? null : null,
    }));
  }

  if (table === 'asset_dependencies' && selectStr.includes('assets')) {
    const assets = await Asset.find();
    const aMap = new Map(assets.map((a) => [String(a._id), { asset_code: a.asset_code, name: a.name }]));
    return rows.map((r) => ({
      ...r,
      depends_on: r.depends_on_id ? aMap.get(r.depends_on_id) ?? null : null,
      assets: r.asset_id ? aMap.get(r.asset_id) ?? null : null,
    }));
  }

  return rows;
}

async function resolveZoneFromPayload(item, scope) {
  if (item.ward_id && isValidObjectIdString(String(item.ward_id))) {
    const w = await Ward.findById(item.ward_id).select('zone_id');
    if (w?.zone_id) return String(w.zone_id);
  }
  if (scope?.zone_id) return scope.zone_id;
  return item.zone_id || null;
}

router.post('/query/:table', requireAuth, async (req, res) => {
  try {
    const { table } = req.params;
    const Model = TABLE_MODELS[table];
    if (!Model) return res.status(404).json({ error: `Unknown table: ${table}` });

    const {
      action = 'select',
      select = '*',
      filters = [],
      order = null,
      limit = null,
      single = false,
      maybeSingle = false,
      payload = null,
    } = req.body || {};

    const permCfg = TABLE_PERMS[table];
    if (!permCfg) return res.status(403).json({ error: 'Access denied' });

    const scope = await resolveUserScope(req.user);
    scope.user_id = req.user.id;
    const userFilter = buildMongoFilter(Array.isArray(filters) ? filters : [], Model);

    if (action === 'select') {
      // Notifications are always allowed for own user; profile own-row is always allowed;
      // otherwise check table read permission.
      const isSelfProfileQuery =
        table === 'profiles' &&
        String(userFilter._id || '') === req.user.id;

      if (table !== 'notifications' && !isSelfProfileQuery) {
        if (permCfg.read.length && !hasAnyPermission(req.user, permCfg.read)) {
          return res.status(403).json({ error: `Forbidden: missing permission to view ${table}` });
        }
      }

      const scopeFilter = await buildTableScopeFilter(table, req.user, scope);
      if (scopeFilter === null) {
        return res.status(403).json({ error: `Forbidden: citizens cannot access ${table}` });
      }

      const combined = combineAnd(userFilter, scopeFilter);
      let q = Model.find(combined);
      if (order?.col && typeof order.col === 'string' && !order.col.startsWith('$')) {
        q = q.sort({ [order.col === 'id' ? '_id' : order.col]: order.ascending ? 1 : -1 });
      }
      if (limit) {
        q = q.limit(Math.min(500, Math.max(1, Number(limit) || 100)));
      }
      const docs = await q.exec();
      let rows = docs.map((d) => d.toJSON());
      rows = await enrichRelations(table, rows, typeof select === 'string' ? select : '*');

      if (single) {
        if (!rows.length) return res.status(404).json({ error: 'Row not found or outside authorized scope' });
        return res.json({ data: rows[0] });
      }
      if (maybeSingle) {
        return res.json({ data: rows[0] ?? null });
      }
      return res.json({ data: rows });
    }

    if (action === 'insert') {
      if (['profiles', 'audit_logs', 'notifications'].includes(table)) {
        return res.status(403).json({ error: `Direct inserts into ${table} are not permitted` });
      }
      const requiredPerms = permCfg.create || permCfg.write || [];
      if (!requiredPerms.length || !hasAnyPermission(req.user, requiredPerms)) {
        return res.status(403).json({ error: `Forbidden: missing permission to create ${table}` });
      }

      const items = Array.isArray(payload) ? payload : [payload];
      const prepared = [];
      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') {
          return res.status(400).json({ error: 'Invalid insert payload' });
        }
        const doc = { ...rawItem };
        delete doc._id;
        delete doc.id;

        if (table === 'complaints') {
          doc.citizen_profile_id = req.user.id;
          doc.status = 'submitted';
          if (!doc.code) doc.code = await nextCode('complaint', 'CMP');
          doc.zone_id = await resolveZoneFromPayload(doc, scope);
          doc.title = sanitizeText(doc.title, 200);
          if (doc.description) doc.description = sanitizeText(doc.description, 2000);
        } else if (table === 'complaint_feedback') {
          if (!doc.complaint_id || !isValidObjectIdString(String(doc.complaint_id))) {
            return res.status(400).json({ error: 'Valid complaint_id is required' });
          }
          const comp = await Complaint.findById(doc.complaint_id);
          if (!comp || comp.citizen_profile_id !== req.user.id) {
            return res.status(403).json({ error: 'Forbidden: you can only rate your own complaints' });
          }
          doc.citizen_profile_id = req.user.id;
        } else {
          if (scope.zone_id && ['assets', 'iot_devices', 'teams', 'incidents', 'work_orders'].includes(table)) {
            const resolvedZone = await resolveZoneFromPayload(doc, scope);
            if (resolvedZone && resolvedZone !== scope.zone_id) {
              return res.status(403).json({ error: 'Forbidden: cannot create records outside your assigned zone' });
            }
            doc.zone_id = scope.zone_id;
          } else if (['assets', 'iot_devices', 'teams', 'incidents', 'work_orders'].includes(table)) {
            doc.zone_id = await resolveZoneFromPayload(doc, scope);
          }

          if (scope.department_id && ['assets', 'teams', 'incidents', 'work_orders'].includes(table)) {
            if (doc.department_id && doc.department_id !== scope.department_id) {
              return res.status(403).json({ error: 'Forbidden: cannot create records for another department' });
            }
            doc.department_id = scope.department_id;
          }
        }

        prepared.push(doc);
      }

      const created = await Model.insertMany(prepared);
      const json = created.map((d) => d.toJSON());
      await auditLog(req.user.id, `create_${table}`, table, json[0]?.id || null, { count: json.length });
      return res.json({ data: Array.isArray(payload) ? json : json[0] });
    }

    if (action === 'update') {
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ error: 'Invalid update payload' });
      }

      if (table === 'notifications') {
        const scopedFilter = combineAnd(userFilter, { profile_id: req.user.id });
        const safeUpdate = {};
        if (typeof payload.is_read === 'boolean') safeUpdate.is_read = payload.is_read;
        await Model.updateMany(scopedFilter, { $set: safeUpdate });
        const updated = await Model.find(scopedFilter);
        return res.json({ data: updated.map((d) => d.toJSON()) });
      }

      if (table === 'profiles') {
        if (String(userFilter._id || '') !== req.user.id) {
          return res.status(403).json({
            error: 'Forbidden: use User Management endpoints (/api/users) to update other users',
          });
        }
        const safeUpdate = {};
        for (const [k, v] of Object.entries(payload)) {
          if (SAFE_SELF_PROFILE_FIELDS.has(k)) {
            safeUpdate[k] = typeof v === 'string' ? sanitizeText(v, 120) : v;
          }
        }
        if (!Object.keys(safeUpdate).length) {
          return res.status(403).json({ error: 'Forbidden: restricted profile fields cannot be self-modified' });
        }
        await Profile.updateOne({ _id: req.user.id }, { $set: safeUpdate });
        const updated = await Profile.findById(req.user.id);
        return res.json({ data: updated ? [updated.toJSON()] : [] });
      }

      if (!permCfg.write || !permCfg.write.length || !hasAnyPermission(req.user, permCfg.write)) {
        return res.status(403).json({ error: `Forbidden: missing permission to update ${table}` });
      }

      const scopeFilter = await buildTableScopeFilter(table, req.user, scope);
      if (scopeFilter === null) {
        return res.status(403).json({ error: `Forbidden: cannot update ${table}` });
      }

      const targetRows = await Model.find(userFilter);
      if (targetRows.length > 0) {
        const scopedFilter = combineAnd(userFilter, scopeFilter);
        const allowedRows = await Model.find(scopedFilter);
        if (allowedRows.length < targetRows.length) {
          return res.status(403).json({ error: 'Forbidden: target record is outside your authorized scope' });
        }
      }

      const cleanPayload = { ...payload };
      delete cleanPayload._id;
      delete cleanPayload.id;
      if (scope.zone_id && cleanPayload.zone_id && cleanPayload.zone_id !== scope.zone_id) {
        return res.status(403).json({ error: 'Forbidden: cannot move record to another zone' });
      }
      if (scope.department_id && cleanPayload.department_id && cleanPayload.department_id !== scope.department_id) {
        return res.status(403).json({ error: 'Forbidden: cannot move record to another department' });
      }

      const finalFilter = combineAnd(userFilter, scopeFilter);
      await Model.updateMany(finalFilter, { $set: cleanPayload });
      const updated = await Model.find(finalFilter);
      await auditLog(req.user.id, `update_${table}`, table, updated[0] ? String(updated[0]._id) : null, {
        fields: Object.keys(cleanPayload),
      });
      return res.json({ data: updated.map((d) => d.toJSON()) });
    }

    if (action === 'delete') {
      if (!permCfg.delete || !permCfg.delete.length || !hasAnyPermission(req.user, permCfg.delete)) {
        return res.status(403).json({ error: `Forbidden: missing permission to delete from ${table}` });
      }
      const scopeFilter = await buildTableScopeFilter(table, req.user, scope);
      if (scopeFilter === null) {
        return res.status(403).json({ error: `Forbidden: cannot delete from ${table}` });
      }

      const targetRows = await Model.find(userFilter);
      const finalFilter = combineAnd(userFilter, scopeFilter);
      const allowedRows = await Model.find(finalFilter);
      if (targetRows.length > allowedRows.length) {
        return res.status(403).json({ error: 'Forbidden: target record is outside your authorized scope' });
      }

      await Model.deleteMany(finalFilter);
      await auditLog(req.user.id, `delete_${table}`, table, null, { count: allowedRows.length });
      return res.json({ data: null });
    }

    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
