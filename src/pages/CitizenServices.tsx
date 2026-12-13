import { useEffect, useState, FormEvent } from 'react';
import { MessageSquarePlus, Camera, CheckCircle2, XCircle, Star, Building2 } from 'lucide-react';
import { supabase, Complaint, Ward } from '../lib/supabase';
import { Panel, StatCard, StatusChip, Loading, ErrorState, EmptyState, DataTable, Column, Modal } from '../components/ui';
import { useAuth } from '../lib/auth';

const CATEGORIES = ['water', 'electricity', 'traffic', 'waste', 'environment', 'roads', 'streetlight', 'other'];

export function CitizenServices() {
  const { profile, isStaff, hasPermission } = useAuth();
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [wards, setWards] = useState<Ward[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<Complaint | null>(null);
  const [form, setForm] = useState({ title: '', description: '', category: 'water', ward_id: '' });
  const [photoName, setPhotoName] = useState('');
  const [photoData, setPhotoData] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    let query = supabase.from('complaints').select('*').order('created_at', { ascending: false }).limit(100);
    if (profile && !isStaff) query = query.eq('citizen_profile_id', profile.id);
    const { data, error: e } = await query;
    if (e) setError(e.message);
    setComplaints(data ?? []);
    const { data: w } = await supabase.from('wards').select('*').order('ward_number');
    setWards(w ?? []);
    setLoading(false);
  };

  useEffect(() => {
    if (profile) load();
    // eslint-disable-next-line
  }, [profile?.id]);

  const onPhoto = (file: File | null) => {
    if (!file) { setPhotoName(''); setPhotoData(null); return; }
    setPhotoName(file.name);
    const reader = new FileReader();
    reader.onload = () => setPhotoData(reader.result as string);
    reader.readAsDataURL(file);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: insErr } = await supabase.from('complaints').insert({
      citizen_profile_id: profile!.id,
      title: form.title,
      description: form.description,
      category: form.category,
      ward_id: form.ward_id || null,
      photo_url: photoData,
    });
    if (insErr) setError(insErr.message);
    else { setForm({ title: '', description: '', category: 'water', ward_id: '' }); setPhotoName(''); setPhotoData(null); }
    setBusy(false);
    load();
  };

  const triage = async (c: Complaint) => {
    setError(null);
    const { error: e } = await supabase.rpc('scnms_convert_complaint', {
      p_complaint: c.id, p_actor: profile!.id,
    });
    if (e) setError(e.message);
    load();
  };

  const reject = async (c: Complaint) => {
    const { error: e } = await supabase.from('complaints').update({ status: 'rejected' }).eq('id', c.id);
    if (e) setError(e.message);
    setRejecting(null);
    load();
  };

  const giveFeedback = async (c: Complaint, rating: number) => {
    setError(null);
    const { error: e } = await supabase.from('complaint_feedback').insert({
      complaint_id: c.id, citizen_profile_id: profile!.id, rating,
    });
    if (e) setError(e.message);
    load();
  };

  if (!profile) return <ErrorState message="Please sign in to use citizen services." retry={() => window.location.reload()} />;
  if (loading) return <Loading />;

  const open = complaints.filter((c) => ['submitted', 'triaged', 'reopened'].includes(c.status));
  const resolved = complaints.filter((c) => c.status === 'resolved');

  const cols: Column<Complaint>[] = [
    { key: 'code', header: 'Code', render: (c) => <span className="font-mono text-xs text-slate-500">{c.code}</span>, sortValue: (c) => c.code },
    { key: 'title', header: 'Complaint', render: (c) => (
        <div>
          <div className="font-medium text-sm">{c.title}</div>
          {c.description && <div className="text-xs text-slate-500 line-clamp-1 max-w-sm">{c.description}</div>}
        </div>
      ), sortValue: (c) => c.title },
    { key: 'category', header: 'Category', render: (c) => <span className="text-xs capitalize">{c.category}</span>, sortValue: (c) => c.category },
    { key: 'ward', header: 'Ward', render: (c) => { const w = wards.find((x) => x.id === c.ward_id); return <span className="text-xs">{w ? `Ward ${w.ward_number}` : '—'}</span>; }, sortValue: (c) => c.ward_id ?? '' },
    { key: 'photo', header: 'Photo', render: (c) => c.photo_url
        ? <a href={c.photo_url} target="_blank" rel="noreferrer"><img src={c.photo_url} alt="complaint" className="h-8 w-8 rounded object-cover border border-slate-200" /></a>
        : <span className="text-xs text-slate-300">—</span> },
    { key: 'status', header: 'Status', render: (c) => <StatusChip status={c.status} />, sortValue: (c) => c.status },
    { key: 'created_at', header: 'Submitted', render: (c) => <span className="text-xs">{new Date(c.created_at).toLocaleDateString()}</span>, sortValue: (c) => c.created_at },
    { key: 'actions', header: '', render: (c) => (
        <div className="flex gap-1.5">
          {isStaff && hasPermission('complaints.triage') && ['submitted', 'reopened'].includes(c.status) && (
            <>
              <button onClick={() => triage(c)} className="text-primary-600 hover:underline text-xs font-medium">Convert</button>
              {hasPermission('complaints.reject') && (
                <button onClick={() => setRejecting(c)} className="text-red-500 hover:underline text-xs">Reject</button>
              )}
            </>
          )}
          {!isStaff && c.status === 'resolved' && (
            <FeedbackStars complaint={c} give={giveFeedback} />
          )}
        </div>
      ) },
  ];

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} retry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total complaints" value={complaints.length} tone="blue" icon={<MessageSquarePlus size={18} />} />
        <StatCard label="Awaiting triage" value={open.length} tone={open.length ? 'amber' : 'green'} icon={<Building2 size={18} />} />
        <StatCard label="Resolved" value={resolved.length} tone="green" icon={<CheckCircle2 size={18} />} />
        <StatCard label="Rejection rate" value={complaints.length ? `${Math.round((complaints.filter((c) => c.status === 'rejected').length / complaints.length) * 100)}%` : '0%'} tone="cyan" icon={<XCircle size={18} />} />
      </div>

      <Panel title="Report a civic issue"
        right={<span className="text-[11px] text-slate-400 hidden md:inline">staff triage converts it into a routed incident with SLA</span>}>
        <form onSubmit={submit} className="grid md:grid-cols-4 gap-3">
          <input required placeholder="What is the problem?" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} className="input md:col-span-2" />
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="input capitalize">
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })} className="input">
            <option value="">Select ward</option>
            {wards.map((w) => <option key={w.id} value={w.id}>Ward {w.ward_number} - {w.name}</option>)}
          </select>
          <textarea placeholder="Describe the issue and the exact location" value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="input md:col-span-3" />
          <div className="flex items-center gap-2">
            <label className="btn-ghost !py-1.5 !text-xs cursor-pointer flex items-center gap-1.5">
              <Camera size={13} /> {photoName ? photoName.slice(0, 12) : 'Photo'}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0] ?? null)} />
            </label>
            <button type="submit" disabled={busy} className="btn-primary flex-1 !py-1.5 !text-xs">
              {busy ? 'Submitting...' : 'Submit complaint'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel title={`${isStaff ? 'All citizen complaints' : 'My complaints'} (${complaints.length})`}>
        {complaints.length === 0
          ? <EmptyState text="No complaints yet" hint={isStaff ? 'Citizen-submitted complaints appear here for triage' : 'Use the form above to report your first civic issue'} />
          : <DataTable columns={cols} rows={complaints} pageSize={10} empty="" />}
      </Panel>

      {rejecting && (
        <Modal title="Reject complaint" onClose={() => setRejecting(null)}>
          <p className="text-sm text-slate-600">Reject "{rejecting.title}"? The citizen will see it as rejected. This cannot be undone.</p>
          <div className="flex justify-end gap-2 mt-5">
            <button className="btn-ghost" onClick={() => setRejecting(null)}>Cancel</button>
            <button className="btn-danger" onClick={() => reject(rejecting)}>Reject</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function FeedbackStars({ complaint, give }: { complaint: Complaint; give: (c: Complaint, rating: number) => void }) {
  const [done, setDone] = useState(false);
  if (done) return <span className="text-xs text-emerald-600 flex items-center gap-1"><Star size={12} /> rated</span>;
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((r) => (
        <button key={r} title={`Rate ${r}/5`} onClick={() => { give(complaint, r); setDone(true); }}
          className="text-amber-400 hover:text-amber-500 hover:scale-110 transition-transform">
          <Star size={13} fill="currentColor" />
        </button>
      ))}
    </div>
  );
}
