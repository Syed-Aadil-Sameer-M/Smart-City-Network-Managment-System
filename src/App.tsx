import { useEffect, useState, useCallback } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import { supabase, Profile } from './lib/supabase';
import { NAV_ITEMS, PermContext } from './lib/navigation';
import { Shell } from './components/Shell';
import { Login } from './pages/Login';
import { CommandCenter } from './pages/CommandCenter';
import { Incidents } from './pages/Incidents';
import { Infrastructure } from './pages/Infrastructure';
import { IoTManagement } from './pages/IoTManagement';
import { DepartmentModule } from './pages/DepartmentModule';
import { Workforce } from './pages/Workforce';
import { WorkOrders } from './pages/WorkOrders';
import { Analytics } from './pages/Analytics';
import { GisMap } from './pages/GisMap';
import { CitizenServices } from './pages/CitizenServices';
import { EmergencyOps } from './pages/EmergencyOps';
import { Administration } from './pages/Administration';
import { AuditTrail } from './pages/AuditTrail';
import { Settings } from './pages/Settings';

function AppInner() {
  const { profile, loading, isStaff, signOut } = useAuth();
  const [tab, setTab] = useState('command');
  // Backend seeds demo accounts automatically on startup
  const seeding = false;

  const navigate = useCallback((id: string) => {
    const item = NAV_ITEMS.find((n) => n.id === id);
    if (item && (item.roles.length === 0 || (profile && item.roles.includes(profile.role)))) {
      setTab(id);
    }
  }, [profile]);

  useEffect(() => {
    const handler = (e: Event) => {
      const id = (e as CustomEvent<{ tab: string }>).detail?.tab;
      if (id) navigate(id);
    };
    window.addEventListener('scnms-navigate', handler);
    return () => window.removeEventListener('scnms-navigate', handler);
  }, [navigate]);

  useEffect(() => {
    if (profile && !isStaff && tab !== 'citizen' && tab !== 'settings') setTab('citizen');
  }, [profile, isStaff, tab]);

  // periodic SLA sweep while the app is open
  useEffect(() => {
    if (!profile || !isStaff) return;
    const tick = () => supabase.functions.invoke('sla-tick').catch(() => {});
    tick();
    const iv = setInterval(tick, 5 * 60 * 1000);
    return () => clearInterval(iv);
  }, [profile, isStaff]);

  const canSee = useCallback((id: string) => {
    const item = NAV_ITEMS.find((n) => n.id === id);
    if (!item) return false;
    if (item.roles.length === 0) return true;
    return !!profile && item.roles.includes(profile.role);
  }, [profile]);

  if (loading || seeding) {
    return (
      <div className="min-h-screen bg-surface-0 flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <div className="text-slate-400 text-sm mt-3">Initializing SCNMS...</div>
        </div>
      </div>
    );
  }
  if (!profile) return <Login />;

  return (
    <PermContext.Provider value={{ canSee, isStaff, role: profile.role }}>
      <Shell key={signOut.name}>
        {tab === 'command' && <CommandCenter onNavigate={navigate} />}
        {tab === 'gis' && <GisMap />}
        {tab === 'incidents' && <Incidents />}
        {tab === 'emergency' && <EmergencyOps />}
        {tab === 'infrastructure' && <Infrastructure />}
        {tab === 'iot' && <IoTManagement />}
        {tab === 'water' && <DepartmentModule module="water" />}
        {tab === 'electricity' && <DepartmentModule module="electricity" />}
        {tab === 'traffic' && <DepartmentModule module="traffic" />}
        {tab === 'waste' && <DepartmentModule module="waste" />}
        {tab === 'environment' && <DepartmentModule module="environment" />}
        {tab === 'drainage' && <DepartmentModule module="drainage" />}
        {tab === 'workforce' && <Workforce />}
        {tab === 'workorders' && <WorkOrders />}
        {tab === 'predictive' && <Analytics />}
        {tab === 'citizen' && <CitizenServices />}
        {tab === 'analytics' && <Analytics />}
        {tab === 'admin' && <Administration />}
        {tab === 'audit' && <AuditTrail />}
        {tab === 'settings' && <Settings />}
      </Shell>
    </PermContext.Provider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}

export type { Profile };
