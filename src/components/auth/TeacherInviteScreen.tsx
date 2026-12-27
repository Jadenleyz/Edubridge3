import { useState } from 'react';
import { requireSupabase } from '../../lib/supabase';

/** Opened from a WhatsApp invite. The one-time token is only used on tap, so link previews cannot consume it. */
export function TeacherInviteScreen({ token, onDone }: { token: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const accept = async () => {
    setBusy(true);
    const { error: err } = await requireSupabase().auth.verifyOtp({ token_hash: token, type: 'recovery' });
    if (err) {
      setError('This link has expired or was already used. Ask your school admin to send a new one.');
      setBusy(false);
      return;
    }
    window.history.replaceState({}, '', '/portal');
    onDone();
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-page p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center">
        <h1 className="text-xl font-bold text-slate-900">Welcome, teacher</h1>
        <p className="mt-2 text-sm text-slate-600">Set your password to open your account.</p>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void accept()} className="mt-5 min-h-[46px] w-full rounded-lg bg-brand text-sm font-semibold text-white disabled:opacity-60">
          {busy ? 'Opening…' : 'Set my password'}
        </button>
      </div>
    </div>
  );
}
