import React, { useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, Download, MessageCircle, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { cleanAmount, groupByStudent, leftToPay, withCommas } from '../../lib/fees';
import { fetchAllRows } from '../../lib/fetchAll';
import { formatNaira } from '../../lib/formatters';
import { buildPaymentReceiptPdf, downloadPdfFile, sharePdfOnWhatsApp } from '../../lib/sharePdf';
import { requireSupabase } from '../../lib/supabase';
import type { PaymentRecord, StudentFee } from '../../types/database';
import { StickyAction, useIsDesktop, useSubPage } from '../layout/Band';
import { Avatar, EmptyState, ErrorState, PageHeader, SearchInput, SkeletonRows } from '../ui/Primitives';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { useToast } from '../ui/Toast';

type Method = 'bank_transfer' | 'cash' | 'pos';
const METHODS: Array<{ id: Method; label: string }> = [
  { id: 'bank_transfer', label: 'Transfer' },
  { id: 'cash', label: 'Cash' },
  { id: 'pos', label: 'POS' },
];
const SHOWN = 30;

const nameOf = (f: StudentFee) => `${f.student?.first_name || ''} ${f.student?.last_name || ''}`.trim();
const classOf = (f: StudentFee) => (f.student?.class ? `${f.student.class.name} ${f.student.class.arm}` : 'No class');
const feeName = (f: StudentFee) => [f.fee_category?.name || 'School fee', f.term?.name].filter(Boolean).join(', ');

/** Records money received by transfer, cash or POS and makes the receipt. */
export function RecordPayment({
  studentId,
  onClose,
}: {
  /** Start with this student chosen. */
  studentId?: string;
  onClose: (saved: boolean) => void;
}) {
  const { activeSchool, settings } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();
  const symbol = settings?.currency_symbol || '₦';

  const [fees, setFees] = useState<StudentFee[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [chosenId, setChosenId] = useState(studentId ?? '');
  const [feeId, setFeeId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('bank_transfer');
  const [reference, setReference] = useState('');
  const [payer, setPayer] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<{ payment: PaymentRecord; fee: StudentFee; left: number } | null>(null);
  const [saved, setSaved] = useState(false);
  const close = useSubPage('payment', () => onClose(saved));

  const schoolId = activeSchool?.id;
  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    setLoadError(null);
    fetchAllRows(() => {
      let q = requireSupabase()
        .from('student_fees')
        .select(
          '*, student:students!inner(id, first_name, last_name, admission_number, photo_url, status, guardian_name, guardian_phone, class:classes(name, arm)), fee_category:fee_categories(name), term:terms(name)'
        )
        .eq('school_id', schoolId)
        .in('status', ['unpaid', 'partial']);
      if (studentId) q = q.eq('student_id', studentId);
      return q.order('due_date', { ascending: true }).order('id');
    })
      .then((rows) => active && setFees((rows as unknown as StudentFee[]).filter((f) => leftToPay(f) > 0)))
      .catch((err) => active && setLoadError(err instanceof Error ? err.message : 'Check your connection and try again.'));
    return () => {
      active = false;
    };
  }, [attempt, schoolId, studentId]);

  const accounts = useMemo(() => groupByStudent(fees || []), [fees]);
  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      accounts.filter((a) => {
        const f = a.fees[0];
        return !q || `${nameOf(f)} ${f.student?.admission_number || ''} ${classOf(f)}`.toLowerCase().includes(q);
      }),
    [accounts, q]
  );
  const account = accounts.find((a) => a.studentId === chosenId);
  const fee = account?.fees.find((f) => f.id === feeId) ?? account?.fees[0];
  const left = fee ? leftToPay(fee) : 0;

  // Start with the whole balance, which is the usual case, each time another fee is chosen.
  const currentFeeId = fee?.id;
  const guardian = fee?.student?.guardian_name || '';
  useEffect(() => {
    setAmount(left > 0 ? String(left) : '');
    setReference('');
    setNote('');
    setPayer(guardian);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFeeId]);

  const value = Number(amount || 0);
  const tooMuch = value > left;
  const canSave = Boolean(fee) && value > 0 && !tooMuch && !saving;
  const firstName = fee?.student?.first_name || 'The student';
  const half = Math.round(left / 2);

  const save = async () => {
    if (!schoolId || !fee || !canSave) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { data: paymentId, error } = await sb.rpc('record_manual_payment', {
        p_school_id: schoolId,
        p_student_fee_id: fee.id,
        p_amount: value,
        p_payment_method: method,
        p_reference: reference.trim() || `MAN-${Date.now().toString().slice(-8)}`,
        p_paid_by_name: payer.trim() || null,
        p_notes: note.trim() || null,
      });
      if (error) throw error;
      setSaved(true);
      // The payment is saved from here on, so a problem reading it back must not look like a failure.
      const { data: row } = await sb
        .from('payments')
        .select('*, student:students(first_name, last_name, admission_number, guardian_phone)')
        .eq('id', paymentId as string)
        .maybeSingle();
      if (row) {
        setReceipt({ payment: row as PaymentRecord, fee, left: account!.left - value });
        window.scrollTo(0, 0);
      } else {
        notify('success', 'Payment saved', 'The receipt is in Fees, under Receipts.');
        close();
      }
      setAttempt((n) => n + 1);
    } catch (err) {
      notify('error', 'Payment not saved', err instanceof Error ? err.message : 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const receiptFile = (r: NonNullable<typeof receipt>) =>
    buildPaymentReceiptPdf({
      schoolName: activeSchool?.name || 'School',
      schoolMotto: activeSchool?.motto,
      schoolAddress: activeSchool?.address,
      feeItemLabel: r.fee.fee_category?.name || null,
      payment: r.payment,
      currencySymbol: symbol,
    });

  if (receipt) {
    const { payment, left: after } = receipt;
    return (
      <div className="mx-auto max-w-xl">
        <PageHeader title="Payment saved" barActions={null} />
        <div className="rounded-2xl bg-slate-100 p-5">
          <CheckCircle2 className="h-9 w-9 text-emerald-700" />
          <p className="mt-3 font-display text-[34px] font-bold leading-none tracking-tight">{formatNaira(payment.amount, symbol)}</p>
          <p className="mt-2 text-base">
            for {nameOf(receipt.fee)}, {feeName(receipt.fee)}
          </p>
          <p className="mt-1 text-sm text-slate-600">Receipt {payment.receipt_number}</p>
          <p className="mt-3 text-base font-bold">
            {after > 0
              ? `${receipt.fee.student?.first_name} still owes ${formatNaira(after, symbol)}.`
              : `${receipt.fee.student?.first_name} owes nothing now.`}
          </p>
        </div>
        <div className="mt-5 grid gap-3">
          <button
            type="button"
            className={btnMain}
            onClick={async () => {
              const outcome = await sharePdfOnWhatsApp({
                file: await receiptFile(receipt),
                title: `Receipt ${payment.receipt_number}`,
                text: `${activeSchool?.name || 'School'}: receipt ${payment.receipt_number} for ${nameOf(receipt.fee)}, ${formatNaira(payment.amount, symbol)}.`,
                phone: payment.student?.guardian_phone,
              });
              if (outcome === 'fallback') notify('info', 'Receipt downloaded', 'Attach it to the WhatsApp message.');
            }}
          >
            <MessageCircle className="h-5 w-5" />
            Send receipt on WhatsApp
          </button>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className={btnPlain} onClick={async () => downloadPdfFile(await receiptFile(receipt))}>
              <Download className="h-5 w-5" />
              Download
            </button>
            <button type="button" className={btnPlain} onClick={close}>
              Done
            </button>
          </div>
          <button
            type="button"
            className={`${textLink} justify-self-center`}
            onClick={() => {
              setReceipt(null);
              setFeeId('');
              setQuery('');
              if (!studentId) setChosenId('');
            }}
          >
            Record another payment
          </button>
        </div>
      </div>
    );
  }

  const header = <PageHeader title="Record a payment" barActions={null} />;
  if (loadError)
    return (
      <div className="mx-auto max-w-xl">
        {header}
        <ErrorState message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
      </div>
    );
  if (!fees)
    return (
      <div className="mx-auto max-w-xl">
        {header}
        <SkeletonRows rows={5} cols={2} />
      </div>
    );

  if (!account || !fee)
    return (
      <div className="mx-auto max-w-xl">
        {header}
        {accounts.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title={studentId ? 'Nothing left to pay' : 'No fees to pay'}
            description={
              studentId
                ? 'This student has no unpaid fee. To take money for something new, set the fee first under Fees.'
                : 'Every fee is paid, or no fee has been set yet. Set a fee first under Fees.'
            }
            helpId="admin-assign-fees"
          />
        ) : (
          <>
            <h2 className="mb-3 text-lg font-bold">Who is the payment for?</h2>
            <SearchInput wide value={query} onChange={setQuery} placeholder="Name or admission number" />
            <ul className="mt-3 divide-y divide-slate-200">
              {matches.slice(0, SHOWN).map((a) => {
                const f = a.fees[0];
                return (
                  <li key={a.studentId}>
                    <button
                      type="button"
                      onClick={() => {
                        setChosenId(a.studentId);
                        setFeeId('');
                        window.scrollTo(0, 0);
                      }}
                      className="flex min-h-[68px] w-full items-center gap-3 py-3 text-left hover:bg-slate-50"
                    >
                      <Avatar name={nameOf(f)} src={f.student?.photo_url} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-bold">{nameOf(f)}</span>
                        <span className="block text-sm text-slate-600">{classOf(f)}</span>
                      </span>
                      <span className="shrink-0 text-sm font-bold text-amber-700">Owes {formatNaira(a.left, symbol)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {matches.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-600">No student who owes fees matches “{query.trim()}”.</p>
            )}
            {matches.length > SHOWN && (
              <p className="py-4 text-sm text-slate-600">
                Showing {SHOWN} of {matches.length}. Type a name to find the others.
              </p>
            )}
          </>
        )}
      </div>
    );

  const saveButton = (
    <button type="button" onClick={() => void save()} disabled={!canSave} className={btnMain}>
      <Check className="h-5 w-5" />
      {saving ? 'Saving...' : 'Save and make receipt'}
    </button>
  );

  return (
    <div className="mx-auto max-w-xl">
      {header}
      <div className="flex items-center gap-3 rounded-2xl bg-slate-100 p-4">
        <Avatar name={nameOf(fee)} src={fee.student?.photo_url} tone="accent" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold">{nameOf(fee)}</p>
          <p className="text-sm text-slate-600">
            {classOf(fee)}, owes {formatNaira(account.left, symbol)}
          </p>
        </div>
        {!studentId && (
          <button type="button" className={textLink} onClick={() => setChosenId('')}>
            Change
          </button>
        )}
      </div>

      {account.fees.length > 1 && (
        <fieldset className="mt-6">
          <legend className="label">Which fee?</legend>
          <div className="mt-1.5 grid gap-2">
            {account.fees.map((f) => (
              <label
                key={f.id}
                className={`flex min-h-[50px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 text-sm ${
                  f.id === fee.id ? 'border-2 border-brand font-bold' : 'border-slate-400'
                }`}
              >
                <input
                  type="radio"
                  name="fee"
                  checked={f.id === fee.id}
                  onChange={() => setFeeId(f.id)}
                  className="h-5 w-5 shrink-0 accent-[var(--brand)]"
                />
                <span className="min-w-0 flex-1">{feeName(f)}</span>
                <span className="shrink-0 tabular-nums">{formatNaira(leftToPay(f), symbol)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-6">
        <label className="label" htmlFor="pay-amount">
          How much was paid?
        </label>
        <div
          className={`mt-1.5 flex min-h-[68px] items-center rounded-xl border-2 bg-white px-4 font-display text-[30px] font-bold tracking-tight focus-within:ring-2 focus-within:ring-brand/25 ${
            tooMuch ? 'border-red-700' : 'border-brand'
          }`}
        >
          <span aria-hidden="true">{symbol}</span>
          <input
            id="pay-amount"
            inputMode="decimal"
            autoComplete="off"
            value={withCommas(amount)}
            onChange={(e) => setAmount(cleanAmount(e.target.value))}
            aria-describedby="pay-after"
            aria-invalid={tooMuch}
            className="money-input min-w-0 flex-1 bg-transparent outline-none"
          />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[
            { label: 'All', amount: left },
            { label: 'Half', amount: half },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={value === o.amount}
              onClick={() => setAmount(String(o.amount))}
              className="btn-plain"
            >
              {o.label} {formatNaira(o.amount, symbol)}
            </button>
          ))}
        </div>
        <p id="pay-after" aria-live="polite" className={`mt-2 text-sm ${tooMuch ? 'font-bold text-red-700' : 'text-slate-600'}`}>
          {tooMuch
            ? `That is more than the ${formatNaira(left, symbol)} left on this fee.`
            : value <= 0
            ? 'Type the amount you received.'
            : account.left - value > 0
            ? `${firstName} will owe ${formatNaira(account.left - value, symbol)} after this.`
            : `${firstName} will owe nothing after this.`}
        </p>
      </div>

      <fieldset className="mt-6">
        <legend className="label">How did they pay?</legend>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {METHODS.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={method === m.id}
              onClick={() => setMethod(m.id)}
              className={`min-h-[50px] rounded-xl border text-sm font-bold ${
                method === m.id ? 'border-brand bg-brand text-white' : 'border-slate-400 bg-white hover:bg-slate-50'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-6">
        <label className="label" htmlFor="pay-ref">
          Payment reference
        </label>
        <input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off" className="field mt-1.5" />
        <p className="mt-1.5 text-sm text-slate-600">You can leave this empty.</p>
      </div>

      <details className="mt-4">
        <summary className={`${textLink} cursor-pointer list-none`}>Add who paid or a note</summary>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <label className="label">
            Who paid
            <input value={payer} onChange={(e) => setPayer(e.target.value)} className="field mt-1.5" />
          </label>
          <label className="label">
            Note
            <input value={note} onChange={(e) => setNote(e.target.value)} className="field mt-1.5" />
          </label>
        </div>
      </details>

      {desktop ? (
        <div className="mt-7 grid">{saveButton}</div>
      ) : (
        <StickyAction note="You can send the receipt on WhatsApp next.">{saveButton}</StickyAction>
      )}
    </div>
  );
}
