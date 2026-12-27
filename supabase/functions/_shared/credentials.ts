// Per-school Flutterwave credentials, stored encrypted so each school keeps control of its own money.
//
// - The secret key and webhook hash are encrypted with AES-GCM before they reach the database.
// - The master key lives ONLY in the PAYMENT_KEYS_ENCRYPTION_SECRET edge-function secret.
// - The school id is bound into every ciphertext, so a value copied from one school's row to
//   another school's row can never be decrypted.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function masterKey(): Promise<CryptoKey> {
  const secret = Deno.env.get('PAYMENT_KEYS_ENCRYPTION_SECRET') ?? '';
  if (secret.length < 16) {
    throw new Error('PAYMENT_KEYS_ENCRYPTION_SECRET is not configured (use at least 16 random characters)');
  }
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export async function encryptSecret(plain: string, schoolId: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(schoolId) },
    await masterKey(),
    encoder.encode(plain)
  );
  return `v1.${toB64(iv)}.${toB64(new Uint8Array(cipher))}`;
}

export async function decryptSecret(token: string, schoolId: string): Promise<string> {
  const [version, iv, cipher] = token.split('.');
  if (version !== 'v1' || !iv || !cipher) throw new Error('Unsupported secret format');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(iv), additionalData: encoder.encode(schoolId) },
    await masterKey(),
    fromB64(cipher)
  );
  return decoder.decode(plain);
}

export interface SchoolPaymentCredentials {
  secretKey: string | null;
  webhookHash: string | null;
}

/**
 * Loads one school's Flutterwave credentials. Returns nulls when the school has not connected an account.
 * Optional escape hatch for the platform owner's own demo school: set ALLOW_PLATFORM_FLUTTERWAVE=true
 * to fall back to the shared FLUTTERWAVE_SECRET_KEY / FLUTTERWAVE_WEBHOOK_HASH secrets.
 */
export async function loadSchoolPaymentCredentials(
  admin: SupabaseClient,
  schoolId: string
): Promise<SchoolPaymentCredentials> {
  const { data } = await admin
    .from('school_payment_secrets')
    .select('secret_key_enc, webhook_hash_enc')
    .eq('school_id', schoolId)
    .maybeSingle();

  let secretKey: string | null = null;
  let webhookHash: string | null = null;
  try {
    if (data?.secret_key_enc) secretKey = await decryptSecret(data.secret_key_enc as string, schoolId);
    if (data?.webhook_hash_enc) webhookHash = await decryptSecret(data.webhook_hash_enc as string, schoolId);
  } catch (err) {
    console.error('Could not decrypt payment credentials for school', schoolId, err);
  }

  if (!secretKey && Deno.env.get('ALLOW_PLATFORM_FLUTTERWAVE') === 'true') {
    secretKey = Deno.env.get('FLUTTERWAVE_SECRET_KEY') || null;
    webhookHash = webhookHash || Deno.env.get('FLUTTERWAVE_WEBHOOK_HASH') || null;
  }
  return { secretKey, webhookHash };
}
