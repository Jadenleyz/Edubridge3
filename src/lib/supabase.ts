import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { startNet } from './offline/net';
import { offlineFetch } from './offline/offlineFetch';
import { pruneStored } from './offline/readStore';
import { keepSignedInOffline, sessionKey } from './offline/session';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('https://') &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseAnonKey.includes('your-supabase-anon-key')
);

/** Announces successful writes so open screens can reload themselves. */
const trackedFetch: typeof fetch = async (input, init) => {
  const res = await offlineFetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const isWrite =
    method !== 'GET' &&
    method !== 'HEAD' &&
    /\/(rest|functions)\/v1\//.test(url) &&
    !/\/rpc\/(get_|is_)|user_tours|setup_progress/.test(url);
  if (res.ok && isWrite && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('edubridge:data-changed'));
  }
  return res;
};

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: { fetch: trackedFetch },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const supabaseSessionKey = isSupabaseConfigured ? sessionKey(supabaseUrl) : '';

if (supabase && typeof window !== 'undefined') {
  startNet(() => fetch(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: supabaseAnonKey }, cache: 'no-store' }));
  keepSignedInOffline(supabase, supabaseSessionKey);
  window.setTimeout(() => void pruneStored(), 15_000);
}

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error('EduBridge is not available right now. Please try again later.');
  }
  return supabase;
}

export interface SupabaseProbeResult {
  ok: boolean;
  schemaReady: boolean;
  message: string;
}

/** Used by the setup wizard: checks a project URL + anon key and whether the migrations have been run. */
export async function testSupabaseConnection(url: string, anonKey: string): Promise<SupabaseProbeResult> {
  const u = url.trim();
  const k = anonKey.trim();
  if (!u.startsWith('https://') || !k) {
    return { ok: false, schemaReady: false, message: 'Enter the full https:// project URL and the anon public key.' };
  }
  try {
    const probe = createClient(u, k, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await probe.from('schools').select('id', { head: true, count: 'exact' });
    if (!error) return { ok: true, schemaReady: true, message: 'Connected and the database schema is ready.' };
    if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message)) {
      return { ok: true, schemaReady: false, message: 'Connected, but the migrations have not been run yet. Run 0001_complete_setup.sql in the SQL editor.' };
    }
    return { ok: false, schemaReady: false, message: error.message };
  } catch (e) {
    return { ok: false, schemaReady: false, message: e instanceof Error ? e.message : 'Could not reach Supabase.' };
  }
}
