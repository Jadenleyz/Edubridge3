import React, { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isOnlinePaymentEnabled } from '../../lib/paymentConfig';
import { requireSupabase } from '../../lib/supabase';
import { useToast } from '../ui/Toast';

interface Status {
  flutterwave_public_key: string | null;
  secret_key_last4: string | null;
  secret_key_set: boolean;
  webhook_hash_set: boolean;
}

const inputCls =
  'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100';

/**
 * Lets the school enable/disable online fee payments and connect its OWN Flutterwave account
 * so fees are paid straight to the school. When turned off, all online pay UI is hidden across the app.
 */
export function PaymentAccountSettings() {
  const { activeSchool, settings, refreshWorkspace } = useAuth();
  const { notify } = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [publicKey, setPublicKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [revealedHash, setRevealedHash] = useState<string | null>(null);

  const onlineEnabled = isOnlinePaymentEnabled(settings);

  const webhookUrl = activeSchool
    ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/flutterwave-webhook?school=${activeSchool.id}`
    : '';

  const load = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
    try {
      const sb = requireSupabase();
      const { data } = await sb
        .from('school_payment_settings')
        .select('flutterwave_public_key, secret_key_last4, secret_key_set, webhook_hash_set')
        .eq('school_id', activeSchool.id)
        .maybeSingle();
      setStatus((data as Status | null) ?? null);
      setPublicKey((data as Status | null)?.flutterwave_public_key ?? '');
    } finally {
      setLoading(false);
    }
  }, [activeSchool]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleOnlinePayments = async () => {
    if (!activeSchool || toggling) return;
    const next = !onlineEnabled;
    setToggling(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('school_settings')
        .update({ online_payments_enabled: next })
        .eq('school_id', activeSchool.id);
      if (error) throw error;
      await refreshWorkspace();
      notify(
        'success',
        next ? 'Online fee payments turned on' : 'Online fee payments turned off',
        next
          ? 'Connect your Flutterwave keys below so parents can pay online.'
          : 'Online payment buttons are now hidden across the portal.'
      );
    } catch (err) {
      notify('error', 'Could not update setting', err instanceof Error ? err.message : undefined);
    } finally {
      setToggling(false);
    }
  };

  const save = async (generateHash = false) => {
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.functions.invoke('save-payment-settings', {
        body: {
          school_id: activeSchool.id,
          public_key: publicKey.trim() || undefined,
          secret_key: secretKey.trim() || undefined,
          generate_webhook_hash: generateHash || undefined,
        },
      });
      if (error) {
        let message = error.message;
        try {
          const ctx = (error as unknown as { context?: Response }).context;
          const body = ctx ? await ctx.json() : null;
          if (body?.error) message = body.error;
        } catch {
          /* keep default message */
        }
        throw new Error(message);
      }
      setSecretKey('');
      if (data?.webhook_hash) setRevealedHash(data.webhook_hash as string);
      notify('success', 'Payment account saved', 'Fees will now be paid into your own Flutterwave account.');
      await load();
    } catch (err) {
      notify('error', 'Could not save payment account', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('success', `${label} copied`);
    } catch {
      notify('info', 'Copy failed', 'Select the text and copy it manually.');
    }
  };

  const connected = Boolean(status?.secret_key_set && status?.flutterwave_public_key);

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6" aria-labelledby="payment-account-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 id="payment-account-title" className="text-base font-semibold text-slate-900">
            Online Fee Payments (Flutterwave)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Optional. Turn this on if parents can pay school fees online using your Flutterwave account. When off, online pay buttons stay hidden everywhere in the app.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={onlineEnabled}
          aria-label="Enable online fee payments"
          disabled={toggling}
          onClick={() => void toggleOnlinePayments()}
          className={`inline-flex min-h-[40px] shrink-0 items-center gap-2.5 rounded-lg border px-3.5 text-xs font-semibold transition disabled:opacity-60 ${
            onlineEnabled
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
              onlineEnabled ? 'bg-emerald-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                onlineEnabled ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </span>
          <span>{toggling ? 'Updating...' : onlineEnabled ? 'Enabled' : 'Off'}</span>
        </button>
      </div>

      {!onlineEnabled ? (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          Online payments are turned off. Parents only see your manual school bank transfer details (set above) and verified payment receipts.
        </div>
      ) : (
        <>
          {!loading && (
            <p className="mt-3 text-xs font-medium text-slate-600">
              Account status:{' '}
              <span className={connected ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                {connected ? 'Flutterwave keys connected' : 'Keys not connected yet'}
              </span>
            </p>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Flutterwave public key</span>
              <input
                value={publicKey}
                onChange={(e) => setPublicKey(e.target.value)}
                placeholder="FLWPUBK-..."
                autoComplete="off"
                spellCheck={false}
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Flutterwave secret key{' '}
                {status?.secret_key_set && (
                  <span className="font-normal text-slate-500">(saved, ending {status.secret_key_last4})</span>
                )}
              </span>
              <input
                type="password"
                value={secretKey}
                onChange={(e) => setSecretKey(e.target.value)}
                placeholder={status?.secret_key_set ? 'Leave blank to keep the saved key' : 'FLWSECK-...'}
                autoComplete="new-password"
                spellCheck={false}
                className={`${inputCls} font-mono`}
              />
            </label>
          </div>

          <div className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <p>
              Your secret key is encrypted on the server and can never be viewed again, not even by you or the platform owner. To change it, paste a new one.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving || (!publicKey.trim() && !secretKey.trim())}
              onClick={() => void save(false)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save payment account'}</span>
            </button>
            {connected && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void save(true)}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Generate a new webhook hash
              </button>
            )}
          </div>

          {revealedHash && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4" role="alert">
              <p className="text-sm font-semibold text-amber-900">Copy this now. It is shown only once.</p>
              <p className="mt-1 text-xs text-amber-800">
                Paste it as the <strong>Secret hash</strong> in your Flutterwave dashboard (step 3 below).
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-white px-3 py-2 font-mono text-xs text-slate-900">
                  {revealedHash}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(revealedHash, 'Secret hash')}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-white text-amber-800"
                  aria-label="Copy secret hash"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <ol className="mt-5 space-y-3 text-xs leading-relaxed text-slate-600">
            <li>
              <strong className="text-slate-800">1.</strong> In your Flutterwave dashboard, open{' '}
              <em>Settings &rarr; API keys</em> and copy your public and secret keys into the boxes above.
            </li>
            <li>
              <strong className="text-slate-800">2.</strong> Open <em>Settings &rarr; Webhooks</em> and set the webhook URL to:
              <span className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-slate-100 px-2 py-1.5 font-mono text-[11px] text-slate-800">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(webhookUrl, 'Webhook URL')}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600"
                  aria-label="Copy webhook URL"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </span>
            </li>
            <li>
              <strong className="text-slate-800">3.</strong> In the same place, set the <em>Secret hash</em> to the value shown after you save. Use <em>Generate a new webhook hash</em> any time to get a fresh one.
            </li>
            <li>
              <strong className="text-slate-800">4.</strong> Set your settlement bank account in Flutterwave. Money is paid out to that account.
            </li>
          </ol>
        </>
      )}
    </section>
  );
}
