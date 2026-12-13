import { useCallback, useEffect, useMemo, useState, FormEvent } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Building,
  MapPin,
  FileCode2,
  Eye,
  Edit3,
  UserCog,
  Compass,
  Building2,
  Power,
  KeyRound,
  Lock,
  Layers,
  Network,
  Search,
  CheckCircle2,
  LogOut,
} from 'lucide-react';
import {
  supabase,
  usersApi,
  orgApi,
  Profile,
  Department,
  Ward,
  AutomationRule,
  Organization,
  Zone,
  Team,
  AuditLog,
} from '../lib/supabase';
import {
  Panel,
  StatCard,
  Loading,
  ErrorState,
  DataTable,
  Modal,
  Column,
  StatusChip,
} from '../components/ui';
import { useAuth } from '../lib/auth';
import {
  PERMISSION_GROUPS,
  ROLE_LABELS,
  ROLES,
  canManageTargetRoleClient,
} from '../lib/rbac';

type AdminTab = 'staff' | 'hierarchy' | 'departments' | 'wards' | 'rules';

interface UserDetailBundle {
  user: Profile;
  organization: Organization | null;
  zone: Zone | null;
  department: Department | null;
  ward: Ward | null;
  role_default_permissions: string[];
  active_sessions: number;
  recent_audit_logs: AuditLog[];
}

export function Administration() {
  const { profile, hasPermission } = useAuth();
  const [staff, setStaff] = useState<Profile[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [wards, setWards] = useState<Ward[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [rolePermDefaults, setRolePermDefaults] = useState<Record<string, string[]>>({});
  const [devicesCount, setDevicesCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>('staff');
  const [busy, setBusy] = useState(false);

  // Filters on user table
  const [searchText, setSearchText] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Create modals
  const [createOpen, setCreateOpen] = useState(false);
  const [deptOpen, setDeptOpen] = useState(false);
  const [wardOpen, setWardOpen] = useState(false);
  const [zoneOpen, setZoneOpen] = useState(false);

  const [createForm, setCreateForm] = useState({
    full_name: '',
    username: '',
    email: '',
    phone: '',
    password: '',
    role: 'field_officer',
    designation: '',
    zone_id: profile?.zone_id || '',
    department_id: '',
    ward_id: '',
    status: 'active',
  });
  const [deptForm, setDeptForm] = useState({ code: '', name: '', contact_email: '', sla_hours_default: 24 });
  const [wardForm, setWardForm] = useState({ ward_number: '', name: '', population: '', zone_id: '' });
  const [zoneForm, setZoneForm] = useState({ code: '', name: '', description: '' });

  // User action modals
  const [detailBundle, setDetailBundle] = useState<UserDetailBundle | null>(null);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [editForm, setEditForm] = useState({ full_name: '', username: '', email: '', phone: '', designation: '', ward_id: '' });

  const [roleTarget, setRoleTarget] = useState<Profile | null>(null);
  const [roleValue, setRoleValue] = useState('');
  const [designationValue, setDesignationValue] = useState('');

  const [zoneTarget, setZoneTarget] = useState<Profile | null>(null);
  const [zoneValue, setZoneValue] = useState('');
  const [zoneWardValue, setZoneWardValue] = useState('');

  const [deptTarget, setDeptTarget] = useState<Profile | null>(null);
  const [deptValue, setDeptValue] = useState('');

  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const [permTarget, setPermTarget] = useState<Profile | null>(null);
  const [grantedPerms, setGrantedPerms] = useState<string[]>([]);
  const [revokedPerms, setRevokedPerms] = useState<string[]>([]);

  const canViewUsers = hasPermission('users.view');
  const canCreateUsers = hasPermission('users.create');
  const canEditUsers = hasPermission('users.edit');
  const canAssignRole = hasPermission('users.assign_role');
  const canAssignScope = hasPermission('users.assign_scope');
  const canActivateUsers = hasPermission('users.activate') || hasPermission('users.approve');
  const canResetPasswords = hasPermission('users.reset_password');
  const canManagePermissions = hasPermission('users.manage_permissions');
  const canManageZones = hasPermission('zones.manage');
  const canManageDepts = hasPermission('departments.manage');
  const canManageWards = hasPermission('wards.manage');
  const canManageAutomation = hasPermission('automation.manage');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    const [hierRes, rulesRes, devRes, metaRes] = await Promise.all([
      orgApi.hierarchy(),
      hasPermission('automation.view')
        ? supabase.from('automation_rules').select('*').order('name')
        : Promise.resolve({ data: [], error: null }),
      hasPermission('iot.view')
        ? supabase.from('iot_devices').select('id')
        : Promise.resolve({ data: [], error: null }),
      usersApi.meta(),
    ]);

    if (hierRes.error) setError(hierRes.error.message);
    if (hierRes.data) {
      setOrganizations(hierRes.data.organizations ?? []);
      setZones(hierRes.data.zones ?? []);
      setWards(hierRes.data.wards ?? []);
      setDepartments(hierRes.data.departments ?? []);
      setTeams(hierRes.data.teams ?? []);
    }
    setRules((rulesRes.data as AutomationRule[]) ?? []);
    setDevicesCount((devRes.data ?? []).length);
    if (metaRes.data?.role_permissions) {
      setRolePermDefaults(metaRes.data.role_permissions);
    }

    if (canViewUsers) {
      const usersRes = await usersApi.list();
      if (usersRes.error) setError(usersRes.error.message);
      setStaff(usersRes.data ?? []);
    } else {
      setStaff([]);
      if (tab === 'staff') setTab('hierarchy');
    }

    setLoading(false);
  }, [canViewUsers, hasPermission, tab]);

  useEffect(() => {
    load();
  }, [load]);

  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const wardMap = useMemo(() => new Map(wards.map((w) => [w.id, w])), [wards]);

  const filteredStaff = useMemo(() => {
    return staff.filter((u) => {
      const st = u.status ?? (u.is_active ? 'active' : 'suspended');
      if (roleFilter && u.role !== roleFilter) return false;
      if (zoneFilter && (u.zone_id ?? '') !== zoneFilter) return false;
      if (statusFilter && st !== statusFilter) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const hay = `${u.full_name} ${u.username ?? ''} ${u.email} ${u.user_code ?? ''} ${u.designation ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [staff, roleFilter, zoneFilter, statusFilter, searchText]);

  const pendingCount = useMemo(
    () => staff.filter((u) => (u.status ?? (u.is_active ? 'active' : 'suspended')) === 'pending').length,
    [staff]
  );

  const assignableRoles = useMemo(
    () => ROLES.filter((r) => canManageTargetRoleClient(profile?.role || '', r)),
    [profile?.role]
  );

  const showSuccess = (msg: string) => {
    setNotice(msg);
    setError(null);
  };

  // Action handlers
  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await usersApi.create({
      ...createForm,
      zone_id: createForm.zone_id || null,
      department_id: createForm.department_id || null,
      ward_id: createForm.ward_id || null,
    });
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setCreateOpen(false);
    setCreateForm({
      full_name: '',
      username: '',
      email: '',
      phone: '',
      password: '',
      role: 'field_officer',
      designation: '',
      zone_id: profile?.zone_id || '',
      department_id: '',
      ward_id: '',
      status: 'active',
    });
    showSuccess('User account created successfully.');
    load();
  };

  const openDetails = async (u: Profile) => {
    setError(null);
    const res = await usersApi.details(u.id);
    if (res.error || !res.data) {
      setError(res.error?.message || 'Unable to load user details');
      return;
    }
    setDetailBundle(res.data);
  };

  const openEdit = (u: Profile) => {
    setEditingUser(u);
    setEditForm({
      full_name: u.full_name,
      username: u.username ?? '',
      email: u.email,
      phone: u.phone ?? '',
      designation: u.designation ?? '',
      ward_id: u.ward_id ?? '',
    });
  };

  const handleEditUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setBusy(true);
    setError(null);
    const res = await usersApi.edit(editingUser.id, {
      ...editForm,
      ward_id: editForm.ward_id || null,
    });
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setEditingUser(null);
    showSuccess(`Updated profile for ${editForm.full_name}.`);
    load();
  };

  const openAssignRole = (u: Profile) => {
    setRoleTarget(u);
    setRoleValue(u.role);
    setDesignationValue(u.designation ?? '');
  };

  const handleAssignRole = async (e: FormEvent) => {
    e.preventDefault();
    if (!roleTarget) return;
    setBusy(true);
    setError(null);
    const res = await usersApi.assignRole(roleTarget.id, roleValue, designationValue);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setRoleTarget(null);
    showSuccess(`Assigned role ${ROLE_LABELS[roleValue as keyof typeof ROLE_LABELS] ?? roleValue}.`);
    load();
  };

  const openAssignZone = (u: Profile) => {
    setZoneTarget(u);
    setZoneValue(u.zone_id ?? '');
    setZoneWardValue(u.ward_id ?? '');
  };

  const handleAssignZone = async (e: FormEvent) => {
    e.preventDefault();
    if (!zoneTarget) return;
    setBusy(true);
    setError(null);
    const res = await usersApi.assignZone(zoneTarget.id, zoneValue || null, zoneWardValue || null);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setZoneTarget(null);
    showSuccess(`Updated zone assignment for ${zoneTarget.full_name}.`);
    load();
  };

  const openAssignDept = (u: Profile) => {
    setDeptTarget(u);
    setDeptValue(u.department_id ?? '');
  };

  const handleAssignDept = async (e: FormEvent) => {
    e.preventDefault();
    if (!deptTarget) return;
    setBusy(true);
    setError(null);
    const res = await usersApi.assignDepartment(deptTarget.id, deptValue || null);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setDeptTarget(null);
    showSuccess(`Updated department assignment for ${deptTarget.full_name}.`);
    load();
  };

  const handleToggleStatus = async (u: Profile) => {
    const currentStatus = u.status ?? (u.is_active ? 'active' : 'suspended');
    const nextStatus = currentStatus === 'active' ? 'suspended' : 'active';
    setBusy(true);
    setError(null);
    const res = await usersApi.updateStatus(u.id, nextStatus);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    showSuccess(
      nextStatus === 'active'
        ? `Account activated for ${u.full_name}.`
        : `Account deactivated & sessions revoked for ${u.full_name}.`
    );
    load();
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true);
    setError(null);
    const res = await usersApi.resetPassword(resetTarget.id, resetPasswordVal);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setResetTarget(null);
    setResetPasswordVal('');
    showSuccess(`Password reset & active sessions revoked for ${resetTarget.full_name}.`);
    load();
  };

  const openManagePermissions = (u: Profile) => {
    setPermTarget(u);
    setGrantedPerms(u.permissions_override?.granted ?? []);
    setRevokedPerms(u.permissions_override?.revoked ?? []);
  };

  const togglePermissionCheckbox = (perm: string) => {
    if (!permTarget) return;
    const roleDefaults = new Set(rolePermDefaults[permTarget.role] ?? []);
    const isDefault = roleDefaults.has(perm);
    const currentlyGranted = grantedPerms.includes(perm);
    const currentlyRevoked = revokedPerms.includes(perm);
    const isEffectivelyOn = (isDefault && !currentlyRevoked) || currentlyGranted;

    if (isEffectivelyOn) {
      // Turn off
      setGrantedPerms((prev) => prev.filter((p) => p !== perm));
      if (isDefault) {
        setRevokedPerms((prev) => (prev.includes(perm) ? prev : [...prev, perm]));
      }
    } else {
      // Turn on
      setRevokedPerms((prev) => prev.filter((p) => p !== perm));
      if (!isDefault) {
        setGrantedPerms((prev) => (prev.includes(perm) ? prev : [...prev, perm]));
      }
    }
  };

  const handleSavePermissions = async (e: FormEvent) => {
    e.preventDefault();
    if (!permTarget) return;
    setBusy(true);
    setError(null);
    const res = await usersApi.managePermissions(permTarget.id, grantedPerms, revokedPerms);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setPermTarget(null);
    showSuccess(`Updated permissions for ${permTarget.full_name}.`);
    load();
  };

  const handleRevokeSessions = async (u: Profile) => {
    setBusy(true);
    const res = await usersApi.revokeSessions(u.id);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    showSuccess(`All active sessions revoked for ${u.full_name}.`);
    openDetails(u);
  };

  const createDept = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error: e2 } = await supabase.from('departments').insert({
      code: deptForm.code.toUpperCase(),
      name: deptForm.name,
      contact_email: deptForm.contact_email || null,
      sla_hours_default: Number(deptForm.sla_hours_default) || 24,
    });
    if (e2) setError(e2.message);
    else {
      setDeptOpen(false);
      setDeptForm({ code: '', name: '', contact_email: '', sla_hours_default: 24 });
      showSuccess('Department created.');
    }
    setBusy(false);
    load();
  };

  const createWard = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error: e2 } = await supabase.from('wards').insert({
      ward_number: Number(wardForm.ward_number),
      name: wardForm.name,
      population: wardForm.population ? Number(wardForm.population) : null,
      zone_id: wardForm.zone_id || null,
    });
    if (e2) setError(e2.message);
    else {
      setWardOpen(false);
      setWardForm({ ward_number: '', name: '', population: '', zone_id: '' });
      showSuccess('Ward created.');
    }
    setBusy(false);
    load();
  };

  const createZone = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await orgApi.createZone(zoneForm);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setZoneOpen(false);
    setZoneForm({ code: '', name: '', description: '' });
    showSuccess('Zone created.');
    load();
  };

  const toggleRule = async (r: AutomationRule) => {
    await supabase.from('automation_rules').update({ is_active: !r.is_active }).eq('id', r.id);
    load();
  };

  if (loading) return <Loading />;

  const staffCols: Column<Profile>[] = [
    {
      key: 'full_name',
      header: 'User',
      sortValue: (p) => p.full_name,
      render: (p) => (
        <div>
          <div className="font-medium text-slate-800 text-xs">{p.full_name}</div>
          <div className="text-[11px] text-slate-400 font-mono">
            @{p.username ?? 'user'} · {p.email}
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role & Designation',
      sortValue: (p) => p.role,
      render: (p) => (
        <div>
          <div className="text-xs font-medium text-slate-700">{ROLE_LABELS[p.role] ?? p.role}</div>
          {p.designation && <div className="text-[11px] text-slate-400">{p.designation}</div>}
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Zone / Dept / Ward',
      render: (p) => {
        const z = p.zone_id ? zoneMap.get(p.zone_id) : null;
        const d = p.department_id ? deptMap.get(p.department_id) : null;
        const w = p.ward_id ? wardMap.get(p.ward_id) : null;
        return (
          <div className="text-[11px] text-slate-600 space-y-0.5">
            <div>Zone: <span className="font-medium">{z ? z.code : 'City-wide'}</span></div>
            <div>Dept: <span className="font-medium">{d ? d.code : '—'}</span>{w ? ` · W${w.ward_number}` : ''}</div>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (p) => p.status ?? (p.is_active ? 'active' : 'suspended'),
      render: (p) => <StatusChip status={p.status ?? (p.is_active ? 'active' : 'suspended')} />,
    },
    {
      key: 'actions',
      header: 'Management Actions',
      render: (p) => {
        const st = p.status ?? (p.is_active ? 'active' : 'suspended');
        const isSelf = p.id === profile?.id;
        const manageable = canManageTargetRoleClient(profile?.role || '', p.role);
        return (
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => openDetails(p)}
              title="View User Details"
              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] text-slate-700 inline-flex items-center gap-1"
            >
              <Eye size={11} /> View
            </button>
            {canEditUsers && (isSelf || manageable) && (
              <button
                type="button"
                onClick={() => openEdit(p)}
                title="Edit User"
                className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] text-slate-700 inline-flex items-center gap-1"
              >
                <Edit3 size={11} /> Edit
              </button>
            )}
            {canAssignRole && !isSelf && manageable && (
              <button
                type="button"
                onClick={() => openAssignRole(p)}
                title="Assign Role"
                className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-primary-50 hover:border-primary-200 text-[11px] text-primary-700 inline-flex items-center gap-1"
              >
                <UserCog size={11} /> Role
              </button>
            )}
            {canAssignScope && !isSelf && manageable && (
              <>
                <button
                  type="button"
                  onClick={() => openAssignZone(p)}
                  title="Assign Zone"
                  className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-cyan-50 hover:border-cyan-200 text-[11px] text-cyan-700 inline-flex items-center gap-1"
                >
                  <Compass size={11} /> Zone
                </button>
                <button
                  type="button"
                  onClick={() => openAssignDept(p)}
                  title="Assign Department"
                  className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-200 text-[11px] text-indigo-700 inline-flex items-center gap-1"
                >
                  <Building2 size={11} /> Dept
                </button>
              </>
            )}
            {canActivateUsers && !isSelf && manageable && (
              <button
                type="button"
                onClick={() => handleToggleStatus(p)}
                title={st === 'active' ? 'Deactivate Account' : 'Activate / Approve Account'}
                className={`px-2 py-1 rounded border text-[11px] inline-flex items-center gap-1 ${
                  st === 'active'
                    ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                <Power size={11} /> {st === 'pending' ? 'Approve' : st === 'active' ? 'Deactivate' : 'Activate'}
              </button>
            )}
            {canResetPasswords && (isSelf || manageable) && (
              <button
                type="button"
                onClick={() => {
                  setResetTarget(p);
                  setResetPasswordVal('');
                }}
                title="Reset Password"
                className="px-2 py-1 rounded border border-amber-200 bg-amber-50 hover:bg-amber-100 text-[11px] text-amber-800 inline-flex items-center gap-1"
              >
                <KeyRound size={11} /> Reset PW
              </button>
            )}
            {canManagePermissions && !isSelf && manageable && (
              <button
                type="button"
                onClick={() => openManagePermissions(p)}
                title="Manage Permissions"
                className="px-2 py-1 rounded border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[11px] text-purple-700 inline-flex items-center gap-1"
              >
                <Lock size={11} /> Perms
              </button>
            )}
          </div>
        );
      },
    },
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
    {
      key: 'zone',
      header: 'Zone',
      render: (w) => {
        const z = w.zone_id ? zoneMap.get(w.zone_id) : null;
        return canManageWards ? (
          <select
            className="input !py-1 !text-xs"
            value={w.zone_id ?? ''}
            onChange={async (e) => {
              await orgApi.assignWardZone(w.id, e.target.value || null);
              load();
            }}
          >
            <option value="">Unassigned</option>
            {zones.map((zn) => (
              <option key={zn.id} value={zn.id}>
                {zn.code} · {zn.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-xs">{z ? `${z.code} · ${z.name}` : '—'}</span>
        );
      },
    },
    { key: 'population', header: 'Population', render: (w) => (w.population ?? 0).toLocaleString(), sortValue: (w) => w.population ?? 0 },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={15} /> {notice}
          </span>
          <button onClick={() => setNotice(null)} className="text-emerald-600 hover:underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-primary-100 bg-primary-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="font-semibold text-slate-800">Explore the city network</div>
          <p className="text-sm text-slate-600">View the connected smart city network visualization.</p>
        </div>
        <a
          href="https://vvce24cse0281-city-n-da3a.bolt.host"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary shrink-0"
        >
          <Network size={15} /> Network Visualization
        </a>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Users in scope"
          value={staff.length}
          sub={pendingCount > 0 ? `${pendingCount} pending approval` : 'all active/managed'}
          icon={<UserPlus size={18} />}
          tone={pendingCount > 0 ? 'amber' : 'blue'}
        />
        <StatCard label="Zones" value={zones.length} icon={<Layers size={18} />} tone="cyan" />
        <StatCard label="Departments" value={departments.length} icon={<Building size={18} />} tone="green" />
        <StatCard label="Wards" value={wards.length} icon={<MapPin size={18} />} tone="slate" />
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ...(canViewUsers ? [['staff', 'User Management'] as const] : []),
          ['hierarchy', 'Org & Zones'] as const,
          ['departments', 'Departments'] as const,
          ['wards', 'Wards'] as const,
          ...(hasPermission('automation.view') ? [['rules', 'Automation Rules'] as const] : []),
        ]).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === id ? 'bg-primary-600 text-white' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {label}
            {id === 'staff' && pendingCount > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[10px] font-bold">
                {pendingCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'staff' && canViewUsers && (
        <Panel
          title={`User accounts & access control (${filteredStaff.length})`}
          right={
            canCreateUsers && (
              <button className="btn-primary !py-1.5 !text-xs" onClick={() => setCreateOpen(true)}>
                <UserPlus size={14} /> Create User
              </button>
            )
          }
        >
          <div className="grid md:grid-cols-4 gap-2.5 mb-4">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search name, username, email..."
                className="input w-full pl-8 !py-1.5 !text-xs"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="input !py-1.5 !text-xs"
            >
              <option value="">All roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="input !py-1.5 !text-xs"
            >
              <option value="">All zones</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.code} · {z.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input !py-1.5 !text-xs"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="pending">Pending approval</option>
              <option value="suspended">Suspended / Deactivated</option>
            </select>
          </div>

          <DataTable columns={staffCols} rows={filteredStaff} pageSize={12} empty="No matching users" />
        </Panel>
      )}

      {tab === 'hierarchy' && (
        <Panel
          title="Organization → Zones → Departments → Teams → Users"
          right={
            canManageZones && (
              <button className="btn-primary !py-1.5 !text-xs" onClick={() => setZoneOpen(true)}>
                <Layers size={14} /> Add Zone
              </button>
            )
          }
        >
          <div className="space-y-4">
            {organizations.map((org) => (
              <div key={org.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-bold text-slate-800">
                      {org.name} ({org.code})
                    </div>
                    <div className="text-xs text-slate-500">
                      {org.city}, {org.state} · {org.contact_email ?? '—'}
                    </div>
                  </div>
                  <StatusChip status={org.is_active ? 'active' : 'inactive'} />
                </div>

                <div className="grid md:grid-cols-2 gap-3 mt-4">
                  {zones.map((z) => {
                    const zWards = wards.filter((w) => w.zone_id === z.id);
                    const zTeams = teams.filter((t) => t.zone_id === z.id || (t.ward_id && zWards.some((w) => w.id === t.ward_id)));
                    const zUsers = staff.filter((u) => u.zone_id === z.id || (u.ward_id && zWards.some((w) => w.id === u.ward_id)));
                    return (
                      <div key={z.id} className="bg-white border border-slate-200 rounded-lg p-3.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sm text-slate-800">
                            {z.code} · {z.name}
                          </span>
                          <StatusChip status={z.is_active ? 'active' : 'inactive'} />
                        </div>
                        {z.description && <p className="text-xs text-slate-500 mt-1">{z.description}</p>}
                        <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-slate-600">
                          <span className="px-2 py-0.5 bg-slate-100 rounded">{zWards.length} wards</span>
                          <span className="px-2 py-0.5 bg-slate-100 rounded">{zTeams.length} teams</span>
                          {canViewUsers && <span className="px-2 py-0.5 bg-primary-50 text-primary-700 rounded">{zUsers.length} users</span>}
                        </div>
                        {zWards.length > 0 && (
                          <div className="text-[11px] text-slate-400 mt-2">
                            Wards: {zWards.map((w) => `W${w.ward_number} (${w.name})`).join(', ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {tab === 'departments' && (
        <Panel
          title="Departments"
          right={
            canManageDepts && (
              <button className="btn-primary !py-1.5 !text-xs" onClick={() => setDeptOpen(true)}>
                <Building size={14} /> Add department
              </button>
            )
          }
        >
          <DataTable columns={deptCols} rows={departments} pageSize={10} empty="No departments" />
        </Panel>
      )}

      {tab === 'wards' && (
        <Panel
          title="City wards & zone mapping"
          right={
            canManageWards && (
              <button className="btn-primary !py-1.5 !text-xs" onClick={() => setWardOpen(true)}>
                <MapPin size={14} /> Add ward
              </button>
            )
          }
        >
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
                    <FileCode2 size={11} /> trigger: {r.event_type} · actions:{' '}
                    {r.actions.map((a) => (a as { action: string }).action).join(', ')}
                  </div>
                </div>
                <button
                  onClick={() => toggleRule(r)}
                  disabled={!canManageAutomation}
                  className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                    r.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
                  } disabled:opacity-50`}
                >
                  {r.is_active ? 'active' : 'inactive'}
                </button>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* CREATE USER MODAL */}
      {createOpen && (
        <Modal title="Create user account" onClose={() => setCreateOpen(false)} wide>
          <form onSubmit={handleCreateUser} className="grid md:grid-cols-2 gap-3 text-sm">
            <input
              required
              placeholder="Full name"
              className="input"
              value={createForm.full_name}
              onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })}
            />
            <input
              required
              placeholder="Username (e.g. ravi.kumar)"
              className="input"
              value={createForm.username}
              onChange={(e) => setCreateForm({ ...createForm, username: e.target.value.toLowerCase() })}
            />
            <input
              required
              type="email"
              placeholder="Email"
              className="input"
              value={createForm.email}
              onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
            />
            <input
              placeholder="Phone"
              className="input"
              value={createForm.phone}
              onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
            />
            <input
              required
              type="password"
              placeholder="Password (min 8 chars, upper/lower/number)"
              className="input"
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
            />
            <input
              placeholder="Work designation"
              className="input"
              value={createForm.designation}
              onChange={(e) => setCreateForm({ ...createForm, designation: e.target.value })}
            />
            <select
              className="input"
              value={createForm.role}
              onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={createForm.status}
              onChange={(e) => setCreateForm({ ...createForm, status: e.target.value })}
            >
              <option value="active">Active</option>
              <option value="pending">Pending approval</option>
              <option value="suspended">Suspended</option>
            </select>
            <select
              className="input"
              value={createForm.zone_id}
              disabled={profile?.role === 'zone_admin'}
              onChange={(e) => setCreateForm({ ...createForm, zone_id: e.target.value })}
            >
              <option value="">Zone (City-wide / optional)</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.code} · {z.name}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={createForm.department_id}
              onChange={(e) => setCreateForm({ ...createForm, department_id: e.target.value })}
            >
              <option value="">Department (optional)</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              className="input md:col-span-2"
              value={createForm.ward_id}
              onChange={(e) => setCreateForm({ ...createForm, ward_id: e.target.value })}
            >
              <option value="">Assigned ward (optional)</option>
              {wards.map((w) => (
                <option key={w.id} value={w.id}>
                  Ward {w.ward_number} - {w.name}
                </option>
              ))}
            </select>
            <div className="md:col-span-2 flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Creating...' : 'Create User'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* VIEW USER DETAILS MODAL */}
      {detailBundle && (
        <Modal
          title={`User Details · ${detailBundle.user.full_name}`}
          onClose={() => setDetailBundle(null)}
          wide
        >
          <div className="space-y-4 text-xs">
            <div className="grid md:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
              <div><span className="text-slate-400">User ID:</span> <span className="font-mono">{detailBundle.user.user_code ?? detailBundle.user.id}</span></div>
              <div><span className="text-slate-400">Username:</span> <span className="font-mono">@{detailBundle.user.username ?? '—'}</span></div>
              <div><span className="text-slate-400">Email:</span> {detailBundle.user.email}</div>
              <div><span className="text-slate-400">Phone:</span> {detailBundle.user.phone ?? '—'}</div>
              <div><span className="text-slate-400">Role:</span> <strong>{ROLE_LABELS[detailBundle.user.role]}</strong></div>
              <div><span className="text-slate-400">Designation:</span> {detailBundle.user.designation ?? '—'}</div>
              <div><span className="text-slate-400">Organization:</span> {detailBundle.organization?.name ?? '—'}</div>
              <div><span className="text-slate-400">Zone:</span> {detailBundle.zone ? `${detailBundle.zone.code} · ${detailBundle.zone.name}` : 'City-wide'}</div>
              <div><span className="text-slate-400">Department:</span> {detailBundle.department?.name ?? '—'}</div>
              <div><span className="text-slate-400">Ward:</span> {detailBundle.ward ? `Ward ${detailBundle.ward.ward_number} · ${detailBundle.ward.name}` : '—'}</div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">Status:</span>
                <StatusChip status={detailBundle.user.status ?? (detailBundle.user.is_active ? 'active' : 'suspended')} />
              </div>
              <div><span className="text-slate-400">Active sessions:</span> <strong>{detailBundle.active_sessions}</strong></div>
              <div><span className="text-slate-400">Created:</span> {detailBundle.user.created_at ? new Date(detailBundle.user.created_at).toLocaleString() : '—'}</div>
              <div><span className="text-slate-400">Last login:</span> {detailBundle.user.last_login_at ? new Date(detailBundle.user.last_login_at).toLocaleString() : 'Never'}</div>
            </div>

            {canActivateUsers && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRevokeSessions(detailBundle.user)}
                  disabled={busy}
                  className="btn-ghost !text-xs !py-1.5 text-red-600 border-red-200 hover:bg-red-50"
                >
                  <LogOut size={13} /> Revoke all active sessions
                </button>
              </div>
            )}

            <div>
              <div className="font-semibold text-slate-600 uppercase mb-1.5">
                Effective Permissions ({detailBundle.user.permissions?.length ?? 0})
              </div>
              <div className="flex flex-wrap gap-1">
                {(detailBundle.user.permissions ?? []).map((perm) => (
                  <span key={perm} className="px-2 py-0.5 bg-primary-50 text-primary-700 border border-primary-100 rounded font-mono text-[10px]">
                    {perm}
                  </span>
                ))}
              </div>
            </div>

            <div>
              <div className="font-semibold text-slate-600 uppercase mb-1.5">Recent Audit Activity</div>
              {detailBundle.recent_audit_logs.length === 0 ? (
                <div className="text-slate-400">No recent audit logs</div>
              ) : (
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {detailBundle.recent_audit_logs.map((log) => (
                    <div key={log.id} className="p-2 flex items-center justify-between gap-2">
                      <span className="font-medium capitalize">{log.action.replace(/_/g, ' ')}</span>
                      <span className="text-slate-400">{new Date(log.created_at).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* EDIT USER MODAL */}
      {editingUser && (
        <Modal title={`Edit User · ${editingUser.full_name}`} onClose={() => setEditingUser(null)}>
          <form onSubmit={handleEditUser} className="space-y-3 text-sm">
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Full Name</label>
              <input
                required
                className="input w-full"
                value={editForm.full_name}
                onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Username</label>
              <input
                required
                className="input w-full"
                value={editForm.username}
                onChange={(e) => setEditForm({ ...editForm, username: e.target.value.toLowerCase() })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Email</label>
              <input
                required
                type="email"
                className="input w-full"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Phone</label>
              <input
                className="input w-full"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Work Designation</label>
              <input
                className="input w-full"
                value={editForm.designation}
                onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Assigned Ward</label>
              <select
                className="input w-full"
                value={editForm.ward_id}
                onChange={(e) => setEditForm({ ...editForm, ward_id: e.target.value })}
              >
                <option value="">None</option>
                {wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    Ward {w.ward_number} · {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setEditingUser(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ASSIGN ROLE MODAL */}
      {roleTarget && (
        <Modal title={`Assign Role · ${roleTarget.full_name}`} onClose={() => setRoleTarget(null)}>
          <form onSubmit={handleAssignRole} className="space-y-3 text-sm">
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Role</label>
              <select
                className="input w-full"
                value={roleValue}
                onChange={(e) => setRoleValue(e.target.value)}
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Designation</label>
              <input
                className="input w-full"
                value={designationValue}
                onChange={(e) => setDesignationValue(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setRoleTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Updating...' : 'Assign Role'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ASSIGN ZONE MODAL */}
      {zoneTarget && (
        <Modal title={`Assign Zone · ${zoneTarget.full_name}`} onClose={() => setZoneTarget(null)}>
          <form onSubmit={handleAssignZone} className="space-y-3 text-sm">
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Zone</label>
              <select
                className="input w-full"
                value={zoneValue}
                onChange={(e) => setZoneValue(e.target.value)}
              >
                {profile?.role !== 'zone_admin' && <option value="">City-wide (No zone restriction)</option>}
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.code} · {z.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Ward (optional)</label>
              <select
                className="input w-full"
                value={zoneWardValue}
                onChange={(e) => setZoneWardValue(e.target.value)}
              >
                <option value="">None</option>
                {wards
                  .filter((w) => !zoneValue || w.zone_id === zoneValue)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      Ward {w.ward_number} · {w.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setZoneTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Assign Zone'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ASSIGN DEPARTMENT MODAL */}
      {deptTarget && (
        <Modal title={`Assign Department · ${deptTarget.full_name}`} onClose={() => setDeptTarget(null)}>
          <form onSubmit={handleAssignDept} className="space-y-3 text-sm">
            <div>
              <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Department</label>
              <select
                className="input w-full"
                value={deptValue}
                onChange={(e) => setDeptValue(e.target.value)}
              >
                <option value="">None / Cross-department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} · {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setDeptTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Assign Department'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetTarget && (
        <Modal title={`Reset Password · ${resetTarget.full_name}`} onClose={() => setResetTarget(null)}>
          <form onSubmit={handleResetPassword} className="space-y-3 text-sm">
            <p className="text-xs text-slate-500">
              Set a new temporary password for <strong>@{resetTarget.username ?? resetTarget.email}</strong>. All active sessions for this user will be immediately revoked.
            </p>
            <input
              required
              type="password"
              placeholder="New password (min 8 chars, upper/lower/number)"
              className="input w-full"
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setResetTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Resetting...' : 'Reset Password'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MANAGE PERMISSIONS MODAL */}
      {permTarget && (
        <Modal title={`Manage Permissions · ${permTarget.full_name}`} onClose={() => setPermTarget(null)} wide>
          <form onSubmit={handleSavePermissions} className="space-y-4 text-xs">
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-600">
              Role baseline: <strong>{ROLE_LABELS[permTarget.role]}</strong>. Check or uncheck permissions to customize overrides. Saving revokes old user tokens so changes apply immediately.
            </div>
            <div className="space-y-4 max-h-[52vh] overflow-y-auto pr-1">
              {PERMISSION_GROUPS.map((grp) => (
                <div key={grp.group} className="border border-slate-200 rounded-lg p-3">
                  <div className="font-semibold text-slate-700 mb-2">{grp.group}</div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                    {grp.permissions.map((perm) => {
                      const roleDefaults = new Set(rolePermDefaults[permTarget.role] ?? []);
                      const isDefault = roleDefaults.has(perm);
                      const isGranted = grantedPerms.includes(perm);
                      const isRevoked = revokedPerms.includes(perm);
                      const checked = (isDefault && !isRevoked) || isGranted;
                      const actorAllowed = hasPermission(perm);
                      return (
                        <label
                          key={perm}
                          className={`flex items-center gap-2 p-1.5 rounded border cursor-pointer ${
                            checked ? 'bg-primary-50/70 border-primary-200' : 'bg-white border-slate-200'
                          } ${!actorAllowed && !checked ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!actorAllowed && !checked}
                            onChange={() => togglePermissionCheckbox(perm)}
                          />
                          <span className="font-mono text-[11px]">{perm}</span>
                          {isGranted && <span className="text-[9px] text-emerald-700 font-bold">+</span>}
                          {isRevoked && <span className="text-[9px] text-red-600 font-bold">-</span>}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setPermTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Save Permissions'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADD ZONE MODAL */}
      {zoneOpen && (
        <Modal title="Add Zone" onClose={() => setZoneOpen(false)}>
          <form onSubmit={createZone} className="space-y-3 text-sm">
            <input
              required
              placeholder="Code (e.g. ZN-WEST)"
              className="input w-full"
              value={zoneForm.code}
              onChange={(e) => setZoneForm({ ...zoneForm, code: e.target.value })}
            />
            <input
              required
              placeholder="Zone name"
              className="input w-full"
              value={zoneForm.name}
              onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })}
            />
            <textarea
              placeholder="Description"
              className="input w-full"
              rows={2}
              value={zoneForm.description}
              onChange={(e) => setZoneForm({ ...zoneForm, description: e.target.value })}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setZoneOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Create Zone'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADD DEPARTMENT MODAL */}
      {deptOpen && (
        <Modal title="Add department" onClose={() => setDeptOpen(false)}>
          <form onSubmit={createDept} className="space-y-3 text-sm">
            <input
              required
              placeholder="Code (e.g. FSD)"
              className="input w-full"
              value={deptForm.code}
              onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
            />
            <input
              required
              placeholder="Department name"
              className="input w-full"
              value={deptForm.name}
              onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
            />
            <input
              type="email"
              placeholder="Contact email"
              className="input w-full"
              value={deptForm.contact_email}
              onChange={(e) => setDeptForm({ ...deptForm, contact_email: e.target.value })}
            />
            <input
              type="number"
              min={1}
              placeholder="Default SLA hours"
              className="input w-full"
              value={deptForm.sla_hours_default}
              onChange={(e) => setDeptForm({ ...deptForm, sla_hours_default: Number(e.target.value) })}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setDeptOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Create'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADD WARD MODAL */}
      {wardOpen && (
        <Modal title="Add ward" onClose={() => setWardOpen(false)}>
          <form onSubmit={createWard} className="space-y-3 text-sm">
            <input
              required
              type="number"
              min={1}
              placeholder="Ward number"
              className="input w-full"
              value={wardForm.ward_number}
              onChange={(e) => setWardForm({ ...wardForm, ward_number: e.target.value })}
            />
            <input
              required
              placeholder="Ward name"
              className="input w-full"
              value={wardForm.name}
              onChange={(e) => setWardForm({ ...wardForm, name: e.target.value })}
            />
            <select
              className="input w-full"
              value={wardForm.zone_id}
              onChange={(e) => setWardForm({ ...wardForm, zone_id: e.target.value })}
            >
              <option value="">Zone (optional)</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.code} · {z.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              placeholder="Population"
              className="input w-full"
              value={wardForm.population}
              onChange={(e) => setWardForm({ ...wardForm, population: e.target.value })}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setWardOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Create'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      <Panel title="System">
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <ShieldCheck size={14} className="text-emerald-500" />
          {devicesCount} IoT devices in scope · RBAC &amp; zone isolation enforced on backend · audit logging active
        </div>
      </Panel>
    </div>
  );
}
