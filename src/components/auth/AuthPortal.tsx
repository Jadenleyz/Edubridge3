import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { requireSupabase } from '../../lib/supabase';
import {
  SCHOOL_SLUG,
  getCurrentHostname,
  isEphemeralHost,
  registerSchoolWorkspaceWithDomain,
  authReturnUrl,
} from '../../lib/school';
import { applyThemeConfig, persistAndApplyTheme } from '../../lib/brand';
import { DEFAULT_THEME, loadCachedTheme } from '../../lib/themes';
import { useAuth, useSchool } from '../../context/AuthContext';
import { useToast } from '../ui/Toast';
import { SchoolMark } from '../ui/SchoolMark';
import { InstallAppButton } from '../ui/InstallApp';
import { ThemePickerStudio } from '../shared/ThemePickerStudio';
import type { SchoolThemeConfig } from '../../types/database';

type AuthMode = 'login' | 'setup' | 'forgot' | 'verify_notice';

const NIGERIAN_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
  'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT Abuja', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
];

const inputCls =
  'min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';
const primaryBtn =
  'inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-700">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

export function AuthPortal({
  onBack,
  onOpenAdmissions,
  initialMode = 'login',
}: {
  onBack?: () => void;
  onOpenAdmissions?: () => void;
  initialMode?: 'login' | 'setup';
}) {
  const { notify } = useToast();
  const { bootstrapStatus, refreshWorkspace, requirePasswordChange } = useAuth();
  const { school } = useSchool();
  const [mode, setMode] = useState<AuthMode>(() =>
    initialMode === 'setup' && !bootstrapStatus.hasSchool ? 'setup' : 'login'
  );
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [verifyMessage, setVerifyMessage] = useState('');

  // First-time school setup (only allowed before a school exists)
  const [adminName, setAdminName] = useState('');
  const [phone, setPhone] = useState('');
  const [schoolName, setSchoolName] = useState(school.name === 'Demo School' ? '' : school.name);
  const [schoolType, setSchoolType] = useState<'primary' | 'secondary' | 'combined'>('combined');
  const [stateName, setStateName] = useState('Lagos');
  const [setupTheme, setSetupTheme] = useState<SchoolThemeConfig>(
    () => loadCachedTheme(getCurrentHostname() || SCHOOL_SLUG) || DEFAULT_THEME
  );
  const [showThemePicker, setShowThemePicker] = useState(false);

  const currentHost = getCurrentHostname();
  const boundHost = currentHost && !isEphemeralHost(currentHost) ? currentHost : '';
  const schoolLabel = bootstrapStatus.schoolName || school.name;
  const siteConfigured = bootstrapStatus.hasSchool;

  useEffect(() => {
    if (siteConfigured && mode === 'setup') setMode('login');
  }, [siteConfigured, mode]);

  useEffect(() => {
    if (mode === 'setup' && !siteConfigured) {
      applyThemeConfig(setupTheme);
    }
  }, [mode, siteConfigured, setupTheme]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data, error } = await requireSupabase().auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      if (data.user?.user_metadata?.must_change_password === true) {
        requirePasswordChange();
        notify('info', 'Password change required', 'Please set a new password to replace your temporary password.');
      }
    } catch (err) {
      notify('error', 'Sign-in failed', err instanceof Error ? err.message : 'Check your email and password.');
    } finally {
      setBusy(false);
    }
  };

  const handleSchoolSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (siteConfigured) {
      setMode('login');
      return;
    }
    if (password.length < 8) {
      notify('error', 'Password too short', 'Use at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const sb = requireSupabase();
      persistAndApplyTheme(setupTheme, getCurrentHostname() || SCHOOL_SLUG);
      const { data, error } = await sb.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: authReturnUrl(),
          data: {
            full_name: adminName.trim(),
            phone: phone.trim(),
            pending_school_name: schoolName.trim(),
            pending_school_type: schoolType,
            pending_state: stateName,
            pending_phone: phone.trim(),
            pending_theme: setupTheme,
          },
        },
      });
      if (error) throw error;

      if (data.session) {
        const { schoolId: newSchoolId, error: rpcErr } = await registerSchoolWorkspaceWithDomain(sb, {
          schoolName: schoolName.trim(),
          schoolType,
          state: stateName,
          phone: phone.trim() || null,
          slug: SCHOOL_SLUG || null,
          domain: boundHost || null,
        });
        if (rpcErr) throw new Error(rpcErr.message);
        if (newSchoolId) {
          await sb
            .from('school_settings')
            .update({
              theme_preset: setupTheme.theme_preset,
              brand_primary: setupTheme.brand_primary,
              brand_accent: setupTheme.brand_accent,
              font_pairing: setupTheme.font_pairing,
              corner_style: setupTheme.corner_style,
            })
            .eq('school_id', newSchoolId);
        }
        await sb.auth.updateUser({ data: { pending_school_name: null, pending_school_type: null, pending_theme: null } });
        await refreshWorkspace();
        notify('success', 'School created', `${schoolName.trim()} is ready. You are the Head Administrator.`);
      } else {
        setRegisteredEmail(email.trim());
        setVerifyMessage('Click the link in your email, then sign in here to finish setting up the school.');
        setMode('verify_notice');
      }
    } catch (err) {
      notify('error', 'Setup failed', err instanceof Error ? err.message : 'Could not create the school account.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await requireSupabase().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: authReturnUrl(),
      });
      if (error) throw error;
      notify('success', 'Reset link sent', 'Check your email for password recovery instructions.');
      setMode('login');
    } catch (err) {
      notify('error', 'Reset failed', err instanceof Error ? err.message : 'Unable to send the reset email.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-page lg:grid lg:grid-cols-12">
      {/* Brand panel */}
      <aside className="flex flex-col justify-between bg-brand px-6 py-8 text-white lg:col-span-5 lg:px-12 lg:py-12">
        <div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mb-8 inline-flex items-center gap-2 text-xs font-medium text-blue-200 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to school website
            </button>
          )}
          <div className="flex items-center gap-3">
            <SchoolMark name={schoolLabel} size="lg" />
            <div className="min-w-0">
              <p className="font-display text-lg font-bold leading-tight">{schoolLabel}</p>
              <p className="text-xs text-accent-light">Parent &amp; Staff Portal</p>
            </div>
          </div>
          <h1 className="mt-10 hidden font-display text-3xl font-bold leading-tight tracking-tight lg:block">
            Welcome back.
          </h1>
          <p className="mt-3 hidden max-w-sm text-sm leading-relaxed text-blue-100/90 lg:block">
            {school.motto ||
              'Follow results, attendance and fees, and stay in touch with your child’s teachers, all in one place.'}
          </p>
        </div>
        <p className="mt-8 hidden text-xs text-blue-200/70 lg:block">
          © {new Date().getFullYear()} {schoolLabel}
        </p>
      </aside>

      {/* Form panel */}
      <main className="flex items-center justify-center px-4 py-10 sm:px-8 lg:col-span-7">
        <div className={`w-full rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 ${mode === 'setup' && showThemePicker ? 'max-w-2xl' : 'max-w-md'}`}>
          {mode === 'login' && (
            <div className="space-y-5">
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Sign in</h2>
                  <p className="mt-1 text-xs text-slate-600">
                    Use the email address registered with {schoolLabel}.
                  </p>
                </div>
                <Field label="Email address">
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={`${inputCls} pl-9`} />
                  </div>
                </Field>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700">Password</span>
                    <button type="button" onClick={() => setMode('forgot')} className="text-xs font-medium text-brand hover:underline">
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input type={showPassword ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" className={`${inputCls} pl-9 pr-11`} />
                    <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700">
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={busy} className={primaryBtn}>
                  <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
              <div className="flex justify-center"><InstallAppButton variant="link" /></div>

              {siteConfigured ? (
                <div className="border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-600">
                  <p>
                    New accounts cannot be created directly from the portal. To enroll a child, submit an admission
                    query and visit the school office—your account is created once approved.
                  </p>
                  {onOpenAdmissions && (
                    <button
                      type="button"
                      onClick={onOpenAdmissions}
                      className="mt-2.5 inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                    >
                      <span>Apply for Admission</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setMode('setup')}
                  className="w-full border-t border-slate-100 pt-3 text-center text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  First-time school administrator setup
                </button>
              )}
            </div>
          )}

          {mode === 'setup' && !siteConfigured && (
            <form onSubmit={handleSchoolSetup} className="space-y-3.5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {bootstrapStatus.schoolCount > 0 ? 'Set up a new school' : 'First-time school setup'}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {bootstrapStatus.schoolCount > 0
                    ? 'Creates a separate, isolated school workspace bound to this site link.'
                    : 'This can only be done once. The account you create here becomes the Head Administrator.'}
                </p>
                {(boundHost || SCHOOL_SLUG) && (
                  <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-700">
                    Workspace link:{' '}
                    <span className="font-mono font-semibold text-slate-900">{boundHost || SCHOOL_SLUG}</span>
                  </p>
                )}
              </div>
              <Field label="School name">
                <input type="text" required value={schoolName} onChange={(e) => setSchoolName(e.target.value)} className={inputCls} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="School level">
                  <select value={schoolType} onChange={(e) => setSchoolType(e.target.value as 'primary' | 'secondary' | 'combined')} className={inputCls}>
                    <option value="combined">Primary + Secondary</option>
                    <option value="primary">Primary only</option>
                    <option value="secondary">Secondary only</option>
                  </select>
                </Field>
                <Field label="State">
                  <select value={stateName} onChange={(e) => setStateName(e.target.value)} className={inputCls}>
                    {NIGERIAN_STATES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Administrator name">
                  <input type="text" required value={adminName} onChange={(e) => setAdminName(e.target.value)} className={inputCls} />
                </Field>
                <Field label="Phone number">
                  <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
                </Field>
              </div>
              <Field label="Administrator email">
                <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Password (at least 8 characters)">
                <div className="relative">
                  <input type={showPassword ? 'text' : 'password'} required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-11`} />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700">
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <button
                  type="button"
                  onClick={() => setShowThemePicker((v) => !v)}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <span className="h-3.5 w-3.5 rounded-sm border border-black/10" style={{ backgroundColor: setupTheme.brand_primary }} />
                    <span className="h-3.5 w-3.5 rounded-sm border border-black/10" style={{ backgroundColor: setupTheme.brand_accent }} />
                    <span>Pick School Theme &amp; Colors</span>
                  </span>
                  <span className="text-brand">{showThemePicker ? 'Hide' : 'Customize'}</span>
                </button>
                {showThemePicker && (
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <ThemePickerStudio
                      value={setupTheme}
                      onChange={setSetupTheme}
                      schoolName={schoolName || schoolLabel}
                      compact
                    />
                  </div>
                )}
              </div>
              <button type="submit" disabled={busy} className={primaryBtn}>
                <ShieldCheck className="h-4 w-4" />
                <span>{busy ? 'Setting up...' : 'Create School Account'}</span>
              </button>
              <button type="button" onClick={() => setMode('login')} className="w-full text-center text-xs font-medium text-slate-600 hover:text-slate-900">
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handlePasswordReset} className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Reset your password</h2>
                <p className="mt-1 text-xs text-slate-600">Enter your email and we will send you a recovery link.</p>
              </div>
              <Field label="Email address">
                <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
              </Field>
              <button type="submit" disabled={busy} className={primaryBtn}>
                <KeyRound className="h-4 w-4" />
                <span>{busy ? 'Sending...' : 'Send Recovery Email'}</span>
              </button>
              <button type="button" onClick={() => setMode('login')} className="w-full text-center text-xs font-medium text-slate-600 hover:text-slate-900">
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'verify_notice' && (
            <div className="space-y-4 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h2 className="text-xl font-bold text-slate-900">Confirm your email</h2>
              <p className="text-sm text-slate-600">
                We sent a link to <span className="font-semibold text-slate-900">{registeredEmail}</span>. {verifyMessage}
              </p>
              <button type="button" onClick={() => setMode('login')} className={primaryBtn}>
                Return to Sign In
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
