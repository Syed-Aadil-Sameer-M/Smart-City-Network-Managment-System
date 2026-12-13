import { ReactNode, useState } from 'react';
import { X } from 'lucide-react';

export function Panel({ title, children, right, className = '' }: { title?: string; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={`panel animate-fade-in ${className}`}>
      {title && (
        <div className="panel-header">
          <h3 className="panel-title">{title}</h3>
          {right}
        </div>
      )}
      <div className="p-4">{children}</div>
    </div>
  );
}

export function StatCard({ label, value, sub, tone = 'slate', icon }: {
  label: string; value: string | number; sub?: string; tone?: Tone; icon?: ReactNode;
}) {
  const tones: Record<Tone, string> = {
    slate: 'text-slate-900', red: 'text-red-600', amber: 'text-amber-600',
    green: 'text-emerald-600', blue: 'text-primary-600', cyan: 'text-cyan-600',
  };
  return (
    <div className="panel p-4 flex items-start justify-between animate-fade-in">
      <div>
        <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">{label}</div>
        <div className={`text-2xl font-bold mt-1 ${tones[tone]}`}>{value}</div>
        {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
      </div>
      {icon && <div className={`p-2 rounded-lg ${iconTone[tone]}`}>{icon}</div>}
    </div>
  );
}

const iconTone: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-600', red: 'bg-red-50 text-red-600', amber: 'bg-amber-50 text-amber-600',
  green: 'bg-emerald-50 text-emerald-600', blue: 'bg-primary-50 text-primary-600', cyan: 'bg-cyan-50 text-cyan-600',
};

export type Tone = 'slate' | 'red' | 'amber' | 'green' | 'blue' | 'cyan';

const sevMap: Record<string, string> = {
  critical: 'bg-red-100 text-red-700 ring-1 ring-red-200',
  high: 'bg-orange-100 text-orange-700 ring-1 ring-orange-200',
  medium: 'bg-amber-100 text-amber-700 ring-1 ring-amber-200',
  low: 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200',
};

export function SeverityChip({ level }: { level: string }) {
  return <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold capitalize ${sevMap[level] ?? 'bg-slate-100 text-slate-600'}`}>{level}</span>;
}

const statusMap: Record<string, string> = {
  open: 'bg-primary-100 text-primary-700', assigned: 'bg-indigo-100 text-indigo-700',
  in_progress: 'bg-amber-100 text-amber-700', resolved: 'bg-emerald-100 text-emerald-700',
  verified: 'bg-emerald-200 text-emerald-800', closed: 'bg-slate-200 text-slate-600',
  escalated: 'bg-red-100 text-red-700', submitted: 'bg-primary-100 text-primary-700',
  triaged: 'bg-indigo-100 text-indigo-700', pending: 'bg-amber-100 text-amber-700',
  completed: 'bg-emerald-100 text-emerald-700', cancelled: 'bg-slate-200 text-slate-600',
  operational: 'bg-emerald-100 text-emerald-700', degraded: 'bg-amber-100 text-amber-700',
  faulty: 'bg-red-100 text-red-700', under_maintenance: 'bg-primary-100 text-primary-700',
  decommissioned: 'bg-slate-200 text-slate-500', online: 'bg-emerald-100 text-emerald-700',
  offline: 'bg-slate-200 text-slate-500', maintenance: 'bg-amber-100 text-amber-700',
  available: 'bg-emerald-100 text-emerald-700', in_use: 'bg-amber-100 text-amber-700',
  out_of_service: 'bg-red-100 text-red-700', active: 'bg-emerald-100 text-emerald-700',
  inactive: 'bg-slate-200 text-slate-500', suspended: 'bg-red-100 text-red-700',
  on_assignment: 'bg-primary-100 text-primary-700',
  low: 'bg-emerald-100 text-emerald-700', moderate: 'bg-amber-100 text-amber-700',
  high: 'bg-orange-100 text-orange-700', gridlock: 'bg-red-100 text-red-700',
  good: 'bg-emerald-100 text-emerald-700', poor: 'bg-orange-100 text-orange-700',
  hazardous: 'bg-red-100 text-red-700', rejected: 'bg-slate-200 text-slate-500',
  reopened: 'bg-red-100 text-red-700',
};

export function StatusChip({ status }: { status: string }) {
  return <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold capitalize ${statusMap[status] ?? 'bg-slate-100 text-slate-600'}`}>{status.replace(/_/g, ' ')}</span>;
}

export function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onClose} />
      <div className={`relative bg-white rounded-xl shadow-pop w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto animate-fade-in`}>
        <div className="panel-header sticky top-0 bg-white z-10">
          <h3 className="panel-title">{title}</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-100 text-slate-500" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, onConfirm, onCancel, confirmLabel = 'Confirm', busy = false }: {
  title: string; message: string; onConfirm: () => void; onCancel: () => void; confirmLabel?: string; busy?: boolean;
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="text-sm text-slate-600">{message}</p>
      <div className="flex justify-end gap-2 mt-5">
        <button className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn-danger" onClick={onConfirm} disabled={busy}>{busy ? 'Working...' : confirmLabel}</button>
      </div>
    </Modal>
  );
}

export function Loading({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div className="py-12 flex flex-col items-center gap-3 text-slate-400">
      <span className="inline-block w-6 h-6 border-2 border-slate-300 border-t-primary-500 rounded-full animate-spin" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="my-4 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center justify-between gap-4">
      <span>{message}</span>
      {retry && <button onClick={retry} className="btn-ghost !py-1.5">Retry</button>}
    </div>
  );
}

export function EmptyState({ text = 'No records found', hint }: { text?: string; hint?: string }) {
  return (
    <div className="py-10 text-center">
      <div className="text-sm text-slate-400">{text}</div>
      {hint && <div className="text-xs text-slate-400 mt-1">{hint}</div>}
    </div>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  className?: string;
}

export function DataTable<T extends { id?: string | number }>({ columns, rows, pageSize = 10, empty }: {
  columns: Column<T>[]; rows: T[]; pageSize?: number; empty?: string;
}) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  const [page, setPage] = useState(0);

  const sorted = [...rows];
  if (sortKey) {
    const col = columns.find((c) => c.key === sortKey);
    if (col?.sortValue) sorted.sort((a, b) => {
      const va = col.sortValue!(a), vb = col.sortValue!(b);
      return va < vb ? -1 * dir : va > vb ? 1 * dir : 0;
    });
  }
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  if (page >= pages) setPage(0);
  const slice = sorted.slice(page * pageSize, page * pageSize + pageSize);

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={`th ${c.sortValue ? 'cursor-pointer select-none hover:text-slate-700' : ''} ${c.className ?? ''}`}
                  onClick={() => c.sortValue && (sortKey === c.key ? setDir(dir === 1 ? -1 : 1) : (setSortKey(c.key), setDir(1)))}>
                  {c.header}{sortKey === c.key ? (dir === 1 ? ' ↑' : ' ↓') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.map((row, i) => (
              <tr key={row.id ?? i} className="border-t border-slate-100 hover:bg-slate-50/70 transition-colors">
                {columns.map((c) => (
                  <td key={c.key} className={`td ${c.className ?? ''}`}>{c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length === 0 && <EmptyState text={empty} />}
      {sorted.length > pageSize && (
        <div className="flex items-center justify-between pt-3 text-xs text-slate-500">
          <span>{sorted.length} records</span>
          <div className="flex gap-1">
            <button className="btn-ghost !px-2 !py-1" disabled={page === 0} onClick={() => setPage(page - 1)}>Prev</button>
            <span className="px-2 py-1">{page + 1} / {pages}</span>
            <button className="btn-ghost !px-2 !py-1" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
