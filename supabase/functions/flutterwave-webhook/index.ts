// Supabase Edge Function: flutterwave-webhook
// Server-to-server backup webhook for Flutterwave charge.completed events in case the browser callback is lost.
import { adminClient, isUuid, schoolHasAccess } from '../_shared/http.ts';
import { loadSchoolPaymentCredentials } from '../_shared/credentials.ts';
import {
  recordVerifiedFamilyPayment,
  recordVerifiedSinglePayment,
  verifyFlutterwaveTransaction,
  type FamilyFeeRow,
} from '../_shared/payments.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

function parseFeeIds(raw: unknown): string[] | null {
  let list: unknown = raw;
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      list = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list)) return null;
  const unique = [...new Set(list.filter((id): id is string => typeof id === 'string'))];
  if (unique.length === 0 || unique.length > 40 || !unique.every((id) => isUuid(id))) {
    return null;
  }
  return unique;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    // Each school gives Flutterwave its own webhook address: .../flutterwave-webhook?school=<school id>
    // so we know whose secret hash and secret key to use.
    const urlSchoolId = new URL(req.url).searchParams.get('school') ?? '';
    if (!isUuid(urlSchoolId)) {
      return jsonResponse({ error: 'Webhook address is missing the school id' }, 400);
    }

    const admin = adminClient();
    if (!(await schoolHasAccess(admin, urlSchoolId))) {
      return jsonResponse({ error: 'This school subscription is currently suspended.' }, 403);
    }
    const creds = await loadSchoolPaymentCredentials(admin, urlSchoolId);
    if (!creds.webhookHash || !creds.secretKey) {
      console.error('flutterwave-webhook: school has no payment credentials', urlSchoolId);
      return jsonResponse({ error: 'Payments are not set up for this school' }, 400);
    }

    const receivedHash = req.headers.get('verif-hash') ?? '';
    if (!receivedHash || !timingSafeEqual(receivedHash, creds.webhookHash)) {
      return jsonResponse({ error: 'Invalid signature' }, 401);
    }

    const body = await req.json().catch(() => null);
    if (!body || body.event !== 'charge.completed') {
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    const flwSecretKey = creds.secretKey;

    const transactionId = body?.data?.id;
    if (
      (typeof transactionId !== 'string' && typeof transactionId !== 'number') ||
      String(transactionId).trim().length === 0
    ) {
      console.warn('flutterwave-webhook: missing transaction id in charge.completed payload');
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    // Never trust payload amount or status — always re-verify with Flutterwave's verify API.
    const verified = await verifyFlutterwaveTransaction(flwSecretKey, transactionId);
    if (!verified.ok) {
      if (verified.transient) {
        return jsonResponse({ error: verified.error }, 500);
      }
      console.warn('flutterwave-webhook: transaction did not verify as successful NGN charge', {
        transactionId,
        reason: verified.error,
      });
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    const txRef = verified.data.tx_ref;
    if (typeof txRef !== 'string' || txRef.length === 0 || txRef.length > 100) {
      console.warn('flutterwave-webhook: invalid verified tx_ref', { transactionId, txRef });
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    const meta = (verified.data.meta ?? body?.data?.meta) as Record<string, unknown> | undefined;
    if (!meta || typeof meta !== 'object') {
      console.warn('flutterwave-webhook: missing data.meta for verified transaction', { transactionId, txRef });
      return jsonResponse({ received: true, missing_meta: true }, 200);
    }

    const schoolId = meta.school_id;
    if (!isUuid(schoolId)) {
      console.warn('flutterwave-webhook: missing or invalid meta.school_id', { transactionId, txRef });
      return jsonResponse({ received: true, missing_meta: true }, 200);
    }

    // A school's webhook can only ever credit that school's own invoices.
    if (schoolId !== urlSchoolId) {
      console.warn('flutterwave-webhook: meta.school_id does not match the webhook address', { transactionId, txRef });
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    const paidByName = verified.data.customer?.name || verified.data.customer?.email || null;

    // Family payment: meta.student_fee_ids
    if (meta.student_fee_ids !== undefined) {
      const feeIds = parseFeeIds(meta.student_fee_ids);
      if (!feeIds || !/^EDB-FAM-[A-Za-z0-9-]{6,80}$/.test(txRef)) {
        console.warn('flutterwave-webhook: invalid family payment meta or tx_ref', { transactionId, txRef });
        return jsonResponse({ received: true, ignored: true }, 200);
      }

      const { data: feeRows } = await admin
        .from('student_fees')
        .select('id, student_id, amount_due, amount_paid')
        .in('id', feeIds)
        .eq('school_id', schoolId);

      if (!feeRows || feeRows.length !== feeIds.length) {
        console.warn('flutterwave-webhook: family fee records not found', { transactionId, txRef, schoolId });
        return jsonResponse({ received: true, ignored: true }, 200);
      }

      const recorded = await recordVerifiedFamilyPayment({
        admin,
        schoolId,
        feeRows: feeRows as FamilyFeeRow[],
        txRef,
        transactionId,
        paidAmount: verified.paidAmount,
        paidByName,
        paidByUser: null,
      });

      if (!recorded.ok) {
        return jsonResponse({ error: recorded.error }, recorded.status);
      }
      return jsonResponse({ received: true, success: true, family: true }, 200);
    }

    // Single payment: meta.student_fee_id
    const studentFeeId = meta.student_fee_id;
    if (!isUuid(studentFeeId)) {
      console.warn('flutterwave-webhook: missing meta.student_fee_id and meta.student_fee_ids', {
        transactionId,
        txRef,
      });
      return jsonResponse({ received: true, missing_meta: true }, 200);
    }

    if (!txRef.startsWith(`EDB-${studentFeeId.slice(0, 8)}-`)) {
      console.warn('flutterwave-webhook: tx_ref does not match meta.student_fee_id', {
        transactionId,
        txRef,
        studentFeeId,
      });
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    const { data: fee } = await admin
      .from('student_fees')
      .select('id')
      .eq('id', studentFeeId)
      .eq('school_id', schoolId)
      .maybeSingle();

    if (!fee) {
      console.warn('flutterwave-webhook: fee record not found', { transactionId, txRef, studentFeeId, schoolId });
      return jsonResponse({ received: true, ignored: true }, 200);
    }

    const recorded = await recordVerifiedSinglePayment({
      admin,
      schoolId,
      studentFeeId,
      txRef,
      transactionId,
      paidAmount: verified.paidAmount,
      paidByName,
      paidByUser: null,
    });

    if (!recorded.ok) {
      return jsonResponse({ error: recorded.error }, recorded.status);
    }

    return jsonResponse({ received: true, success: true, duplicate: !recorded.family ? recorded.duplicate : false }, 200);
  } catch (err) {
    console.error('flutterwave-webhook error', err);
    return jsonResponse({ error: 'Webhook processing failed' }, 500);
  }
});
