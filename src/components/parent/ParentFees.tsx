import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Check, Copy, CreditCard, FileText, Receipt, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildBankTransferReference, cleanAmount, dueWords, validatePaymentProofFile, withCommas } from '../../lib/fees';
import { formatNaira } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import { balanceOf, localIsoDate, splitUnpaidFees } from '../../lib/today';
import type { PaymentProof, PaymentRecord, Student, StudentFee } from '../../types/database';
import { Meter, PageBand } from '../layout/Band';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { List, ListRow } from '../ui/ListRow';
import { EmptyState, PageHeader } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

const longDay = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">{number}</span>
      <div className="min-w-0 flex-1">
        <h3 className="mb-2.5 pt-0.5 text-lg font-bold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

/** What one or all of a parent's children owe, how to pay it, and the receipts. */
export function ParentFees({
  kids,
  fees,
  payments,
  proofs,
  symbol,
  onlinePayments,
  onPayOnline,
  onProofSent,
  onReceipt,
  onMessageSchool,
}: {
  kids: Student[];
  fees: StudentFee[];
  payments: PaymentRecord[];
  proofs: PaymentProof[];
  symbol: string;
  onlinePayments: boolean;
  onPayOnline: (fees: StudentFee[]) => void;
  onProofSent: () => void;
  onReceipt: (payment: PaymentRecord) => void;
  onMessageSchool: () => void;
}) {
  const { activeSchool, settings, user } = useAuth();
  const { notify } = useToast();
  const money = (n: number) => formatNaira(n, symbol);
  const several = kids.length > 1;
  const kidOf = (id: string) => kids.find((k) => k.id === id);

  const { payable, checking } = useMemo(() => splitUnpaidFees(fees, proofs), [fees, proofs]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const chosen = payable.filter((f) => !skipped.has(f.id));
  const chosenTotal = chosen.reduce((n, f) => n + balanceOf(f), 0);

  const live = fees.filter((f) => f.status !== 'waived');
  const left = live.reduce((n, f) => n + balanceOf(f), 0);
  const total = live.reduce((n, f) => n + Number(f.amount_due), 0);
  const nextDue = payable.map((f) => f.due_date).filter((d): d is string => Boolean(d)).sort()[0];
  const due = dueWords(nextDue, localIsoDate());

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);

  const one = chosen.length === 1 ? chosen[0] : null;
  const oneId = one?.id;
  const oneBalance = one ? balanceOf(one) : 0;
  useEffect(() => setAmount(oneId ? String(oneBalance) : ''), [oneId, oneBalance]);

  const reference = chosen[0]
    ? `${one ? '' : 'ALL-'}${buildBankTransferReference({ ...chosen[0], student: kidOf(chosen[0].student_id) || chosen[0].student })}`
    : '';
  const bankNumber = settings?.bank_account_number?.trim();

  const copyNumber = async () => {
    if (!bankNumber) return;
    try {
      await navigator.clipboard.writeText(bankNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      notify('info', 'Copy it by hand', bankNumber);
    }
  };

  const pickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.files?.[0] || null;
    e.target.value = '';
    if (!next) return;
    const problem = validatePaymentProofFile(next);
    setFileError(problem);
    setFile(problem ? null : next);
  };

  const sendProof = async () => {
    if (!activeSchool || !user || !file || chosen.length === 0) return;
    const paid = one ? Number(cleanAmount(amount)) : chosenTotal;
    if (!Number.isFinite(paid) || paid <= 0) {
      notify('error', 'Type the amount you sent');
      return;
    }
    setSending(true);
    try {
      const sb = requireSupabase();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-60) || 'proof';
      const path = `${activeSchool.id}/${user.id}/${Date.now()}-${safeName}`;
      const { error: uploadError } = await sb.storage.from('payment-proofs').upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { data: parentRow } = await sb
        .from('parents')
        .select('id')
        .eq('school_id', activeSchool.id)
        .eq('user_id', user.id)
        .maybeSingle();
      // One insert for all rows, so either every fee is covered or none is.
      const { error: insertError } = await sb.from('payment_proofs').insert(
        chosen.map((f) => ({
          school_id: activeSchool.id,
          student_fee_id: f.id,
          student_id: f.student_id,
          parent_id: parentRow?.id || null,
          submitted_by: user.id,
          reference,
          amount_claimed: one ? paid : balanceOf(f),
          proof_path: path,
          proof_file_name: file.name,
          proof_mime_type: file.type,
          note: note.trim() || null,
          status: 'pending',
        }))
      );
      if (insertError) {
        // Do not leave a stray file behind when the record could not be saved.
        await sb.storage.from('payment-proofs').remove([path]).catch(() => undefined);
        throw insertError;
      }
      setFile(null);
      setNote('');
      notify('success', 'Sent to the school', 'They will check your payment and send a receipt here.');
      onProofSent();
    } catch {
      notify('error', 'Not sent yet', 'Check your internet and try again.');
    } finally {
      setSending(false);
    }
  };

  const rejected = payable
    .map((f) => proofs.find((p) => p.student_fee_id === f.id))
    .find((p) => p?.status === 'rejected');

  const photoInput = (
    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={pickFile} className="sr-only" />
  );

  return (
    <div>
      <PageHeader
        title={payable.length > 0 ? 'Pay school fees' : 'School fees'}
        subtitle={
          several
            ? 'All children'
            : kids[0]
            ? `${kids[0].first_name} ${kids[0].last_name}${kids[0].class ? `, ${kids[0].class.name} ${kids[0].class.arm}` : ''}`
            : undefined
        }
        barActions={null}
      />
      {live.length === 0 ? (
        <EmptyState icon={Wallet} title="No fees yet" description="School fees show here when the school adds them." />
      ) : (
        <>
          <PageBand>
            <p>
              <span className="font-display text-[36px] font-bold leading-none tracking-tight">{money(left)}</span> left to pay
            </p>
            <div className="my-3">
              <Meter onBand label="Fees paid" value={total - left} max={total} />
            </div>
            <p className="text-sm text-white/80">
              {money(total - left)} of {money(total)} paid.
              {due && ` ${due.late ? `${due.text}.` : `Due ${longDay(`${nextDue!.slice(0, 10)}T12:00:00`)}.`}`}
            </p>
          </PageBand>

          <div className="grid gap-x-12 gap-y-9 lg:grid-cols-2 [&>*]:min-w-0">
            <div className="space-y-7">
              {left <= 0 && (
                <p className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4 font-bold text-emerald-700">
                  <Check className="h-6 w-6 shrink-0" />
                  All fees are paid. Thank you.
                </p>
              )}
              {checking.length > 0 && (
                <p className="rounded-xl bg-slate-100 p-4">
                  <strong>The school is checking your payment</strong> for{' '}
                  {checking
                    .map((f) => [several ? `${kidOf(f.student_id)?.first_name}’s` : '', f.fee_category?.name || 'School fees'].filter(Boolean).join(' '))
                    .join(', ')}
                  . The receipt will show here.
                </p>
              )}
              {rejected && (
                <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">
                  <p className="font-bold">The school could not accept your last proof.</p>
                  {rejected.rejection_reason && <p className="mt-1">{rejected.rejection_reason}</p>}
                </div>
              )}

              {payable.length > 1 && (
                <fieldset>
                  <legend className="text-lg font-bold">What are you paying for?</legend>
                  <div className="divide-y divide-slate-200">
                    {payable.map((f) => (
                      <label key={f.id} className="flex min-h-[60px] cursor-pointer items-center gap-3.5 py-2.5">
                        <input
                          type="checkbox"
                          checked={!skipped.has(f.id)}
                          onChange={() =>
                            setSkipped((prev) => {
                              const next = new Set(prev);
                              if (!next.delete(f.id)) next.add(f.id);
                              return next;
                            })
                          }
                          className="h-6 w-6 shrink-0 accent-[var(--brand)]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold">{f.fee_category?.name || 'School fees'}</span>
                          <span className="block text-sm text-slate-600">
                            {[several ? kidOf(f.student_id)?.first_name : '', f.term?.name].filter(Boolean).join(', ')}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums">{money(balanceOf(f))}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {chosen.length > 0 && onlinePayments && (
                <section>
                  <button type="button" onClick={() => onPayOnline(chosen)} className={`${btnMain} w-full`}>
                    <CreditCard className="h-5 w-5" />
                    Pay {money(chosenTotal)} now
                  </button>
                  <p className="mt-2 text-center text-sm text-slate-600">Card, transfer or USSD. Your receipt comes at once.</p>
                  <h2 className="mt-7 text-lg font-bold">Or pay into the school’s account</h2>
                </section>
              )}

              {chosen.length > 0 &&
                (bankNumber ? (
                  <ol className="space-y-7">
                    <Step number={1} title={`Transfer ${payable.length > 1 ? `${money(chosenTotal)} ` : ''}to the school`}>
                      <div className="rounded-xl bg-slate-100 p-4">
                        <p className="text-sm text-slate-600">{settings?.bank_name}</p>
                        <p className="my-0.5 text-[26px] font-bold leading-tight tabular-nums tracking-wide">
                          {bankNumber.replace(/^(\d{4})(\d{3})(\d+)$/, '$1 $2 $3')}
                        </p>
                        <p>{settings?.bank_account_name}</p>
                        <button type="button" onClick={() => void copyNumber()} className={`${btnPlain} mt-3.5 w-full`}>
                          {copied ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
                          {copied ? 'Copied' : 'Copy account number'}
                        </button>
                        <p className="mt-3 text-sm text-slate-600">
                          Write <strong className="text-slate-900">{reference}</strong> as the description, so the school knows it is you.
                        </p>
                      </div>
                    </Step>
                    <Step number={2} title="Send us the proof">
                      {!file ? (
                        <>
                          <p className="mb-3 text-slate-600">A photo or screenshot of the transfer is enough.</p>
                          <label
                            className={`${onlinePayments ? btnPlain : btnMain} w-full cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand`}
                          >
                            <Camera className="h-5 w-5" />
                            Add photo of receipt
                            {photoInput}
                          </label>
                        </>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center gap-3 rounded-xl bg-slate-100 p-3.5">
                            <FileText className="h-6 w-6 shrink-0 text-brand" />
                            <span className="min-w-0 flex-1 truncate font-bold">{file.name}</span>
                            <label className={`${textLink} cursor-pointer`}>
                              Change
                              {photoInput}
                            </label>
                          </div>
                          {one && (
                            <label className="label block">
                              How much did you send?
                              <span className="relative mt-1.5 block">
                                <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-lg font-bold">{symbol}</span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={withCommas(amount)}
                                  onChange={(e) => setAmount(cleanAmount(e.target.value))}
                                  className="field !pl-10 text-lg font-bold tabular-nums"
                                />
                              </span>
                            </label>
                          )}
                          <label className="label block">
                            Anything to tell the school?
                            <input
                              type="text"
                              maxLength={200}
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                              placeholder="For example, sent from my brother’s account"
                              className="field mt-1.5"
                            />
                          </label>
                          <button type="button" disabled={sending} onClick={() => void sendProof()} className={`${btnMain} w-full`}>
                            <Check className="h-5 w-5" />
                            {sending ? 'Sending...' : 'Send to the school'}
                          </button>
                        </div>
                      )}
                      {fileError && (
                        <p role="alert" className="mt-2 font-semibold text-red-700">
                          {fileError}
                        </p>
                      )}
                    </Step>
                  </ol>
                ) : (
                  !onlinePayments && (
                    <div className="rounded-xl bg-slate-100 p-4">
                      <p>The school has not added its bank account here yet. Ask them how to pay.</p>
                      <button type="button" onClick={onMessageSchool} className={`${btnMain} mt-3.5 w-full`}>
                        Write to the school
                      </button>
                    </div>
                  )
                ))}
            </div>

            <div className="space-y-9">
              <section>
                <h2 className="text-lg font-bold">Your receipts</h2>
                {payments.length === 0 ? (
                  <p className="mt-1 text-slate-600">Receipts show here after the school confirms a payment.</p>
                ) : (
                  <List>
                    {payments.map((p) => (
                      <ListRow
                        key={p.id}
                        icon={Receipt}
                        title={money(Number(p.amount))}
                        detail={`${several ? `${kidOf(p.student_id)?.first_name ?? ''}, paid` : 'Paid'} ${longDay(p.paid_at)}`}
                        onClick={() => onReceipt(p)}
                      />
                    ))}
                  </List>
                )}
              </section>
              <section>
                <h2 className="text-lg font-bold">Each fee</h2>
                <List>
                  {live.map((f) => {
                    const owed = balanceOf(f);
                    const waiting = checking.some((c) => c.id === f.id);
                    return (
                      <ListRow
                        key={f.id}
                        title={f.fee_category?.name || 'School fees'}
                        detail={[several ? kidOf(f.student_id)?.first_name : '', f.term?.name, `${money(Number(f.amount_paid))} of ${money(Number(f.amount_due))} paid`]
                          .filter(Boolean)
                          .join(', ')}
                        side={owed <= 0 ? 'Paid' : waiting ? 'Being checked' : `${money(owed)} left`}
                        sideTone={owed <= 0 ? 'good' : waiting ? 'warn' : 'neutral'}
                      />
                    );
                  })}
                </List>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
