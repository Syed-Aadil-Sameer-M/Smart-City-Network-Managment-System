import express from 'express';
import {
  Asset,
  Department,
  Profile,
  TABLE_MODELS,
  Ward,
  nextCode,
} from '../models/index.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

function buildMongoFilter(filters = []) {
  const query = {};
  for (const f of filters) {
    if (!f || !f.col) continue;
    const col = f.col === 'id' ? '_id' : f.col;
    if (f.op === 'eq') {
      query[col] = f.val;
    } else if (f.op === 'in') {
      query[col] = { $in: Array.isArray(f.val) ? f.val : [] };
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
        query[col] = { $nin: Array.isArray(vals) ? vals : [] };
      }
    }
  }
  return query;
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

    if (action === 'select') {
      const mongoFilter = buildMongoFilter(filters);
      let q = Model.find(mongoFilter);
      if (order?.col) {
        q = q.sort({ [order.col === 'id' ? '_id' : order.col]: order.ascending ? 1 : -1 });
      }
      if (limit) {
        q = q.limit(Number(limit));
      }
      const docs = await q.exec();
      let rows = docs.map((d) => d.toJSON());
      rows = await enrichRelations(table, rows, select);

      if (single) {
        if (!rows.length) return res.status(404).json({ error: 'Row not found' });
        return res.json({ data: rows[0] });
      }
      if (maybeSingle) {
        return res.json({ data: rows[0] ?? null });
      }
      return res.json({ data: rows });
    }

    if (action === 'insert') {
      const items = Array.isArray(payload) ? payload : [payload];
      const prepared = [];
      for (const item of items) {
        const doc = { ...item };
        if (table === 'complaints' && !doc.code) {
          doc.code = await nextCode('complaint', 'CMP');
        }
        prepared.push(doc);
      }
      const created = await Model.insertMany(prepared);
      const json = created.map((d) => d.toJSON());
      return res.json({ data: Array.isArray(payload) ? json : json[0] });
    }

    if (action === 'update') {
      const mongoFilter = buildMongoFilter(filters);
      await Model.updateMany(mongoFilter, { $set: payload });
      const updated = await Model.find(mongoFilter);
      return res.json({ data: updated.map((d) => d.toJSON()) });
    }

    if (action === 'delete') {
      const mongoFilter = buildMongoFilter(filters);
      await Model.deleteMany(mongoFilter);
      return res.json({ data: null });
    }

    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
