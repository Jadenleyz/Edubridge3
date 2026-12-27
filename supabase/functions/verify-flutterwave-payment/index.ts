// Supabase Edge Function: verify-flutterwave-payment
// Verifies a Flutterwave transaction server-side, then records it atomically via apply_online_payment().
import { ADMIN_ROLES, adminClient, authenticate, corsHeaders, isUuid, json, schoolHasAccess } from '../_shared/http.ts';
import { loadSchoolPaymentCredentials } from '../_shared/credentials.ts';
import {
  recordVerifiedFamilyPayment,
  recordVerifiedSinglePayment,
  verifyFlutterwaveTransaction,
  type FamilyFeeRow,
} from '../_shared/payments.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const caller = await authenticate(req, admin);
    if (!caller) return json(req, { error: 'Please sign in again.' }, 401);

    // Each school verifies against ITS OWN Flutterwave account.
    const secretKeyFor = async (sid: string): Promise<string | null> =>
      (await loadSchoolPaymentCredentials(admin, sid)).secretKey;
    const notConnected = () =>
      json(req, { error: 'This school has not connected its online payment account yet. Please contact the school office.' }, 400);


    const body = await req.json().catch(() => null);
    const transactionId = body?.transaction_id;
    const txRef = body?.tx_ref;
    const studentFeeId = body?.student_fee_id;
    const schoolId = body?.school_id;

    // ---- Family payment: one Flutterwave transaction covering several invoices (several children) ----
    if (Array.isArray(body?.student_fee_ids)) {
      const feeIds: string[] = [...new Set<string>(body.student_fee_ids as string[])];
      if (
        (typeof transactionId !== 'string' && typeof transactionId !== 'number') ||
        typeof txRef !== 'string' ||
        !/^EDB-FAM-[A-Za-z0-9-]{6,80}$/.test(txRef) ||
        feeIds.length === 0 ||
        feeIds.length > 40 ||
        !feeIds.every((id) => isUuid(id)) ||
        !isUuid(schoolId)
      ) {
        return json(req, { error: 'Missing or invalid payment verification fields' }, 400);
      }

      if (!(await schoolHasAccess(admin, schoolId))) {
        return json(req, { error: 'This portal is temporarily unavailable. Please contact your school.' }, 403);
      }

      const { data: feeRows } = await admin
        .from('student_fees')
        .select('id, student_id, amount_due, amount_paid')
        .in('id', feeIds)
        .eq('school_id', schoolId);
      if (!feeRows || feeRows.length !== feeIds.length) return json(req, { error: 'Fee record not found' }, 404);

      const { data: adminMembership } = await admin
        .from('school_memberships')
        .select('id')
        .eq('school_id', schoolId)
        .eq('user_id', caller.id)
        .eq('status', 'active')
        .in('role', ADMIN_ROLES)
        .maybeSingle();

      let allowed = Boolean(adminMembership);
      if (!allowed) {
        const { data: parent } = await admin
          .from('parents')
          .select('id')
          .eq('school_id', schoolId)
          .eq('user_id', caller.id)
          .eq('is_active', true)
          .maybeSingle();
        if (parent) {
          const studentIds = [...new Set(feeRows.map((f) => f.student_id as string))];
          const { data: links } = await admin
            .from('student_guardians')
            .select('student_id')
            .eq('school_id', schoolId)
            .eq('parent_id', parent.id)
            .in('student_id', studentIds);
          allowed = new Set((links || []).map((l) => l.student_id)).size === studentIds.length;
        }
      }
      if (!allowed) return json(req, { error: 'You are not allowed to pay one or more of these invoices' }, 403);

      const flwSecretKey = await secretKeyFor(schoolId);
      if (!flwSecretKey) return notConnected();
      const verified = await verifyFlutterwaveTransaction(flwSecretKey, transactionId, txRef);
      if (!verified.ok) {
        return json(req, { error: verified.error }, verified.status === 500 ? 400 : verified.status);
      }

      const recorded = await recordVerifiedFamilyPayment({
        admin,
        schoolId,
        feeRows: feeRows as FamilyFeeRow[],
        txRef,
        transactionId,
        paidAmount: verified.paidAmount,
        paidByName: verified.data.customer?.name || caller.email || null,
        paidByUser: caller.id,
      });
      if (!recorded.ok) {
        return json(req, { error: recorded.error }, recorded.status);
      }

      if (recorded.family) {
        return json(req, { success: true, family: true, overpaid: recorded.overpaid, receipts: recorded.receipts });
      }
    }

    if (
      (typeof transactionId !== 'string' && typeof transactionId !== 'number') ||
      typeof txRef !== 'string' ||
      txRef.length === 0 ||
      txRef.length > 100 ||
      !isUuid(studentFeeId) ||
      !isUuid(schoolId)
    ) {
      return json(req, { error: 'Missing or invalid payment verification fields' }, 400);
    }

    // The checkout flow always builds tx_ref as EDB-<first 8 chars of fee id>-<timestamp>.
    // Refusing anything else stops a transaction being attached to an unrelated invoice.
    if (!txRef.startsWith(`EDB-${studentFeeId.slice(0, 8)}-`)) {
      return json(req, { error: 'Transaction reference does not match this invoice' }, 400);
    }

    if (!(await schoolHasAccess(admin, schoolId))) {
      return json(req, { error: 'This portal is temporarily unavailable. Please contact your school.' }, 403);
    }

    const { data: fee } = await admin
      .from('student_fees')
      .select('id, school_id, student_id')
      .eq('id', studentFeeId)
      .eq('school_id', schoolId)
      .maybeSingle();
    if (!fee) return json(req, { error: 'Fee record not found' }, 404);

    // Authorisation: an active admin of this school, OR an active parent linked to this student
    const { data: adminMembership } = await admin
      .from('school_memberships')
      .select('id')
      .eq('school_id', schoolId)
      .eq('user_id', caller.id)
      .eq('status', 'active')
      .in('role', ADMIN_ROLES)
      .maybeSingle();

    let allowed = Boolean(adminMembership);
    if (!allowed) {
      const { data: parent } = await admin
        .from('parents')
        .select('id')
        .eq('school_id', schoolId)
        .eq('user_id', caller.id)
        .eq('is_active', true)
        .maybeSingle();
      if (parent) {
        const { data: link } = await admin
          .from('student_guardians')
          .select('id')
          .eq('school_id', schoolId)
          .eq('student_id', fee.student_id)
          .eq('parent_id', parent.id)
          .maybeSingle();
        allowed = Boolean(link);
      }
    }
    if (!allowed) return json(req, { error: 'You are not allowed to pay this invoice' }, 403);

    // Confirm directly with Flutterwave (never trust the browser callback)
    const flwSecretKey = await secretKeyFor(schoolId);
    if (!flwSecretKey) return notConnected();
    const verified = await verifyFlutterwaveTransaction(flwSecretKey, transactionId, txRef);
    if (!verified.ok) {
      return json(req, { error: verified.error }, verified.status === 500 ? 400 : verified.status);
    }

    const recorded = await recordVerifiedSinglePayment({
      admin,
      schoolId,
      studentFeeId,
      txRef,
      transactionId,
      paidAmount: verified.paidAmount,
      paidByName: verified.data.customer?.name || caller.email || null,
      paidByUser: caller.id,
    });
    if (!recorded.ok) {
      return json(req, { error: recorded.error }, recorded.status);
    }

    if (!recorded.family) {
      return json(req, {
        success: true,
        duplicate: recorded.duplicate,
        overpaid: recorded.overpaid,
        payment: recorded.payment,
      });
    }

    return json(req, { error: 'Unexpected verification state' }, 500);
  } catch (err) {
    console.error('verify-flutterwave-payment error', err);
    return json(req, { error: 'Verification failed. Please try again or contact the school office.' }, 500);
  }
});
