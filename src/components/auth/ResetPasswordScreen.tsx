import React, { useState } from 'react';
import { requireSupabase } from '../../lib/supabase';
import { useAppSurface } from '../layout/Band';
import { useToast } from '../ui/Toast';

interface ResetPasswordScreenProps {
  onDone: () => void;
}

/**
 * Shown when the user arrives from a password-recovery email link.
 * Supabase signs them in with a temporary recovery session; they must set a new password here.
 */
export function ResetPasswordScreen({ onDone }: ResetPasswordScreenProps) {
  useAppSurface();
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
      notify('error', 'Not saved', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-bold tracking-tight">Choose a new password</h1>
        <p className="mt-2 text-slate-600">
          Use at least 8 characters.
        </p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label className="label" htmlFor="new-password">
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
              className="field mt-1.5 w-full"
            />
          </div>
          <div>
            <label className="label" htmlFor="confirm-password">
              Type it again
            </label>
            <input
              id="confirm-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="field mt-1.5 w-full"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="btn-main w-full"
          >
            {busy ? 'Saving...' : 'Save password'}
          </button>
        </form>
      </div>
    </div>
  );
}
