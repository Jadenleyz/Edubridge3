import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { requireSupabase } from '../../lib/supabase';
import { useToast } from '../ui/Toast';

interface ResetPasswordScreenProps {
  onDone: () => void;
}

/**
 * Shown when the user arrives from a password-recovery email link.
 * Supabase signs them in with a temporary recovery session; they must set a new password here.
 */
export function ResetPasswordScreen({ onDone }: ResetPasswordScreenProps) {
  const { notify } = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      notify('error', 'Password too short', 'Use at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      notify('error', 'Passwords do not match', 'Re-enter the same password in both fields.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await requireSupabase().auth.updateUser({
        password,
        data: { must_change_password: false },
      });
      if (error) throw error;
      notify('success', 'Password updated', 'You can now continue with your new password.');
      onDone();
    } catch (err) {
      notify('error', 'Could not update password', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-page px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
          <KeyRound className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">Set a new password</h1>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
          Choose a new password for your account. You will stay signed in afterwards.
        </p>
        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700" htmlFor="new-password">
              New password
            </label>
            <input
              id="new-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700" htmlFor="confirm-password">
              Confirm new password
            </label>
            <input
              id="confirm-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {busy ? 'Saving...' : 'Update password'}
          </button>
        </form>
      </div>
    </div>
  );
}
