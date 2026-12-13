import { useEffect, useState } from 'react';
import { AlertTriangle, Siren, Clock, ShieldAlert, ArrowLeftRight } from 'lucide-react';
import { supabase, Incident } from '../lib/supabase';
import { Panel, StatCard, SeverityChip, StatusChip, Loading, ErrorState, EmptyState, DataTable, Column } from '../components/ui';
import { useAuth } from '../lib/auth';

export function EmergencyOps() {
  const { profile } = useAuth();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error: e } = await supabase
      .from('incidents')
      .select('*')
      .in('severity', ['critical', 'high'])
      .order('sla_due_at', { ascending: true, nullsFirst: false })
      .limit(60);
    if (e) setError(e.message);
    setIncidents(data ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={load} />;

  const active = incidents.filter((i) => !['resolved', 'verified', 'closed'].includes(i.status));
  const critical = active.filter((i) => i.severity === 'critical');
  const breached = active.filter((i) => i.sla_breached);
  const accidents = active.filter((i) => i.incident_type === 'traffic_accident');

  const columns: Column<Incident>[] = [
    { key: 'code', header: 'Code', render: (i) => <span className="font-mono text-xs">{i.code}</span>, sortValue: (i) => i.code },
    { key: 'title', header: 'Emergency', sortValue: (i) => i.title },
    { key: 'incident_type', header: 'Type', render: (i) => <span className="text-xs capitalize">{i.incident_type.replace(/_/g, ' ')}</span> },
    { key: 'severity', header: 'Severity', render: (i) => <SeverityChip level={i.severity} />, sortValue: (i) => i.severity },
    { key: 'status', header: 'Status', render: (i) => <StatusChip status={i.status} />, sortValue: (i) => i.status },
    {
      key: 'sla', header: 'SLA due',
      render: (i) => i.sla_due_at ? (
        <span className={`text-xs flex items-center gap-1 ${i.sla_breached ? 'text-red-600 font-semibold' : ''}`}>
          <Clock size={12} /> {new Date(i.sla_due_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      ) : '-',
      sortValue: (i) => i.sla_due_at ?? '',
    },
  ];

  return (
    <div className="space-y-5">
      {profile?.permissions?.includes('op_requests.create') && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-primary-100 bg-primary-50 p-4">
          <div className="text-sm text-slate-700">Request operational support from another zone.</div>
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('scnms-navigate', { detail: { tab: 'oprequests' } }))} className="btn-primary shrink-0">
            <ArrowLeftRight size={15} /> Send Operation Request
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Active emergencies" value={active.length} tone="red" icon={<Siren size={18} />} />
        <StatCard label="Critical severity" value={critical.length} tone="red" icon={<AlertTriangle size={18} />} />
        <StatCard label="SLA breached" value={breached.length} tone="amber" icon={<ShieldAlert size={18} />} />
        <StatCard label="Traffic accidents" value={accidents.length} tone="blue" icon={<Siren size={18} />} />
      </div>

      {critical.length > 0 && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-4 animate-fade-in">
          <div className="flex items-center gap-2 text-red-700 font-semibold text-sm">
            <Siren size={16} className="animate-pulse-soft" /> Critical emergencies requiring immediate attention
          </div>
          <div className="mt-3 grid md:grid-cols-2 gap-2">
            {critical.map((i) => (
              <div key={i.id} className="bg-white rounded-lg border border-red-200 p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-slate-500">{i.code}</span>
                  <StatusChip status={i.status} />
                </div>
                <div className="font-medium mt-1 text-slate-800">{i.title}</div>
                {i.sla_breached && <div className="text-xs text-red-600 font-semibold mt-1">SLA breached - escalated</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      <Panel title={`High & critical incident queue (${incidents.length})`}>
        <DataTable columns={columns} rows={incidents} pageSize={12} empty="No high or critical incidents - all clear" />
        {!profile && <EmptyState text="Sign in to act on incidents" />}
      </Panel>
    </div>
  );
}
