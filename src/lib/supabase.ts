const API_BASE = (import.meta.env.VITE_API_URL as string) || '/api';
const TOKEN_KEY = 'scnms_token';

type AuthListener = (event: 'SIGNED_IN' | 'SIGNED_OUT', user: Profile | null) => void;
const authListeners = new Set<AuthListener>();

function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function apiFetch<T = unknown>(path: string, body?: unknown, method = 'POST'): Promise<{ data: T | null; error: { message: string } | null }> {
  try {
    const token = getToken();
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined && method !== 'GET' ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { data: null, error: { message: json.error || `Request failed (${res.status})` } };
    }
    return { data: (json.data !== undefined ? json.data : json) as T, error: null };
  } catch (err) {
    return { data: null, error: { message: (err as Error).message } };
  }
}

class QueryBuilder<T = any> implements PromiseLike<{ data: T | null; error: { message: string } | null }> {
  private table: string;
  private action: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private filters: Array<{ op: string; col: string; operator?: string; val: unknown }> = [];
  private orderCfg: { col: string; ascending: boolean } | null = null;
  private limitVal: number | null = null;
  private isSingle = false;
  private isMaybeSingle = false;
  private payloadVal: unknown = null;

  constructor(table: string) {
    this.table = table;
  }

  select(cols = '*') {
    if (this.action === 'select') {
      this.selectCols = cols;
    }
    return this;
  }

  insert(payload: unknown) {
    this.action = 'insert';
    this.payloadVal = payload;
    return this;
  }

  update(payload: unknown) {
    this.action = 'update';
    this.payloadVal = payload;
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push({ op: 'eq', col, val });
    return this;
  }

  in(col: string, val: unknown[]) {
    this.filters.push({ op: 'in', col, val });
    return this;
  }

  not(col: string, operator: string, val: unknown) {
    this.filters.push({ op: 'not', col, operator, val });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.orderCfg = { col, ascending: opts?.ascending ?? true };
    return this;
  }

  limit(n: number) {
    this.limitVal = n;
    return this;
  }

  single(): QueryBuilder<any> {
    this.isSingle = true;
    return this as unknown as QueryBuilder<any>;
  }

  maybeSingle(): QueryBuilder<any> {
    this.isMaybeSingle = true;
    return this as unknown as QueryBuilder<any>;
  }

  private exec() {
    return apiFetch<T>(`/data/query/${this.table}`, {
      action: this.action,
      select: this.selectCols,
      filters: this.filters,
      order: this.orderCfg,
      limit: this.limitVal,
      single: this.isSingle,
      maybeSingle: this.isMaybeSingle,
      payload: this.payloadVal,
    });
  }

  then<TResult1 = { data: T | null; error: { message: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: T | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.exec().then(onfulfilled, onrejected);
  }
}

export const supabase = {
  from<T = any[]>(table: string) {
    return new QueryBuilder<T>(table);
  },

  async rpc<T = any>(name: string, params: Record<string, unknown> = {}) {
    return apiFetch<T>(`/rpc/${name}`, params);
  },

  functions: {
    async invoke<T = any>(name: string, opts?: { body?: Record<string, unknown> }) {
      return apiFetch<T>(`/functions/${name}`, opts?.body ?? {});
    },
  },

  auth: {
    async getUser(): Promise<{ data: { user: Profile | null }; error: { message: string } | null }> {
      if (!getToken()) return { data: { user: null }, error: null };
      const res = await apiFetch<{ user: Profile }>('/auth/me', undefined, 'GET');
      if (res.error || !res.data?.user) {
        setToken(null);
        return { data: { user: null }, error: res.error };
      }
      return { data: { user: res.data.user }, error: null };
    },

    async signInWithPassword({ email, password }: { email: string; password: string }) {
      const res = await apiFetch<{ token: string; user: Profile }>('/auth/login', { email, password });
      if (res.error || !res.data?.token) {
        return { data: { user: null }, error: res.error || { message: 'Login failed' } };
      }
      setToken(res.data.token);
      authListeners.forEach((cb) => cb('SIGNED_IN', res.data!.user));
      return { data: { user: res.data.user }, error: null };
    },

    async signOut() {
      setToken(null);
      authListeners.forEach((cb) => cb('SIGNED_OUT', null));
      return { error: null };
    },

    onAuthStateChange(callback: AuthListener) {
      authListeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              authListeners.delete(callback);
            },
          },
        },
      };
    },
  },

  channel(_name: string) {
    const ch = {
      on: (_event: string, _filter: unknown, _cb: (payload: { new: unknown }) => void) => ch,
      subscribe: () => ch,
    };
    return ch;
  },

  removeChannel(_channel: unknown) {
    return Promise.resolve('ok');
  },
};

export type Role =
  | 'super_admin'
  | 'commissioner'
  | 'department_head'
  | 'operations_controller'
  | 'field_officer'
  | 'maintenance_engineer'
  | 'iot_admin'
  | 'data_analyst'
  | 'citizen';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  department_id: string | null;
  ward_id: string | null;
  phone: string | null;
  is_active: boolean;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  contact_email: string | null;
  sla_hours_default: number;
}

export interface Ward {
  id: string;
  ward_number: number;
  name: string;
  population: number | null;
}

export interface Asset {
  id: string;
  asset_code: string;
  name: string;
  asset_type: string;
  category: string;
  status: string;
  criticality: string;
  health_score: number;
  ward_id: string | null;
  department_id: string | null;
  last_maintenance_at: string | null;
  next_maintenance_due: string | null;
  metadata: Record<string, unknown>;
  lat: number | null;
  lng: number | null;
}

export interface Device {
  id: string;
  device_code: string;
  name: string;
  device_type: string;
  asset_id: string | null;
  ward_id: string | null;
  status: string;
  battery_level: number | null;
  last_seen_at: string | null;
  metadata: { thresholds?: { min?: number; max?: number }; unit?: string } & Record<string, unknown>;
}

export interface Reading {
  id: number;
  device_id: string;
  reading_type: string;
  value: number;
  unit: string | null;
  recorded_at: string;
  is_anomaly: boolean;
  anomaly_reason: string | null;
}

export interface Incident {
  id: string;
  code: string;
  title: string;
  description: string | null;
  incident_type: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: string;
  source: string;
  asset_id: string | null;
  device_id: string | null;
  ward_id: string | null;
  department_id: string | null;
  assigned_team_id: string | null;
  sla_due_at: string | null;
  sla_breached: boolean;
  escalation_level: number;
  resolved_at: string | null;
  created_at: string;
}

export interface IncidentHistoryEntry {
  id: number;
  incident_id: string;
  action: string;
  actor_profile_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface WorkOrder {
  id: string;
  code: string;
  title: string;
  description: string | null;
  wo_type: string;
  status: string;
  priority: string;
  incident_id: string | null;
  asset_id: string | null;
  team_id: string | null;
  department_id: string | null;
  ward_id: string | null;
  due_at: string | null;
  completed_at: string | null;
  completion_notes: string | null;
}

export interface Team {
  id: string;
  name: string;
  department_id: string | null;
  ward_id: string | null;
  status: string;
  skills: string[];
}

export interface Vehicle {
  id: string;
  code: string;
  vehicle_type: string;
  department_id: string | null;
  team_id: string | null;
  status: string;
  capacity_kg: number | null;
}

export interface Complaint {
  id: string;
  code: string;
  citizen_profile_id: string;
  title: string;
  description: string | null;
  category: string;
  status: string;
  incident_id: string | null;
  ward_id: string | null;
  photo_url: string | null;
  created_at: string;
}

export interface Notification {
  id: number;
  title: string;
  body: string | null;
  notification_type: string;
  ref_table: string | null;
  ref_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AutomationRule {
  id: string;
  name: string;
  description: string | null;
  event_type: string;
  conditions: Record<string, unknown>;
  actions: unknown[];
  is_active: boolean;
  run_count: number;
  last_run_at: string | null;
}

export interface Recommendation {
  id: string;
  asset_id: string;
  recommendation: string;
  risk_level: string;
  failure_probability: number;
  basis: string | null;
  status: string;
  created_at: string;
}

export interface EnvironmentalReading {
  id: number;
  station_asset_id: string | null;
  ward_id: string | null;
  metric: string;
  value: number;
  unit: string | null;
  quality_band: string | null;
  recorded_at: string;
}

export interface TrafficRecord {
  id: number;
  location_asset_id: string | null;
  ward_id: string | null;
  density_level: string;
  vehicle_count: number | null;
  avg_speed_kph: number | null;
  congestion_index: number | null;
  recorded_at: string;
}

export interface AuditLog {
  id: number;
  actor_profile_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export async function fetchGeoPoints(
  table: 'assets' | 'incidents' | 'complaints' | 'iot_devices'
): Promise<Array<{ id: string; label: string; lat: number; lng: number; kind: string }>> {
  const { data, error } = await supabase.rpc('scnms_geo_points', { p_table: table });
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ id: string; label: string; lat: number; lng: number; kind: string }>;
}
