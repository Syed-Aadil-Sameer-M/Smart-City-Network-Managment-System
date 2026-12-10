import { useEffect, useState } from 'react';
import { Map as MapIcon, Layers, AlertTriangle, RadioTower, MessageSquare, Building2, ZoomIn, ZoomOut, Crosshair } from 'lucide-react';
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { fetchGeoPoints } from '../lib/supabase';
import { Panel, Loading, ErrorState, EmptyState } from '../components/ui';

interface Point { id: string; label: string; lat: number; lng: number; kind: string }

const LAYERS = [
  { id: 'assets', label: 'Infrastructure', icon: Building2, color: '#3b8df6' },
  { id: 'incidents', label: 'Incidents', icon: AlertTriangle, color: '#dc2626' },
  { id: 'iot_devices', label: 'IoT devices', icon: RadioTower, color: '#10b981' },
  { id: 'complaints', label: 'Complaints', icon: MessageSquare, color: '#f59e0b' },
] as const;

const MYSURU: [number, number] = [12.2958, 76.6394];
const kindColors: Record<string, string> = {
  pipeline: '#3b8df6', transformer: '#dc2626', streetlight: '#eab308', road: '#78716c',
  water_tank: '#0ea5e9', drainage: '#0891b2', traffic_signal: '#f97316', smart_bin: '#16a34a',
  pump_station: '#14b8a6', sensor_gateway: '#8b5cf6',
  critical: '#dc2626', high: '#ea580c', medium: '#d97706', low: '#16a34a',
};

function MapControls() {
  const map = useMap();
  return (
    <div className="absolute top-3 right-3 z-[500] flex flex-col gap-1.5">
      <button onClick={() => map.zoomIn()} className="p-2 bg-white rounded-lg shadow-md hover:bg-slate-50 transition-colors" title="Zoom in"><ZoomIn size={16} className="text-slate-700" /></button>
      <button onClick={() => map.zoomOut()} className="p-2 bg-white rounded-lg shadow-md hover:bg-slate-50 transition-colors" title="Zoom out"><ZoomOut size={16} className="text-slate-700" /></button>
      <button onClick={() => map.setView(MYSURU, 12)} className="p-2 bg-white rounded-lg shadow-md hover:bg-slate-50 transition-colors" title="Center on Mysuru"><Crosshair size={16} className="text-slate-700" /></button>
    </div>
  );
}

export function GisMap() {
  const [layer, setLayer] = useState<(typeof LAYERS)[number]['id']>('assets');
  const [points, setPoints] = useState<Point[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        setPoints(await fetchGeoPoints(layer));
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
      setLoading(false);
    })();
  }, [layer]);

  const activeLayer = LAYERS.find((l) => l.id === layer)!;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <MapIcon size={20} className="text-primary-600" />
        <h2 className="text-lg font-bold text-slate-800">City GIS · Mysuru</h2>
        <span className="text-xs text-slate-400">live geospatial layer · OpenStreetMap</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {LAYERS.map((l) => {
          const Icon = l.icon;
          const active = layer === l.id;
          return (
            <button key={l.id} onClick={() => setLayer(l.id)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${active ? 'bg-primary-600 text-white shadow-sm' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
              <Icon size={13} /> {l.label}
            </button>
          );
        })}
      </div>

      {error && <ErrorState message={error} retry={() => setLayer(layer)} />}

      <Panel title={`${activeLayer.label} layer · ${loading ? '...' : `${points.length} geolocated points`}`}
        right={<span className="text-[11px] text-slate-400 flex items-center gap-1"><Layers size={11} /> click a marker for details</span>}>
        <div className="relative rounded-lg overflow-hidden border border-slate-200" style={{ height: 480 }}>
          {loading ? <Loading /> : points.length === 0 ? (
            <EmptyState text={`No geolocated ${activeLayer.label.toLowerCase()} records`} hint="Points appear here as assets, incidents and devices with coordinates are registered" />
          ) : (
            <MapContainer center={MYSURU} zoom={12} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <MapControls />
              {points.map((p) => {
                const color = kindColors[p.kind] ?? activeLayer.color;
                const isIncident = layer === 'incidents';
                return (
                  <CircleMarker key={p.id} center={[p.lat, p.lng]} radius={isIncident ? 8 : 6}
                    pathOptions={{ color: '#ffffff', weight: 1.5, fillColor: color, fillOpacity: 0.9 }}>
                    <Popup>
                      <div className="text-xs" style={{ minWidth: 160 }}>
                        <div className="font-semibold text-slate-800">{p.label}</div>
                        <div className="text-slate-500 capitalize mt-0.5">{p.kind.replace(/_/g, ' ')}</div>
                        <div className="text-slate-400 mt-1">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</div>
                      </div>
                    </Popup>
                  </CircleMarker>
                );
              })}
            </MapContainer>
          )}
        </div>
        {points.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
            {[...new Set(points.map((p) => p.kind))].slice(0, 12).map((k) => (
              <span key={k} className="flex items-center gap-1 capitalize">
                <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: kindColors[k] ?? activeLayer.color }} /> {k.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
