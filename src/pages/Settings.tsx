import { useEffect, useState } from 'react';
import { Bell, PlayCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Panel, Loading, ErrorState } from '../components/ui';
import { useAuth } from '../lib/auth';

export function Settings() {
  const { profile, refresh } = useAuth();
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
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
    await supabase.from('profiles').update({ phone }).eq('id', profile!.id);
    await refresh();
    setSaved(true);
    setBusy(false);
  };

  const runSim = async () => {
    setSimBusy(true);
    setSimResult(null);
    const { data, error: e } = await supabase.functions.invoke('simulate-telemetry');
    if (e) setSimResult(`Failed: ${e.message}`);
    else {
      const r = data as { processed: number; anomalies: number };
      setSimResult(`Pushed ${r.processed} readings, ${r.anomalies} anomalies detected (incidents auto-created where thresholds repeated).`);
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
      setSimResult(`SLA check complete: ${r.escalated} incidents escalated, ${r.recommendations} maintenance recommendations generated.`);
    }
    setSlaBusy(false);
  };

  if (loading) return <Loading />;

  return (
    <div className="space-y-5 max-w-3xl">
      <ErrorState message={simResult && simResult.startsWith('Failed') ? simResult : ''} />

      <Panel title="My profile">
        <div className="space-y-3 text-sm max-w-md">
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Full name</label>
            <input className="input w-full" value={profile?.full_name ?? ''} disabled />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Email</label>
            <input className="input w-full" value={profile?.email ?? ''} disabled />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Phone</label>
            <input className="input w-full" placeholder="Add a contact number" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="flex items-center gap-3">
            <button className="btn-primary" onClick={save} disabled={busy || !profile}>{busy ? 'Saving...' : 'Save changes'}</button>
            {saved && <span className="text-xs text-emerald-600 font-medium">Saved</span>}
          </div>
        </div>
      </Panel>

      <Panel title="System operations (staff)">
        <div className="space-y-4 text-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-medium text-slate-800 flex items-center gap-2"><PlayCircle size={15} className="text-cyan-600" /> IoT telemetry simulation</div>
              <div className="text-xs text-slate-500 mt-0.5">Pushes one reading per online device through the anomaly engine.</div>
            </div>
            <button className="btn-ghost shrink-0" onClick={runSim} disabled={simBusy}>
              <RefreshCw size={14} className={simBusy ? 'animate-spin' : ''} /> {simBusy ? 'Running...' : 'Run tick'}
            </button>
          </div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-medium text-slate-800 flex items-center gap-2"><Bell size={15} className="text-amber-600" /> SLA escalation sweep</div>
              <div className="text-xs text-slate-500 mt-0.5">Escalates SLA-breached incidents and refreshes predictive recommendations.</div>
            </div>
            <button className="btn-ghost shrink-0" onClick={runSla} disabled={slaBusy}>
              <RefreshCw size={14} className={slaBusy ? 'animate-spin' : ''} /> {slaBusy ? 'Running...' : 'Run sweep'}
            </button>
          </div>
          {simResult && !simResult.startsWith('Failed') && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg p-3 text-xs">{simResult}</div>
          )}
        </div>
      </Panel>

      <Panel title="Security">
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <ShieldCheck size={14} className="text-emerald-500" />
          Role-based access enforced at the database level. All actions are audit-logged.
        </div>
      </Panel>
    </div>
  );
}
