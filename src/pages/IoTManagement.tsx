import { useEffect, useState, FormEvent } from 'react';
import { Plus, RadioTower, BatteryMedium, Activity, AlertOctagon, Zap } from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import { supabase, Device, Reading } from '../lib/supabase';
import { Panel, StatCard, StatusChip, Loading, ErrorState, EmptyState, DataTable, Column } from '../components/ui';
import { useAuth } from '../lib/auth';

const DEVICE_TYPES = ['water_pressure','water_level','flow_meter','leak_detector','power_meter','transformer_monitor','air_quality','noise_sensor','water_quality','traffic_counter','bin_fill_sensor','temperature','weather_station'];

export function IoTManagement() {
  const { profile } = useAuth();
  const [devices, setDevices] = useState<Device[]>([]);
  const [wards, setWards] = useState<Array<{ id: string; ward_number: number; name: string }>>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
  const [history, setHistory] = useState<Reading[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [form, setForm] = useState({ device_code: '', name: '', device_type: 'water_pressure', ward_id: '', min: '', max: '', unit: '' });

  const load = async () => {
    const { data, error: e } = await supabase.from('iot_devices').select('*').order('device_code');
    if (e) setError(e.message);
    setDevices(data ?? []);
    const { data: r } = await supabase.from('sensor_readings').select('*').order('recorded_at', { ascending: false }).limit(60);
    setReadings(r ?? []);
    const { data: w } = await supabase.from('wards').select('id, ward_number, name').order('ward_number');
    setWards(w ?? []);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const openHistory = async (d: Device) => {
    setSelectedDevice(d);
    const { data: h } = await supabase
      .from('sensor_readings').select('*')
      .eq('device_id', d.id)
      .order('recorded_at', { ascending: true })
      .limit(40);
    setHistory(h ?? []);
  };

  const register = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const thresholds: Record<string, number> = {};
    if (form.min) thresholds.min = Number(form.min);
    if (form.max) thresholds.max = Number(form.max);
    const { error: insErr } = await supabase.from('iot_devices').insert({
      device_code: form.device_code,
      name: form.name,
      device_type: form.device_type,
      ward_id: form.ward_id || null,
      status: 'online',
      metadata: { thresholds, unit: form.unit || null },
    });
    if (insErr) setError(insErr.message);
    else setForm({ device_code: '', name: '', device_type: 'water_pressure', ward_id: '', min: '', max: '', unit: '' });
    setBusy(false);
    load();
  };

  const runSimulation = async () => {
    setSimBusy(true);
    setError(null);
    const { error: fnErr } = await supabase.functions.invoke('simulate-telemetry');
    if (fnErr) setError(`Telemetry simulation failed: ${fnErr.message}`);
    await load();
    setSimBusy(false);
  };

  const online = devices.filter((d) => d.status === 'online').length;
  const lowBattery = devices.filter((d) => d.battery_level != null && d.battery_level < 50).length;
  const anomalyCount = readings.filter((r) => r.is_anomaly).length;
  const threshold = selectedDevice?.metadata?.thresholds;

  const deviceCols: Column<Device>[] = [
    { key: 'device_code', header: 'Code', render: (d) => <span className="font-mono text-xs text-slate-500">{d.device_code}</span>, sortValue: (d) => d.device_code },
    { key: 'name', header: 'Device', sortValue: (d) => d.name },
    { key: 'device_type', header: 'Type', render: (d) => <span className="text-xs capitalize">{d.device_type.replace(/_/g, ' ')}</span> },
    { key: 'status', header: 'Status', render: (d) => <StatusChip status={d.status} />, sortValue: (d) => d.status },
    { key: 'battery', header: 'Battery', render: (d) => (
        <span className={`text-xs flex items-center gap-1 ${d.battery_level != null && d.battery_level < 30 ? 'text-red-600 font-semibold' : ''}`}>
          <BatteryMedium size={13} /> {d.battery_level != null ? `${d.battery_level}%` : '—'}
        </span>
      ), sortValue: (d) => d.battery_level ?? -1 },
    { key: 'thresholds', header: 'Thresholds', render: (d) => (
        <span className="text-xs text-slate-500">
          {d.metadata?.thresholds ? `${d.metadata.thresholds.min ?? '−∞'} – ${d.metadata.thresholds.max ?? '∞'} ${d.metadata.unit ?? ''}` : '—'}
        </span>
      ) },
    { key: 'last_seen', header: 'Last seen', render: (d) => <span className="text-xs">{d.last_seen_at ? new Date(d.last_seen_at).toLocaleTimeString() : 'never'}</span>, sortValue: (d) => d.last_seen_at ?? '' },
    { key: 'actions', header: '', render: (d) => <button onClick={() => openHistory(d)} className="text-primary-600 hover:underline text-xs font-medium">History</button> },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Devices online" value={`${online}/${devices.length}`} tone={online < devices.length ? 'amber' : 'green'} icon={<RadioTower size={18} />} />
        <StatCard label="Anomalies (recent)" value={anomalyCount} tone={anomalyCount ? 'red' : 'green'} icon={<AlertOctagon size={18} />} sub="last 60 readings" />
        <StatCard label="Low battery" value={lowBattery} tone={lowBattery ? 'amber' : 'green'} icon={<BatteryMedium size={18} />} sub="below 50%" />
        <StatCard label="Device types" value={DEVICE_TYPES.length} tone="blue" icon={<Activity size={18} />} />
      </div>

      <Panel title="Telemetry simulation" right={
        <button onClick={runSimulation} disabled={simBusy} className="btn-primary !py-1.5 !text-xs">
          <Zap size={13} className={simBusy ? 'animate-pulse' : ''} /> {simBusy ? 'Running tick...' : 'Run telemetry tick'}
        </button>
      }>
        <p className="text-xs text-slate-500">
          Pushes one live reading per online device through the anomaly engine — threshold breaches repeat-check and auto-create incidents, work orders and preventive maintenance recommendations.
        </p>
      </Panel>

      <Panel title="Register new device" right={<span className="text-[11px] text-slate-400 hidden md:inline">thresholds drive automatic anomaly detection</span>}>
        <form onSubmit={register} className="grid md:grid-cols-4 gap-3">
          <input required placeholder="Device code" value={form.device_code} onChange={(e) => setForm({ ...form, device_code: e.target.value })} className="input" />
          <input required placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input" />
          <select value={form.device_type} onChange={(e) => setForm({ ...form, device_type: e.target.value })} className="input capitalize">
            {DEVICE_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
          </select>
          <select value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })} className="input">
            <option value="">Ward</option>
            {wards.map((w) => <option key={w.id} value={w.id}>Ward {w.ward_number}</option>)}
          </select>
          <input placeholder="Min threshold" type="number" step="any" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} className="input" />
          <input placeholder="Max threshold" type="number" step="any" value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} className="input" />
          <input placeholder="Unit (bar, AQI, %)" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="input" />
          <button type="submit" disabled={busy || !profile} className="btn-primary"><Plus size={15} /> {busy ? 'Saving...' : 'Register device'}</button>
        </form>
      </Panel>

      <Panel title={`Device registry (${devices.length})`}>
        <DataTable columns={deviceCols} rows={devices} pageSize={12} empty="No devices registered" />
      </Panel>

      <Panel title="Live readings feed (anomalies highlighted)">
        {readings.length === 0 ? <Loading /> : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full">
              <thead><tr>
                <th className="th">Time</th><th className="th">Type</th><th className="th">Value</th><th className="th">Anomaly</th>
              </tr></thead>
              <tbody>
                {readings.map((r) => (
                  <tr key={r.id} className={`border-t border-slate-100 ${r.is_anomaly ? 'bg-red-50/70' : 'hover:bg-slate-50/70'} transition-colors`}>
                    <td className="td text-xs">{new Date(r.recorded_at).toLocaleString()}</td>
                    <td className="td text-xs capitalize">{r.reading_type.replace(/_/g, ' ')}</td>
                    <td className="td font-semibold">{r.value} <span className="text-xs font-normal text-slate-400">{r.unit}</span></td>
                    <td className="td text-xs text-red-600">{r.is_anomaly ? r.anomaly_reason : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {selectedDevice && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => setSelectedDevice(null)} />
          <div className="relative bg-white rounded-xl shadow-pop w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-fade-in">
            <div className="panel-header sticky top-0 bg-white z-10">
              <h3 className="panel-title">{selectedDevice.device_code} · reading history</h3>
              <button onClick={() => setSelectedDevice(null)} className="text-xs text-slate-500 hover:text-slate-700">close</button>
            </div>
            <div className="p-5">
              {history.length === 0 ? <EmptyState text="No readings yet - run a telemetry tick" /> : (
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={history.map((h) => ({ t: new Date(h.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), v: Number(h.value) }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="t" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} width={36} />
                    <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                    {threshold?.max != null && <ReferenceLine y={Number(threshold.max)} stroke="#dc2626" strokeDasharray="4 4" label={{ value: 'max', fontSize: 10, fill: '#dc2626', position: 'right' }} />}
                    {threshold?.min != null && <ReferenceLine y={Number(threshold.min)} stroke="#d97706" strokeDasharray="4 4" label={{ value: 'min', fontSize: 10, fill: '#d97706', position: 'right' }} />}
                    <Line type="monotone" dataKey="v" stroke="#3b8df6" strokeWidth={2} dot={{ r: 2.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
              <div className="text-xs text-slate-400 mt-3 flex items-center gap-1.5">
                <Activity size={12} /> {history.length} readings · thresholds {threshold ? `${threshold.min ?? '−∞'} – ${threshold.max ?? '∞'} ${selectedDevice.metadata?.unit ?? ''}` : 'not configured'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
