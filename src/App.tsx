import { useEffect, useState, useCallback } from 'react';
import { ShieldAlert } from 'lucide-react';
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
import { OperationRequests } from './pages/OperationRequests';

function AppInner() {
  const { profile, loading, isStaff, hasPermission, hasAnyPermission } = useAuth();
  const [tab, setTab] = useState('command');

  const canSee = useCallback(
    (id: string) => {
      if (!profile) return false;
      const item = NAV_ITEMS.find((n) => n.id === id);
      if (!item) return false;
      if (item.staffOnly && !isStaff) return false;
      if (item.roles.length > 0 && !item.roles.includes(profile.role)) return false;
      if (item.permissions && item.permissions.length > 0 && !hasAnyPermission(item.permissions)) {
        return false;
      }
      return true;
    },
    [profile, isStaff, hasAnyPermission]
  );

  const navigate = useCallback(
    (id: string) => {
      if (canSee(id)) {
        setTab(id);
      }
    },
    [canSee]
  );

  useEffect(() => {
    const handler = (e: Event) => {
      const id = (e as CustomEvent<{ tab: string }>).detail?.tab;
      if (id) navigate(id);
    };
    window.addEventListener('scnms-navigate', handler);
    return () => window.removeEventListener('scnms-navigate', handler);
  }, [navigate]);

  useEffect(() => {
    if (!profile) return;
    if (!canSee(tab)) {
      const fallback = isStaff ? 'command' : 'citizen';
      if (canSee(fallback)) setTab(fallback);
      else setTab('settings');
    }
  }, [profile, isStaff, tab, canSee]);

  // Periodic SLA sweep while the app is open for authorized roles
  useEffect(() => {
    if (!profile || !isStaff || !hasPermission('sla.run')) return;
    const tick = () => supabase.functions.invoke('sla-tick').catch(() => {});
    tick();
    const iv = setInterval(tick, 5 * 60 * 1000);
    return () => clearInterval(iv);
  }, [profile, isStaff, hasPermission]);

  if (loading) {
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

  const allowed = canSee(tab);

  return (
    <PermContext.Provider value={{ canSee, isStaff, role: profile.role }}>
      <Shell currentTab={tab}>
        {!allowed ? (
          <div className="panel p-8 text-center max-w-md mx-auto mt-10">
            <ShieldAlert size={28} className="text-red-500 mx-auto mb-2" />
            <h2 className="text-base font-bold text-slate-800">Access Restricted</h2>
            <p className="text-sm text-slate-500 mt-1">
              Your current role does not have permission to view this module.
            </p>
          </div>
        ) : (
          <>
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
            {tab === 'oprequests' && <OperationRequests />}
            {tab === 'predictive' && <Analytics />}
            {tab === 'citizen' && <CitizenServices />}
            {tab === 'analytics' && <Analytics />}
            {tab === 'admin' && <Administration />}
            {tab === 'audit' && <AuditTrail />}
            {tab === 'settings' && <Settings />}
          </>
        )}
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
