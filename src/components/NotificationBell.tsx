import { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { supabase, Notification } from '../lib/supabase';
import { useAuth } from '../lib/auth';

export function NotificationBell({ dark = false }: { dark?: boolean }) {
  const { profile } = useAuth();
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);

  const load = async () => {
    if (!profile) return;
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('profile_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(20);
    setItems(data ?? []);
  };

  useEffect(() => {
    load();
    if (!profile) return;

    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  const unread = items.filter((n) => !n.is_read).length;

  const markRead = async () => {
    if (!profile || unread === 0) return;
    await supabase.from('notifications').update({ is_read: true }).eq('profile_id', profile.id).eq('is_read', false);
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  if (!profile) return null;

  return (
    <div className="relative">
      <button
        onClick={() => { setOpen(!open); if (!open && unread > 0) markRead(); }}
        className={`relative p-2 rounded-lg transition-colors ${dark ? 'text-slate-300 hover:bg-surface-2 hover:text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        aria-label="Notifications"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute top-1 right-1 bg-red-500 text-white text-[9px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-96 max-h-[28rem] overflow-y-auto bg-white rounded-xl shadow-pop border border-slate-200 z-50 animate-fade-in">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 sticky top-0 bg-white">
              <span className="text-sm font-semibold text-slate-700">Notifications</span>
              {unread === 0 && items.length > 0 && (
                <span className="text-[11px] text-slate-400 flex items-center gap-1"><CheckCheck size={12} /> all read</span>
              )}
            </div>
            {items.length === 0 && <div className="p-6 text-sm text-slate-400 text-center">No notifications yet</div>}
            {items.map((n) => (
              <div key={n.id} className={`p-3.5 border-b border-slate-100 text-sm ${!n.is_read ? 'bg-primary-50/50' : ''}`}>
                <div className="flex items-start gap-2.5">
                  <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${n.notification_type === 'escalation' ? 'bg-red-500' : n.notification_type === 'assignment' ? 'bg-primary-500' : 'bg-emerald-500'}`} />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 text-[13px]">{n.title}</div>
                    {n.body && <div className="text-slate-500 text-xs mt-0.5">{n.body}</div>}
                    <div className="text-[10px] text-slate-400 mt-1">{new Date(n.created_at).toLocaleString()}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
