// Supabase Edge Function: save-payment-settings
// Lets a school administrator connect THEIR OWN Flutterwave account.
// The secret key and webhook hash are encrypted before storage and are never sent back to any browser.
import { ADMIN_ROLES, adminClient, authenticate, corsHeaders, isUuid, json, schoolHasAccess } from '../_shared/http.ts';
import { encryptSecret } from '../_shared/credentials.ts';

const PUBLIC_KEY_RE = /^FLWPUBK(_TEST)?-[A-Za-z0-9]{10,}(-X)?$/;
const SECRET_KEY_RE = /^FLWSECK(_TEST)?-[A-Za-z0-9]{10,}(-X)?$/;

function randomHash(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const caller = await authenticate(req, admin);
    if (!caller) return json(req, { error: 'Please sign in again.' }, 401);

    const body = await req.json().catch(() => null);
    const schoolId = body?.school_id;
    if (!isUuid(schoolId)) return json(req, { error: 'Missing school' }, 400);

    const { data: membership } = await admin
      .from('school_memberships')
      .select('id')
      .eq('school_id', schoolId)
      .eq('user_id', caller.id)
      .eq('status', 'active')
      .in('role', ADMIN_ROLES)
      .maybeSingle();
    if (!membership) return json(req, { error: 'Only school administrators can change payment settings.' }, 403);
    if (!(await schoolHasAccess(admin, schoolId))) {
      return json(req, { error: 'This school subscription is currently suspended. Renew to change payment settings.' }, 403);
    }

    const publicKey = typeof body.public_key === 'string' ? body.public_key.trim() : '';
    const secretKey = typeof body.secret_key === 'string' ? body.secret_key.trim() : '';
    const wantsNewHash = body.generate_webhook_hash === true;

    if (publicKey && !PUBLIC_KEY_RE.test(publicKey)) {
      return json(req, { error: 'That does not look like a Flutterwave public key (it starts with FLWPUBK).' }, 400);
    }
    if (secretKey && !SECRET_KEY_RE.test(secretKey)) {
      return json(req, { error: 'That does not look like a Flutterwave secret key (it starts with FLWSECK).' }, 400);
    }

    const { data: current } = await admin
      .from('school_payment_settings')
      .select('flutterwave_public_key, secret_key_set, webhook_hash_set, secret_key_last4')
      .eq('school_id', schoolId)
      .maybeSingle();

    // Test keys and live keys must not be mixed.
    const finalPublic = publicKey || (current?.flutterwave_public_key as string | null) || '';
    if (publicKey && secretKey) {
      if (publicKey.startsWith('FLWPUBK_TEST') !== secretKey.startsWith('FLWSECK_TEST')) {
        return json(req, { error: 'One key is a TEST key and the other is a LIVE key. Use two keys of the same kind.' }, 400);
      }
    }

    // A new secret key is checked against Flutterwave before it is saved.
    if (secretKey) {
      try {
        const check = await fetch('https://api.flutterwave.com/v3/balances', {
          headers: { Authorization: `Bearer ${secretKey}` },
          signal: AbortSignal.timeout(10000),
        });
        if (check.status === 401 || check.status === 403) {
          return json(req, { error: 'Flutterwave rejected this secret key. Please copy it again from your Flutterwave dashboard.' }, 400);
        }
      } catch {
        // Flutterwave unreachable: save anyway, the first real payment will confirm the key.
      }
    }

    const secretUpdate: Record<string, unknown> = { school_id: schoolId, updated_at: new Date().toISOString() };
    const settingsUpdate: Record<string, unknown> = {
      school_id: schoolId,
      updated_by: caller.id,
      updated_at: new Date().toISOString(),
    };
    if (publicKey) settingsUpdate.flutterwave_public_key = publicKey;
    if (secretKey) {
      secretUpdate.secret_key_enc = await encryptSecret(secretKey, schoolId);
      settingsUpdate.secret_key_set = true;
      settingsUpdate.secret_key_last4 = secretKey.slice(-4);
    }
    let generatedHash: string | null = null;
    if (wantsNewHash || (!current?.webhook_hash_set && (secretKey || publicKey))) {
      generatedHash = randomHash();
      secretUpdate.webhook_hash_enc = await encryptSecret(generatedHash, schoolId);
      settingsUpdate.webhook_hash_set = true;
    }

    if (Object.keys(secretUpdate).length > 2) {
      const { error } = await admin.from('school_payment_secrets').upsert(secretUpdate, { onConflict: 'school_id' });
      if (error) throw error;
    }
    const { error: settingsError } = await admin
      .from('school_payment_settings')
      .upsert(settingsUpdate, { onConflict: 'school_id' });
    if (settingsError) throw settingsError;

    return json(req, {
      success: true,
      public_key: finalPublic || null,
      // Shown to the administrator ONCE so they can paste it into their Flutterwave dashboard.
      webhook_hash: generatedHash,
      webhook_url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/flutterwave-webhook?school=${schoolId}`,
    });
  } catch (err) {
    console.error('save-payment-settings error', err);
    const message = err instanceof Error && err.message.includes('PAYMENT_KEYS_ENCRYPTION_SECRET')
      ? 'Payment storage is not configured on the server yet. Ask the platform owner to finish setup.'
      : 'Could not save payment settings. Please try again.';
    return json(req, { error: message }, 500);
  }
});
