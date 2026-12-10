import { useState, FormEvent } from 'react';
import { Building2, ShieldCheck, RadioTower, MapPin, ArrowRight } from 'lucide-react';
import { useAuth } from '../lib/auth';

const DEMO_ACCOUNTS = [
  ['admin@scnms.in', 'Super Administrator'],
  ['commissioner@scnms.in', 'City Commissioner'],
  ['water.head@scnms.in', 'Dept Head · Water'],
  ['power.head@scnms.in', 'Dept Head · Electricity'],
  ['controller@scnms.in', 'Operations Controller'],
  ['field@scnms.in', 'Field Officer'],
  ['engineer@scnms.in', 'Maintenance Engineer'],
  ['iot@scnms.in', 'IoT Administrator'],
  ['analyst@scnms.in', 'Data Analyst'],
  ['citizen@scnms.in', 'Citizen'],
];

export function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('admin@scnms.in');
  const [password, setPassword] = useState('Demo@1234');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(await signIn(email, password));
    setBusy(false);
  };

  return (
    <div className="min-h-screen flex">
      {/* brand panel */}
      <div className="hidden lg:flex lg:w-[45%] bg-surface-0 relative overflow-hidden flex-col justify-between p-10">
        <div className="absolute inset-0 opacity-40"
          style={{ background: 'radial-gradient(1000px 500px at -10% -20%, rgba(59,141,246,.35), transparent 60%), radial-gradient(800px 500px at 110% 110%, rgba(6,182,212,.25), transparent 60%)' }} />
        {/* stylized city grid */}
        <svg className="absolute bottom-0 left-0 w-full opacity-20" viewBox="0 0 400 160" fill="none">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <rect key={i} x={20 + i * 48} y={120 - (i % 3) * 22 - (i % 2) * 14} width="26" height={40 + (i % 3) * 22 + (i % 2) * 14} rx="2" fill="#3b8df6" />
          ))}
          <path d="M0 158 H400" stroke="#06b6d4" strokeWidth="1" />
        </svg>

        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-primary-400 to-accent-500 flex items-center justify-center shadow-pop">
              <Building2 size={22} className="text-white" />
            </div>
            <div>
              <div className="text-white font-bold text-lg leading-tight">SCNMS</div>
              <div className="text-slate-400 text-xs">Smart City Network Management</div>
            </div>
          </div>
        </div>

        <div className="relative space-y-8">
          <h1 className="text-3xl font-bold text-white leading-snug">
            One platform for the city's<br />infrastructure, incidents and response.
          </h1>
          <div className="grid grid-cols-3 gap-4 max-w-md">
            {[
              { icon: RadioTower, label: 'Live IoT telemetry' },
              { icon: ShieldCheck, label: 'SLA-driven response' },
              { icon: MapPin, label: 'City-wide GIS' },
            ].map(({ icon: Icon, label }) => (
              <div key={label} className="text-slate-300">
                <Icon size={20} className="text-accent-400 mb-2" />
                <div className="text-xs">{label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-[11px] text-slate-500">Mysuru, Karnataka · demonstration deployment</div>
      </div>

      {/* form panel */}
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-100">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-primary-400 to-accent-500 flex items-center justify-center">
              <Building2 size={18} className="text-white" />
            </div>
            <div className="font-bold text-slate-800">SCNMS</div>
          </div>

          <div className="panel p-7">
            <h2 className="text-lg font-bold text-slate-800">Sign in</h2>
            <p className="text-sm text-slate-500 mt-0.5">Use your operations account credentials.</p>

            <form onSubmit={submit} className="mt-5 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Email</label>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input w-full" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">Password</label>
                <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="input w-full" />
              </div>
              {error && <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">{error}</div>}
              <button type="submit" disabled={busy} className="btn-primary w-full !py-2.5">
                {busy ? 'Signing in...' : <>Sign in <ArrowRight size={15} /></>}
              </button>
            </form>
          </div>

          <div className="panel p-4 mt-4">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
              Demo accounts · password Demo@1234
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {DEMO_ACCOUNTS.map(([em, label]) => (
                <button key={em}
                  onClick={() => { setEmail(em); setPassword('Demo@1234'); }}
                  className={`text-left text-[11px] px-2.5 py-2 rounded-lg border transition ${email === em ? 'bg-primary-50 border-primary-300 text-primary-800' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
