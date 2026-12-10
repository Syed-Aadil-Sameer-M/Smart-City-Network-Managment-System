import { useEffect, useState } from 'react';
import { Users, Truck, ClipboardList, CheckCircle2, PlayCircle, Timer, XCircle } from 'lucide-react';
import { supabase, WorkOrder, Team, Vehicle } from '../lib/supabase';
import { Panel, StatCard, StatusChip, SeverityChip, Loading, ErrorState, EmptyState, DataTable, Modal, Column } from '../components/ui';
import { useAuth } from '../lib/auth';

export function Workforce() {
  const { profile } = useAuth();
  const [wos, setWos] = useState<WorkOrder[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [members, setMembers] = useState<Array<{ id: string; team_id: string; role_in_team: string | null; profiles: { full_name: string; role: string } }>>([]);
  const [selected, setSelected] = useState<WorkOrder | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [w, t, v, m] = await Promise.all([
      supabase.from('work_orders').select('*').order('created_at', { ascending: false }).limit(150),
      supabase.from('teams').select('*').order('name'),
      supabase.from('vehicles').select('*').order('code'),
      supabase.from('team_members').select('id, team_id, role_in_team, profiles(full_name, role)'),
    ]);
    if (w.error) setError(w.error.message);
    setWos(w.data ?? []);
    setTeams(t.data ?? []);
    setVehicles(v.data ?? []);
    setMembers((m.data as never) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const teamName = (id: string | null) => teams.find((t) => t.id === id)?.name ?? '—';
  const teamMembers = (teamId: string | null) => members.filter((m) => m.team_id === teamId);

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

  const active = wos.filter((w) => ['pending', 'assigned', 'in_progress'].includes(w.status));
  const completed = wos.filter((w) => w.status === 'completed');

  const woCols: Column<WorkOrder>[] = [
    { key: 'code', header: 'Code', render: (w) => <span className="font-mono text-xs text-slate-500">{w.code}</span>, sortValue: (w) => w.code },
    { key: 'title', header: 'Task', sortValue: (w) => w.title },
    { key: 'wo_type', header: 'Type', render: (w) => <span className="text-xs capitalize">{w.wo_type}</span> },
    { key: 'priority', header: 'Priority', render: (w) => <SeverityChip level={w.priority} />, sortValue: (w) => w.priority },
    { key: 'status', header: 'Status', render: (w) => <StatusChip status={w.status} />, sortValue: (w) => w.status },
    { key: 'team', header: 'Team', render: (w) => <span className="text-xs">{teamName(w.team_id)}</span> },
    { key: 'due_at', header: 'Due', render: (w) => <span className="text-xs">{w.due_at ? new Date(w.due_at).toLocaleDateString() : '—'}</span>, sortValue: (w) => w.due_at ?? '' },
    { key: 'actions', header: '', render: (w) => ['pending','assigned','in_progress'].includes(w.status)
        ? <button onClick={() => { setSelected(w); setNotes(''); }} className="text-primary-600 hover:underline text-xs font-medium">Act</button>
        : w.status === 'completed' ? <CheckCircle2 size={14} className="text-emerald-500" /> : null },
  ];

  const vehicleCols: Column<Vehicle>[] = [
    { key: 'code', header: 'Code', render: (v) => <span className="font-mono text-xs">{v.code}</span>, sortValue: (v) => v.code },
    { key: 'vehicle_type', header: 'Type', render: (v) => <span className="text-xs capitalize">{v.vehicle_type.replace(/_/g, ' ')}</span> },
    { key: 'team', header: 'Team', render: (v) => <span className="text-xs">{teamName(v.team_id)}</span> },
    { key: 'status', header: 'Status', render: (v) => <StatusChip status={v.status} />, sortValue: (v) => v.status },
    { key: 'capacity_kg', header: 'Capacity', render: (v) => <span className="text-xs">{v.capacity_kg ? `${v.capacity_kg.toLocaleString()} kg` : '—'}</span>, sortValue: (v) => v.capacity_kg ?? 0 },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Field teams" value={teams.length} tone="blue" icon={<Users size={18} />} />
        <StatCard label="Vehicles" value={vehicles.length} tone="cyan" icon={<Truck size={18} />} sub={`${vehicles.filter((v) => v.status === 'available').length} available`} />
        <StatCard label="Active work orders" value={active.length} tone={active.length ? 'amber' : 'green'} icon={<ClipboardList size={18} />} />
        <StatCard label="Completed" value={completed.length} tone="green" icon={<CheckCircle2 size={18} />} />
      </div>

      <div className="grid xl:grid-cols-2 gap-5">
        <Panel title={`Field teams (${teams.length})`}>
          <div className="grid md:grid-cols-2 gap-2.5">
            {teams.map((t) => {
              const mem = teamMembers(t.id);
              return (
                <div key={t.id} className="border border-slate-200 rounded-lg p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm text-slate-800">{t.name}</span>
                    <StatusChip status={t.status} />
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">{t.skills.join(' · ')}</div>
                  {mem.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {mem.slice(0, 4).map((m) => (
                        <span key={m.id} className="text-[10px] bg-slate-100 text-slate-600 rounded px-1.5 py-0.5">
                          {m.profiles?.full_name ?? 'member'}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500 mt-2">
                    {wos.filter((w) => w.team_id === t.id && ['pending','assigned','in_progress'].includes(w.status)).length} active assignments
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel title={`Vehicle fleet (${vehicles.length})`}>
          <DataTable columns={vehicleCols} rows={vehicles} pageSize={10} empty="No vehicles" />
        </Panel>
      </div>

      <Panel title={`Work order queue (${active.length} active / ${completed.length} completed)`}>
        <DataTable columns={woCols} rows={[...active, ...completed]} pageSize={12} empty="No work orders" />
      </Panel>

      {selected && (
        <Modal title={`${selected.code} · ${selected.title}`} onClose={() => setSelected(null)} wide>
          <div className="space-y-4 text-sm">
            <div className="flex gap-2 items-center flex-wrap">
              <StatusChip status={selected.status} /> <SeverityChip level={selected.priority} />
              <span className="text-xs text-slate-500 flex items-center gap-1"><Timer size={12} /> due {selected.due_at ? new Date(selected.due_at).toLocaleString() : '—'}</span>
            </div>

            {selected.status === 'pending' && (
              <div>
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Assign a field team</div>
                <div className="flex flex-wrap gap-2">
                  {teams.filter((t) => t.department_id === selected.department_id).map((t) => (
                    <button key={t.id} onClick={() => assignTeam(selected, t.id)} className="btn-ghost !text-xs !py-1.5">{t.name}</button>
                  ))}
                </div>
              </div>
            )}

            {selected.status === 'assigned' && (
              <button onClick={() => start(selected)} className="btn-primary"><PlayCircle size={15} /> Start work</button>
            )}

            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide block mb-1.5">Completion report</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
                placeholder="Work performed, materials used, outcome..." className="input w-full" />
            </div>

            <div className="bg-primary-50 border border-primary-100 rounded-lg p-3 text-xs text-primary-800 flex items-start gap-2">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              Completion restores asset health, resolves the linked incident and notifies the reporter.
            </div>

            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setSelected(null)}><XCircle size={14} /> Close</button>
              <button className="btn-success" onClick={() => complete(selected)} disabled={busy}>
                <CheckCircle2 size={15} /> {busy ? 'Completing...' : 'Mark completed'}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {active.length === 0 && completed.length === 0 && <EmptyState text="No work orders yet" />}
    </div>
  );
}
