import { useEffect, useState } from 'react';
import { ClipboardList, CheckCircle2, PlayCircle, Timer } from 'lucide-react';
import { supabase, WorkOrder, Team } from '../lib/supabase';
import { Panel, StatCard, SeverityChip, StatusChip, Loading, ErrorState, EmptyState, DataTable, Modal, Column } from '../components/ui';
import { useAuth } from '../lib/auth';

export function WorkOrders() {
  const { profile } = useAuth();
  const [wos, setWos] = useState<WorkOrder[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [assets, setAssets] = useState<Array<{ id: string; name: string; asset_code: string; health_score: number; status: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<WorkOrder | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('active');

  const load = async () => {
    setLoading(true);
    let q = supabase.from('work_orders').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter === 'active') q = q.in('status', ['pending', 'assigned', 'in_progress']);
    else if (filter !== 'all') q = q.eq('status', filter);
    const { data, error: e } = await q;
    if (e) setError(e.message);
    setWos(data ?? []);
    const [t, a] = await Promise.all([
      supabase.from('teams').select('*'),
      supabase.from('assets').select('id, name, asset_code, health_score, status'),
    ]);
    setTeams(t.data ?? []);
    setAssets(a.data ?? []);
    setLoading(false);
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [filter]);

  const teamName = (id: string | null) => teams.find((t) => t.id === id)?.name ?? '—';
  const assetLabel = (id: string | null) => {
    const a = assets.find((x) => x.id === id);
    return a ? `${a.asset_code}` : '—';
  };

  const complete = async (wo: WorkOrder) => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc('scnms_complete_work_order', {
      p_wo: wo.id, p_notes: notes || null, p_actor: profile!.id,
    });
    if (e) setError(e.message);
    else { setSelected(null); setNotes(''); }
    setBusy(false);
    load();
  };

  const assignTeam = async (wo: WorkOrder, teamId: string) => {
    const { error: e } = await supabase.from('work_orders').update({ team_id: teamId, status: 'assigned' }).eq('id', wo.id);
    if (e) setError(e.message);
    load();
  };

  const start = async (wo: WorkOrder) => {
    const { error: e } = await supabase.from('work_orders').update({ status: 'in_progress' }).eq('id', wo.id);
    if (e) setError(e.message);
    load();
  };

  if (loading) return <Loading />;

  const pending = wos.filter((w) => w.status === 'pending').length;
  const inProg = wos.filter((w) => w.status === 'in_progress').length;
  const done = wos.filter((w) => w.status === 'completed').length;

  const columns: Column<WorkOrder>[] = [
    { key: 'code', header: 'Code', render: (w) => <span className="font-mono text-xs">{w.code}</span>, sortValue: (w) => w.code },
    { key: 'title', header: 'Task', sortValue: (w) => w.title },
    { key: 'wo_type', header: 'Type', render: (w) => <span className="text-xs capitalize">{w.wo_type}</span> },
    { key: 'priority', header: 'Priority', render: (w) => <SeverityChip level={w.priority} />, sortValue: (w) => w.priority },
    { key: 'status', header: 'Status', render: (w) => <StatusChip status={w.status} />, sortValue: (w) => w.status },
    { key: 'team', header: 'Team', render: (w) => <span className="text-xs">{teamName(w.team_id)}</span> },
    { key: 'asset', header: 'Asset', render: (w) => <span className="font-mono text-xs">{assetLabel(w.asset_id)}</span> },
    { key: 'due', header: 'Due', render: (w) => <span className="text-xs">{w.due_at ? new Date(w.due_at).toLocaleDateString() : '—'}</span>, sortValue: (w) => w.due_at ?? '' },
    {
      key: 'actions', header: '',
      render: (w) => ['pending', 'assigned', 'in_progress'].includes(w.status) ? (
        <button className="text-primary-600 hover:underline text-xs font-medium" onClick={() => { setSelected(w); setNotes(''); }}>Act</button>
      ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Pending assignment" value={pending} tone="amber" icon={<Timer size={18} />} />
        <StatCard label="In progress" value={inProg} tone="blue" icon={<PlayCircle size={18} />} />
        <StatCard label="Completed" value={done} tone="green" icon={<CheckCircle2 size={18} />} />
        <StatCard label="Total tracked" value={wos.length} tone="slate" icon={<ClipboardList size={18} />} />
      </div>

      <div className="flex flex-wrap gap-2">
        {['active', 'pending', 'in_progress', 'completed', 'all'].map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition ${filter === f ? 'bg-primary-600 text-white' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
            {f.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      <Panel title="Work order register">
        <DataTable columns={columns} rows={wos} pageSize={12} empty="No work orders in this view" />
      </Panel>

      {selected && (
        <Modal title={`${selected.code} - ${selected.title}`} onClose={() => setSelected(null)} wide>
          <div className="space-y-4 text-sm">
            <div className="flex gap-2">
              <StatusChip status={selected.status} /> <SeverityChip level={selected.priority} />
              <span className="text-xs text-slate-500 self-center">Due {selected.due_at ? new Date(selected.due_at).toLocaleString() : '—'}</span>
            </div>

            {selected.status === 'pending' && (
              <div>
                <div className="text-xs font-semibold text-slate-500 uppercase mb-2">Assign a field team</div>
                <div className="flex flex-wrap gap-2">
                  {teams.filter((t) => t.department_id === selected.department_id).map((t) => (
                    <button key={t.id} onClick={() => assignTeam(selected, t.id)}
                      className="px-3 py-1.5 bg-slate-100 border border-slate-300 rounded-lg text-xs hover:bg-primary-50 hover:border-primary-300 transition">
                      {t.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selected.status === 'assigned' && (
              <button onClick={() => start(selected)} className="btn-primary">
                <PlayCircle size={15} /> Start work
              </button>
            )}

            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1.5">Completion notes</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
                placeholder="Describe the work performed, materials used, outcome..."
                className="input w-full" />
            </div>

            <div className="bg-primary-50 border border-primary-100 rounded-lg p-3 text-xs text-primary-800">
              Completing this work order restores the linked asset's health, resolves the linked incident, and notifies the reporter.
            </div>

            <div className="flex justify-end">
              <button className="btn-success" onClick={() => complete(selected)} disabled={busy}>
                <CheckCircle2 size={15} /> {busy ? 'Completing...' : 'Mark completed'}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {wos.length === 0 && <EmptyState text="Nothing to show" />}
    </div>
  );
}
