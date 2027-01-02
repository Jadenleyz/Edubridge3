import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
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
import { EdubridgeLogo } from '../ui/EdubridgeLogo';
import { SchoolMark } from '../ui/SchoolMark';
import { btnMain } from '../ui/buttons';
import { useAppSurface } from '../layout/Band';
import { InstallAppButton } from '../ui/InstallApp';
import { ThemePickerStudio } from '../shared/ThemePickerStudio';
import type { SchoolThemeConfig } from '../../types/database';

type AuthMode = 'login' | 'setup' | 'forgot' | 'verify_notice';

const PANEL_LINE: Record<AuthMode, string> = {
  login: 'Sign in to see your school day.',
  setup: 'Set up your school in a few minutes.',
  forgot: 'We will help you back in.',
  verify_notice: 'One more step.',
};

const NIGERIAN_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
  'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT Abuja', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
];

const inputCls =
  'min-h-[52px] w-full rounded-xl border bg-white px-4 text-base text-slate-900 placeholder:text-slate-500 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';
const primaryBtn = `${btnMain} min-h-[52px] w-full text-base`;
const quietLink = 'min-h-[44px] w-full text-center text-sm font-bold text-brand hover:underline';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-bold">{label}</span>
      <div className="mt-1.5">{children}</div>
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
  useAppSurface();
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

  // Set up your school (only allowed before a school exists)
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
    <div className="flex min-h-[100dvh] flex-col bg-white lg:flex-row">
      {/* School panel */}
      <aside className="bg-brand px-6 pb-9 pt-[calc(20px+env(safe-area-inset-top))] text-white lg:flex lg:w-[42%] lg:flex-col lg:justify-center lg:px-16">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="-ml-2 mb-5 inline-flex min-h-[44px] items-center gap-2 self-start rounded-lg px-2 text-sm font-semibold text-white/85 hover:text-white lg:absolute lg:left-10 lg:top-8 lg:mb-0"
          >
            <ArrowLeft className="h-5 w-5" />
            School website
          </button>
        )}
        <SchoolMark name={schoolLabel} size="xl" />
        <h1 className="mt-5 max-w-[14ch] text-balance font-display text-[36px] font-bold leading-[1.05] tracking-tight lg:max-w-[16ch] lg:text-[52px]">
          {schoolLabel}
        </h1>
        <p className="mt-3 text-base text-white/80">{PANEL_LINE[mode]}</p>
      </aside>

      {/* Form */}
      <main className="flex flex-1 justify-center px-5 pb-8 pt-6 lg:items-center lg:px-10">
        <div className={`flex w-full flex-col ${mode === 'setup' && showThemePicker ? 'max-w-2xl' : 'max-w-md'}`}>
          {mode === 'login' && (
            <>
              <form onSubmit={handleLogin} className="space-y-5">
                <h2 className="sr-only">Sign in</h2>
                <Field label="Email address">
                  <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
                </Field>
                <div>
                  <div className="flex items-end justify-between gap-3">
                    <label htmlFor="sign-in-password" className="text-sm font-bold">Password</label>
                    <button
                      type="button"
                      onClick={() => setMode('forgot')}
                      className="-my-2 min-h-[44px] text-sm font-bold text-brand underline decoration-accent decoration-2 underline-offset-4"
                    >
                      I forgot my password
                    </button>
                  </div>
                  <div className="relative mt-1.5">
                    <input id="sign-in-password" type={showPassword ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-14`} />
                    <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-700">
                      {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={busy} className={primaryBtn}>
                  {busy ? 'Signing in...' : 'Sign in'}
                </button>
              </form>
              <InstallAppButton variant="link" />

              <div className="mt-auto pt-8 lg:mt-10 lg:pt-0">
                {siteConfigured ? (
                  <div className="border-t border-slate-200 pt-4 text-base">
                    <p className="text-slate-600">New to the school? The school opens your account after you apply.</p>
                    {onOpenAdmissions && (
                      <button type="button" onClick={onOpenAdmissions} className="inline-flex min-h-[44px] items-center gap-2 font-bold text-brand hover:underline">
                        Apply for admission
                        <ArrowRight className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <button type="button" onClick={() => setMode('setup')} className={`${quietLink} border-t border-slate-200 pt-4`}>
                    Set up a new school
                  </button>
                )}
              </div>
              <p className="mt-6 flex items-center gap-2 text-sm text-slate-600">
                Powered by
                <EdubridgeLogo className="h-6" />
              </p>
            </>
          )}

          {mode === 'setup' && !siteConfigured && (
            <form onSubmit={handleSchoolSetup} className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">
                  {bootstrapStatus.schoolCount > 0 ? 'Set up a new school' : 'Set up your school'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {bootstrapStatus.schoolCount > 0
                    ? 'This makes a new school for this web address.'
                    : 'You do this once. You will be the head admin.'}
                </p>
                {(boundHost || SCHOOL_SLUG) && (
                  <p className="mt-3 rounded-xl bg-slate-100 p-4 text-sm">
                    Web address:{' '}
                    <span className="font-bold [overflow-wrap:anywhere]">{boundHost || SCHOOL_SLUG}</span>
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
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-700">
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
              <div className="rounded-xl bg-slate-100 px-4 py-2">
                <button
                  type="button"
                  onClick={() => setShowThemePicker((v) => !v)}
                  className="flex w-full items-center justify-between min-h-[44px] text-left text-sm font-bold"
                >
                  <span className="flex items-center gap-2">
                    <span className="h-3.5 w-3.5 rounded-sm border border-black/10" style={{ backgroundColor: setupTheme.brand_primary }} />
                    <span className="h-3.5 w-3.5 rounded-sm border border-black/10" style={{ backgroundColor: setupTheme.brand_accent }} />
                    <span>Choose the school’s colours</span>
                  </span>
                  <span className="text-brand">{showThemePicker ? 'Hide' : 'Customize'}</span>
                </button>
                {showThemePicker && (
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <ThemePickerStudio
                      value={setupTheme}
                      onChange={setSetupTheme}
                      schoolName={schoolName || schoolLabel}
                    />
                  </div>
                )}
              </div>
              <button type="submit" disabled={busy} className={primaryBtn}>
                <ShieldCheck className="h-4 w-4" />
                <span>{busy ? 'Setting up...' : 'Create the school'}</span>
              </button>
              <button type="button" onClick={() => setMode('login')} className={quietLink}>
                Back to sign in
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handlePasswordReset} className="space-y-4">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Reset your password</h2>
                <p className="mt-1 text-sm text-slate-600">Enter your email and we will send you a link to choose a new password.</p>
              </div>
              <Field label="Email address">
                <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
              </Field>
              <button type="submit" disabled={busy} className={primaryBtn}>
                <KeyRound className="h-4 w-4" />
                <span>{busy ? 'Sending...' : 'Send me the link'}</span>
              </button>
              <button type="button" onClick={() => setMode('login')} className={quietLink}>
                Back to sign in
              </button>
            </form>
          )}

          {mode === 'verify_notice' && (
            <div className="space-y-4 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">Confirm your email</h2>
              <p className="text-sm text-slate-600">
                We sent a link to <span className="font-semibold text-slate-900">{registeredEmail}</span>. {verifyMessage}
              </p>
              <button type="button" onClick={() => setMode('login')} className={primaryBtn}>
                Go to sign in
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
