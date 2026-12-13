import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, Clock3, FileText, Plus, RefreshCw, Upload, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  Department,
  OperationRequestCapabilities,
  OperationRequestDetail,
  OperationRequestFilters,
  OperationRequestMeta,
  OperationRequestRecord,
  OperationRequestAttachmentRecord,
  downloadOperationRequestAttachment,
  operationRequestsApi,
} from '../lib/supabase';
import { EmptyState, ErrorState, Loading, Modal, SeverityChip, StatusChip } from '../components/ui';

type Direction = 'incoming' | 'outgoing';
type RequestAction =
  | 'approve' | 'reject' | 'request-info' | 'provide-info' | 'assign' | 'accept'
  | 'start' | 'progress' | 'complete' | 'verify' | 'close' | 'escalate' | 'cancel';

const STATUSES = [
  'pending_approval', 'info_requested', 'approved', 'rejected', 'assigned',
  'in_progress', 'completed', 'verified', 'closed', 'cancelled',
];
const CATEGORIES = [
  ['water_support', 'Water support'],
  ['power_restoration', 'Power restoration'],
  ['traffic_diversion', 'Traffic diversion'],
  ['waste_clearance', 'Waste clearance'],
  ['drainage_emergency', 'Drainage emergency'],
  ['equipment_loan', 'Equipment loan'],
  ['workforce_backup', 'Workforce backup'],
  ['environmental_inspection', 'Environmental inspection'],
  ['infrastructure_repair', 'Infrastructure repair'],
  ['other', 'Other'],
];
const ACCEPTED_FILES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain', 'text/csv', 'application/json']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const EMPTY_DEPARTMENTS: Department[] = [];

const initialForm = {
  title: '',
  description: '',
  source_zone_id: '',
  source_department_id: '',
  destination_zone_id: '',
  destination_department_id: '',
  category: 'other',
  priority: 'medium',
  required_resources: '',
  reason: '',
  expected_completion_date: '',
};

function localDateAfterDays(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`Unable to read ${file.name}`));
        return;
      }
      const base64 = reader.result.slice(reader.result.indexOf(',') + 1);
      resolve(`data:${file.type};base64,${base64}`);
    };
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function departmentOptions(departments: Department[], zoneId: string) {
  return departments.filter((department) => !department.zone_id || department.zone_id === zoneId);
}

function ActionButton({ children, onClick, disabled = false, secondary = false }: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={secondary ? 'btn-ghost !py-2' : 'btn-primary !py-2 disabled:opacity-50'}>
      {children}
    </button>
  );
}

export function OperationRequests() {
  const { profile, hasPermission } = useAuth();
  const [meta, setMeta] = useState<OperationRequestMeta | null>(null);
  const [rows, setRows] = useState<OperationRequestRecord[]>([]);
  const [direction, setDirection] = useState<Direction>('outgoing');
  const [filters, setFilters] = useState<OperationRequestFilters>({ search: '' });
  const [detail, setDetail] = useState<OperationRequestDetail | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ ...initialForm });
  const [supportingFiles, setSupportingFiles] = useState<File[]>([]);
  const [actionNotes, setActionNotes] = useState('');
  const [progressPercent, setProgressPercent] = useState(25);
  const [teamId, setTeamId] = useState('');
  const [personId, setPersonId] = useState('');
  const [rating, setRating] = useState(5);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadMeta = useCallback(async () => {
    const result = await operationRequestsApi.meta();
    if (result.error || !result.data) {
      setError(result.error?.message || 'Unable to load request options');
      return;
    }
    setMeta(result.data);
    setForm((current) => ({
      ...current,
      source_zone_id: current.source_zone_id || profile?.zone_id || result.data?.zones[0]?.id || '',
      source_department_id: current.source_department_id || profile?.department_id || '',
      expected_completion_date: current.expected_completion_date || localDateAfterDays(1),
    }));
  }, [profile?.zone_id, profile?.department_id]);

  const loadRows = useCallback(async () => {
    setLoading(true);
    const result = await operationRequestsApi.list({
      ...filters,
      direction,
    });
    if (result.error) {
      setError(result.error.message);
    } else {
      setRows(result.data ?? []);
      setError('');
    }
    setLoading(false);
  }, [direction, filters]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const zones = meta?.zones ?? [];
  const departments = meta?.departments ?? EMPTY_DEPARTMENTS;
  const sourceDepartments = useMemo(
    () => departmentOptions(departments, form.source_zone_id),
    [departments, form.source_zone_id]
  );
  const destinationDepartments = useMemo(
    () => departmentOptions(departments, form.destination_zone_id),
    [departments, form.destination_zone_id]
  );

  const openDetail = async (id: string) => {
    setBusy(true);
    setError('');
    const result = await operationRequestsApi.detail(id);
    if (result.error || !result.data) {
      setError(result.error?.message || 'Unable to load request');
    } else {
      setDetail(result.data);
      setActionNotes('');
      setTeamId(result.data.request.assigned_team_id ?? '');
      setPersonId(result.data.request.assigned_personnel_id ?? '');
      setProgressPercent(Math.max(10, Math.min(95, result.data.request.progress_percent + 15)));
    }
    setBusy(false);
  };

  const closeDetail = () => {
    setDetail(null);
    setActionNotes('');
  };

  const handleFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    const invalid = files.find((file) => !ACCEPTED_FILES.has(file.type) || file.size < 1 || file.size > MAX_FILE_BYTES);
    if (files.length + supportingFiles.length > 5) {
      setError('You can attach up to five files per request.');
    } else if (invalid) {
      setError(`${invalid.name}: choose a PNG, JPEG, WEBP, PDF, TXT, CSV, or JSON file up to 2 MB.`);
    } else {
      setError('');
      setSupportingFiles((current) => [...current, ...files]);
    }
    event.target.value = '';
  };

  const createRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile || !meta) return;
    setBusy(true);
    setError('');
    setMessage('');
    const created = await operationRequestsApi.create({
      ...form,
      source_department_id: form.source_department_id || null,
      destination_department_id: form.destination_department_id || null,
    });
    if (created.error || !created.data?.request) {
      setError(created.error?.message || 'Could not submit the request');
      setBusy(false);
      return;
    }

    const request = created.data.request;
    setCreateOpen(false);
    setForm({ ...initialForm, source_zone_id: profile.zone_id || '', source_department_id: profile.department_id || '', expected_completion_date: localDateAfterDays(1) });
    const filesToUpload = supportingFiles;
    setSupportingFiles([]);
    let uploadError = '';
    try {
      for (const file of filesToUpload) {
        const uploaded = await operationRequestsApi.upload(request.id, {
          file_name: file.name,
          mime_type: file.type,
          data_url: await readAsDataUrl(file),
          attachment_type: 'supporting',
        });
        if (uploaded.error) {
          uploadError = uploaded.error.message;
          break;
        }
      }
    } catch (uploadFailure) {
      uploadError = (uploadFailure as Error).message;
    }
    await loadRows();
    await openDetail(request.id);
    setMessage(uploadError
      ? `Request ${request.request_code} was sent, but an attachment could not be uploaded: ${uploadError}`
      : `Request ${request.request_code} sent successfully.`);
    setBusy(false);
  };

  const performAction = async (action: RequestAction) => {
    if (!detail) return;
    const id = detail.request.id;
    const notes = actionNotes.trim();
    if (['reject', 'request-info', 'provide-info', 'progress', 'escalate', 'cancel'].includes(action) && notes.length < 3) {
      setError('Enter a short note or reason before continuing.');
      return;
    }
    if (action === 'assign' && !teamId && !personId) {
      setError('Select a receiving-zone team or staff member to assign.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');
    let result: { data: unknown; error: { message: string } | null };
    switch (action) {
      case 'approve': result = await operationRequestsApi.approve(id, notes); break;
      case 'reject': result = await operationRequestsApi.reject(id, notes); break;
      case 'request-info': result = await operationRequestsApi.requestInfo(id, notes); break;
      case 'provide-info': result = await operationRequestsApi.provideInfo(id, notes); break;
      case 'assign': result = await operationRequestsApi.assign(id, { team_id: teamId || undefined, assigned_personnel_id: personId || undefined, notes }); break;
      case 'accept': result = await operationRequestsApi.accept(id, notes); break;
      case 'start': result = await operationRequestsApi.start(id, notes); break;
      case 'progress': result = await operationRequestsApi.progress(id, progressPercent, notes); break;
      case 'complete': result = await operationRequestsApi.complete(id, notes); break;
      case 'verify': result = await operationRequestsApi.verify(id, notes, rating); break;
      case 'close': result = await operationRequestsApi.close(id, notes); break;
      case 'escalate': result = await operationRequestsApi.escalate(id, notes); break;
      case 'cancel': result = await operationRequestsApi.cancel(id, notes); break;
    }
    if (result.error) {
      setError(result.error.message);
    } else {
      setMessage('Request updated.');
      await Promise.all([loadRows(), openDetail(id)]);
    }
    setBusy(false);
  };

  const uploadEvidence = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!detail || !files.length) return;
    const invalid = files.find((file) => !ACCEPTED_FILES.has(file.type) || file.size < 1 || file.size > MAX_FILE_BYTES);
    if (invalid) {
      setError(`${invalid.name}: choose a PNG, JPEG, WEBP, PDF, TXT, CSV, or JSON file up to 2 MB.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      for (const file of files) {
        const uploaded = await operationRequestsApi.upload(detail.request.id, {
          file_name: file.name,
          mime_type: file.type,
          data_url: await readAsDataUrl(file),
          attachment_type: 'evidence',
        });
        if (uploaded.error) {
          setError(uploaded.error.message);
          break;
        }
      }
    } catch (uploadFailure) {
      setError((uploadFailure as Error).message);
    }
    await openDetail(detail.request.id);
    setBusy(false);
  };

  const downloadAttachment = async (attachment: OperationRequestAttachmentRecord) => {
    if (!detail) return;
    setError('');
    const downloadError = await downloadOperationRequestAttachment(detail.request.id, attachment.id, attachment.file_name);
    if (downloadError) setError(downloadError);
  };

  const capabilities: OperationRequestCapabilities | null = detail?.capabilities ?? null;
  const showActions = (caps: OperationRequestCapabilities) =>
    caps.can_approve || caps.can_reject || caps.can_request_info || caps.can_provide_info ||
    caps.can_assign || caps.can_accept || caps.can_start || caps.can_update_progress ||
    caps.can_upload_evidence || caps.can_complete || caps.can_verify || caps.can_close ||
    caps.can_escalate || caps.can_cancel;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-slate-800">
            <ArrowLeftRight size={21} className="text-primary-600" />
            <h1 className="text-xl font-bold">Inter-Zone Operation Requests</h1>
          </div>
          <p className="text-sm text-slate-500 mt-1">Coordinate and track operational support between zones.</p>
        </div>
        {hasPermission('op_requests.create') && (
          <button type="button" onClick={() => { setError(''); setMessage(''); setCreateOpen(true); }}
            className="btn-primary flex items-center justify-center gap-2">
            <Plus size={16} /> Send Operation Request
          </button>
        )}
      </div>

      {error && !detail && <ErrorState message={error} retry={() => { void loadRows(); void loadMeta(); }} />}
      {message && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</div>}

      <div className="flex border-b border-slate-200">
        {(['outgoing', 'incoming'] as const).map((value) => (
          <button type="button" key={value} onClick={() => setDirection(value)}
            className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${direction === value ? 'border-primary-600 text-primary-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {value === 'outgoing' ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}
            {value === 'outgoing' ? 'Outgoing Requests' : 'Incoming Requests'}
          </button>
        ))}
      </div>

      <div className="panel grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <input className="input lg:col-span-2" placeholder="Search request ID, title or zone"
          value={filters.search ?? ''} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
        <select className="input" value={filters.zone_id ?? ''} onChange={(e) => setFilters({ ...filters, zone_id: e.target.value })}>
          <option value="">All zones</option>{zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
        </select>
        <select className="input" value={filters.department_id ?? ''} onChange={(e) => setFilters({ ...filters, department_id: e.target.value })}>
          <option value="">All departments</option>{departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
        </select>
        <select className="input" value={filters.status ?? ''} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">All statuses</option>{STATUSES.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
        </select>
        <select className="input" value={filters.priority ?? ''} onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
          <option value="">All priorities</option>{['low', 'medium', 'high', 'critical'].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
        </select>
        <label className="text-xs text-slate-500">From<input type="date" className="input mt-1" value={filters.from_date ?? ''} onChange={(e) => setFilters({ ...filters, from_date: e.target.value })} /></label>
        <label className="text-xs text-slate-500">To<input type="date" className="input mt-1" value={filters.to_date ?? ''} onChange={(e) => setFilters({ ...filters, to_date: e.target.value })} /></label>
        <button type="button" onClick={() => void loadRows()} disabled={loading} className="btn-ghost flex items-center justify-center gap-2 self-end">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {loading ? <Loading label="Loading operation requests..." /> : rows.length === 0 ? (
        <div className="panel"><EmptyState text={`No ${direction} requests match these filters`} hint="Send a request or adjust the filters." /></div>
      ) : (
        <div className="grid gap-3">
          {rows.map((request) => (
            <article key={request.id} className="panel flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-primary-700">{request.request_code}</span>
                  <StatusChip status={request.status} />
                  <SeverityChip level={request.priority} />
                  {request.is_escalated && <span className="text-xs font-semibold text-red-600">Escalated L{request.escalation_level}</span>}
                </div>
                <h2 className="mt-1 truncate font-semibold text-slate-800">{request.title}</h2>
                <div className="mt-1 grid gap-x-5 gap-y-1 text-xs text-slate-500 sm:grid-cols-2">
                  <span>{direction === 'outgoing' ? 'Destination zone' : 'Requesting zone'}: {direction === 'outgoing' ? request.destination_zone?.name : request.source_zone?.name}</span>
                  <span>{direction === 'outgoing' ? 'Assigned personnel / team' : 'Requesting department'}: {direction === 'outgoing' ? request.assigned_personnel?.full_name || request.assigned_team?.name || 'Not assigned' : request.source_department?.name || '—'}</span>
                  {direction === 'incoming' && <span>Assigned team: {request.assigned_team?.name || 'Not assigned'}</span>}
                  <span>Submitted: {request.submitted_at ? new Date(request.submitted_at).toLocaleString() : '—'}</span>
                  <span>Expected: {request.expected_completion_date ? new Date(request.expected_completion_date).toLocaleDateString() : '—'}</span>
                </div>
              </div>
              <button type="button" onClick={() => void openDetail(request.id)} className="btn-ghost flex shrink-0 items-center justify-center gap-2">
                <FileText size={15} /> View Request
              </button>
            </article>
          ))}
        </div>
      )}

      {createOpen && (
        <Modal title="Send Operation Request" wide onClose={() => !busy && setCreateOpen(false)}>
          {!meta ? <Loading label="Loading zones and departments..." /> : (
            <form onSubmit={createRequest} className="space-y-4">
              <div className="rounded-lg bg-primary-50 px-3 py-2 text-sm text-primary-800">
                Request ID is generated when submitted. Requesting user: <strong>{profile?.full_name}</strong>
                {profile?.zone_id && <> · Zone: <strong>{zones.find((zone) => zone.id === profile.zone_id)?.name ?? 'Your assigned zone'}</strong></>}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="block text-xs font-medium text-slate-600 md:col-span-2">Request title<input required minLength={3} maxLength={180} className="input mt-1" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
                <label className="block text-xs font-medium text-slate-600 md:col-span-2">Description<textarea required minLength={5} maxLength={2500} rows={3} className="input mt-1" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
                {!profile?.zone_id && <label className="block text-xs font-medium text-slate-600">Requesting zone<select required className="input mt-1" value={form.source_zone_id} onChange={(e) => setForm({ ...form, source_zone_id: e.target.value, source_department_id: '' })}><option value="">Choose zone</option>{zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>}
                <label className="block text-xs font-medium text-slate-600">Requesting department<select className="input mt-1" value={form.source_department_id} onChange={(e) => setForm({ ...form, source_department_id: e.target.value })}><option value="">No department</option>{sourceDepartments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</select></label>
                <label className="block text-xs font-medium text-slate-600">Destination zone<select required className="input mt-1" value={form.destination_zone_id} onChange={(e) => setForm({ ...form, destination_zone_id: e.target.value, destination_department_id: '' })}><option value="">Choose destination</option>{zones.filter((zone) => zone.id !== form.source_zone_id).map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>
                <label className="block text-xs font-medium text-slate-600">Destination department<select className="input mt-1" value={form.destination_department_id} onChange={(e) => setForm({ ...form, destination_department_id: e.target.value })}><option value="">Any department</option>{destinationDepartments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</select></label>
                <label className="block text-xs font-medium text-slate-600">Operation category<select className="input mt-1" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <label className="block text-xs font-medium text-slate-600">Priority<select className="input mt-1" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{['low', 'medium', 'high', 'critical'].map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
                <label className="block text-xs font-medium text-slate-600">Expected completion date<input type="date" required min={localDateAfterDays(0)} className="input mt-1" value={form.expected_completion_date} onChange={(e) => setForm({ ...form, expected_completion_date: e.target.value })} /></label>
                <label className="block text-xs font-medium text-slate-600 md:col-span-2">Required resources<textarea rows={2} maxLength={1000} className="input mt-1" placeholder="Teams, equipment, vehicles or supplies" value={form.required_resources} onChange={(e) => setForm({ ...form, required_resources: e.target.value })} /></label>
                <label className="block text-xs font-medium text-slate-600 md:col-span-2">Reason for request<textarea required minLength={3} maxLength={1000} rows={2} className="input mt-1" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
                <label className="block text-xs font-medium text-slate-600 md:col-span-2">Supporting attachments (PNG/JPEG/WEBP/PDF/TXT/CSV/JSON, max 2 MB each)
                  <input type="file" multiple accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.csv,.json" className="input mt-1" onChange={handleFiles} />
                </label>
              </div>
              {supportingFiles.length > 0 && <div className="flex flex-wrap gap-2">{supportingFiles.map((file, i) => <span key={`${file.name}-${i}`} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{file.name}<button type="button" onClick={() => setSupportingFiles((current) => current.filter((_, n) => n !== i))} className="ml-2 text-slate-400" aria-label={`Remove ${file.name}`}><X size={12} /></button></span>)}</div>}
              {error && <ErrorState message={error} />}
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button type="button" onClick={() => setCreateOpen(false)} disabled={busy} className="btn-ghost">Cancel</button>
                <button type="submit" disabled={busy} className="btn-primary">{busy ? 'Sending...' : 'Send Request'}</button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {detail && capabilities && (
        <Modal title={`Request ${detail.request.request_code}`} wide onClose={closeDetail}>
          <div className="space-y-4">
            {error && <ErrorState message={error} />}
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip status={detail.request.status} />
              <SeverityChip level={detail.request.priority} />
              <span className="text-xs text-slate-500">{detail.request.category.replace(/_/g, ' ')}</span>
              {detail.request.is_escalated && <span className="text-xs font-semibold text-red-600">Escalation level {detail.request.escalation_level}</span>}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-800">{detail.request.title}</h2>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{detail.request.description}</p>
            </div>
            <div className="grid gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
              <div><span className="text-slate-500">Requesting zone:</span> {detail.request.source_zone?.name ?? '—'}</div>
              <div><span className="text-slate-500">Requesting department:</span> {detail.request.source_department?.name ?? '—'}</div>
              <div><span className="text-slate-500">Destination zone:</span> {detail.request.destination_zone?.name ?? '—'}</div>
              <div><span className="text-slate-500">Destination department:</span> {detail.request.destination_department?.name ?? '—'}</div>
              <div><span className="text-slate-500">Requested by:</span> {detail.request.requested_by_name}</div>
              <div><span className="text-slate-500">Expected:</span> {new Date(detail.request.expected_completion_date).toLocaleString()}</div>
              <div className="sm:col-span-2"><span className="text-slate-500">Required resources:</span> {detail.request.required_resources || 'Not specified'}</div>
              <div className="sm:col-span-2"><span className="text-slate-500">Reason:</span> {detail.request.reason}</div>
              {detail.request.assigned_team && <div><span className="text-slate-500">Assigned team:</span> {detail.request.assigned_team.name}</div>}
              {detail.request.assigned_personnel && <div><span className="text-slate-500">Assigned personnel:</span> {detail.request.assigned_personnel.full_name}</div>}
            </div>
            {['assigned', 'in_progress', 'completed', 'verified', 'closed'].includes(detail.request.status) && (
              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Operation progress</span><span>{detail.request.progress_percent}%</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-primary-600" style={{ width: `${detail.request.progress_percent}%` }} /></div>
                {detail.request.latest_progress_note && <p className="mt-1 text-xs text-slate-500">{detail.request.latest_progress_note}</p>}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <section className="rounded-lg border border-slate-200 p-3">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700"><Clock3 size={15} /> Request history</h3>
                <ol className="max-h-52 space-y-3 overflow-y-auto">
                  {detail.history.map((entry) => (
                    <li key={entry.id} className="relative border-l border-slate-200 pl-3">
                      <span className="absolute -left-1 top-1 h-2 w-2 rounded-full bg-primary-500" />
                      <div className="text-xs font-semibold text-slate-700">{entry.action.replace(/_/g, ' ')} · {entry.actor_name || 'System'}</div>
                      <div className="text-[11px] text-slate-400">{new Date(entry.created_at).toLocaleString()}</div>
                      {entry.notes && <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-500">{entry.notes}</p>}
                    </li>
                  ))}
                </ol>
              </section>
              <section className="rounded-lg border border-slate-200 p-3">
                <h3 className="mb-2 text-sm font-semibold text-slate-700">Attachments & evidence</h3>
                <ul className="max-h-36 space-y-2 overflow-y-auto">
                  {detail.attachments.map((file) => (
                    <li key={file.id} className="flex items-center justify-between gap-2 text-xs">
                      <button type="button" onClick={() => void downloadAttachment(file)} className="truncate text-left text-primary-700 hover:underline">{file.file_name}</button>
                      <span className="shrink-0 text-slate-400">{file.attachment_type} · {file.uploaded_by_name}</span>
                    </li>
                  ))}
                  {detail.attachments.length === 0 && <li className="text-xs text-slate-400">No attachments uploaded.</li>}
                </ul>
                {capabilities.can_upload_evidence && (
                  <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-primary-700">
                    <Upload size={14} /> Upload Evidence
                    <input type="file" multiple accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.csv,.json" className="sr-only" onChange={(e) => void uploadEvidence(e)} />
                  </label>
                )}
              </section>
            </div>

            {showActions(capabilities) && (
              <section className="space-y-3 rounded-lg border border-primary-100 bg-primary-50/40 p-3">
                <h3 className="text-sm font-semibold text-slate-700">Request actions</h3>
                <textarea rows={2} maxLength={1500} className="input" placeholder="Add a note, reason, or completion details as required" value={actionNotes} onChange={(e) => setActionNotes(e.target.value)} />
                <div className="flex flex-wrap items-end gap-2">
                  {capabilities.can_approve && <ActionButton disabled={busy} onClick={() => void performAction('approve')}><Check size={14} className="mr-1 inline" />Approve Request</ActionButton>}
                  {capabilities.can_reject && <ActionButton secondary disabled={busy} onClick={() => void performAction('reject')}>Reject Request</ActionButton>}
                  {capabilities.can_request_info && <ActionButton secondary disabled={busy} onClick={() => void performAction('request-info')}>Request More Information</ActionButton>}
                  {capabilities.can_provide_info && <ActionButton disabled={busy} onClick={() => void performAction('provide-info')}>Provide Information</ActionButton>}
                  {capabilities.can_assign && (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-xs text-slate-500">Team<select className="input mt-1 min-w-40" value={teamId} onChange={(e) => setTeamId(e.target.value)}><option value="">No team</option>{(meta?.teams ?? []).filter((team) => {
                        const teamZoneId = team.zone_id || meta?.wards.find((ward) => ward.id === team.ward_id)?.zone_id;
                        return teamZoneId === detail.request.destination_zone_id &&
                          (!detail.request.destination_department_id || team.department_id === detail.request.destination_department_id);
                      }).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
                      <label className="text-xs text-slate-500">Staff member<select className="input mt-1 min-w-40" value={personId} onChange={(e) => setPersonId(e.target.value)}><option value="">No individual</option>{(meta?.personnel ?? []).filter((person) => person.zone_id === detail.request.destination_zone_id && (!detail.request.destination_department_id || person.department_id === detail.request.destination_department_id)).map((person) => <option key={person.id} value={person.id}>{person.full_name}</option>)}</select></label>
                      <ActionButton disabled={busy} onClick={() => void performAction('assign')}>Assign Team</ActionButton>
                    </div>
                  )}
                  {capabilities.can_accept && <ActionButton disabled={busy} onClick={() => void performAction('accept')}>Accept Request</ActionButton>}
                  {capabilities.can_start && <ActionButton disabled={busy} onClick={() => void performAction('start')}>Start Operation</ActionButton>}
                  {capabilities.can_update_progress && <><label className="text-xs text-slate-500">Progress %<input type="number" min={0} max={100} className="input mt-1 w-24" value={progressPercent} onChange={(e) => setProgressPercent(Number(e.target.value))} /></label><ActionButton disabled={busy} onClick={() => void performAction('progress')}>Update Progress</ActionButton></>}
                  {capabilities.can_complete && <ActionButton disabled={busy} onClick={() => void performAction('complete')}>Mark Completed</ActionButton>}
                  {capabilities.can_verify && <><label className="text-xs text-slate-500">Rating<select className="input mt-1 w-20" value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((score) => <option key={score} value={score}>{score}/5</option>)}</select></label><ActionButton disabled={busy} onClick={() => void performAction('verify')}>Verify Completion</ActionButton></>}
                  {capabilities.can_close && <ActionButton disabled={busy} onClick={() => void performAction('close')}>Close Request</ActionButton>}
                  {capabilities.can_escalate && <ActionButton secondary disabled={busy} onClick={() => void performAction('escalate')}>Escalate Request</ActionButton>}
                  {capabilities.can_cancel && <ActionButton secondary disabled={busy} onClick={() => void performAction('cancel')}>Cancel Request</ActionButton>}
                </div>
              </section>
            )}
            {message && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</div>}
            <div className="flex justify-end border-t border-slate-100 pt-3">
              <button type="button" onClick={closeDetail} disabled={busy} className="btn-ghost">Done</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
