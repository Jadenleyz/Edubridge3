import React, { useMemo, useState } from 'react';
import { Check, Copy, FileText, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildBankTransferReference, validatePaymentProofFile } from '../../lib/fees';
import { formatNaira } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { StudentFee } from '../../types/database';
import { Modal } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

interface BankTransferModalProps {
  open: boolean;
  onClose: () => void;
  fee: StudentFee | null;
  /** When given with two or more fees, one transfer and one proof covers them all. */
  batch?: StudentFee[];
  currencySymbol?: string;
  onSubmitted: () => void;
}

export function BankTransferModal({
  open,
  onClose,
  fee,
  batch,
  currencySymbol = '₦',
  onSubmitted,
}: BankTransferModalProps) {
  const { activeSchool, settings, user } = useAuth();
  const { notify } = useToast();

  const owed = (f: StudentFee) => Math.max(0, Number(f.amount_due) - Number(f.amount_paid));
  const together = batch && batch.length > 1 ? batch : null;
  const balance = together ? together.reduce((n, f) => n + owed(f), 0) : fee ? owed(fee) : 0;
  const reference = useMemo(
    () => (fee ? `${batch && batch.length > 1 ? 'ALL-' : ''}${buildBankTransferReference(fee)}` : ''),
    [fee, batch]
  );

  const [amountPaid, setAmountPaid] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const resetForm = () => {
    setAmountPaid('');
    setNote('');
    setFile(null);
    setFileError(null);
    setCopied(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleCopyAccount = async () => {
    const number = settings?.bank_account_number;
    if (!number) return;
    try {
      await navigator.clipboard.writeText(number);
      setCopied(true);
      notify('success', 'Account number copied');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify('info', 'Copy manually', number);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !user || !fee) return;

    if (!file) {
      setFileError('Please upload your transfer receipt (image or PDF).');
      return;
    }
    const parsedAmount = !together && amountPaid.trim() ? Number(amountPaid) : balance;
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      notify('error', 'Enter a valid amount', 'Amount paid must be greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-60) || 'proof';
      const storagePath = `${activeSchool.id}/${user.id}/${Date.now()}-${safeName}`;

      const { error: uploadError } = await sb.storage
        .from('payment-proofs')
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: false,
        });
      if (uploadError) throw uploadError;

      // Resolve optional parent row id
      const { data: parentRow } = await sb
        .from('parents')
        .select('id')
        .eq('school_id', activeSchool.id)
        .eq('user_id', user.id)
        .maybeSingle();

      // One insert for all rows, so either every fee is covered or none is.
      const { error: insertError } = await sb.from('payment_proofs').insert((together || [fee]).map((item) => ({
        school_id: activeSchool.id,
        student_fee_id: item.id,
        student_id: item.student_id,
        parent_id: parentRow?.id || null,
        submitted_by: user.id,
        reference,
        amount_claimed: together ? owed(item) : parsedAmount,
        proof_path: storagePath,
        proof_file_name: file.name,
        proof_mime_type: file.type,
        note: note.trim() || null,
        status: 'pending',
      })));
      if (insertError) {
        // Best-effort cleanup if DB insert fails after storage upload
        await sb.storage.from('payment-proofs').remove([storagePath]).catch(() => undefined);
        throw insertError;
      }

      notify(
        'success',
        'Payment proof sent',
        'The school bursar has been notified and will confirm your transfer shortly.'
      );
      resetForm();
      onSubmitted();
      onClose();
    } catch (err) {
      notify('error', 'Could not submit proof', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const hasBankAccount = Boolean(settings?.bank_account_number);

  return (
    <Modal
      open={open && Boolean(fee)}
      onClose={handleClose}
      title="Pay by Bank Transfer"
      subtitle={
        together
          ? `${together.length} fees, one transfer`
          : fee
          ? `${fee.fee_category?.name || 'School Fee'}${fee.term?.name ? ` · ${fee.term.name}` : ''}`
          : undefined
      }
      size="md"
    >
      {fee && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-900/70">
              Transfer To School Account
            </p>
            {hasBankAccount ? (
              <div className="mt-2.5 space-y-2 text-xs text-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Bank</span>
                  <span className="font-semibold text-slate-900">{settings?.bank_name || '—'}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Account Name</span>
                  <span className="text-right font-semibold text-slate-900">
                    {settings?.bank_account_name || '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2">
                  <div>
                    <span className="block text-[11px] text-slate-500">Account Number</span>
                    <span className="font-mono text-base font-bold tracking-wider text-slate-900">
                      {settings?.bank_account_number}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyAccount}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-amber-900">
                The school has not added bank account details yet. Please contact the School Office before transferring.
              </p>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-blue-200/70 pt-3 text-xs">
              <div>
                <span className="block text-slate-600">Amount Due</span>
                <span className="text-sm font-bold text-slate-900 tabular-nums">
                  {formatNaira(balance, currencySymbol)}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-slate-600">Payment Reference</span>
                <span className="font-mono text-xs font-bold text-brand">{reference}</span>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-600">
              Use <span className="font-mono font-semibold text-slate-800">{reference}</span> as your transfer narration so the school can match your payment quickly.
            </p>
          </div>

          {together && (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3 text-xs">
              {together.map((item) => (
                <li key={item.id} className="flex justify-between gap-2 py-2">
                  <span>
                    {item.student ? `${item.student.first_name} · ` : ''}
                    {item.fee_category?.name || 'School Fee'}
                  </span>
                  <span className="font-semibold tabular-nums">{formatNaira(owed(item), currencySymbol)}</span>
                </li>
              ))}
            </ul>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Proof of Payment (Image or PDF) *
            </label>
            <label className="mt-1.5 flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-center text-xs text-slate-600 transition hover:border-brand hover:bg-blue-50/40">
              {file ? (
                <>
                  <FileText className="h-5 w-5 text-brand" />
                  <span className="font-semibold text-slate-900">{file.name}</span>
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!together && (
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Amount Paid (optional)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                placeholder={String(balance)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm tabular-nums"
              />
            </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Note (optional)
              </label>
              <input
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Sender name or bank"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !hasBankAccount}
              className="min-h-[44px] rounded-lg bg-brand px-5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : "I've Paid"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
