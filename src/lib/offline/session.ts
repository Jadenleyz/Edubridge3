import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { isOffline, whenOffline } from './net';

/** Where the database client keeps the sign-in: its own default name. */
export const sessionKey = (supabaseUrl: string) => `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

function stored(key: string): Session | null {
  try {
    const session = JSON.parse(localStorage.getItem(key) || 'null') as Session | null;
    return session?.access_token && session.refresh_token && session.user ? session : null;
  } catch {
    return null;
  }
}

/**
 * A sign-in needs renewing every hour, which cannot happen without internet, and the client then
 * answers "signed out". This keeps the person in until the connection is back. It gives no extra
 * access: the database checks the sign-in again on every request it gets.
 */
export function keepSignedInOffline(client: SupabaseClient, key: string) {
  const original = client.auth.getSession.bind(client.auth);
  const kept = () => {
    const session = stored(key);
    return session ? { data: { session }, error: null } : null;
  };
  client.auth.getSession = (async () => {
    if (isOffline()) {
      const now = kept();
      if (now) return now;
    }
    const answer = original().then((res) => (res.error?.name === 'AuthRetryableFetchError' ? kept() || res : res));
    return Promise.race([answer, whenOffline().then(() => kept() || answer)]);
  }) as typeof client.auth.getSession;
}

/** Signs out on this device only. Used when the server cannot be told. */
export function forgetSession(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing was stored.
  }
}
