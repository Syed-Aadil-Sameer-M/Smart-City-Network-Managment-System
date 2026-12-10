import { useEffect, useState } from 'react';
import { Droplets, Zap, Car, Trash2, Leaf, Waves, Gauge, AlertTriangle } from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { supabase, Asset, Incident, EnvironmentalReading, TrafficRecord } from '../lib/supabase';
import { Panel, StatCard, StatusChip, SeverityChip, Loading, ErrorState, EmptyState, DataTable, Column } from '../components/ui';

const DEPARTMENTS: Record<string, { title: string; icon: string; category: string; incidentTypes: string[] }> = {
  water: { title: 'Water Management', icon: 'Droplets', category: 'water', incidentTypes: ['water_leak', 'water_shortage'] },
  electricity: { title: 'Electricity Management', icon: 'Zap', category: 'electricity', incidentTypes: ['power_outage', 'transformer_fault', 'streetlight_out'] },
  traffic: { title: 'Traffic Management', icon: 'Car', category: 'traffic', incidentTypes: ['traffic_accident', 'congestion'] },
  waste: { title: 'Waste Management', icon: 'Trash2', category: 'waste', incidentTypes: ['bin_overflow', 'illegal_dumping'] },
  environment: { title: 'Environmental Monitoring', icon: 'Leaf', category: 'environment', incidentTypes: ['air_pollution', 'noise_complaint'] },
  drainage: { title: 'Drainage Management', icon: 'Waves', category: 'public_works', incidentTypes: ['drainage_block', 'drainage_overflow'] },
};

const ICONS: Record<string, typeof Droplets> = { Droplets, Zap, Car, Trash2, Leaf, Waves };

export function DepartmentModule({ module }: { module: string }) {
  const cfg = DEPARTMENTS[module] ?? DEPARTMENTS.water;
  const Icon = ICONS[cfg.icon] ?? Droplets;
  const [assets, setAssets] = useState<Asset[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [env, setEnv] = useState<EnvironmentalReading[]>([]);
  const [traffic, setTraffic] = useState<TrafficRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      setTypeFilter('');
      const [a, i] = await Promise.all([
        supabase.from('assets').select('*').eq('category', cfg.category).order('asset_code'),
        supabase.from('incidents').select('*').in('incident_type', cfg.incidentTypes).order('created_at', { ascending: false }).limit(50),
      ]);
      if (a.error) setError(a.error.message);
      setAssets(a.data ?? []);
      setIncidents(i.data ?? []);

      if (module === 'environment') {
        const { data: e } = await supabase.from('environmental_readings').select('*').order('recorded_at', { ascending: false }).limit(30);
        setEnv(e ?? []);
      }
      if (module === 'traffic') {
        const { data: t } = await supabase.from('traffic_records').select('*').order('recorded_at', { ascending: false }).limit(30);
        setTraffic(t ?? []);
      }
      setLoading(false);
    })().catch((err) => { setError((err as Error).message); setLoading(false); });
  }, [module, cfg.category, cfg.incidentTypes]);

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={() => window.location.reload()} />;

  const avgHealth = assets.length ? Math.round(assets.reduce((s, a) => s + a.health_score, 0) / assets.length) : 0;
  const openIncidents = incidents.filter((i) => !['resolved', 'verified', 'closed'].includes(i.status));
  const unhealthy = assets.filter((a) => a.status === 'degraded' || a.status === 'faulty');
  const filteredIncidents = typeFilter ? incidents.filter((i) => i.incident_type === typeFilter) : incidents;
  const drainedAssets = module === 'drainage'
    ? assets.filter((a) => a.asset_type === 'drainage')
    : assets;

  const assetCols: Column<Asset>[] = [
    { key: 'asset_code', header: 'Code', render: (a) => <span className="font-mono text-xs text-slate-500">{a.asset_code}</span>, sortValue: (a) => a.asset_code },
    { key: 'name', header: 'Asset', sortValue: (a) => a.name },
    { key: 'asset_type', header: 'Type', render: (a) => <span className="text-xs capitalize">{a.asset_type.replace(/_/g, ' ')}</span> },
    { key: 'status', header: 'Status', render: (a) => <StatusChip status={a.status} />, sortValue: (a) => a.status },
    { key: 'health_score', header: 'Health', render: (a) => (
        <div className="flex items-center gap-2">
          <div className="w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className={`h-full rounded-full ${a.health_score < 40 ? 'bg-red-500' : a.health_score < 70 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${a.health_score}%` }} />
          </div>
          <span className="text-xs font-semibold">{a.health_score}%</span>
        </div>
      ), sortValue: (a) => a.health_score },
  ];

  const incidentCols: Column<Incident>[] = [
    { key: 'code', header: 'Code', render: (i) => <span className="font-mono text-xs text-slate-500">{i.code}</span>, sortValue: (i) => i.code },
    { key: 'title', header: 'Incident', sortValue: (i) => i.title },
    { key: 'severity', header: 'Severity', render: (i) => <SeverityChip level={i.severity} />, sortValue: (i) => i.severity },
    { key: 'status', header: 'Status', render: (i) => <StatusChip status={i.status} />, sortValue: (i) => i.status },
    { key: 'created', header: 'Reported', render: (i) => <span className="text-xs">{new Date(i.created_at).toLocaleDateString()}</span>, sortValue: (i) => i.created_at },
  ];

  const envChart = [...env].reverse().map((r) => ({ t: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), v: Number(r.value) }));
  const trafficChart = [...traffic].reverse().map((r) => ({ t: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), v: Number(r.congestion_index ?? 0) }));

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 mb-1">
        <div className="p-2.5 rounded-xl bg-primary-50 text-primary-600"><Icon size={22} /></div>
        <div>
          <h2 className="text-lg font-bold text-slate-800">{cfg.title}</h2>
          <p className="text-xs text-slate-500">Operational overview for the {cfg.category.replace(/_/g, ' ')} network</p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Assets" value={drainedAssets.length} tone="blue" icon={<Gauge size={18} />} />
        <StatCard label="Avg health" value={`${avgHealth}%`} tone={avgHealth < 50 ? 'red' : avgHealth < 70 ? 'amber' : 'green'} icon={<Gauge size={18} />} />
        <StatCard label="Open incidents" value={openIncidents.length} tone={openIncidents.length ? 'red' : 'green'} icon={<AlertTriangle size={18} />} />
        <StatCard label="Degraded / faulty" value={unhealthy.length} tone={unhealthy.length ? 'amber' : 'green'} icon={<AlertTriangle size={18} />} />
      </div>

      {module === 'environment' && env.length > 0 && (
        <Panel title="Air quality trend (AQI)">
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={envChart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="t" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} width={36} />
              <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
              <Area type="monotone" dataKey="v" stroke="#06b6d4" fill="#cffafe" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </Panel>
      )}

      {module === 'traffic' && traffic.length > 0 && (
        <Panel title="Congestion index trend">
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={trafficChart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="t" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} width={36} domain={[0, 1]} />
              <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
              <Area type="monotone" dataKey="v" stroke="#f97316" fill="#ffedd5" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </Panel>
      )}

      {module === 'environment' && env.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {env.slice(0, 4).map((r) => (
            <div key={r.id} className="panel p-3">
              <div className="text-[10px] text-slate-400 uppercase tracking-wide">{r.metric}</div>
              <div className="text-lg font-bold text-slate-800">{r.value} <span className="text-xs font-normal text-slate-400">{r.unit}</span></div>
              <StatusChip status={r.quality_band ?? ''} />
            </div>
          ))}
        </div>
      )}

      {module === 'traffic' && traffic.length > 0 && (
        <Panel title="Latest traffic records">
          <DataTable
            columns={[
              { key: 'recorded_at', header: 'Time', render: (t) => <span className="text-xs">{new Date(t.recorded_at).toLocaleString()}</span>, sortValue: (t) => t.recorded_at },
              { key: 'density_level', header: 'Density', render: (t) => <StatusChip status={t.density_level} /> },
              { key: 'vehicle_count', header: 'Vehicles/hr', sortValue: (t) => t.vehicle_count ?? 0 },
              { key: 'avg_speed_kph', header: 'Avg speed', render: (t) => <span>{t.avg_speed_kph} km/h</span>, sortValue: (t) => t.avg_speed_kph ?? 0 },
              { key: 'congestion_index', header: 'Congestion', render: (t) => <span className="font-semibold">{t.congestion_index}</span>, sortValue: (t) => t.congestion_index ?? 0 },
            ]}
            rows={traffic} pageSize={8} empty="No traffic records"
          />
        </Panel>
      )}

      <Panel title={`${cfg.title} · asset registry`}>
        <DataTable columns={assetCols} rows={drainedAssets} pageSize={10} empty="No assets in this category" />
      </Panel>

      <Panel title={`${cfg.title} · incidents`}>
        {cfg.incidentTypes.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-4">
            <button onClick={() => setTypeFilter('')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${!typeFilter ? 'bg-primary-600 text-white' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'}`}>All</button>
            {cfg.incidentTypes.map((t) => (
              <button key={t} onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition ${typeFilter === t ? 'bg-primary-600 text-white' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
                {t.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        )}
        <DataTable columns={incidentCols} rows={filteredIncidents} pageSize={8} empty="No incidents recorded for this department" />
      </Panel>
    </div>
  );
}
