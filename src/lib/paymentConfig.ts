import type { SchoolSettings } from '../types/database';
import { requireSupabase } from './supabase';

/**
 * Returns whether the school has opted in to accepting online payments (Flutterwave).
 * Defaults to false when unset so online checkout controls stay hidden until turned on.
 */
export function isOnlinePaymentEnabled(
  settings?: Pick<SchoolSettings, 'online_payments_enabled'> | null
): boolean {
  return settings?.online_payments_enabled === true;
}

/**
 * The Flutterwave PUBLIC key for one school's own account (safe to expose; the secret key never
 * leaves the server). Returns null when online payments are turned off for the school, or until
 * the school has connected a complete account, so parents are never offered a checkout whose
 * payment could not be verified afterwards.
 *
 * Platform-owner escape hatch for a single demo school: set VITE_ALLOW_PLATFORM_FLUTTERWAVE=true together
 * with VITE_FLUTTERWAVE_PUBLIC_KEY, and ALLOW_PLATFORM_FLUTTERWAVE=true on the edge functions.
 */
export async function resolveFlutterwavePublicKey(
  schoolId: string,
  onlinePaymentsEnabled = true
): Promise<string | null> {
  if (!onlinePaymentsEnabled) {
    return null;
  }
  try {
    const sb = requireSupabase();
    const { data } = await sb.rpc('get_payment_public_config', { p_school_id: schoolId });
    const row = (Array.isArray(data) ? data[0] : data) as
      | { flutterwave_public_key?: string | null; secret_key_set?: boolean | null }
      | null
      | undefined;
    if (row?.flutterwave_public_key && row.secret_key_set) return row.flutterwave_public_key;
  } catch {
    /* fall through */
  }
  if (import.meta.env.VITE_ALLOW_PLATFORM_FLUTTERWAVE === 'true') {
    const shared = (import.meta.env.VITE_FLUTTERWAVE_PUBLIC_KEY as string | undefined)?.trim();
    if (shared && !shared.includes('your-public-key')) return shared;
  }
  return null;
}
