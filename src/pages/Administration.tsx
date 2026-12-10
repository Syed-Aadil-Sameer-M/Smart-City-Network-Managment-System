import { useEffect, useState, FormEvent } from 'react';
import { ShieldCheck, UserPlus, Building, MapPin, RadioTower, FileCode2 } from 'lucide-react';
import { supabase, Profile, Department, Ward, AutomationRule } from '../lib/supabase';
import { Panel, StatCard, Loading, ErrorState, DataTable, Modal, Column, StatusChip } from '../components/ui';
import { useAuth } from '../lib/auth';

const ROLES = ['super_admin','commissioner','department_head','operations_controller','field_officer','maintenance_engineer','iot_admin','data_analyst','citizen'];

export function Administration() {
  const { profile } = useAuth();
  const [staff, setStaff] = useState<Profile[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [wards, setWards] = useState<Ward[]>([]);
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [devices, setDevices] = useState<Array<{ id: string; device_code: string; name: string; status: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'staff' | 'departments' | 'wards' | 'rules'>('staff');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [deptOpen, setDeptOpen] = useState(false);
  const [wardOpen, setWardOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [invite, setInvite] = useState({ email: '', password: '', full_name: '', role: 'field_officer', department_id: '', ward_id: '' });
  const [dept, setDept] = useState({ code: '', name: '', contact_email: '', sla_hours_default: 24 });
  const [ward, setWard] = useState({ ward_number: '', name: '', population: '' });

  const load = async () => {
    setLoading(true);
    const [s, d, w, r, dev] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('departments').select('*').order('code'),
      supabase.from('wards').select('*').order('ward_number'),
      supabase.from('automation_rules').select('*').order('name'),
      supabase.from('iot_devices').select('id, device_code, name, status'),
    ]);
    if (s.error) setError(s.error.message);
    setStaff(s.data ?? []);
    setDepartments(d.data ?? []);
    setWards(w.data ?? []);
    setRules(r.data ?? []);
    setDevices(dev.data ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const canManage = profile?.role === 'super_admin' || profile?.role === 'commissioner';

  const createUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error: fnErr } = await supabase.functions.invoke('admin-create-user', {
      body: {
        email: invite.email, password: invite.password, full_name: invite.full_name, role: invite.role,
        department_id: invite.department_id || null, ward_id: invite.ward_id || null,
      },
    });
    if (fnErr || (data && data.error)) {
      setError(fnErr?.message ?? data.error);
    } else {
      setInviteOpen(false);
      setInvite({ email: '', password: '', full_name: '', role: 'field_officer', department_id: '', ward_id: '' });
    }
    setBusy(false);
    load();
  };

  const createDept = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error: e2 } = await supabase.from('departments').insert({
      code: dept.code.toUpperCase(), name: dept.name, contact_email: dept.contact_email || null,
      sla_hours_default: Number(dept.sla_hours_default) || 24,
    });
    if (e2) setError(e2.message);
    else { setDeptOpen(false); setDept({ code: '', name: '', contact_email: '', sla_hours_default: 24 }); }
    setBusy(false);
    load();
  };

  const createWard = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error: e2 } = await supabase.from('wards').insert({
      ward_number: Number(ward.ward_number), name: ward.name, population: ward.population ? Number(ward.population) : null,
    });
    if (e2) setError(e2.message);
    else { setWardOpen(false); setWard({ ward_number: '', name: '', population: '' }); }
    setBusy(false);
    load();
  };

  const toggleRule = async (r: AutomationRule) => {
    await supabase.from('automation_rules').update({ is_active: !r.is_active }).eq('id', r.id);
    load();
  };

  if (loading) return <Loading />;

  const staffCols: Column<Profile>[] = [
    { key: 'full_name', header: 'Name', sortValue: (p) => p.full_name },
    { key: 'email', header: 'Email', render: (p) => <span className="text-xs">{p.email}</span>, sortValue: (p) => p.email },
    { key: 'role', header: 'Role', render: (p) => <span className="text-xs capitalize">{p.role.replace(/_/g, ' ')}</span>, sortValue: (p) => p.role },
    { key: 'department', header: 'Department', render: (p) => <span className="text-xs">{departments.find((d) => d.id === p.department_id)?.code ?? '—'}</span> },
    { key: 'active', header: 'Status', render: (p) => <StatusChip status={p.is_active ? 'active' : 'inactive'} /> },
  ];

  const deptCols: Column<Department>[] = [
    { key: 'code', header: 'Code', render: (d) => <span className="font-mono text-xs font-semibold">{d.code}</span>, sortValue: (d) => d.code },
    { key: 'name', header: 'Department', sortValue: (d) => d.name },
    { key: 'contact', header: 'Contact', render: (d) => <span className="text-xs">{d.contact_email ?? '—'}</span> },
    { key: 'sla', header: 'Default SLA', render: (d) => <span className="text-xs">{d.sla_hours_default}h</span>, sortValue: (d) => d.sla_hours_default },
  ];

  const wardCols: Column<Ward>[] = [
    { key: 'ward_number', header: 'No.', sortValue: (w) => w.ward_number },
    { key: 'name', header: 'Ward', sortValue: (w) => w.name },
    { key: 'population', header: 'Population', render: (w) => (w.population ?? 0).toLocaleString(), sortValue: (w) => w.population ?? 0 },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Registered users" value={staff.length} icon={<UserPlus size={18} />} tone="blue" />
        <StatCard label="Departments" value={departments.length} icon={<Building size={18} />} tone="cyan" />
        <StatCard label="Wards" value={wards.length} icon={<MapPin size={18} />} tone="green" />
        <StatCard label="Automation rules" value={rules.filter((r) => r.is_active).length} icon={<RadioTower size={18} />} tone="amber" />
      </div>

      <div className="flex flex-wrap gap-2">
        {([['staff', 'Users'], ['departments', 'Departments'], ['wards', 'Wards'], ['rules', 'Automation rules']] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${tab === id ? 'bg-primary-600 text-white' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'staff' && (
        <Panel title="User accounts & roles" right={canManage && (
          <button className="btn-primary !py-1.5 !text-xs" onClick={() => setInviteOpen(true)}><UserPlus size={14} /> Add user</button>
        )}>
          <DataTable columns={staffCols} rows={staff} pageSize={12} empty="No users" />
        </Panel>
      )}

      {tab === 'departments' && (
        <Panel title="Departments" right={canManage && (
          <button className="btn-primary !py-1.5 !text-xs" onClick={() => setDeptOpen(true)}><Building size={14} /> Add department</button>
        )}>
          <DataTable columns={deptCols} rows={departments} pageSize={10} empty="No departments" />
        </Panel>
      )}

      {tab === 'wards' && (
        <Panel title="City wards" right={canManage && (
          <button className="btn-primary !py-1.5 !text-xs" onClick={() => setWardOpen(true)}><MapPin size={14} /> Add ward</button>
        )}>
          <DataTable columns={wardCols} rows={wards} pageSize={10} empty="No wards" />
        </Panel>
      )}

      {tab === 'rules' && (
        <Panel title="Event-driven automation rules">
          <div className="space-y-2.5">
            {rules.map((r) => (
              <div key={r.id} className="border border-slate-200 rounded-lg p-3.5 flex items-start justify-between gap-4">
                <div>
                  <div className="font-medium text-sm text-slate-800">{r.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{r.description}</div>
                  <div className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1.5">
                    <FileCode2 size={11} /> trigger: {r.event_type} · actions: {r.actions.map((a) => (a as { action: string }).action).join(', ')}
                  </div>
                </div>
                <button onClick={() => toggleRule(r)} disabled={!canManage}
                  className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${r.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'} disabled:opacity-50`}>
                  {r.is_active ? 'active' : 'inactive'}
                </button>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {inviteOpen && (
        <Modal title="Create staff user" onClose={() => setInviteOpen(false)} wide>
          <form onSubmit={createUser} className="grid md:grid-cols-2 gap-3 text-sm">
            <input required type="email" placeholder="Email" className="input" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
            <input required type="password" placeholder="Temporary password (min 6 chars)" className="input" value={invite.password} onChange={(e) => setInvite({ ...invite, password: e.target.value })} />
            <input required placeholder="Full name" className="input" value={invite.full_name} onChange={(e) => setInvite({ ...invite, full_name: e.target.value })} />
            <select className="input capitalize" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
            </select>
            <select className="input" value={invite.department_id} onChange={(e) => setInvite({ ...invite, department_id: e.target.value })}>
              <option value="">Department (optional)</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select className="input" value={invite.ward_id} onChange={(e) => setInvite({ ...invite, ward_id: e.target.value })}>
              <option value="">Ward (optional)</option>
              {wards.map((w) => <option key={w.id} value={w.id}>Ward {w.ward_number} - {w.name}</option>)}
            </select>
            <div className="md:col-span-2 flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setInviteOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Creating...' : 'Create user'}</button>
            </div>
          </form>
        </Modal>
      )}

      {deptOpen && (
        <Modal title="Add department" onClose={() => setDeptOpen(false)}>
          <form onSubmit={createDept} className="space-y-3 text-sm">
            <input required placeholder="Code (e.g. FSD)" className="input w-full" value={dept.code} onChange={(e) => setDept({ ...dept, code: e.target.value })} />
            <input required placeholder="Department name" className="input w-full" value={dept.name} onChange={(e) => setDept({ ...dept, name: e.target.value })} />
            <input type="email" placeholder="Contact email" className="input w-full" value={dept.contact_email} onChange={(e) => setDept({ ...dept, contact_email: e.target.value })} />
            <input type="number" min={1} placeholder="Default SLA hours" className="input w-full" value={dept.sla_hours_default} onChange={(e) => setDept({ ...dept, sla_hours_default: Number(e.target.value) })} />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setDeptOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Create'}</button>
            </div>
          </form>
        </Modal>
      )}

      {wardOpen && (
        <Modal title="Add ward" onClose={() => setWardOpen(false)}>
          <form onSubmit={createWard} className="space-y-3 text-sm">
            <input required type="number" min={1} placeholder="Ward number" className="input w-full" value={ward.ward_number} onChange={(e) => setWard({ ...ward, ward_number: e.target.value })} />
            <input required placeholder="Ward name" className="input w-full" value={ward.name} onChange={(e) => setWard({ ...ward, name: e.target.value })} />
            <input type="number" min={0} placeholder="Population" className="input w-full" value={ward.population} onChange={(e) => setWard({ ...ward, population: e.target.value })} />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setWardOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Create'}</button>
            </div>
          </form>
        </Modal>
      )}

      <Panel title="System">
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <ShieldCheck size={14} className="text-emerald-500" />
          {devices.length} IoT devices registered · engine functions operating · audit logging active
        </div>
      </Panel>
    </div>
  );
}
