import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck, UserPlus } from 'lucide-react';
import { requireSupabase } from '../../lib/supabase';
import { SchoolMark } from '../ui/SchoolMark';

interface Props {
  token: string;
  onDone: () => void;
  onOpenPortal: () => void;
}

type InviteState = 'loading' | 'valid' | 'expired' | 'revoked' | 'full' | 'invalid';

interface PreviewData {
  status?: Exclude<InviteState, 'loading'>;
  error?: string;
  school_name?: string;
  school_logo_url?: string | null;
  label?: string;
  expires_at?: string;
  remaining_uses?: number | null;
}

async function readFunctionError(error: unknown, fallback: string): Promise<{ message: string; status?: Exclude<InviteState, 'loading'> }> {
  const ctx = (error as { context?: Response })?.context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const payload = (await ctx.json()) as { error?: string; status?: Exclude<InviteState, 'loading'> };
      if (payload?.error) {
        return { message: payload.error, status: payload.status };
      }
    } catch {
      // fall through to generic message
    }
  }
  const msg = error instanceof Error ? error.message : fallback;
  return { message: msg || fallback };
}

export function ParentInviteScreen({ token, onDone, onOpenPortal }: Props) {
  const [state, setState] = useState<InviteState>('loading');
  const [message, setMessage] = useState('');
  const [schoolName, setSchoolName] = useState('School Portal');
  const [schoolLogoUrl, setSchoolLogoUrl] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [remainingUses, setRemainingUses] = useState<number | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdDone, setCreatedDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setState('loading');
      setMessage('');
      try {
        const sb = requireSupabase();
        const { data, error } = await sb.functions.invoke('accept-parent-invitation', {
          body: { action: 'preview', token },
        });
        if (cancelled) return;
        if (error) {
          const parsed = await readFunctionError(error, 'This invitation link is invalid.');
          setState(parsed.status || 'invalid');
          setMessage(parsed.message);
          return;
        }
        const preview = (data || {}) as PreviewData;
        if (preview.school_name) setSchoolName(preview.school_name);
        setSchoolLogoUrl(preview.school_logo_url || null);
        setLabel(preview.label || '');
        setRemainingUses(preview.remaining_uses ?? null);
        if (preview.status === 'valid') {
          setState('valid');
        } else {
          setState(preview.status || 'invalid');
          setMessage(preview.error || 'This invitation link cannot be used.');
        }
      } catch {
        if (!cancelled) {
          setState('invalid');
          setMessage('Could not check this invitation link. Please try again later.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const cleanEmail = email.trim().toLowerCase();
      const { data, error } = await sb.functions.invoke('accept-parent-invitation', {
        body: {
          action: 'accept',
          token,
          full_name: fullName.trim(),
          phone: phone.trim(),
          email: cleanEmail,
          password,
        },
      });
      if (error || data?.error) {
        if (error) {
          const parsed = await readFunctionError(error, 'Could not create your parent account.');
          if (parsed.status && parsed.status !== 'valid') {
            setState(parsed.status);
            setMessage(parsed.message);
            return;
          }
          setFormError(parsed.message);
        } else {
          setFormError(data.error);
        }
        return;
      }

      const { error: signInErr } = await sb.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      window.history.replaceState({}, '', '/');
      if (!signInErr) {
        onDone();
      } else {
        setCreatedDone(true);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-page px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <SchoolMark name={schoolName} logoUrl={schoolLogoUrl} size="md" />
          <div className="min-w-0">
            <h1 className="truncate font-display text-lg font-bold text-slate-900">{schoolName}</h1>
            <p className="text-xs text-slate-500">Parent portal invitation</p>
          </div>
        </div>

        {state === 'loading' && (
          <div className="flex flex-col items-center py-10 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-brand" />
            <p className="mt-3 text-xs font-medium text-slate-600">Checking your invitation link...</p>
          </div>
        )}

        {state !== 'loading' && state !== 'valid' && (
          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">
                  {state === 'expired'
                    ? 'Invitation link expired'
                    : state === 'revoked'
                    ? 'Invitation link revoked'
                    : state === 'full'
                    ? 'Invitation link is full'
                    : 'Invalid invitation link'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-amber-900">{message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                window.history.replaceState({}, '', '/portal');
                onOpenPortal();
              }}
              className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Go to sign in
            </button>
          </div>
        )}

        {state === 'valid' && createdDone && (
          <div className="mt-6 space-y-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Your account is ready</h2>
              <p className="mt-1 text-xs text-slate-600">
                Sign in with your email and password, then add your child. It takes about a minute.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPortal}
              className="min-h-[44px] w-full rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
            >
              Go to sign in
            </button>
          </div>
        )}

        {state === 'valid' && !createdDone && (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <span>Create your parent account</span>
              </div>
              {label && <p className="mt-0.5 text-emerald-800">Invite: {label}</p>}
              {remainingUses !== null && (
                <p className="mt-0.5 text-emerald-800 tabular-nums">
                  {remainingUses} spot{remainingUses === 1 ? '' : 's'} remaining on this link
                </p>
              )}
            </div>

            {formError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div>
              <label htmlFor="invite-name" className="block text-xs font-medium text-slate-700">
                Full name
              </label>
              <input
                id="invite-name"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Mrs. Ada Okafor"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="invite-phone" className="block text-xs font-medium text-slate-700">
                Phone number
              </label>
              <input
                id="invite-phone"
                type="tel"
                required
                minLength={7}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 0803 123 4567"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="invite-email" className="block text-xs font-medium text-slate-700">
                Email address
              </label>
              <input
                id="invite-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="parent@example.com"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="invite-password" className="block text-xs font-medium text-slate-700">
                Password
              </label>
              <input
                id="invite-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              <span>{submitting ? 'Creating account...' : 'Create parent account'}</span>
            </button>

            <p className="text-center text-xs text-slate-500">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  window.history.replaceState({}, '', '/portal');
                  onOpenPortal();
                }}
                className="font-semibold text-brand hover:underline"
              >
                Sign in
              </button>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
