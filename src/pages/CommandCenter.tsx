import { useEffect, useState } from 'react';
import {
  AlertTriangle, ShieldAlert, Activity, Gauge, RadioTower, Siren, ArrowLeftRight,
  ClipboardList, HeartPulse, Wrench,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, RadialBarChart, RadialBar, Legend,
} from 'recharts';
import { supabase, Incident } from '../lib/supabase';
import { Panel, StatCard, SeverityChip, StatusChip, Loading, ErrorState, EmptyState } from '../components/ui';
import { useAuth } from '../lib/auth';

interface CenterData {
  assets: { total: number; operational: number; degraded: number; faulty: number; under_maintenance: number; avg_health: number };
  incidents: { open_total: number; critical: number; high: number; sla_breached: number; unassigned: number; resolved_today: number };
  work_orders: { pending: number; assigned: number; in_progress: number; completed_total: number };
  devices: { total: number; online: number; offline: number; faulty: number; anomalies_24h: number };
  complaints: { open: number; total: number };
  ward_incidents: Array<{ ward: number; name: string; open_incidents: number }>;
  department_load: Array<{ code: string; name: string; sla_hours: number; open_incidents: number; pending_work_orders: number }>;
  latest_readings: Record<string, { value: number; unit: string | null; at: string }>;
}

const SEV_COLORS = { critical: '#dc2626', high: '#ea580c', medium: '#d97706', low: '#059669' };

export function CommandCenter({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { hasPermission } = useAuth();
  const [data, setData] = useState<CenterData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data: d, error: e } = await supabase.rpc('scnms_command_center');
    if (e) setError(e.message);
    else setData(d as CenterData);
    const { data: inc } = await supabase
      .from('incidents').select('*')
      .order('created_at', { ascending: false }).limit(8);
    setRecent(inc ?? []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 60_000);
    return () => clearInterval(iv);
  }, []);

  if (error) return <ErrorState message={error} retry={load} />;
  if (loading || !data) return <Loading label="Loading city overview..." />;

  const deptChart = data.department_load.map((d) => ({
    name: d.code,
    incidents: d.open_incidents,
    workOrders: d.pending_work_orders,
  }));

  const assetPie = [
    { name: 'Operational', value: data.assets.operational, color: '#059669' },
    { name: 'Degraded', value: data.assets.degraded, color: '#d97706' },
    { name: 'Faulty', value: data.assets.faulty, color: '#dc2626' },
    { name: 'Maintenance', value: data.assets.under_maintenance, color: '#2563eb' },
  ].filter((x) => x.value > 0);

  const sevPie = [
    { name: 'Critical', value: data.incidents.critical, color: SEV_COLORS.critical },
    { name: 'High', value: data.incidents.high, color: SEV_COLORS.high },
    { name: 'Other open', value: Math.max(0, data.incidents.open_total - data.incidents.critical - data.incidents.high), color: '#94a3b8' },
  ].filter((x) => x.value > 0);

  const healthGauge = [{ name: 'health', value: data.assets.avg_health, fill: data.assets.avg_health < 50 ? '#dc2626' : data.assets.avg_health < 70 ? '#d97706' : '#059669' }];
  const wardsHot = data.ward_incidents.filter((w) => w.open_incidents > 0).slice(0, 6);

  return (
    <div className="space-y-5">
      {onNavigate && hasPermission('op_requests.create') && (
        <div className="flex flex-col gap-3 rounded-xl border border-primary-100 bg-primary-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="font-semibold text-slate-800">Need support from another zone?</div>
            <p className="text-sm text-slate-600">Create and track an inter-zone operation request.</p>
          </div>
          <button type="button" onClick={() => onNavigate('oprequests')} className="btn-primary shrink-0">
            <ArrowLeftRight size={15} /> Send Operation Request
          </button>
        </div>
      )}
      {/* stat row */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-4">
        <StatCard label="Open incidents" value={data.incidents.open_total} tone={data.incidents.open_total > 5 ? 'red' : 'blue'} icon={<AlertTriangle size={18} />} sub={`${data.incidents.critical} critical`} />
        <StatCard label="SLA breached" value={data.incidents.sla_breached} tone={data.incidents.sla_breached ? 'red' : 'green'} icon={<ShieldAlert size={18} />} />
        <StatCard label="Unassigned" value={data.incidents.unassigned} tone={data.incidents.unassigned ? 'amber' : 'green'} icon={<Siren size={18} />} />
        <StatCard label="Avg asset health" value={`${data.assets.avg_health}%`} tone={data.assets.avg_health < 60 ? 'amber' : 'green'} icon={<Gauge size={18} />} sub={`${data.assets.total} assets`} />
        <StatCard label="Devices online" value={`${data.devices.online}/${data.devices.total}`} tone={data.devices.offline ? 'amber' : 'green'} icon={<RadioTower size={18} />} sub={`${data.devices.anomalies_24h} anomalies 24h`} />
        <StatCard label="Resolved today" value={data.incidents.resolved_today} tone="green" icon={<Activity size={18} />} />
      </div>

      <div className="grid xl:grid-cols-3 gap-5">
        {/* department load */}
        <Panel title="Department workload" className="xl:col-span-2">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={deptChart} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={28} />
              <Tooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: 10, fontSize: 12, border: '1px solid #e2e8f0' }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="incidents" name="Open incidents" fill="#dc6b3d" radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Bar dataKey="workOrders" name="Active work orders" fill="#3b8df6" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        {/* health gauge */}
        <Panel title="City asset health">
          <ResponsiveContainer width="100%" height={240}>
            <RadialBarChart data={healthGauge} innerRadius="70%" outerRadius="100%" startAngle={210} endAngle={-30}>
              <RadialBar dataKey="value" cornerRadius={8} background={{ fill: '#f1f5f9' }} />
            </RadialBarChart>
          </ResponsiveContainer>
          <div className="text-center -mt-32 mb-20 pointer-events-none">
            <div className={`text-4xl font-bold ${data.assets.avg_health < 50 ? 'text-red-600' : data.assets.avg_health < 70 ? 'text-amber-600' : 'text-emerald-600'}`}>{data.assets.avg_health}%</div>
            <div className="text-xs text-slate-400 mt-1">average across all assets</div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div><div className="font-bold text-emerald-600">{data.assets.operational}</div><div className="text-slate-400">operational</div></div>
            <div><div className="font-bold text-amber-600">{data.assets.degraded}</div><div className="text-slate-400">degraded</div></div>
            <div><div className="font-bold text-red-600">{data.assets.faulty}</div><div className="text-slate-400">faulty</div></div>
          </div>
        </Panel>
      </div>

      <div className="grid xl:grid-cols-3 gap-5">
        {/* incident severity + wards */}
        <Panel title="Open incidents by severity">
          {sevPie.length === 0 ? <EmptyState text="All clear - no open incidents" /> : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={sevPie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3} strokeWidth={0}>
                  {sevPie.map((s) => <Cell key={s.name} fill={s.color} />)}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel title="Infrastructure status">
          {assetPie.length === 0 ? <EmptyState /> : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={assetPie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3} strokeWidth={0}>
                  {assetPie.map((s) => <Cell key={s.name} fill={s.color} />)}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel title="Ward hotspot ranking">
          {wardsHot.length === 0 ? <EmptyState text="All wards clear" /> : (
            <div className="space-y-2.5">
              {wardsHot.map((w) => {
                const max = Math.max(...wardsHot.map((x) => x.open_incidents));
                return (
                  <div key={w.ward}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600 font-medium">Ward {w.ward} · {w.name}</span>
                      <span className="font-bold text-slate-700">{w.open_incidents}</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-red-500 transition-all"
                        style={{ width: `${(w.open_incidents / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid xl:grid-cols-2 gap-5">
        {/* live activity */}
        <Panel title="Live operational activity" right={
          <button onClick={() => onNavigate?.('incidents')} className="text-xs text-primary-600 hover:underline font-medium">View all</button>
        }>
          {recent.length === 0 ? <EmptyState /> : (
            <div className="space-y-2.5">
              {recent.map((i) => (
                <div key={i.id} className="flex items-start gap-3 text-sm border-l-2 pl-3 py-0.5"
                  style={{ borderColor: i.severity === 'critical' ? '#dc2626' : i.severity === 'high' ? '#ea580c' : i.sla_breached ? '#dc2626' : '#cbd5e1' }}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[11px] text-slate-400">{i.code}</span>
                      <SeverityChip level={i.severity} />
                      <StatusChip status={i.status} />
                    </div>
                    <div className="text-slate-700 font-medium truncate mt-0.5">{i.title}</div>
                    <div className="text-[11px] text-slate-400">{new Date(i.created_at).toLocaleString()}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* sensor snapshot + work orders */}
        <div className="space-y-5">
          <Panel title="Latest sensor readings">
            {Object.keys(data.latest_readings).length === 0 ? <EmptyState /> : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                {Object.entries(data.latest_readings).slice(0, 9).map(([type, r]) => (
                  <div key={type} className="bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-400 uppercase tracking-wide truncate">{type.replace(/_/g, ' ')}</div>
                    <div className="text-sm font-bold text-slate-800">{r.value} <span className="text-[10px] font-normal text-slate-400">{r.unit}</span></div>
                    <div className="text-[10px] text-slate-400">{new Date(r.at).toLocaleTimeString()}</div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <div className="grid grid-cols-3 gap-4">
            <StatCard label="WO pending" value={data.work_orders.pending} tone="amber" icon={<ClipboardList size={17} />} />
            <StatCard label="WO active" value={data.work_orders.assigned + data.work_orders.in_progress} tone="blue" icon={<Wrench size={17} />} />
            <StatCard label="Open complaints" value={data.complaints.open} tone={data.complaints.open ? 'amber' : 'green'} icon={<HeartPulse size={17} />} />
          </div>
        </div>
      </div>
    </div>
  );
}
