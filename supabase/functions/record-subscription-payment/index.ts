// Supabase Edge Function: record-subscription-payment
// Platform-admin only. Logs a school's subscription payment, converts a trial to paid,
// sets expires_at = max(trial_ends_at / expires_at, now) + N months (so paying early
// never loses remaining days), clears any suspension, and is idempotent by reference.
import { adminClient, authenticate, corsHeaders, isPlatformAdmin, isUuid, json } from '../_shared/http.ts';

const VALID_METHODS = new Set(['bank_transfer', 'cash', 'flutterwave']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const caller = await authenticate(req, admin);
    if (!caller) return json(req, { error: 'Please sign in again.' }, 401);

    const allowed = await isPlatformAdmin(admin, caller);
    if (!allowed) return json(req, { error: 'Forbidden: platform admin permission required.' }, 403);

    const body = await req.json().catch(() => null);
    const schoolId = body?.school_id;
    const amountNgn = Number(body?.amount_ngn);
    const method = typeof body?.method === 'string' ? body.method.trim().toLowerCase() : '';
    const reference = typeof body?.reference === 'string' ? body.reference.trim() : '';
    const months = Math.floor(Number(body?.months ?? 1));
    const paidOn = typeof body?.paid_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.paid_on)
      ? body.paid_on
      : new Date().toISOString().slice(0, 10);
    const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 500) : null;

    if (!isUuid(schoolId)) return json(req, { error: 'Valid school_id is required.' }, 400);
    if (!Number.isFinite(amountNgn) || amountNgn <= 0) {
      return json(req, { error: 'Enter a positive payment amount in NGN.' }, 400);
    }
    if (!VALID_METHODS.has(method)) {
      return json(req, { error: 'Payment method must be bank_transfer, cash, or flutterwave.' }, 400);
    }
    if (reference.length < 2 || reference.length > 120) {
      return json(req, { error: 'Enter a unique payment reference (2–120 characters).' }, 400);
    }
    if (!Number.isFinite(months) || months < 1 || months > 60) {
      return json(req, { error: 'Subscription months must be between 1 and 60.' }, 400);
    }

    const { data, error } = await admin.rpc('record_subscription_payment_atomic', {
      p_school_id: schoolId,
      p_amount_ngn: amountNgn,
      p_method: method,
      p_reference: reference,
      p_months: months,
      p_paid_on: paidOn,
      p_notes: notes,
      p_actor_id: caller.id,
      p_actor_email: caller.email ?? null,
    });
    if (error) throw error;

    return json(req, { success: true, ...(data as Record<string, unknown>) });
  } catch (err) {
    console.error('record-subscription-payment error', err);
    const msg = err instanceof Error ? err.message : 'Could not record payment.';
    return json(req, { error: msg }, 500);
  }
});
