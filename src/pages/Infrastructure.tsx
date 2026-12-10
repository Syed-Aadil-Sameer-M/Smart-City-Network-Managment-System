import { useEffect, useState, FormEvent } from 'react';
import { supabase, Asset } from '../lib/supabase';
import { Panel, StatusChip, Loading, ErrorState, EmptyState, DataTable, Column } from '../components/ui';
import { useAuth } from '../lib/auth';
import { Plus, Network, Wrench, Gauge } from 'lucide-react';

const TYPES = ['road','pipeline','transformer','streetlight','drainage','water_tank','traffic_signal','smart_bin','pump_station','sensor_gateway'];
const CATEGORIES = ['water','electricity','traffic','waste','environment','public_works'];

export function Infrastructure() {
  const { isStaff, profile } = useAuth();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [wards, setWards] = useState<Array<{ id: string; ward_number: number; name: string }>>([]);
  const [selected, setSelected] = useState<Asset | null>(null);
  const [deps, setDeps] = useState<Array<{ depends_on: { asset_code: string; name: string }; dependency_type: string }>>([]);
  const [dependents, setDependents] = useState<Array<{ assets: { asset_code: string; name: string } }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState({ asset_code: '', name: '', asset_type: 'pipeline', category: 'water', ward_id: '', criticality: 'medium' });

  const load = async () => {
    const { data, error: e } = await supabase.from('assets').select('*').order('asset_code');
    if (e) setError(e.message);
    setAssets(data ?? []);
    const { data: w } = await supabase.from('wards').select('id, ward_number, name').order('ward_number');
    setWards(w ?? []);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const openDetail = async (a: Asset) => {
    setSelected(a);
    const { data: d1 } = await supabase.from('asset_dependencies').select('depends_on:assets!asset_dependencies_depends_on_id_fkey(asset_code, name), dependency_type').eq('asset_id', a.id);
    const { data: d2 } = await supabase.from('asset_dependencies').select('assets!asset_dependencies_asset_id_fkey(asset_code, name)').eq('depends_on_id', a.id);
    setDeps((d1 as never) ?? []);
    setDependents((d2 as never) ?? []);
  };

  const addAsset = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: insErr } = await supabase.from('assets').insert({
      asset_code: form.asset_code,
      name: form.name,
      asset_type: form.asset_type,
      category: form.category,
      ward_id: form.ward_id || null,
      criticality: form.criticality,
    });
    if (insErr) setError(insErr.message);
    else setForm({ asset_code: '', name: '', asset_type: 'pipeline', category: 'water', ward_id: '', criticality: 'medium' });
    setBusy(false);
    load();
  };

  const visible = filter
    ? assets.filter((a) => a.asset_type === filter || a.category === filter)
    : assets;

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <Panel title="Register new asset">
        <form onSubmit={addAsset} className="grid md:grid-cols-4 gap-3">
          <input required placeholder="Asset code (e.g. PIPE-MYS-010)" value={form.asset_code}
            onChange={(e) => setForm({ ...form, asset_code: e.target.value })} className="input" />
          <input required placeholder="Name" value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} className="input md:col-span-2" />
          <select value={form.asset_type} onChange={(e) => setForm({ ...form, asset_type: e.target.value })} className="input capitalize">
            {TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
          </select>
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="input capitalize">
            {CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}
          </select>
          <select value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })} className="input">
            <option value="">Ward</option>
            {wards.map((w) => <option key={w.id} value={w.id}>Ward {w.ward_number}</option>)}
          </select>
          <select value={form.criticality} onChange={(e) => setForm({ ...form, criticality: e.target.value })} className="input capitalize">
            {['low','medium','high','critical'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button type="submit" disabled={busy || !profile} className="btn-primary">
            <Plus size={15} /> {busy ? 'Saving...' : 'Add asset'}
          </button>
        </form>
      </Panel>

      <div className="flex flex-wrap gap-2 text-sm">
        <button onClick={() => setFilter('')}
          className={`px-3 py-1.5 rounded border ${!filter ? 'bg-blue-600 text-white border-blue-600' : 'bg-white border-slate-300'}`}>All</button>
        {CATEGORIES.map((c) => (
          <button key={c} onClick={() => setFilter(c)}
            className={`px-3 py-1.5 rounded border ${filter === c ? 'bg-blue-600 text-white border-blue-600' : 'bg-white border-slate-300'}`}>
            {c.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      <Panel title={`Infrastructure asset registry (${visible.length})`}>
        <DataTable
          columns={[
            { key: 'asset_code', header: 'Code', render: (a) => <span className="font-mono text-xs text-slate-500">{a.asset_code}</span>, sortValue: (a) => a.asset_code },
            { key: 'name', header: 'Asset', sortValue: (a) => a.name },
            { key: 'asset_type', header: 'Type', render: (a) => <span className="text-xs capitalize">{a.asset_type.replace(/_/g, ' ')}</span> },
            { key: 'status', header: 'Status', render: (a) => <StatusChip status={a.status} />, sortValue: (a) => a.status },
            { key: 'health_score', header: 'Health', render: (a) => (
                <div className="flex items-center gap-2">
                  <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${a.health_score < 40 ? 'bg-red-500' : a.health_score < 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                      style={{ width: `${a.health_score}%` }} />
                  </div>
                  <span className={`text-xs font-semibold ${a.health_score < 40 ? 'text-red-600' : a.health_score < 70 ? 'text-amber-600' : 'text-emerald-600'}`}>{a.health_score}%</span>
                </div>
              ), sortValue: (a) => a.health_score },
            { key: 'criticality', header: 'Criticality', render: (a) => <span className="text-xs capitalize">{a.criticality}</span> },
            { key: 'actions', header: '', render: (a) => <button onClick={() => openDetail(a)} className="text-primary-600 hover:underline text-xs font-medium">Details</button> },
          ]}
          rows={visible} pageSize={12} empty="No assets registered"
        />
      </Panel>

      {selected && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => setSelected(null)} />
          <div className="relative bg-white rounded-xl shadow-pop w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-fade-in">
            <div className="panel-header sticky top-0 bg-white z-10">
              <h3 className="panel-title">{selected.asset_code} · {selected.name}</h3>
              <button onClick={() => setSelected(null)} className="text-xs text-slate-500 hover:text-slate-700">close</button>
            </div>
            <div className="p-5 grid md:grid-cols-2 gap-6 text-sm">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2"><StatusChip status={selected.status} /></div>
                <div className="flex items-center gap-2">
                  <Gauge size={14} className="text-slate-400" /> Health: <strong>{selected.health_score}%</strong>
                </div>
                <div className="text-slate-600">Criticality: <strong className="capitalize">{selected.criticality}</strong></div>
                <div className="text-slate-600 flex items-center gap-1.5">
                  <Wrench size={13} className="text-slate-400" /> Last maintenance: {selected.last_maintenance_at ? new Date(selected.last_maintenance_at).toLocaleDateString() : 'never'}
                </div>
                <div className="text-slate-600">Next due: {selected.next_maintenance_due ?? 'not scheduled'}</div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2 flex items-center gap-1.5"><Network size={13} /> Depends on</div>
                {deps.length === 0 ? <EmptyState text="No upstream dependencies" /> : (
                  <ul className="text-sm space-y-1.5">
                    {deps.map((d, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-primary-400" />
                        {d.depends_on.asset_code} · {d.depends_on.name}
                        <span className="text-slate-400 text-[11px]">({d.dependency_type.replace(/_/g, ' ')})</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mt-4 mb-2">Feeds / powers</div>
                {dependents.length === 0 ? <EmptyState text="Nothing depends on this asset" /> : (
                  <ul className="text-sm space-y-1.5">
                    {dependents.map((d, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                        {d.assets.asset_code} · {d.assets.name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
