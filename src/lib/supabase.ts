import type { Role } from './rbac';

export type { Role };

const API_BASE = (import.meta.env.VITE_API_URL as string) || '/api';
const TOKEN_KEY = 'scnms_token';

type AuthListener = (event: 'SIGNED_IN' | 'SIGNED_OUT', user: Profile | null) => void;
const authListeners = new Set<AuthListener>();

function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T = unknown>(
  path: string,
  body?: unknown,
  method = 'POST'
): Promise<{ data: T | null; error: { message: string } | null }> {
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  single(): QueryBuilder<any> {
    this.isSingle = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this as unknown as QueryBuilder<any>;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  maybeSingle(): QueryBuilder<any> {
    this.isMaybeSingle = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from<T = any[]>(table: string) {
    return new QueryBuilder<T>(table);
  },

  async rpc<T = unknown>(name: string, params: Record<string, unknown> = {}) {
    return apiFetch<T>(`/rpc/${name}`, params);
  },

  functions: {
    async invoke<T = unknown>(name: string, opts?: { body?: Record<string, unknown> }) {
      return apiFetch<T>(`/functions/${name}`, opts?.body ?? {});
    },
  },

  auth: {
    async getUser(): Promise<{ data: { user: Profile | null }; error: { message: string } | null }> {
      if (!getToken()) return { data: { user: null }, error: null };
      const res = await apiFetch<{ user: Profile }>('/auth/me', undefined, 'GET');
      if (res.error || !res.data?.user) {
        setAuthToken(null);
        return { data: { user: null }, error: res.error };
      }
      return { data: { user: res.data.user }, error: null };
    },

    async signInWithPassword({ email, password }: { email: string; password: string }) {
      const res = await apiFetch<{ token: string; user: Profile }>('/auth/login', {
        identifier: email,
        password,
      });
      if (res.error || !res.data?.token) {
        return { data: { user: null }, error: res.error || { message: 'Login failed' } };
      }
      setAuthToken(res.data.token);
      authListeners.forEach((cb) => cb('SIGNED_IN', res.data!.user));
      return { data: { user: res.data.user }, error: null };
    },

    async registerAccount(payload: {
      full_name: string;
      username: string;
      email: string;
      phone?: string;
      password: string;
      confirm_password: string;
      role: string;
      designation?: string;
      ward_id?: string | null;
      department_id?: string | null;
      zone_id?: string | null;
    }) {
      const res = await apiFetch<{
        pending_approval: boolean;
        message?: string;
        token?: string;
        user: Profile;
      }>('/auth/register', payload, 'POST');
      if (res.error || !res.data) {
        return { data: null, error: res.error || { message: 'Registration failed' } };
      }
      if (res.data.token && !res.data.pending_approval) {
        setAuthToken(res.data.token);
        authListeners.forEach((cb) => cb('SIGNED_IN', res.data!.user));
      }
      return { data: res.data, error: null };
    },

    async forgotPassword(identifier: string) {
      return apiFetch<{ ok: boolean; message: string; dev_reset_token?: string }>(
        '/auth/forgot-password',
        { identifier },
        'POST'
      );
    },

    async resetPassword(payload: {
      identifier: string;
      token: string;
      new_password: string;
      confirm_password: string;
    }) {
      return apiFetch<{ ok: boolean; message: string }>('/auth/reset-password', payload, 'POST');
    },

    async changePassword(payload: {
      current_password: string;
      new_password: string;
      confirm_password: string;
    }) {
      const res = await apiFetch<{ ok: boolean; token: string; user: Profile }>(
        '/auth/change-password',
        payload,
        'POST'
      );
      if (!res.error && res.data?.token) {
        setAuthToken(res.data.token);
      }
      return res;
    },

    async getPublicOptions() {
      return apiFetch<{
        organizations: Organization[];
        zones: Zone[];
        wards: Ward[];
        departments: Department[];
      }>('/auth/public-options', undefined, 'GET');
    },

    async signOut() {
      if (getToken()) {
        await apiFetch('/auth/logout', {}, 'POST').catch(() => {});
      }
      setAuthToken(null);
      authListeners.forEach((cb) => cb('SIGNED_OUT', null));
      return { error: null };
    },

    async signOutAll() {
      if (getToken()) {
        await apiFetch('/auth/logout-all', {}, 'POST').catch(() => {});
      }
      setAuthToken(null);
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

  channel() {
    const ch = {
      on: () => ch,
      subscribe: () => ch,
    };
    return ch;
  },

  removeChannel() {
    return Promise.resolve('ok');
  },
};

export const usersApi = {
  list: () => apiFetch<Profile[]>('/users', undefined, 'GET'),
  meta: () =>
    apiFetch<{
      roles: Array<{ id: Role; label: string }>;
      all_permissions: string[];
      role_permissions: Record<string, string[]>;
    }>('/users/meta/permissions', undefined, 'GET'),
  details: (id: string) =>
    apiFetch<{
      user: Profile;
      organization: Organization | null;
      zone: Zone | null;
      department: Department | null;
      ward: Ward | null;
      role_default_permissions: string[];
      active_sessions: number;
      recent_audit_logs: AuditLog[];
    }>(`/users/${id}`, undefined, 'GET'),
  create: (payload: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; user_id: string; user: Profile }>('/users', payload, 'POST'),
  edit: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ user: Profile }>(`/users/${id}`, payload, 'PATCH'),
  assignRole: (id: string, role: string, designation?: string) =>
    apiFetch<{ user: Profile }>(`/users/${id}/role`, { role, designation }, 'PATCH'),
  assignZone: (id: string, zone_id: string | null, ward_id?: string | null) =>
    apiFetch<{ user: Profile }>(`/users/${id}/zone`, { zone_id, ward_id }, 'PATCH'),
  assignDepartment: (id: string, department_id: string | null) =>
    apiFetch<{ user: Profile }>(`/users/${id}/department`, { department_id }, 'PATCH'),
  updateStatus: (id: string, status: 'active' | 'pending' | 'suspended') =>
    apiFetch<{ user: Profile }>(`/users/${id}/status`, { status }, 'PATCH'),
  resetPassword: (id: string, new_password: string) =>
    apiFetch<{ ok: boolean; message: string }>(`/users/${id}/reset-password`, { new_password }, 'POST'),
  managePermissions: (id: string, granted: string[], revoked: string[]) =>
    apiFetch<{ user: Profile }>(`/users/${id}/permissions`, { granted, revoked }, 'PATCH'),
  revokeSessions: (id: string) =>
    apiFetch<{ ok: boolean }>(`/users/${id}/revoke-sessions`, {}, 'POST'),
};

export const orgApi = {
  hierarchy: () =>
    apiFetch<{
      organizations: Organization[];
      zones: Zone[];
      wards: Ward[];
      departments: Department[];
      teams: Team[];
    }>('/org/hierarchy', undefined, 'GET'),
  createZone: (payload: { code: string; name: string; description?: string; admin_profile_id?: string | null }) =>
    apiFetch<{ zone: Zone }>('/org/zones', payload, 'POST'),
  updateZone: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ zone: Zone }>(`/org/zones/${id}`, payload, 'PATCH'),
  assignWardZone: (wardId: string, zone_id: string | null) =>
    apiFetch<{ ward: Ward }>(`/org/wards/${wardId}/zone`, { zone_id }, 'PATCH'),
};

export interface OperationRequestRecord {
  id: string;
  request_code: string;
  title: string;
  description: string;
  category: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  status: string;
  source_zone_id: string;
  source_department_id: string | null;
  destination_zone_id: string;
  destination_department_id: string | null;
  requested_by_user_id: string;
  requested_by_name: string;
  required_resources: string;
  reason: string;
  expected_completion_date: string;
  submitted_at: string;
  assigned_team_id: string | null;
  assigned_personnel_id: string | null;
  progress_percent: number;
  latest_progress_note: string | null;
  completion_notes: string | null;
  is_escalated: boolean;
  escalation_level: number;
  source_zone?: { id: string; code: string; name: string } | null;
  destination_zone?: { id: string; code: string; name: string } | null;
  source_department?: { id: string; code: string; name: string } | null;
  destination_department?: { id: string; code: string; name: string } | null;
  assigned_team?: { id: string; name: string; zone_id: string | null; department_id: string | null } | null;
  assigned_personnel?: { id: string; full_name: string; role: string } | null;
  attachment_count?: number;
}

export interface OperationRequestCapabilities {
  can_approve: boolean;
  can_reject: boolean;
  can_request_info: boolean;
  can_provide_info: boolean;
  can_assign: boolean;
  can_accept: boolean;
  can_start: boolean;
  can_update_progress: boolean;
  can_upload_evidence: boolean;
  can_complete: boolean;
  can_verify: boolean;
  can_close: boolean;
  can_escalate: boolean;
  can_cancel: boolean;
}

export interface OperationRequestHistoryEntry {
  id: string;
  action: string;
  from_status: string | null;
  to_status: string | null;
  actor_profile_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  notes: string | null;
  created_at: string;
}

export interface OperationRequestAttachmentRecord {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  attachment_type: 'supporting' | 'evidence';
  uploaded_by_name: string | null;
  notes: string | null;
  created_at: string;
}

export interface OperationRequestMeta {
  zones: Zone[];
  departments: Department[];
  wards: Ward[];
  teams: Team[];
  personnel: Profile[];
}

export interface OperationRequestDetail {
  request: OperationRequestRecord;
  history: OperationRequestHistoryEntry[];
  attachments: OperationRequestAttachmentRecord[];
  capabilities: OperationRequestCapabilities;
}

export interface OperationRequestFilters {
  direction?: 'all' | 'incoming' | 'outgoing';
  zone_id?: string;
  department_id?: string;
  status?: string;
  priority?: string;
  from_date?: string;
  to_date?: string;
  search?: string;
}

function operationRequestAction<T>(
  id: string,
  action: string,
  body: Record<string, unknown> = {}
) {
  return apiFetch<T>(`/operation-requests/${encodeURIComponent(id)}/${action}`, body, 'POST');
}

export const operationRequestsApi = {
  meta: () => apiFetch<OperationRequestMeta>('/operation-requests/meta', undefined, 'GET'),
  list: (filters: OperationRequestFilters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    const query = params.toString();
    return apiFetch<OperationRequestRecord[]>(
      `/operation-requests${query ? `?${query}` : ''}`,
      undefined,
      'GET'
    );
  },
  detail: (id: string) =>
    apiFetch<OperationRequestDetail>(`/operation-requests/${encodeURIComponent(id)}`, undefined, 'GET'),
  create: (payload: Record<string, unknown>) =>
    apiFetch<{ request: OperationRequestRecord }>('/operation-requests', payload, 'POST'),
  approve: (id: string, notes = '') => operationRequestAction<{ request: OperationRequestRecord }>(id, 'approve', { notes }),
  reject: (id: string, reason: string) => operationRequestAction<{ request: OperationRequestRecord }>(id, 'reject', { reason }),
  requestInfo: (id: string, notes: string) => operationRequestAction<{ request: OperationRequestRecord }>(id, 'request-info', { notes }),
  provideInfo: (id: string, notes: string) => operationRequestAction<{ request: OperationRequestRecord }>(id, 'provide-info', { notes }),
  assign: (id: string, payload: { team_id?: string; assigned_personnel_id?: string; notes?: string }) =>
    operationRequestAction<{ request: OperationRequestRecord }>(id, 'assign', payload),
  accept: (id: string, notes = '') => operationRequestAction<{ request: OperationRequestRecord }>(id, 'accept', { notes }),
  start: (id: string, notes = '') => operationRequestAction<{ request: OperationRequestRecord }>(id, 'start', { notes }),
  progress: (id: string, progress_percent: number, notes: string) =>
    operationRequestAction<{ request: OperationRequestRecord }>(id, 'progress', { progress_percent, notes }),
  upload: (id: string, attachment: Record<string, unknown>) =>
    apiFetch<{ attachments: OperationRequestAttachmentRecord[] }>(`/operation-requests/${encodeURIComponent(id)}/attachments`, { attachments: [attachment] }, 'POST'),
  complete: (id: string, notes: string) => operationRequestAction<{ request: OperationRequestRecord }>(id, 'complete', { notes }),
  verify: (id: string, notes: string, rating: number) => operationRequestAction<{ request: OperationRequestRecord }>(id, 'verify', { notes, rating }),
  close: (id: string, notes = '') => operationRequestAction<{ request: OperationRequestRecord }>(id, 'close', { notes }),
  escalate: (id: string, reason: string) => operationRequestAction<{ request: OperationRequestRecord }>(id, 'escalate', { reason }),
  cancel: (id: string, reason: string) => operationRequestAction<{ request: OperationRequestRecord }>(id, 'cancel', { reason }),
};

export async function downloadOperationRequestAttachment(
  requestId: string,
  attachmentId: string,
  fileName: string
): Promise<string | null> {
  try {
    const token = getToken();
    const response = await fetch(
      `${API_BASE}/operation-requests/${encodeURIComponent(requestId)}/attachments/${encodeURIComponent(attachmentId)}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      return body.error || `Attachment download failed (${response.status})`;
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

export interface Organization {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  contact_email: string | null;
  is_active: boolean;
}

export interface Zone {
  id: string;
  code: string;
  name: string;
  description: string | null;
  organization_id: string | null;
  admin_profile_id: string | null;
  is_active: boolean;
}

export interface Profile {
  id: string;
  user_code?: string;
  username?: string;
  email: string;
  full_name: string;
  role: Role;
  designation?: string | null;
  organization_id?: string | null;
  zone_id?: string | null;
  department_id: string | null;
  ward_id: string | null;
  phone: string | null;
  status?: 'active' | 'pending' | 'suspended';
  is_active: boolean;
  permissions?: string[];
  permissions_override?: {
    granted: string[];
    revoked: string[];
  };
  last_login_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  organization_id?: string | null;
  zone_id?: string | null;
  contact_email: string | null;
  sla_hours_default: number;
}

export interface Ward {
  id: string;
  ward_number: number;
  name: string;
  organization_id?: string | null;
  zone_id?: string | null;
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
  zone_id?: string | null;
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
  zone_id?: string | null;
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
  zone_id?: string | null;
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
  zone_id?: string | null;
  ward_id: string | null;
  due_at: string | null;
  completed_at: string | null;
  completion_notes: string | null;
}

export interface Team {
  id: string;
  name: string;
  department_id: string | null;
  zone_id?: string | null;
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
  zone_id?: string | null;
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
