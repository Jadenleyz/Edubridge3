import React, { useCallback, useEffect, useState } from 'react';
import { Copy, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isOnlinePaymentEnabled } from '../../lib/paymentConfig';
import { requireSupabase } from '../../lib/supabase';
import { StickyAction, useIsDesktop } from '../layout/Band';
import { btnMain, btnPlain } from '../ui/buttons';
import { PageHeader } from '../ui/Primitives';
import { SwitchRow } from '../ui/Switch';
import { useToast } from '../ui/Toast';

interface Status {
  flutterwave_public_key: string | null;
  secret_key_last4: string | null;
  secret_key_set: boolean;
  webhook_hash_set: boolean;
}

/**
 * Lets the school enable/disable online fee payments and connect its OWN Flutterwave account
 * so fees are paid straight to the school. When turned off, all online pay UI is hidden across the app.
 */
export function PaymentAccountSettings() {
  const { activeSchool, settings, refreshWorkspace } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();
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
        next ? 'Online payments are on' : 'Online payments are off',
        next
          ? 'Add your Flutterwave keys so parents can pay.'
          : 'Parents will pay by bank transfer.'
      );
    } catch (err) {
      notify('error', 'Not changed', err instanceof Error ? err.message : undefined);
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
      notify('success', 'Saved', 'Fees paid online go to your own Flutterwave account.');
      await load();
    } catch (err) {
      notify('error', 'Not saved', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('success', `${label} copied`);
    } catch {
      notify('info', 'Could not copy', 'Press and hold the text to copy it.');
    }
  };

  const connected = Boolean(status?.secret_key_set && status?.flutterwave_public_key);
  const canSave = Boolean(publicKey.trim() || secretKey.trim());

  const saveButton = onlineEnabled ? (
    <button type="button" disabled={saving || !canSave} onClick={() => void save(false)} className={btnMain}>
      {saving ? 'Saving...' : 'Save keys'}
    </button>
  ) : null;

  const copyLine = (value: string, label: string) => (
    <div className="mt-2">
      <code className="block break-all rounded-xl bg-slate-100 p-3 text-sm">{value}</code>
      <button type="button" onClick={() => void copy(value, label)} className={`${btnPlain} btn-small mt-2`}>
        <Copy className="h-4 w-4" />
        Copy
      </button>
    </div>
  );

  return (
    <div className="max-w-3xl">
      <PageHeader title="Online payments" actions={desktop ? saveButton : undefined} barActions={null} />
      <div className="border-y border-slate-200">
        <SwitchRow
          label="Parents can pay fees in the app"
          hint="By card, USSD or transfer, into your own Flutterwave account"
          checked={onlineEnabled}
          disabled={toggling}
          onChange={() => void toggleOnlinePayments()}
        />
      </div>

      {!onlineEnabled ? (
        <p className="mt-4 text-slate-600">This is off. Parents see your bank account and pay by transfer.</p>
      ) : (
        <div className="mt-5 space-y-6">
          {!loading && (
            <p className={`font-bold ${connected ? 'text-emerald-700' : 'text-amber-700'}`}>
              {connected ? 'Your Flutterwave account is connected.' : 'Add your two Flutterwave keys to finish.'}
            </p>
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block">
              <span className="label">Public key</span>
              <input
                value={publicKey}
                onChange={(e) => setPublicKey(e.target.value)}
                placeholder="FLWPUBK-..."
                autoComplete="off"
                spellCheck={false}
                data-no-voice
                className="field mt-1.5"
              />
            </label>
            <label className="block">
              <span className="label">Secret key</span>
              <input
                type="password"
                value={secretKey}
                onChange={(e) => setSecretKey(e.target.value)}
                placeholder={status?.secret_key_set ? 'Leave empty to keep the saved key' : 'FLWSECK-...'}
                autoComplete="new-password"
                spellCheck={false}
                className="field mt-1.5"
              />
              {status?.secret_key_set && <span className="mt-1 block text-sm text-slate-600">The saved key ends in {status.secret_key_last4}.</span>}
            </label>
          </div>

          <p className="flex items-start gap-3 rounded-xl bg-slate-100 p-4 text-sm">
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-700" />
            The secret key is locked away on our server. Nobody can see it again, not even you. To change it, paste a new one.
          </p>

          {revealedHash && (
            <div className="rounded-xl bg-amber-50 p-4 text-amber-950" role="alert">
              <p className="font-bold">Copy this now. It is shown only once.</p>
              <p className="mt-0.5 text-sm">Paste it in Flutterwave as the Secret hash (step 3).</p>
              {copyLine(revealedHash, 'Secret hash')}
            </div>
          )}

          <section>
            <h2 className="text-lg font-bold">How to connect</h2>
            <ol className="mt-2 divide-y divide-slate-200 border-y border-slate-200 [&>li]:flex [&>li]:gap-3.5 [&>li]:py-4">
              <li>
                <span className="font-bold text-brand">1</span>
                <p>In Flutterwave, open Settings, then API keys. Copy the public key and the secret key into the boxes above and save.</p>
              </li>
              <li>
                <span className="font-bold text-brand">2</span>
                <div className="min-w-0 flex-1">
                  <p>In Flutterwave, open Settings, then Webhooks. Paste this as the webhook URL.</p>
                  {copyLine(webhookUrl, 'Webhook URL')}
                </div>
              </li>
              <li>
                <span className="font-bold text-brand">3</span>
                <div>
                  <p>On the same page, paste the Secret hash you get here after you save.</p>
                  {connected && (
                    <button type="button" disabled={saving} onClick={() => void save(true)} className={`${btnPlain} btn-small mt-2`}>
                      Make a new secret hash
                    </button>
                  )}
                </div>
              </li>
              <li>
                <span className="font-bold text-brand">4</span>
                <p>In Flutterwave, add the bank account that should receive the money.</p>
              </li>
            </ol>
          </section>
          <StickyAction>{saveButton}</StickyAction>
        </div>
      )}
    </div>
  );
}
