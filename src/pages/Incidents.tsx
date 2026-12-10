import { useEffect, useState, FormEvent } from 'react';
import { supabase, Incident, IncidentHistoryEntry, Team, Asset, Device } from '../lib/supabase';
import { Panel, SeverityChip, StatusChip, Loading, ErrorState, EmptyState, DataTable, Modal, Column } from '../components/ui';
import { useAuth } from '../lib/auth';
import { AlertTriangle, Clock, History, UserCheck } from 'lucide-react';

const TYPES = ['water_leak','water_shortage','power_outage','transformer_fault','streetlight_out','traffic_accident','congestion','road_damage','bin_overflow','illegal_dumping','drainage_block','drainage_overflow','air_pollution','noise_complaint','sensor_anomaly','other'];
const SEVERITIES = ['low','medium','high','critical'];

export function Incidents() {
  const { profile } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [wards, setWards] = useState<Array<{ id: string; ward_number: number; name: string }>>([]);
  const [selected, setSelected] = useState<Incident | null>(null);
  const [history, setHistory] = useState<IncidentHistoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState('active');

  const [form, setForm] = useState({ title: '', description: '', type: 'water_leak', severity: 'medium', asset_id: '', ward_id: '' });

  const load = async () => {
    let query = supabase.from('incidents').select('*').order('created_at', { ascending: false }).limit(100);
    if (statusFilter === 'active') query = query.not('status', 'in', '("resolved","verified","closed")');
    else if (statusFilter !== 'all') query = query.eq('status', statusFilter);
    const { data: inc, error: e1 } = await query;
    if (e1) setError(e1.message);
    setIncidents(inc ?? []);

    const [t, a, d, w] = await Promise.all([
      supabase.from('teams').select('*'),
      supabase.from('assets').select('id, asset_code, name'),
      supabase.from('iot_devices').select('id, device_code, name'),
      supabase.from('wards').select('id, ward_number, name').order('ward_number'),
    ]);
    setTeams(t.data ?? []);
    setAssets((a.data as Asset[]) ?? []);
    setDevices((d.data as Device[]) ?? []);
    setWards(w.data ?? []);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [statusFilter]);

  const openDetail = async (inc: Incident) => {
    setSelected(inc);
    const { data: h } = await supabase
      .from('incident_history')
      .select('*')
      .eq('incident_id', inc.id)
      .order('created_at', { ascending: true });
    setHistory(h ?? []);
  };

  const report = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const asset = assets.find((a) => a.id === form.asset_id) || null;
    const { data: ward, error: wardErr } = await supabase
      .from('wards').select('id').eq('ward_number', Number(form.ward_id || 0)).maybeSingle();
    if (wardErr) setError(wardErr.message);

    const { error: rpcErr } = await supabase.rpc('scnms_report_incident', {
      p_title: form.title,
      p_description: form.description,
      p_type: form.type,
      p_sev: form.severity,
      p_source: 'controller',
      p_asset: asset?.id ?? null,
      p_device: null,
      p_ward: ward?.id ?? null,
      p_lat: null,
      p_lng: null,
      p_actor: profile!.id,
    });
    if (rpcErr) setError(rpcErr.message);
    else setForm({ title: '', description: '', type: 'water_leak', severity: 'medium', asset_id: '', ward_id: '' });
    setBusy(false);
    load();
  };

  const assign = async (inc: Incident, teamId: string) => {
    setError(null);
    const { error: e } = await supabase.rpc('scnms_assign_incident', {
      p_incident: inc.id, p_team: teamId, p_actor: profile!.id,
    });
    if (e) setError(e.message);
    load();
    if (selected?.id === inc.id) openDetail(inc);
  };

  const autoAssign = async (inc: Incident) => {
    setError(null);
    const { error: e } = await supabase.rpc('scnms_auto_assign_team', { p_incident: inc.id });
    if (e) setError(e.message);
    load();
  };

  const verify = async (inc: Incident, rating: number) => {
    setError(null);
    const { error: e } = await supabase
      .from('incidents')
      .update({ status: 'verified', verified_at: new Date().toISOString(), verification_rating: rating })
      .eq('id', inc.id);
    if (e) setError(e.message);
    await supabase.from('incident_history').insert({
      incident_id: inc.id, action: 'verified', actor_profile_id: profile!.id,
      notes: `Verified with rating ${rating}/5`,
    });
    load();
    if (selected?.id === inc.id) openDetail(inc);
  };

  const deptTeams = selected ? teams.filter((t) => t.department_id === selected.department_id) : [];

  const columns: Column<Incident>[] = [
    { key: 'code', header: 'Code', render: (i) => <span className="font-mono text-xs text-slate-500">{i.code}</span>, sortValue: (i) => i.code },
    { key: 'title', header: 'Incident', sortValue: (i) => i.title },
    { key: 'incident_type', header: 'Type', render: (i) => <span className="text-xs capitalize">{i.incident_type.replace(/_/g, ' ')}</span> },
    { key: 'severity', header: 'Severity', render: (i) => <SeverityChip level={i.severity} />, sortValue: (i) => i.severity },
    { key: 'status', header: 'Status', render: (i) => (<span className="flex items-center gap-1.5"><StatusChip status={i.status} />{i.escalation_level > 0 && <span className="text-[10px] text-red-600 font-bold">×{i.escalation_level}</span>}</span>), sortValue: (i) => i.status },
    { key: 'sla', header: 'SLA due', render: (i) => i.sla_due_at ? <span className={`text-xs flex items-center gap-1 ${i.sla_breached ? 'text-red-600 font-semibold' : 'text-slate-600'}`}><Clock size={12} />{new Date(i.sla_due_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span> : '—', sortValue: (i) => i.sla_due_at ?? '' },
    { key: 'actions', header: '', render: (i) => <button onClick={() => openDetail(i)} className="text-primary-600 hover:underline text-xs font-medium">Details</button> },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <Panel title="Report new incident" right={<span className="text-[11px] text-slate-400 hidden md:inline">auto-routes · sets SLA · auto work order for high/critical</span>}>
        <form onSubmit={report} className="grid md:grid-cols-3 gap-3">
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Title" className="input" />
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="input capitalize">
            {TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
          </select>
          <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })} className="input capitalize">
            {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={form.asset_id} onChange={(e) => setForm({ ...form, asset_id: e.target.value })} className="input">
            <option value="">Linked asset (optional)</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.asset_code} - {a.name}</option>)}
          </select>
          <select value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })} className="input">
            <option value="">Ward (optional)</option>
            {wards.map((w) => <option key={w.id} value={w.ward_number}>Ward {w.ward_number} - {w.name}</option>)}
          </select>
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Description" className="input" />
          <button type="submit" disabled={busy} className="btn-primary md:col-span-3">
            <AlertTriangle size={15} /> {busy ? 'Reporting...' : 'Report incident'}
          </button>
        </form>
      </Panel>

      <div className="flex flex-wrap gap-2">
        {['active', 'open', 'assigned', 'escalated', 'resolved', 'verified', 'all'].map((f) => (
          <button key={f} onClick={() => setStatusFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition ${statusFilter === f ? 'bg-primary-600 text-white' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
            {f}
          </button>
        ))}
      </div>

      <Panel title={`Incident register (${incidents.length})`}>
        <DataTable columns={columns} rows={incidents} pageSize={12} empty="No incidents in this view" />
      </Panel>

      {selected && (
        <Modal title={`${selected.code} - ${selected.title}`} onClose={() => setSelected(null)} wide>
          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-4 text-sm">
              <div className="flex gap-2 items-center flex-wrap"><StatusChip status={selected.status} /> <SeverityChip level={selected.severity} /></div>
              <div className="text-xs text-slate-500 flex items-center gap-1.5"><Clock size={12} /> SLA due: {selected.sla_due_at ? new Date(selected.sla_due_at).toLocaleString() : '—'} · source: {selected.source}</div>
              {selected.description && <div className="text-slate-600">{selected.description}</div>}

              {selected.status !== 'resolved' && selected.status !== 'verified' && (
                <div className="border-t border-slate-100 pt-4">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2 flex items-center gap-1.5"><UserCheck size={13} /> Assignment</div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => autoAssign(selected)} className="btn-primary !text-xs !py-1.5">Auto-assign best team</button>
                    {deptTeams.map((t) => (
                      <button key={t.id} onClick={() => assign(selected, t.id)} className="btn-ghost !text-xs !py-1.5">{t.name}</button>
                    ))}
                  </div>
                </div>
              )}

              {selected.status === 'resolved' && (
                <div className="border-t border-slate-100 pt-4">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Verify resolution</div>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((r) => (
                      <button key={r} onClick={() => verify(selected, r)} className="btn-success !text-xs !py-1.5 !px-3">{r} ★</button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3 flex items-center gap-1.5"><History size={13} /> Timeline</div>
              {history.length === 0 ? <EmptyState text="No history" /> : (
                <div className="space-y-0 max-h-72 overflow-y-auto pr-1">
                  {history.map((h) => (
                    <div key={h.id} className="relative border-l-2 border-primary-200 pl-4 pb-4 last:pb-0">
                      <div className="absolute -left-[5px] top-1 w-2 h-2 rounded-full bg-primary-500" />
                      <div className="font-semibold text-xs text-slate-700 capitalize">{h.action.replace(/_/g, ' ')}</div>
                      {h.notes && <div className="text-slate-500 text-xs mt-0.5">{h.notes}</div>}
                      <div className="text-[10px] text-slate-400 mt-0.5">{new Date(h.created_at).toLocaleString()}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
