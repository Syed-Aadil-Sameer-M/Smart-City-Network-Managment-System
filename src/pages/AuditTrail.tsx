import { useEffect, useState } from 'react';
import { FileCode2, ScrollText, Filter } from 'lucide-react';
import { supabase, AuditLog, AutomationRule } from '../lib/supabase';
import { Panel, Loading, ErrorState, EmptyState, DataTable, Column, StatusChip } from '../components/ui';

export function AuditTrail() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState('');

  useEffect(() => {
    (async () => {
      const [l, r] = await Promise.all([
        supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('automation_rules').select('*').order('name'),
      ]);
      if (l.error) setError(l.error.message);
      setLogs(l.data ?? []);
      setRules(r.data ?? []);
      setLoading(false);
    })();
  }, []);

  if (loading) return <Loading />;

  const entityTypes = [...new Set(logs.map((l) => l.entity_type))].sort();
  const visible = entityFilter ? logs.filter((l) => l.entity_type === entityFilter) : logs;

  const logCols: Column<AuditLog>[] = [
    { key: 'created_at', header: 'Time', render: (l) => <span className="text-xs whitespace-nowrap">{new Date(l.created_at).toLocaleString()}</span>, sortValue: (l) => l.created_at },
    { key: 'action', header: 'Action', render: (l) => <span className="text-xs font-medium capitalize">{l.action.replace(/_/g, ' ')}</span>, sortValue: (l) => l.action },
    { key: 'entity_type', header: 'Entity', render: (l) => <span className="text-xs capitalize">{l.entity_type.replace(/_/g, ' ')}</span>, sortValue: (l) => l.entity_type },
    { key: 'details', header: 'Details', render: (l) => <span className="text-xs text-slate-500 line-clamp-1 max-w-md">{JSON.stringify(l.details)}</span> },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={() => window.location.reload()} />}

      <Panel title={`Event-driven automation rules (${rules.filter((r) => r.is_active).length} active / ${rules.length})`}>
        <div className="space-y-2.5">
          {rules.map((r) => (
            <div key={r.id} className="border border-slate-200 rounded-lg p-3.5 flex items-start justify-between gap-4 hover:border-primary-200 transition-colors">
              <div>
                <div className="font-medium text-sm text-slate-800 flex items-center gap-2">
                  <FileCode2 size={14} className="text-primary-500" /> {r.name}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">{r.description}</div>
                <div className="text-[11px] text-slate-400 mt-1.5">
                  trigger: {r.event_type} · conditions: {JSON.stringify(r.conditions)} · actions: {r.actions.map((a) => (a as { action: string }).action).join(', ')}
                  {r.run_count > 0 && <> · fired {r.run_count}× (last {r.last_run_at ? new Date(r.last_run_at).toLocaleString() : '—'})</>}
                </div>
              </div>
              <StatusChip status={r.is_active ? 'active' : 'inactive'} />
            </div>
          ))}
        </div>
      </Panel>

      <Panel title={`Audit trail (${visible.length} entries)`} right={
        <div className="flex items-center gap-2">
          <Filter size={13} className="text-slate-400" />
          <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)} className="input !py-1.5 !text-xs capitalize">
            <option value="">All entities</option>
            {entityTypes.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
          </select>
        </div>
      }>
        {logs.length === 0 ? <EmptyState text="No activity logged yet" hint="Every engine action and staff update is recorded here" /> : (
          <DataTable columns={logCols} rows={visible} pageSize={15} empty="No entries for this filter" />
        )}
      </Panel>
    </div>
  );
}
