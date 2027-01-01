import React, { useEffect, useState } from 'react';
import { requireSupabase } from '../../lib/supabase';
import { useAppSurface } from '../layout/Band';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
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
  useAppSurface();
  const [state, setState] = useState<InviteState>('loading');
  const [message, setMessage] = useState('');
  const [schoolName, setSchoolName] = useState('Your school');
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

  const goToSignIn = () => {
    window.history.replaceState({}, '', '/portal');
    onOpenPortal();
  };

  return (
    <div className="flex min-h-screen justify-center bg-white px-5 py-10 sm:items-center">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3">
          <SchoolMark name={schoolName} logoUrl={schoolLogoUrl} size="md" />
          <p className="min-w-0 truncate font-bold">{schoolName}</p>
        </div>

        {state === 'loading' && <p className="mt-8 text-slate-600">Checking your link...</p>}

        {state !== 'loading' && state !== 'valid' && (
          <div className="mt-6">
            <h1 className="text-2xl font-bold tracking-tight">
              {state === 'expired' ? 'This link is too old' : state === 'revoked' ? 'This link was stopped' : state === 'full' ? 'This link is full' : 'This link does not work'}
            </h1>
            <p className="mt-2 text-slate-600">{message}</p>
            <button type="button" onClick={goToSignIn} className={`${btnPlain} mt-6 w-full`}>
              Sign in
            </button>
          </div>
        )}

        {state === 'valid' && createdDone && (
          <div className="mt-6">
            <h1 className="text-2xl font-bold tracking-tight">Your account is ready</h1>
            <p className="mt-2 text-slate-600">Sign in, then add your child.</p>
            <button type="button" onClick={onOpenPortal} className={`${btnMain} mt-6 w-full`}>
              Sign in
            </button>
          </div>
        )}

        {state === 'valid' && !createdDone && (
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Make your parent account</h1>
              {label && <p className="mt-1 text-slate-600">{label}</p>}
              {remainingUses !== null && remainingUses <= 10 && (
                <p className="mt-1 text-sm font-bold text-amber-700">
                  Only {remainingUses} {remainingUses === 1 ? 'place' : 'places'} left on this link
                </p>
              )}
            </div>
            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 p-4 font-bold text-red-800">
                {formError}
              </p>
            )}
            <label className="block">
              <span className="label">Your full name</span>
              <input type="text" required minLength={2} autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="field mt-1.5" />
            </label>
            <label className="block">
              <span className="label">Phone number</span>
              <input
                type="tel"
                required
                minLength={7}
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0803 123 4567"
                className="field mt-1.5"
              />
            </label>
            <label className="block">
              <span className="label">Email</span>
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1.5" />
            </label>
            <label className="block">
              <span className="label">Choose a password</span>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="field mt-1.5"
              />
              <span className="mt-1 block text-sm text-slate-600">At least 8 characters</span>
            </label>
            <button type="submit" disabled={submitting} className={`${btnMain} w-full`}>
              {submitting ? 'Making your account...' : 'Make my account'}
            </button>
            <button type="button" onClick={goToSignIn} className={`${textLink} w-full justify-center`}>
              I already have an account
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
