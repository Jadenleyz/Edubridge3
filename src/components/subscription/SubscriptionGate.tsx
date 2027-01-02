import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { validatePaymentProofFile } from '../../lib/fees';
import { formatDate, formatNaira } from '../../lib/formatters';
import {
  buildRenewalWhatsAppLink,
  type MySchoolSubscription,
  type SubscriptionProofRow,
} from '../../lib/subscriptions';
import { requireSupabase } from '../../lib/supabase';
import { useAppSurface } from '../layout/Band';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { EdubridgeLogo } from '../ui/EdubridgeLogo';
import { Fold } from '../ui/Fold';
import { PickFile } from '../ui/PickFile';
import { Modal } from '../ui/Primitives';
import { SchoolMark } from '../ui/SchoolMark';
import { useToast } from '../ui/Toast';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const monthsText = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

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
      notify('info', 'Could not copy', text);
    }
  };

  const pickFile = (selected: File) => {
    const err = validatePaymentProofFile(selected);
    setFile(err ? null : selected);
    setFileError(err || null);
  };

  const handleCheckStatus = async () => {
    setCheckingStatus(true);
    try {
      const [updated] = await Promise.all([
        refreshSubscription(schoolId, true),
        loadLatestProof(),
      ]);
      if (updated?.has_access && updated.can_write && updated.status === 'active') {
        notify('success', 'Payment confirmed', 'The app is open again.');
        onClose();
      } else {
        notify('info', 'Not confirmed yet', 'We have not confirmed your payment yet.');
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!file) {
      setFileError('Add your receipt first.');
      return;
    }
    const parsedAmount = Number(amountNgn);
    const parsedMonths = Math.floor(Number(months));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      notify('error', 'Check the amount', 'Type how much you paid.');
      return;
    }
    if (!Number.isFinite(parsedMonths) || parsedMonths < 1 || parsedMonths > 60) {
      notify('error', 'Check the months', 'Type a number from 1 to 60.');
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
          throw new Error('You already sent a receipt. We are still checking it.');
        }
        throw insertErr;
      }

      notify(
        'success',
        'Receipt sent',
        'We will check it and open the app again.'
      );
      setFile(null);
      setBankReference('');
      setNote('');
      setShowResubmitForm(false);
      await loadLatestProof();
    } catch (err) {
      notify('error', 'Not sent', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const isPending = latestProof?.status === 'pending';
  const isRejected = latestProof?.status === 'rejected' && !showResubmitForm;

  return (
    <Modal open onClose={onClose} title={subscription.plan_status === 'trial' ? 'Pay for EduBridge' : 'Renew EduBridge'}>
      <div className="space-y-6">
        <EdubridgeLogo className="h-9" />
        <section>
          <h3 className="text-lg font-bold">1. Pay by bank transfer</h3>
          <div className="mt-2 rounded-xl bg-slate-100 p-4">
            {expectedAmount > 0 && <p className="text-2xl font-bold">{formatNaira(expectedAmount)}</p>}
            {subscription.bank_details?.trim() ? (
              <>
                <p className="mt-1 whitespace-pre-line">{subscription.bank_details}</p>
                <button type="button" onClick={() => void handleCopyBank()} className={`${btnPlain} btn-small mt-3`}>
                  {copiedBank ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedBank ? 'Copied' : 'Copy bank details'}
                </button>
              </>
            ) : (
              <p className="mt-1">Message us on WhatsApp and we will send you the bank details.</p>
            )}
          </div>
        </section>

        <section>
          <h3 className="text-lg font-bold">2. Send us the receipt</h3>
          {loadingProof ? (
            <p className="mt-2 text-slate-600">Loading...</p>
          ) : isPending && latestProof ? (
            <div className="mt-2">
              <p className="font-bold text-amber-700">We are checking your payment</p>
              <p className="text-sm text-slate-600">
                {formatNaira(latestProof.amount_ngn)} for {monthsText(latestProof.months)}, sent {formatDate(latestProof.created_at)}. The app
                opens again once we confirm it.
              </p>
              <button type="button" disabled={checkingStatus} onClick={() => void handleCheckStatus()} className={`${btnMain} mt-4 w-full`}>
                {checkingStatus ? 'Checking...' : 'Check again'}
              </button>
            </div>
          ) : isRejected && latestProof ? (
            <div className="mt-2">
              <p className="font-bold text-red-700">We could not accept your last receipt</p>
              <p className="text-sm text-slate-600">
                {formatNaira(latestProof.amount_ngn)} for {monthsText(latestProof.months)}, sent {formatDate(latestProof.created_at)}.
              </p>
              {latestProof.rejection_reason && <p className="mt-2 rounded-xl bg-red-50 p-4 text-red-900">{latestProof.rejection_reason}</p>}
              <button type="button" onClick={() => setShowResubmitForm(true)} className={`${btnMain} mt-4 w-full`}>
                Send another receipt
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitProof} className="mt-2 space-y-5">
              {latestProof?.status === 'approved' && (
                <p className="text-sm text-emerald-700">
                  Your last payment of {formatNaira(latestProof.amount_ngn)} for {monthsText(latestProof.months)} was confirmed on{' '}
                  {formatDate(latestProof.reviewed_at || latestProof.created_at)}.
                </p>
              )}
              <div className="grid grid-cols-2 gap-4">
                <label className="block">
                  <span className="label">Amount you paid</span>
                  <input type="number" required min={1} step="0.01" value={amountNgn} onChange={(e) => setAmountNgn(e.target.value)} className="field mt-1.5" />
                </label>
                <label className="block">
                  <span className="label">For how many months</span>
                  <input type="number" required min={1} max={60} value={months} onChange={(e) => setMonths(e.target.value)} className="field mt-1.5" />
                </label>
              </div>
              <label className="block">
                <span className="label">Date you paid</span>
                <input type="date" required value={transferDate} onChange={(e) => setTransferDate(e.target.value)} className="field mt-1.5" />
              </label>
              <div>
                <PickFile label={file ? 'Change receipt' : 'Add receipt'} accept="image/jpeg,image/png,image/webp,application/pdf" onPick={pickFile} />
                <p className={`mt-1.5 text-sm [overflow-wrap:anywhere] ${fileError ? 'font-bold text-red-700' : 'text-slate-600'}`}>
                  {fileError || file?.name || 'A picture, screenshot or PDF'}
                </p>
              </div>
              <Fold title="Add more details" detail="You can leave this out">
                <label className="block">
                  <span className="label">Bank reference</span>
                  <input type="text" maxLength={120} value={bankReference} onChange={(e) => setBankReference(e.target.value)} className="field mt-1.5" />
                </label>
                <label className="block">
                  <span className="label">Note to us</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Such as the sender's name"
                    className="field mt-1.5"
                  />
                </label>
              </Fold>
              <button type="submit" disabled={submitting} className={`${btnMain} w-full`}>
                {submitting ? 'Sending...' : 'Send receipt'}
              </button>
            </form>
          )}
        </section>

        {waHref ? (
          <a href={waHref} target="_blank" rel="noreferrer" className={`${btnPlain} w-full`}>
            <MessageCircle className="h-5 w-5" />
            Ask for help on WhatsApp
          </a>
        ) : (
          <p className="text-sm text-slate-600">If you need help, contact your EduBridge account manager.</p>
        )}
      </div>
    </Modal>
  );
}

/** Full-screen block when a school subscription is suspended. */
export function SuspendedScreen() {
  useAppSurface();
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
        notify('success', 'Payment confirmed', 'The app is open again.');
      } else {
        notify('info', 'Not confirmed yet', 'We have not confirmed your payment yet.');
      }
    } finally {
      setChecking(false);
    }
  };

  // Non-admins (teachers / parents / students) never see billing details.
  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
        <div className="w-full max-w-md">
          <SchoolMark name={schoolName} logoUrl={activeSchool?.logo_url} size="md" />
          <h1 className="mt-5 text-2xl font-bold tracking-tight">The app is closed for now</h1>
          <p className="mt-2 text-slate-600">Please call the school office. All your records are safe.</p>
          <button type="button" onClick={() => void signOut()} className={`${btnPlain} mt-6 w-full`}>
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const amount =
    (subscription?.amount_ngn ?? 0) > 0 ? subscription!.amount_ngn! : (subscription?.default_amount_ngn ?? 0) > 0 ? subscription!.default_amount_ngn! : 0;

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3">
          <SchoolMark name={schoolName} logoUrl={activeSchool?.logo_url} size="md" />
          <p className="min-w-0 truncate font-bold">{schoolName}</p>
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">{wasTrial ? 'Your free trial has ended' : 'Your payment has run out'}</h1>
        <p className="mt-2 text-slate-600">
          {wasTrial ? 'Pay to keep using the app.' : 'Pay to open the app again for staff and parents.'} All your records are safe.
        </p>

        {(amount > 0 || subscription?.bank_details?.trim()) && (
          <div className="mt-5 rounded-xl bg-slate-100 p-4">
            {amount > 0 && <p className="text-2xl font-bold">{formatNaira(amount)}</p>}
            {subscription?.bank_details?.trim() && <p className="mt-1 whitespace-pre-line">{subscription.bank_details}</p>}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          <button type="button" onClick={() => setShowRenew(true)} className={btnMain}>
            Pay and send receipt
          </button>
          <button type="button" disabled={checking} onClick={() => void handleCheckStatus()} className={btnPlain}>
            {checking ? 'Checking...' : 'I have paid, check again'}
          </button>
          {waHref && (
            <a href={waHref} target="_blank" rel="noreferrer" className={btnPlain}>
              <MessageCircle className="h-5 w-5" />
              Ask for help on WhatsApp
            </a>
          )}
          <button type="button" onClick={() => void signOut()} className={`${textLink} justify-center`}>
            Sign out
          </button>
        </div>
        <p className="mt-8 flex items-center justify-center gap-2 text-sm text-slate-600">
          Powered by
          <EdubridgeLogo className="h-6" />
        </p>
      </div>

      {showRenew && subscription && activeSchool && (
        <RenewalDetailsModal schoolId={activeSchool.id} schoolName={schoolName} subscription={subscription} onClose={() => setShowRenew(false)} />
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
  const grace = status === 'grace';
  const trial = subscription.plan_status === 'trial' || status === 'trial' || status === 'trial_ending';
  const left =
    typeof daysLeft !== 'number' ? 'ends soon' : daysLeft <= 0 ? 'ends today' : `ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;

  return (
    <>
      <div
        role={grace ? 'alert' : 'status'}
        className="no-print mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-xl bg-amber-50 p-4 text-amber-950"
      >
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-bold">
            {grace ? `Your ${trial ? 'free trial' : 'payment'} has ended` : trial ? `Your free trial ${left}` : `Your paid time ${left}`}
          </p>
          <p className="text-sm">{grace ? 'You can look at records, but you cannot save until you pay.' : 'Pay before then so nothing stops.'}</p>
        </div>
        <button type="button" onClick={() => setShowRenew(true)} className={`${btnPlain} btn-small`}>
          {trial ? 'Pay now' : 'Renew now'}
        </button>
      </div>
      {showRenew && (
        <RenewalDetailsModal schoolId={activeSchool.id} schoolName={schoolName} subscription={subscription} onClose={() => setShowRenew(false)} />
      )}
    </>
  );
}
