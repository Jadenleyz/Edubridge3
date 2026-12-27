import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  LogOut,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { validatePaymentProofFile } from '../../lib/fees';
import { formatDate, formatNaira } from '../../lib/formatters';
import {
  buildRenewalWhatsAppLink,
  type MySchoolSubscription,
  type SubscriptionProofRow,
} from '../../lib/subscriptions';
import { requireSupabase } from '../../lib/supabase';
import { SchoolMark } from '../ui/SchoolMark';
import { useToast } from '../ui/Toast';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function RenewalDetailsModal({
  schoolId,
  schoolName,
  subscription,
  onClose,
}: {
  schoolId: string;
  schoolName: string;
  subscription: MySchoolSubscription;
  onClose: () => void;
}) {
  const { user, refreshSubscription } = useAuth();
  const { notify } = useToast();

  const waHref = buildRenewalWhatsAppLink({
    phone: subscription.support_whatsapp,
    schoolName,
    message: subscription.renewal_message,
  });

  const [latestProof, setLatestProof] = useState<SubscriptionProofRow | null>(null);
  const [loadingProof, setLoadingProof] = useState(true);
  const [showResubmitForm, setShowResubmitForm] = useState(false);

  const expectedAmount =
    (subscription.amount_ngn && subscription.amount_ngn > 0
      ? subscription.amount_ngn
      : subscription.default_amount_ngn && subscription.default_amount_ngn > 0
      ? subscription.default_amount_ngn
      : 0);

  const [amountNgn, setAmountNgn] = useState(
    expectedAmount > 0 ? String(expectedAmount) : ''
  );
  const [months, setMonths] = useState('3');
  const [transferDate, setTransferDate] = useState(todayIso());
  const [bankReference, setBankReference] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [copiedBank, setCopiedBank] = useState(false);

  const loadLatestProof = useCallback(async () => {
    setLoadingProof(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb
        .from('subscription_proofs')
        .select('*')
        .eq('school_id', schoolId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!error && data) {
        setLatestProof(data as SubscriptionProofRow);
      } else {
        setLatestProof(null);
      }
    } finally {
      setLoadingProof(false);
    }
  }, [schoolId]);

  useEffect(() => {
    void loadLatestProof();
  }, [loadLatestProof]);

  const handleCopyBank = async () => {
    const text = subscription.bank_details?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBank(true);
      notify('success', 'Bank details copied');
      setTimeout(() => setCopiedBank(false), 2000);
    } catch {
      notify('info', 'Copy manually', text);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] || null;
    if (!selected) {
      setFile(null);
      setFileError(null);
      return;
    }
    const err = validatePaymentProofFile(selected);
    if (err) {
      setFile(null);
      setFileError(err);
      return;
    }
    setFileError(null);
    setFile(selected);
  };

  const handleCheckStatus = async () => {
    setCheckingStatus(true);
    try {
      const [updated] = await Promise.all([
        refreshSubscription(schoolId, true),
        loadLatestProof(),
      ]);
      if (updated?.has_access && updated.can_write && updated.status === 'active') {
        notify('success', 'Subscription active', 'Your payment has been approved and full access is restored.');
        onClose();
      } else {
        notify('info', 'Still pending', 'We have not recorded approval yet. Please check again shortly.');
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!file) {
      setFileError('Please upload your bank transfer receipt (JPG, PNG, WebP, or PDF).');
      return;
    }
    const parsedAmount = Number(amountNgn);
    const parsedMonths = Math.floor(Number(months));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      notify('error', 'Enter a valid amount', 'Amount transferred must be greater than zero.');
      return;
    }
    if (!Number.isFinite(parsedMonths) || parsedMonths < 1 || parsedMonths > 60) {
      notify('error', 'Enter valid months', 'Months covered must be between 1 and 60.');
      return;
    }

    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-60) || 'proof';
      const storagePath = `${schoolId}/${user.id}/${Date.now()}-${safeName}`;

      const { error: uploadErr } = await sb.storage
        .from('subscription-proofs')
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: false,
        });
      if (uploadErr) throw uploadErr;

      const { error: insertErr } = await sb.from('subscription_proofs').insert({
        school_id: schoolId,
        submitted_by: user.id,
        amount_ngn: parsedAmount,
        months: parsedMonths,
        bank_reference: bankReference.trim() || null,
        transfer_date: transferDate || todayIso(),
        note: note.trim() || null,
        proof_path: storagePath,
        status: 'pending',
      });
      if (insertErr) {
        await sb.storage.from('subscription-proofs').remove([storagePath]).catch(() => undefined);
        if (/duplicate|unique|23505/i.test(insertErr.message)) {
          throw new Error('A payment proof is already pending review for your school.');
        }
        throw insertErr;
      }

      notify(
        'success',
        'Payment proof submitted',
        'Our team will review your transfer receipt and activate your subscription shortly.'
      );
      setFile(null);
      setBankReference('');
      setNote('');
      setShowResubmitForm(false);
      await loadLatestProof();
    } catch (err) {
      notify('error', 'Could not submit proof', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const isPending = latestProof?.status === 'pending';
  const isRejected = latestProof?.status === 'rejected' && !showResubmitForm;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Renew subscription"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {subscription.plan_status === 'trial' ? 'Subscribe to keep going' : 'Renew subscription'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Transfer to the account below and upload your receipt for activation. Your school data is completely safe.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {/* Amount & Bank details with copy button */}
          {(expectedAmount > 0 || subscription.bank_details?.trim()) ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
              {expectedAmount > 0 && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-blue-200/80 bg-white px-3 py-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Subscription amount
                  </span>
                  <span className="text-base font-bold text-slate-900 tabular-nums">
                    {formatNaira(expectedAmount)}
                  </span>
                </div>
              )}
              {subscription.bank_details?.trim() ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-900/75">
                      Bank Transfer Details
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyBank()}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      {copiedBank ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedBank ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-sm font-medium text-slate-900">
                    {subscription.bank_details}
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-600">
                  Bank transfer details are not listed yet. Message support on WhatsApp below to receive payment details.
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              Bank transfer details are not listed yet. Message support on WhatsApp below to receive payment details.
            </div>
          )}

          {/* Proof status / submission form */}
          {loadingProof ? (
            <p className="py-4 text-center text-xs text-slate-500">Checking payment status...</p>
          ) : isPending && latestProof ? (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="min-w-0">
                  <p className="font-bold">Payment proof awaiting review</p>
                  <p className="mt-1 text-amber-900/90 tabular-nums">
                    {formatNaira(latestProof.amount_ngn)} for {latestProof.months} month{latestProof.months === 1 ? '' : 's'}
                    {latestProof.bank_reference ? ` · Ref ${latestProof.bank_reference}` : ''}
                    {` · Sent ${formatDate(latestProof.created_at)}`}
                  </p>
                  <p className="mt-1 text-[11px] text-amber-900/80">
                    Access will be restored automatically once verified. You can tap Check status below after approval.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={checkingStatus}
                onClick={() => void handleCheckStatus()}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                <span>{checkingStatus ? 'Checking...' : 'Check status'}</span>
              </button>
            </div>
          ) : isRejected && latestProof ? (
            <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/80 p-4 text-xs text-red-950">
              <div className="flex items-start gap-2.5">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div className="min-w-0">
                  <p className="font-bold">Previous payment proof was declined</p>
                  <p className="mt-1 text-red-900/90 tabular-nums">
                    {formatNaira(latestProof.amount_ngn)} for {latestProof.months} month{latestProof.months === 1 ? '' : 's'}
                    {` · Sent ${formatDate(latestProof.created_at)}`}
                  </p>
                  {latestProof.rejection_reason && (
                    <p className="mt-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-2 font-medium text-red-800">
                      Reason: {latestProof.rejection_reason}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowResubmitForm(true)}
                className="min-h-[42px] w-full rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
              >
                Submit a new payment proof
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitProof} className="space-y-3">
              {latestProof?.status === 'approved' && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Last payment ({formatNaira(latestProof.amount_ngn)} · {latestProof.months} mo) was approved on{' '}
                    {formatDate(latestProof.reviewed_at || latestProof.created_at)}.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Amount paid (NGN) *
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={amountNgn}
                    onChange={(e) => setAmountNgn(e.target.value)}
                    placeholder="e.g. 150000"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Months covered *
                  <input
                    type="number"
                    required
                    min={1}
                    max={60}
                    value={months}
                    onChange={(e) => setMonths(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Transfer date *
                  <input
                    type="date"
                    required
                    value={transferDate}
                    onChange={(e) => setTransferDate(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Bank reference
                  <input
                    type="text"
                    maxLength={120}
                    value={bankReference}
                    onChange={(e) => setBankReference(e.target.value)}
                    placeholder="e.g. NIP/GTB ref"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                  />
                </label>
              </div>

              <label className="block text-xs font-semibold text-slate-700">
                Note (optional)
                <input
                  type="text"
                  maxLength={240}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Sender name or extra details"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </label>

              <div>
                <span className="block text-xs font-semibold text-slate-700">
                  Transfer receipt (Image or PDF) *
                </span>
                <label className="mt-1.5 flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-center text-xs text-slate-600 transition hover:border-brand hover:bg-blue-50/40">
                  {file ? (
                    <>
                      <FileText className="h-5 w-5 text-brand" />
                      <span className="max-w-full truncate font-semibold text-slate-900">{file.name}</span>
                      <span className="text-[11px] text-slate-500">
                        {(file.size / 1024).toFixed(0)} KB · Tap to change
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-5 w-5 text-slate-400" />
                      <span className="font-semibold text-slate-800">Upload transfer receipt or screenshot</span>
                      <span className="text-[11px] text-slate-500">JPG, PNG, WebP or PDF up to 10 MB</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
                {fileError && <p className="mt-1 text-xs font-medium text-red-600">{fileError}</p>}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] w-full rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                {submitting ? 'Submitting proof...' : 'Submit payment proof'}
              </button>
            </form>
          )}

          {/* Secondary WhatsApp support */}
          <div className="border-t border-slate-100 pt-3">
            {waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Need help? Message Support on WhatsApp</span>
              </a>
            ) : (
              <p className="text-center text-xs text-slate-500">
                Contact your Edubridge account manager if you need help activating your subscription.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Full-screen block when a school subscription is suspended. */
export function SuspendedScreen() {
  const { activeSchool, activeMembership, subscription, signOut, refreshSubscription } = useAuth();
  const { notify } = useToast();
  const [showRenew, setShowRenew] = useState(false);
  const [checking, setChecking] = useState(false);

  const isAdmin =
    activeMembership?.role === 'super_admin' ||
    activeMembership?.role === 'school_admin' ||
    activeMembership?.role === 'sub_admin';

  const schoolName = activeSchool?.name || 'Your school';
  const wasTrial = subscription?.plan_status === 'trial';
  const waHref = isAdmin
    ? buildRenewalWhatsAppLink({
        phone: subscription?.support_whatsapp,
        schoolName,
        message: subscription?.renewal_message,
      })
    : null;

  const handleCheckStatus = async () => {
    if (!activeSchool) return;
    setChecking(true);
    try {
      const updated = await refreshSubscription(activeSchool.id, true);
      if (updated?.has_access) {
        notify('success', 'Access restored', 'Your school subscription is now active.');
      } else {
        notify('info', 'Still paused', 'Your subscription has not been activated yet.');
      }
    } finally {
      setChecking(false);
    }
  };

  // Non-admins (teachers / parents / students) never see billing details.
  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <Building2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold text-slate-900">
            This portal is temporarily unavailable
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Please contact your school for assistance.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-6 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            <span>Log out</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-page px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <SchoolMark name={schoolName} logoUrl={activeSchool?.logo_url} size="md" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-500">{schoolName}</p>
            <p className="text-xs font-semibold text-red-700">Access paused</p>
          </div>
        </div>

        <div className="mt-5 flex items-start gap-3 rounded-xl border border-red-100 bg-red-50/70 p-4">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              {wasTrial ? 'Your free trial has ended' : 'Subscription expired'}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              {wasTrial
                ? 'Your free trial has ended. Subscribe to keep using Edubridge. Your data is safe.'
                : 'Your school subscription has expired and portal access is paused. Renew to restore access for staff and families. Your data is safe.'}
            </p>
          </div>
        </div>

        {((subscription?.amount_ngn && subscription.amount_ngn > 0) ||
          (subscription?.default_amount_ngn && subscription.default_amount_ngn > 0) ||
          subscription?.bank_details?.trim()) && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            {((subscription?.amount_ngn ?? 0) > 0 || (subscription?.default_amount_ngn ?? 0) > 0) && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Subscription amount
                </span>
                <span className="text-base font-bold text-slate-900 tabular-nums">
                  {formatNaira(
                    (subscription?.amount_ngn ?? 0) > 0
                      ? subscription!.amount_ngn!
                      : subscription!.default_amount_ngn!
                  )}
                </span>
              </div>
            )}
            {subscription?.bank_details?.trim() && (
              <>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Bank Transfer Details
                </p>
                <p className="mt-1 whitespace-pre-line text-sm font-medium text-slate-900">
                  {subscription.bank_details}
                </p>
              </>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={() => setShowRenew(true)}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            <span>{wasTrial ? 'Subscribe / Upload proof' : 'Renew / Upload proof'}</span>
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckStatus()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking...' : 'Check status'}</span>
          </button>
        </div>

        {waHref && (
          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            className="mt-2.5 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <MessageCircle className="h-4 w-4" />
            <span>Contact Support on WhatsApp</span>
          </a>
        )}

        <button
          type="button"
          onClick={() => void signOut()}
          className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Log out</span>
        </button>
      </div>

      {showRenew && subscription && activeSchool && (
        <RenewalDetailsModal
          schoolId={activeSchool.id}
          schoolName={schoolName}
          subscription={subscription}
          onClose={() => setShowRenew(false)}
        />
      )}
    </div>
  );
}

/**
 * Calm top banner shown ONLY to school admins during trial, trial_ending, due_soon, and grace.
 * Teachers and parents never see billing messages.
 */
export function SubscriptionBanner() {
  const { activeSchool, activeMembership, subscription } = useAuth();
  const [showRenew, setShowRenew] = useState(false);

  const isAdmin =
    activeMembership?.role === 'super_admin' ||
    activeMembership?.role === 'school_admin' ||
    activeMembership?.role === 'sub_admin';

  if (!isAdmin || !subscription || !activeSchool) return null;

  const { status, days_left: daysLeft } = subscription;
  if (status === 'active' || status === 'suspended') return null;

  // Hide banner before first-run setup finishes (no trial row started yet)
  if (status === 'trial' && !subscription.has_subscription_row) return null;

  // Only show countdown banners when 10 days or fewer remain (grace is always shown)
  if (status !== 'grace' && (typeof daysLeft !== 'number' || daysLeft > 10)) {
    return null;
  }

  const schoolName = activeSchool.name || 'Your school';
  const daysText =
    typeof daysLeft === 'number'
      ? daysLeft <= 0
        ? 'ends today'
        : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`
      : '';

  if (status === 'grace') {
    return (
      <>
        <div
          role="alert"
          className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="min-w-0">
              <p className="font-bold">Read-only until renewed</p>
              <p className="mt-0.5 text-amber-900/90">
                Your {subscription.plan_status === 'trial' ? 'free trial' : 'subscription'} has ended. You can still view records, but saving changes is paused until you renew. Your data is safe.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRenew(true)}
            className="min-h-[38px] shrink-0 rounded-lg bg-amber-700 px-3.5 text-xs font-semibold text-white hover:bg-amber-800"
          >
            Renew now
          </button>
        </div>
        {showRenew && (
          <RenewalDetailsModal
            schoolId={activeSchool.id}
            schoolName={schoolName}
            subscription={subscription}
            onClose={() => setShowRenew(false)}
          />
        )}
      </>
    );
  }

  const urgent = status === 'trial_ending' || status === 'due_soon';
  const label =
    status === 'due_soon'
      ? `Subscription renewing soon${daysText ? `: ${daysText}` : ''}`
      : `Free trial${daysText ? `: ${daysText}` : ''}`;

  return (
    <>
      <div
        role="status"
        className={`no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
          urgent
            ? 'border-orange-200 bg-orange-50 text-orange-950'
            : 'border-slate-200 bg-white text-slate-700'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Clock className={`h-4 w-4 shrink-0 ${urgent ? 'text-orange-600' : 'text-brand'}`} />
          <p className="font-medium">
            <span className="font-bold">{label}</span>
            {urgent && <span className="ml-1.5 text-orange-900/80">Subscribe early to avoid any pause.</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowRenew(true)}
          className={`min-h-[36px] shrink-0 rounded-lg px-3.5 text-xs font-semibold transition ${
            urgent
              ? 'bg-orange-600 text-white hover:bg-orange-700'
              : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
          }`}
        >
          {subscription.plan_status === 'trial' ? 'Subscribe' : 'Renew'}
        </button>
      </div>
      {showRenew && (
        <RenewalDetailsModal
          schoolId={activeSchool.id}
          schoolName={schoolName}
          subscription={subscription}
          onClose={() => setShowRenew(false)}
        />
      )}
    </>
  );
}
