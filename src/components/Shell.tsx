import { useEffect, useState, ReactNode } from 'react';
import * as Icons from 'lucide-react';
import { NAV_ITEMS, usePerms } from '../lib/navigation';
import { useAuth } from '../lib/auth';
import { NotificationBell } from './NotificationBell';

const GROUPS = ['Operations', 'Assets & Monitoring', 'Response & Maintenance', 'Inter-Zone Operations', 'Public & Insights'];

function NavIcon({ name, size = 17 }: { name: string; size?: number }) {
  const Cmp = (Icons as unknown as Record<string, React.ComponentType<{ size?: number }>>)[name];
  return Cmp ? <Cmp size={size} /> : <Icons.Circle size={size} />;
}

export function Shell({ children, currentTab = 'command' }: { children: ReactNode; currentTab?: string }) {
  const { profile, signOut } = useAuth();
  const { canSee } = usePerms();
  const [open, setOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [current, setCurrent] = useState(currentTab);

  useEffect(() => {
    setCurrent(currentTab);
  }, [currentTab]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ tab: string }>).detail;
      if (detail?.tab) {
        setCurrent(detail.tab);
        setMobileNav(false);
      }
    };
    window.addEventListener('scnms-navigate', handler);
    return () => window.removeEventListener('scnms-navigate', handler);
  }, []);

  const visible = NAV_ITEMS.filter((n) => canSee(n.id));
  const active = NAV_ITEMS.find((n) => n.id === current);

  const nav = (id: string) => window.dispatchEvent(new CustomEvent('scnms-navigate', { detail: { tab: id } }));

  const sidebar = (
    <aside className={`fixed inset-y-0 left-0 z-40 w-60 bg-surface-0 text-slate-300 flex flex-col transition-transform lg:translate-x-0 ${open || mobileNav ? 'translate-x-0' : '-translate-x-full'}`}>
      <div className="px-4 h-14 flex items-center gap-2.5 border-b border-surface-line">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary-400 to-accent-500 flex items-center justify-center">
          <Icons.Building2 size={17} className="text-white" />
        </div>
        <div>
          <div className="text-white text-sm font-bold leading-tight">SCNMS</div>
          <div className="text-[10px] text-slate-400 leading-tight">Mysuru Command</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
        {GROUPS.map((g) => {
          const items = visible.filter((n) => n.group === g);
          if (!items.length) return null;
          return (
            <div key={g}>
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">{g}</div>
              <div className="space-y-0.5">
                {items.map((n) => (
                  <button key={n.id} onClick={() => { nav(n.id); setOpen(false); }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors
                      ${current === n.id ? 'bg-primary-600/20 text-primary-200 font-medium ring-1 ring-primary-500/30' : 'hover:bg-surface-2 hover:text-white text-slate-400'}`}>
                    <NavIcon name={n.icon} />
                    {n.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="p-3 border-t border-surface-line text-xs">
        <div className="flex items-center gap-2 px-2 py-2">
          <div className="w-8 h-8 rounded-full bg-surface-3 flex items-center justify-center text-primary-300 font-bold">
            {profile?.full_name?.slice(0, 1) ?? '?'}
          </div>
          <div className="min-w-0">
            <div className="text-white truncate font-medium">{profile?.full_name}</div>
            <div className="text-slate-400 truncate capitalize text-[11px]">{profile?.role.replace(/_/g, ' ')}</div>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-slate-100">
      {sidebar}
      {(open || mobileNav) && <div className="fixed inset-0 bg-slate-900/50 z-30 lg:hidden" onClick={() => { setOpen(false); setMobileNav(false); }} />}

      <div className="lg:pl-60 flex flex-col min-h-screen">
        <header className="h-14 bg-surface-0 border-b border-surface-line sticky top-0 z-20 flex items-center gap-3 px-4">
          <button className="lg:hidden p-1.5 text-slate-300" onClick={() => setMobileNav(true)} aria-label="Open menu">
            <Icons.Menu size={20} />
          </button>
          <div className="flex items-center gap-2 text-sm text-slate-300 min-w-0">
            {active && <><NavIcon name={active.icon} /><span className="font-medium text-white truncate">{active.label}</span></>}
          </div>
          <div className="flex-1" />
          <span className="hidden md:flex items-center gap-1.5 text-[11px] text-emerald-400 mr-2">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse-soft" /> Live
          </span>
          <NotificationBell dark />
          <button onClick={signOut} className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-surface-2 transition">
            <Icons.LogOut size={14} /> Sign out
          </button>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>

        <footer className="px-6 py-3 text-[11px] text-slate-400 border-t border-surface-line/60">
          Smart City Network Management System - Mysuru, Karnataka. Demonstration deployment with simulated IoT telemetry.
          {open && <button className="sr-only" onClick={() => setOpen(false)} />}
        </footer>
      </div>

      {/* hidden trigger to open sidebar from outside (kept for future deep links) */}
      <button className="hidden" onClick={() => setOpen(true)} aria-hidden />
    </div>
  );
}
