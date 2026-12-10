import { useEffect, useState } from 'react';
import { TrendingUp, Wrench, AlertTriangle, BarChart3, MapPin, ShieldCheck } from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  PieChart, Pie, Cell,
} from 'recharts';
import { supabase, Recommendation } from '../lib/supabase';
import { Panel, StatCard, SeverityChip, Loading, ErrorState, EmptyState, DataTable, Column } from '../components/ui';
import { useAuth } from '../lib/auth';

const PIE_COLORS = ['#dc2626', '#ea580c', '#d97706', '#16a34a', '#3b8df6', '#0891b2'];

interface AssetRisk { id: string; asset_code: string; name: string; health_score: number; criticality: string; open_incidents: number }
interface DeptPerf { code: string; name: string; resolved: number; breached: number; avg_resolve_hours: number | null }
interface WardStat { ward: number; name: string; incidents: number; resolved: number }

export function Analytics() {
  const { profile } = useAuth();
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [assetRisks, setAssetRisks] = useState<AssetRisk[]>([]);
  const [deptPerf, setDeptPerf] = useState<DeptPerf[]>([]);
  const [wardStats, setWardStats] = useState<WardStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [genBusy, setGenBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    const [r, dept, ward] = await Promise.all([
      supabase.from('maintenance_recommendations').select('*').order('created_at', { ascending: false }).limit(30),
      supabase.from('incidents').select('department_id, status, sla_breached, resolved_at, created_at, departments(code, name)'),
      supabase.from('incidents').select('ward_id, status, wards(ward_number, name)'),
    ]);
    if (r.error) setError(r.error.message);
    setRecs(r.data ?? []);

    const byDept: Record<string, { code: string; name: string; resolved: number; breached: number; hours: number[] }> = {};
    for (const row of dept.data ?? []) {
      const deptInfo = row.departments as unknown as { code: string; name: string } | null;
      if (!deptInfo) continue;
      byDept[deptInfo.code] ??= { code: deptInfo.code, name: deptInfo.name, resolved: 0, breached: 0, hours: [] };
      if (['resolved', 'verified', 'closed'].includes(row.status)) byDept[deptInfo.code].resolved++;
      if (row.sla_breached) byDept[deptInfo.code].breached++;
      if (row.resolved_at) {
        const h = (new Date(row.resolved_at).getTime() - new Date(row.created_at).getTime()) / 36e5;
        byDept[deptInfo.code].hours.push(h);
      }
    }
    setDeptPerf(Object.values(byDept).map((d) => ({
      code: d.code, name: d.name, resolved: d.resolved, breached: d.breached,
      avg_resolve_hours: d.hours.length ? Math.round((d.hours.reduce((s, h) => s + h, 0) / d.hours.length) * 10) / 10 : null,
    })));

    const byWard: Record<number, { name: string; incidents: number; resolved: number }> = {};
    for (const row of ward.data ?? []) {
      const wInfo = row.wards as unknown as { ward_number: number; name: string } | null;
      if (!wInfo) continue;
      byWard[wInfo.ward_number] ??= { name: wInfo.name, incidents: 0, resolved: 0 };
      byWard[wInfo.ward_number].incidents++;
      if (['resolved', 'verified', 'closed'].includes(row.status)) byWard[wInfo.ward_number].resolved++;
    }
    setWardStats(Object.entries(byWard).map(([ward, v]) => ({ ward: Number(ward), ...v })).sort((a, b) => b.incidents - a.incidents));

    const [assetsRes, incRes] = await Promise.all([
      supabase.from('assets').select('id, asset_code, name, health_score, criticality').order('health_score').limit(10),
      supabase.from('incidents').select('asset_id').not('asset_id', 'is', null),
    ]);
    const counts: Record<string, number> = {};
    for (const row of incRes.data ?? []) counts[row.asset_id] = (counts[row.asset_id] ?? 0) + 1;
    setAssetRisks((assetsRes.data ?? []).map((a) => ({ ...a, open_incidents: counts[a.id] ?? 0 })));

    setLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const generate = async () => {
    setGenBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc('scnms_generate_recommendations');
    if (e) setError(e.message);
    await load();
    setGenBusy(false);
  };

  if (loading) return <Loading />;

  const openRecs = recs.filter((r) => r.status === 'open');
  const highRisk = recs.filter((r) => ['critical', 'high'].includes(r.risk_level));
  const totalBreaches = deptPerf.reduce((s, d) => s + d.breached, 0);
  const totalResolved = deptPerf.reduce((s, d) => s + d.resolved, 0);
  const resolutionRate = totalResolved + totalBreaches > 0 ? Math.round((totalResolved / (totalResolved + totalBreaches)) * 100) : 0;

  const riskCols: Column<AssetRisk>[] = [
    { key: 'asset', header: 'Asset', render: (a) => <span className="text-xs"><span className="font-mono text-slate-500">{a.asset_code}</span> · {a.name}</span>, sortValue: (a) => a.asset_code },
    { key: 'health_score', header: 'Health', render: (a) => (
        <div className="flex items-center gap-2">
          <div className="w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className={`h-full rounded-full ${a.health_score < 40 ? 'bg-red-500' : a.health_score < 70 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${a.health_score}%` }} />
          </div>
          <span className="text-xs font-semibold">{a.health_score}%</span>
        </div>
      ), sortValue: (a) => a.health_score },
    { key: 'criticality', header: 'Criticality', render: (a) => <span className="text-xs capitalize">{a.criticality}</span>, sortValue: (a) => a.criticality },
    { key: 'open_incidents', header: 'Incidents', render: (a) => <span className={`font-semibold ${a.open_incidents > 2 ? 'text-red-600' : ''}`}>{a.open_incidents}</span>, sortValue: (a) => a.open_incidents },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Open recommendations" value={openRecs.length} tone={openRecs.length ? 'amber' : 'green'} icon={<Wrench size={18} />} />
        <StatCard label="High-risk predictions" value={highRisk.length} tone={highRisk.length ? 'red' : 'green'} icon={<AlertTriangle size={18} />} />
        <StatCard label="SLA breaches" value={totalBreaches} tone={totalBreaches ? 'red' : 'green'} icon={<ShieldCheck size={18} />} />
        <StatCard label="Resolution rate" value={`${resolutionRate}%`} tone={resolutionRate < 60 ? 'amber' : 'green'} icon={<TrendingUp size={18} />} />
      </div>

      <Panel title="Predictive maintenance engine"
        right={
          <button onClick={generate} disabled={genBusy} className="btn-primary !py-1.5 !text-xs">
            <TrendingUp size={13} className={genBusy ? 'animate-pulse' : ''} /> {genBusy ? 'Analyzing...' : 'Run analysis'}
          </button>
        }>
        <p className="text-xs text-slate-500 mb-4">
          Rule-based engine scanning asset health, overdue maintenance and repeat-incident history — flags assets before they fail.
        </p>
        {recs.length === 0 ? <EmptyState text="No recommendations yet — run the analysis" hint="The engine flags unhealthy assets, overdue maintenance and repeat-incident assets" /> : (
          <div className="space-y-2.5">
            {recs.map((r) => (
              <div key={r.id} className="border border-slate-200 rounded-lg p-3.5 flex items-start justify-between gap-4 hover:border-primary-200 transition-colors">
                <div>
                  <div className="font-medium text-sm text-slate-800">{r.recommendation}</div>
                  <div className="text-xs text-slate-500 mt-1">
                    Basis: {r.basis} · failure probability <span className="font-semibold text-slate-700">{Math.round(r.failure_probability * 100)}%</span>
                    {r.status !== 'open' && <span className="ml-2 text-emerald-600 capitalize">· {r.status}</span>}
                  </div>
                </div>
                <SeverityChip level={r.risk_level} />
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid xl:grid-cols-2 gap-5">
        <Panel title="Department performance">
          {deptPerf.length === 0 ? <EmptyState text="No incident data" /> : (
            <>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={deptPerf} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} width={28} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="resolved" name="Resolved" fill="#10b981" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="breached" name="SLA breaches" fill="#ef4444" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              <div className="mt-3 space-y-1.5">
                {deptPerf.map((d) => (
                  <div key={d.code} className="flex items-center justify-between text-xs border-t border-slate-100 pt-1.5">
                    <span className="text-slate-600">{d.name}</span>
                    <span className="text-slate-500">avg resolve <strong className="text-slate-700">{d.avg_resolve_hours != null ? `${d.avg_resolve_hours} h` : '—'}</strong></span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Panel>

        <Panel title="Incident share by type">
          <TypePie />
        </Panel>
      </div>

      <div className="grid xl:grid-cols-2 gap-5">
        <Panel title="Top 10 assets by risk (lowest health first)">
          <DataTable columns={riskCols} rows={assetRisks} pageSize={10} empty="No assets" />
        </Panel>

        <Panel title="Ward-wise incident load">
          {wardStats.length === 0 ? <EmptyState text="No incident data" /> : (
            <div className="space-y-2.5">
              {wardStats.slice(0, 8).map((w) => {
                const max = wardStats[0].incidents || 1;
                const pct = Math.round((w.incidents / max) * 100);
                const resPct = w.incidents ? Math.round((w.resolved / w.incidents) * 100) : 0;
                return (
                  <div key={w.ward}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600"><strong>Ward {w.ward}</strong> · {w.name}</span>
                      <span className="text-slate-500">{w.incidents} incidents · {resPct}% resolved</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-primary-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function TypePie() {
  const [data, setData] = useState<Array<{ name: string; value: number }>>([]);

  useEffect(() => {
    (async () => {
      const { data: rows } = await supabase.from('incidents').select('incident_type');
      const counts: Record<string, number> = {};
      for (const r of rows ?? []) counts[r.incident_type] = (counts[r.incident_type] ?? 0) + 1;
      setData(Object.entries(counts).map(([name, value]) => ({ name: name.replace(/_/g, ' '), value })).sort((a, b) => b.value - a.value).slice(0, 6));
    })();
  }, []);

  if (data.length === 0) return <EmptyState text="No incident data" />;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>
          {data.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
        </Pie>
        <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}
