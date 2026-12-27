// Shared Flutterwave verification and idempotent payment recording logic
// used by both verify-flutterwave-payment and flutterwave-webhook.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { allocatePayment } from './allocate.ts';

export interface VerifiedFlutterwaveData {
  id: number | string;
  tx_ref: string;
  amount: number;
  currency: string;
  status: string;
  customer?: { name?: string; email?: string };
  meta?: Record<string, unknown>;
}

export type VerifyTransactionResult =
  | { ok: true; data: VerifiedFlutterwaveData; paidAmount: number }
  | { ok: false; status: number; error: string; transient?: boolean };

export async function verifyFlutterwaveTransaction(
  flwSecretKey: string,
  transactionId: string | number,
  expectedTxRef?: string
): Promise<VerifyTransactionResult> {
  let flwResponse: Response;
  try {
    flwResponse = await fetch(
      `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(transactionId))}/verify`,
      {
        headers: { Authorization: `Bearer ${flwSecretKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
      }
    );
  } catch (err) {
    console.error('Flutterwave verify request failed', err);
    return { ok: false, status: 500, error: 'Payment verification service unavailable', transient: true };
  }

  const flwJson = await flwResponse.json().catch(() => null);
  if (!flwResponse.ok) {
    return {
      ok: false,
      status: 400,
      error: 'Payment could not be verified as a successful NGN transaction',
      transient: flwResponse.status >= 500 || flwResponse.status === 429,
    };
  }

  const data = flwJson?.data as VerifiedFlutterwaveData | undefined;
  if (
    flwJson?.status !== 'success' ||
    data?.status !== 'successful' ||
    (expectedTxRef !== undefined && data?.tx_ref !== expectedTxRef) ||
    String(data?.id) !== String(transactionId) ||
    data?.currency !== 'NGN'
  ) {
    return { ok: false, status: 400, error: 'Payment could not be verified as a successful NGN transaction' };
  }

  const paidAmount = Number(data.amount);
  if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
    return { ok: false, status: 400, error: 'Invalid verified payment amount' };
  }

  return { ok: true, data, paidAmount };
}

export interface FamilyFeeRow {
  id: string;
  student_id: string;
  amount_due: number | string;
  amount_paid: number | string;
}

export type RecordPaymentResult =
  | {
      ok: true;
      family: true;
      overpaid: number;
      receipts: Array<{ student_fee_id: string; receipt_number: string; amount: number }>;
    }
  | {
      ok: true;
      family: false;
      duplicate: boolean;
      overpaid: number;
      payment: { id: unknown; receipt_number: unknown; amount: unknown };
    }
  | { ok: false; status: number; error: string };

export async function recordVerifiedFamilyPayment(args: {
  admin: SupabaseClient;
  schoolId: string;
  feeRows: FamilyFeeRow[];
  txRef: string;
  transactionId: string | number;
  paidAmount: number;
  paidByName: string | null;
  paidByUser: string | null;
}): Promise<RecordPaymentResult> {
  const { admin, schoolId, feeRows, txRef, transactionId, paidAmount, paidByName, paidByUser } = args;

  // Retries: money from this transaction that is already recorded is subtracted, so a transaction
  // can never be credited more than once, whatever invoices a later request names.
  const { data: existing } = await admin
    .from('payments')
    .select('amount, student_fee_id, receipt_number, reference')
    .eq('school_id', schoolId)
    .like('reference', `${txRef}:%`);
  const alreadyApplied = (existing || []).reduce((sum, p) => sum + Number(p.amount), 0);
  const alreadyFeeIds = new Set((existing || []).map((p) => p.student_fee_id as string));

  const todo = feeRows
    .filter((f) => !alreadyFeeIds.has(f.id))
    .map((f) => ({ id: f.id, balance: Math.max(0, Number(f.amount_due) - Number(f.amount_paid)) }));
  const allocations = allocatePayment(todo, paidAmount, alreadyApplied);

  const receipts: Array<{ student_fee_id: string; receipt_number: string; amount: number }> = (existing || []).map(
    (p) => ({
      student_fee_id: p.student_fee_id as string,
      receipt_number: p.receipt_number as string,
      amount: Number(p.amount),
    })
  );

  let overpaid = 0;
  for (const a of allocations) {
    const { data: result, error: rpcError } = await admin.rpc('apply_online_payment', {
      p_school_id: schoolId,
      p_student_fee_id: a.feeId,
      p_amount: a.amount,
      p_reference: `${txRef}:${a.feeId.slice(0, 8)}`,
      p_gateway_transaction_id: String(transactionId),
      p_paid_by_name: paidByName,
      p_paid_by_user: paidByUser,
    });
    if (rpcError) {
      console.error('apply_online_payment (family) failed', rpcError);
      return {
        ok: false,
        status: 500,
        error: `Payment was received but only partly recorded. Press verify again or contact the school with reference ${txRef}.`,
      };
    }
    overpaid += Number(result?.overpaid ?? 0);
    receipts.push({ student_fee_id: a.feeId, receipt_number: result?.receipt_number, amount: a.amount });
  }

  return { ok: true, family: true, overpaid, receipts };
}

export async function recordVerifiedSinglePayment(args: {
  admin: SupabaseClient;
  schoolId: string;
  studentFeeId: string;
  txRef: string;
  transactionId: string | number;
  paidAmount: number;
  paidByName: string | null;
  paidByUser: string | null;
}): Promise<RecordPaymentResult> {
  const { admin, schoolId, studentFeeId, txRef, transactionId, paidAmount, paidByName, paidByUser } = args;

  const { data: result, error: rpcError } = await admin.rpc('apply_online_payment', {
    p_school_id: schoolId,
    p_student_fee_id: studentFeeId,
    p_amount: paidAmount,
    p_reference: txRef,
    p_gateway_transaction_id: String(transactionId),
    p_paid_by_name: paidByName,
    p_paid_by_user: paidByUser,
  });

  if (rpcError) {
    console.error('apply_online_payment failed', rpcError);
    return {
      ok: false,
      status: 500,
      error: `Payment was received but could not be recorded. Contact the school with reference ${txRef}.`,
    };
  }

  return {
    ok: true,
    family: false,
    duplicate: Boolean(result?.duplicate),
    overpaid: Number(result?.overpaid ?? 0),
    payment: { id: result?.payment_id, receipt_number: result?.receipt_number, amount: result?.amount },
  };
}
