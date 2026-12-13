import { useEffect, useState, FormEvent } from 'react';
import { Bell, Eye, EyeOff, KeyRound, LogOut, PlayCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Panel, Loading, ErrorState, StatusChip } from '../components/ui';
import { useAuth } from '../lib/auth';
import { ROLE_LABELS } from '../lib/rbac';

export function Settings() {
  const { profile, refresh, hasPermission, signOut } = useAuth();
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState(false);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [simBusy, setSimBusy] = useState(false);
  const [slaBusy, setSlaBusy] = useState(false);
  const [simResult, setSimResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (profile) {
      setPhone(profile.phone ?? '');
      setLoading(false);
    }
  }, [profile]);

  const save = async () => {
    setBusy(true);
    setSaved(false);
    setProfileErr(null);
    const { error } = await supabase.from('profiles').update({ phone }).eq('id', profile!.id);
    if (error) setProfileErr(error.message);
    else {
      await refresh();
      setSaved(true);
    }
    setBusy(false);
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setPwMsg({
        type: 'err',
        text: 'New password must be at least 8 characters and include uppercase, lowercase, and numeric characters.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: 'err', text: 'New passwords do not match.' });
      return;
    }

    setPwBusy(true);
    const { error } = await supabase.auth.changePassword({
      current_password: currentPassword,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    setPwBusy(false);
    if (error) {
      setPwMsg({ type: 'err', text: error.message });
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwMsg({ type: 'ok', text: 'Password updated and previous sessions invalidated.' });
  };

  const signOutAll = async () => {
    await supabase.auth.signOutAll();
    await signOut();
  };

  const runSim = async () => {
    setSimBusy(true);
    setSimResult(null);
    const { data, error: e } = await supabase.functions.invoke('simulate-telemetry');
    if (e) setSimResult(`Failed: ${e.message}`);
    else {
      const r = data as { processed: number; anomalies: number };
      setSimResult(
        `Pushed ${r.processed} readings, ${r.anomalies} anomalies detected (incidents auto-created where thresholds repeated).`
      );
    }
    setSimBusy(false);
  };

  const runSla = async () => {
    setSlaBusy(true);
    setSimResult(null);
    const { data, error: e } = await supabase.functions.invoke('sla-tick');
    if (e) setSimResult(`Failed: ${e.message}`);
    else {
      const r = data as { escalated: number; recommendations: number };
      setSimResult(
        `SLA check complete: ${r.escalated} incidents escalated, ${r.recommendations} maintenance recommendations generated.`
      );
    }
    setSlaBusy(false);
  };

  if (loading) return <Loading />;

  const canSimulate = hasPermission('iot.simulate');
  const canRunSla = hasPermission('sla.run');

  return (
    <div className="space-y-5 max-w-3xl">
      {simResult && simResult.startsWith('Failed') && <ErrorState message={simResult} />}
      {profileErr && <ErrorState message={profileErr} />}

      <Panel title="My profile">
        <div className="grid md:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Full name</label>
            <input className="input w-full bg-slate-50" value={profile?.full_name ?? ''} disabled />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Username</label>
            <input className="input w-full bg-slate-50 font-mono text-xs" value={profile?.username ?? '—'} disabled />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Email</label>
            <input className="input w-full bg-slate-50" value={profile?.email ?? ''} disabled />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Phone</label>
            <input
              className="input w-full"
              placeholder="Add a contact number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Role &amp; Designation</label>
            <div className="input w-full bg-slate-50 flex items-center justify-between">
              <span>{profile ? ROLE_LABELS[profile.role] : ''}</span>
              {profile?.designation && (
                <span className="text-xs text-slate-500 truncate ml-2">{profile.designation}</span>
              )}
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Account Status</label>
            <div className="input w-full bg-slate-50 flex items-center justify-between">
              <StatusChip status={profile?.status ?? (profile?.is_active ? 'active' : 'suspended')} />
              <span className="text-[11px] text-slate-400 font-mono">{profile?.user_code ?? profile?.id}</span>
            </div>
          </div>
          <div className="md:col-span-2 text-xs text-slate-500 flex flex-wrap gap-4 pt-1">
            <span>
              Created:{' '}
              <strong>
                {profile?.created_at ? new Date(profile.created_at).toLocaleDateString() : '—'}
              </strong>
            </span>
            <span>
              Last login:{' '}
              <strong>
                {profile?.last_login_at ? new Date(profile.last_login_at).toLocaleString() : 'Current session'}
              </strong>
            </span>
          </div>
          <div className="md:col-span-2 flex items-center gap-3">
            <button className="btn-primary" onClick={save} disabled={busy || !profile}>
              {busy ? 'Saving...' : 'Save changes'}
            </button>
            {saved && <span className="text-xs text-emerald-600 font-medium">Saved</span>}
          </div>
        </div>
      </Panel>

      <Panel title="Change password">
        <form onSubmit={handleChangePassword} className="space-y-3 text-sm max-w-md">
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Current password</label>
            <input
              type={showPw ? 'text' : 'password'}
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input w-full"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">New password</label>
            <input
              type={showPw ? 'text' : 'password'}
              required
              placeholder="Min 8 chars, upper, lower & number"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input w-full"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Confirm new password</label>
            <input
              type={showPw ? 'text' : 'password'}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input w-full"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            className="text-xs text-slate-500 hover:text-slate-700 inline-flex items-center gap-1"
          >
            {showPw ? <EyeOff size={13} /> : <Eye size={13} />} {showPw ? 'Hide passwords' : 'Show passwords'}
          </button>

          {pwMsg && (
            <div
              className={`p-2.5 rounded-lg text-xs border ${
                pwMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {pwMsg.text}
            </div>
          )}

          <div>
            <button type="submit" disabled={pwBusy} className="btn-primary">
              <KeyRound size={14} /> {pwBusy ? 'Updating...' : 'Update password'}
            </button>
          </div>
        </form>
      </Panel>

      {(canSimulate || canRunSla) && (
        <Panel title="System operations">
          <div className="space-y-4 text-sm">
            {canSimulate && (
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-medium text-slate-800 flex items-center gap-2">
                    <PlayCircle size={15} className="text-cyan-600" /> IoT telemetry simulation
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Pushes one reading per online device through the anomaly engine.
                  </div>
                </div>
                <button className="btn-ghost shrink-0" onClick={runSim} disabled={simBusy}>
                  <RefreshCw size={14} className={simBusy ? 'animate-spin' : ''} /> {simBusy ? 'Running...' : 'Run tick'}
                </button>
              </div>
            )}
            {canRunSla && (
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-medium text-slate-800 flex items-center gap-2">
                    <Bell size={15} className="text-amber-600" /> SLA escalation sweep
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Escalates SLA-breached incidents and refreshes predictive recommendations.
                  </div>
                </div>
                <button className="btn-ghost shrink-0" onClick={runSla} disabled={slaBusy}>
                  <RefreshCw size={14} className={slaBusy ? 'animate-spin' : ''} /> {slaBusy ? 'Running...' : 'Run sweep'}
                </button>
              </div>
            )}
            {simResult && !simResult.startsWith('Failed') && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg p-3 text-xs">
                {simResult}
              </div>
            )}
          </div>
        </Panel>
      )}

      <Panel title="Security & Sessions">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 flex items-center gap-2">
            <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
            JWT session tracking, bcrypt password hashing, RBAC, and zone-based access are enforced on all APIs.
          </div>
          <button onClick={signOutAll} className="btn-ghost !text-xs !py-1.5 text-red-600 border-red-200 hover:bg-red-50">
            <LogOut size={13} /> Sign out all devices
          </button>
        </div>
      </Panel>
    </div>
  );
}
