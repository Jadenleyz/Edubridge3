import { useState } from 'react';
import { requireSupabase } from '../../lib/supabase';
import { useAppSurface } from '../layout/Band';

/** Opened from a WhatsApp invite. The one-time token is only used on tap, so link previews cannot consume it. */
export function TeacherInviteScreen({ token, onDone }: { token: string; onDone: () => void }) {
  useAppSurface();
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
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-bold tracking-tight">Welcome, teacher</h1>
        <p className="mt-2 text-slate-600">Choose a password to open your account.</p>
        {error && <p className="mt-3 font-bold text-red-700">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void accept()} className="btn-main mt-5 w-full">
          {busy ? 'Opening...' : 'Choose my password'}
        </button>
      </div>
    </div>
  );
}
