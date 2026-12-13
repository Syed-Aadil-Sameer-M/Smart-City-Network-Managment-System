import { useEffect, useState, FormEvent } from 'react';
import {
  Building2,
  ShieldCheck,
  RadioTower,
  MapPin,
  ArrowRight,
  Eye,
  EyeOff,
  UserPlus,
  KeyRound,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Department, supabase, Ward, Zone } from '../lib/supabase';
import { SELF_REGISTER_STAFF_ROLES } from '../lib/rbac';

const DEMO_ACCOUNTS = [
  ['admin@scnms.in', 'Super Administrator'],
  ['commissioner@scnms.in', 'City Commissioner'],
  ['zone.central@scnms.in', 'Zone Admin · Central'],
  ['water.head@scnms.in', 'Dept Head · Water'],
  ['power.head@scnms.in', 'Dept Head · Electricity'],
  ['controller@scnms.in', 'Operations Controller'],
  ['field@scnms.in', 'Field Officer'],
  ['engineer@scnms.in', 'Maintenance Engineer'],
  ['iot@scnms.in', 'IoT Administrator'],
  ['analyst@scnms.in', 'Data Analyst'],
  ['citizen@scnms.in', 'Citizen'],
];

type AuthMode = 'login' | 'register' | 'forgot';

function PasswordField({
  label,
  value,
  onChange,
  placeholder,
  required = true,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">{label}</label>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          className="input w-full pr-10"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-600"
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  );
}

function validatePasswordClient(pw: string): string | null {
  if (pw.length < 8) return 'Password must be at least 8 characters long';
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[0-9]/.test(pw)) {
    return 'Password must include uppercase, lowercase, and numeric characters';
  }
  return null;
}

export function Login() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');

  // Login state
  const [identifier, setIdentifier] = useState('admin@scnms.in');
  const [password, setPassword] = useState('Demo@1234');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Registration state
  const [accountType, setAccountType] = useState<'citizen' | 'staff'>('citizen');
  const [reg, setReg] = useState({
    full_name: '',
    username: '',
    email: '',
    phone: '',
    role: 'field_officer',
    designation: '',
    ward_id: '',
    department_id: '',
    zone_id: '',
    password: '',
    confirm_password: '',
  });
  const [wards, setWards] = useState<Ward[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Forgot / Reset password state
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');
  const [forgotId, setForgotId] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [devPreviewToken, setDevPreviewToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  useEffect(() => {
    supabase.auth.getPublicOptions().then(({ data }) => {
      if (data) {
        setWards(data.wards ?? []);
        setZones(data.zones ?? []);
        setDepartments(data.departments ?? []);
      }
    });
  }, []);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const submitLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!identifier.trim() || !password) {
      setError('Please enter your username or email and password');
      return;
    }
    setBusy(true);
    setError(await signIn(identifier.trim(), password));
    setBusy(false);
  };

  const submitRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (reg.full_name.trim().length < 2) {
      setError('Full name must be at least 2 characters');
      return;
    }
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/i.test(reg.username.trim())) {
      setError('Username must be 3-32 characters (letters, numbers, ., _, -)');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(reg.email.trim())) {
      setError('Please enter a valid email address');
      return;
    }
    const pwErr = validatePasswordClient(reg.password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (reg.password !== reg.confirm_password) {
      setError('Passwords do not match');
      return;
    }

    setBusy(true);
    const chosenRole = accountType === 'citizen' ? 'citizen' : reg.role;
    const { data, error: regErr } = await supabase.auth.registerAccount({
      full_name: reg.full_name.trim(),
      username: reg.username.trim().toLowerCase(),
      email: reg.email.trim().toLowerCase(),
      phone: reg.phone.trim() || undefined,
      password: reg.password,
      confirm_password: reg.confirm_password,
      role: chosenRole,
      designation: accountType === 'staff' ? reg.designation.trim() : 'Registered Citizen',
      ward_id: reg.ward_id || null,
      department_id: accountType === 'staff' ? reg.department_id || null : null,
      zone_id: reg.zone_id || null,
    });
    setBusy(false);

    if (regErr) {
      setError(regErr.message);
      return;
    }

    if (data?.pending_approval) {
      setNotice(
        data.message ||
          'Staff registration submitted. Your account is pending administrator approval before sign in.'
      );
      setMode('login');
      setIdentifier(reg.email.trim().toLowerCase());
      setPassword('');
    }
  };

  const submitForgotRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!forgotId.trim()) {
      setError('Please enter your email or username');
      return;
    }
    setBusy(true);
    const { data, error: reqErr } = await supabase.auth.forgotPassword(forgotId.trim());
    setBusy(false);
    if (reqErr) {
      setError(reqErr.message);
      return;
    }
    setNotice(data?.message || 'Reset token generated (valid for 15 minutes).');
    if (data?.dev_reset_token) {
      setDevPreviewToken(data.dev_reset_token);
      setResetToken(data.dev_reset_token);
    }
    setForgotStep('reset');
  };

  const submitPasswordReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!resetToken.trim()) {
      setError('Reset token is required');
      return;
    }
    const pwErr = validatePasswordClient(newPassword);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    const { data, error: rstErr } = await supabase.auth.resetPassword({
      identifier: forgotId.trim(),
      token: resetToken.trim(),
      new_password: newPassword,
      confirm_password: confirmNewPassword,
    });
    setBusy(false);
    if (rstErr) {
      setError(rstErr.message);
      return;
    }
    setNotice(data?.message || 'Password reset successful. Sign in with your new password.');
    setIdentifier(forgotId.trim());
    setPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setResetToken('');
    setDevPreviewToken(null);
    setForgotStep('request');
    setMode('login');
  };

  return (
    <div className="min-h-screen flex">
      {/* Brand panel */}
      <div className="hidden lg:flex lg:w-[44%] bg-surface-0 relative overflow-hidden flex-col justify-between p-10">
        <div
          className="absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(1000px 500px at -10% -20%, rgba(59,141,246,.35), transparent 60%), radial-gradient(800px 500px at 110% 110%, rgba(6,182,212,.25), transparent 60%)',
          }}
        />
        <svg className="absolute bottom-0 left-0 w-full opacity-20" viewBox="0 0 400 160" fill="none">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <rect
              key={i}
              x={20 + i * 48}
              y={120 - (i % 3) * 22 - (i % 2) * 14}
              width="26"
              height={40 + (i % 3) * 22 + (i % 2) * 14}
              rx="2"
              fill="#3b8df6"
            />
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
            One platform for the city&apos;s
            <br />
            infrastructure, incidents and response.
          </h1>
          <div className="grid grid-cols-3 gap-4 max-w-md">
            {[
              { icon: RadioTower, label: 'Live IoT telemetry' },
              { icon: ShieldCheck, label: 'Zone-scoped RBAC' },
              { icon: MapPin, label: 'City-wide GIS' },
            ].map(({ icon: Icon, label }) => (
              <div key={label} className="text-slate-300">
                <Icon size={20} className="text-accent-400 mb-2" />
                <div className="text-xs">{label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-[11px] text-slate-500">
          Mysuru Municipal Corporation · Secure RBAC &amp; Zone-Isolated Operations
        </div>
      </div>

      {/* Form panel */}
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-100 overflow-y-auto">
        <div className="w-full max-w-md my-4">
          <div className="lg:hidden flex items-center gap-2.5 mb-6">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-primary-400 to-accent-500 flex items-center justify-center">
              <Building2 size={18} className="text-white" />
            </div>
            <div className="font-bold text-slate-800">SCNMS</div>
          </div>

          <div className="panel p-7">
            <div className="flex items-center gap-2 mb-5 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition ${
                  mode === 'login' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition flex items-center justify-center gap-1 ${
                  mode === 'register' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <UserPlus size={13} /> Create account
              </button>
            </div>

            {notice && (
              <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs flex items-start gap-2">
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            {mode === 'login' && (
              <>
                <h2 className="text-lg font-bold text-slate-800">Sign in</h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Sign in with your username or email address.
                </p>

                <form onSubmit={submitLogin} className="mt-5 space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                      Username or Email
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="username or email@scnms.in"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="input w-full"
                    />
                  </div>

                  <PasswordField
                    label="Password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                  />

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotId(identifier);
                        setForgotStep('request');
                        switchMode('forgot');
                      }}
                      className="text-xs text-primary-600 hover:underline font-medium"
                    >
                      Forgot password?
                    </button>
                  </div>

                  {error && (
                    <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
                      {error}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className="btn-primary w-full !py-2.5">
                    {busy ? (
                      'Signing in...'
                    ) : (
                      <>
                        Sign in <ArrowRight size={15} />
                      </>
                    )}
                  </button>
                </form>
              </>
            )}

            {mode === 'register' && (
              <>
                <h2 className="text-lg font-bold text-slate-800">Create account</h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Register as a Citizen or submit a Staff onboarding request.
                </p>

                <form onSubmit={submitRegister} className="mt-4 space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                      Account Type
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setAccountType('citizen')}
                        className={`p-2.5 rounded-lg border text-left text-xs transition ${
                          accountType === 'citizen'
                            ? 'bg-primary-50 border-primary-300 text-primary-800 font-semibold'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <div>Citizen</div>
                        <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                          Instant activation
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccountType('staff')}
                        className={`p-2.5 rounded-lg border text-left text-xs transition ${
                          accountType === 'staff'
                            ? 'bg-primary-50 border-primary-300 text-primary-800 font-semibold'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <div>Operational Staff</div>
                        <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                          Requires admin approval
                        </div>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1.5">
                      Administrative &amp; executive accounts require creation by an authorized administrator.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                        Full Name
                      </label>
                      <input
                        required
                        placeholder="e.g. Ananya Rao"
                        value={reg.full_name}
                        onChange={(e) => setReg({ ...reg, full_name: e.target.value })}
                        className="input w-full"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                        Username
                      </label>
                      <input
                        required
                        placeholder="ananya.rao"
                        value={reg.username}
                        onChange={(e) => setReg({ ...reg, username: e.target.value.toLowerCase() })}
                        className="input w-full"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="you@example.com"
                        value={reg.email}
                        onChange={(e) => setReg({ ...reg, email: e.target.value })}
                        className="input w-full"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                        Phone
                      </label>
                      <input
                        type="tel"
                        placeholder="+91 9876543210"
                        value={reg.phone}
                        onChange={(e) => setReg({ ...reg, phone: e.target.value })}
                        className="input w-full"
                      />
                    </div>
                  </div>

                  {accountType === 'staff' && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                          Staff Role
                        </label>
                        <select
                          value={reg.role}
                          onChange={(e) => setReg({ ...reg, role: e.target.value })}
                          className="input w-full"
                        >
                          {SELF_REGISTER_STAFF_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                          Designation
                        </label>
                        <input
                          placeholder="e.g. Junior Engineer"
                          value={reg.designation}
                          onChange={(e) => setReg({ ...reg, designation: e.target.value })}
                          className="input w-full"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                        Ward {accountType === 'citizen' ? '(optional)' : ''}
                      </label>
                      <select
                        value={reg.ward_id}
                        onChange={(e) => setReg({ ...reg, ward_id: e.target.value })}
                        className="input w-full"
                      >
                        <option value="">Select ward</option>
                        {wards.map((w) => (
                          <option key={w.id} value={w.id}>
                            Ward {w.ward_number} · {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {accountType === 'staff' ? (
                      <div>
                        <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                          Department
                        </label>
                        <select
                          value={reg.department_id}
                          onChange={(e) => setReg({ ...reg, department_id: e.target.value })}
                          className="input w-full"
                        >
                          <option value="">Select department</option>
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                          Zone
                        </label>
                        <select
                          value={reg.zone_id}
                          onChange={(e) => setReg({ ...reg, zone_id: e.target.value })}
                          className="input w-full"
                        >
                          <option value="">Auto from ward</option>
                          {zones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <PasswordField
                    label="Password"
                    value={reg.password}
                    onChange={(v) => setReg({ ...reg, password: v })}
                    placeholder="Min 8 chars, upper, lower & number"
                    autoComplete="new-password"
                  />

                  <PasswordField
                    label="Confirm Password"
                    value={reg.confirm_password}
                    onChange={(v) => setReg({ ...reg, confirm_password: v })}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                  />

                  {error && (
                    <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
                      {error}
                    </div>
                  )}

                  <button type="submit" disabled={busy} className="btn-primary w-full !py-2.5">
                    {busy ? 'Creating account...' : 'Create account'}
                  </button>
                </form>
              </>
            )}

            {mode === 'forgot' && (
              <>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs text-slate-500 hover:text-slate-700 flex items-center gap-1 mb-3"
                >
                  <ArrowLeft size={13} /> Back to sign in
                </button>
                <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                  <KeyRound size={18} className="text-primary-600" /> Reset password
                </h2>

                {forgotStep === 'request' ? (
                  <form onSubmit={submitForgotRequest} className="mt-4 space-y-3">
                    <p className="text-xs text-slate-500">
                      Enter your username or email to generate a time-limited password reset token.
                    </p>
                    <div>
                      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                        Username or Email
                      </label>
                      <input
                        type="text"
                        required
                        value={forgotId}
                        onChange={(e) => setForgotId(e.target.value)}
                        placeholder="username or email@scnms.in"
                        className="input w-full"
                      />
                    </div>
                    {error && (
                      <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
                        {error}
                      </div>
                    )}
                    <button type="submit" disabled={busy} className="btn-primary w-full !py-2.5">
                      {busy ? 'Generating token...' : 'Request reset token'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={submitPasswordReset} className="mt-4 space-y-3">
                    {devPreviewToken && (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-[11px]">
                        Local dev reset token preview:{' '}
                        <code className="font-mono font-semibold select-all">{devPreviewToken}</code>
                      </div>
                    )}
                    <div>
                      <label className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                        Reset Token
                      </label>
                      <input
                        type="text"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Paste reset token"
                        className="input w-full font-mono text-xs"
                      />
                    </div>
                    <PasswordField
                      label="New Password"
                      value={newPassword}
                      onChange={setNewPassword}
                      placeholder="Min 8 chars, upper, lower & number"
                      autoComplete="new-password"
                    />
                    <PasswordField
                      label="Confirm New Password"
                      value={confirmNewPassword}
                      onChange={setConfirmNewPassword}
                      autoComplete="new-password"
                    />
                    {error && (
                      <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
                        {error}
                      </div>
                    )}
                    <button type="submit" disabled={busy} className="btn-primary w-full !py-2.5">
                      {busy ? 'Resetting password...' : 'Reset password'}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>

          {mode === 'login' && (
            <div className="panel p-4 mt-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
                Demo accounts · password Demo@1234
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {DEMO_ACCOUNTS.map(([em, label]) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setIdentifier(em);
                      setPassword('Demo@1234');
                      setError(null);
                    }}
                    className={`text-left text-[11px] px-2.5 py-2 rounded-lg border transition ${
                      identifier === em
                        ? 'bg-primary-50 border-primary-300 text-primary-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
