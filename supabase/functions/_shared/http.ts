// Shared helpers for all Edge Functions: CORS, JSON responses, caller authentication.
import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/**
 * Set the ALLOWED_ORIGINS secret to a comma-separated list of your site origins, e.g.
 *   supabase secrets set ALLOWED_ORIGINS="https://portal.yourschool.edu.ng,https://*.vercel.app"
 * One shared project can serve many school sites: list each custom domain, or use a
 * wildcard such as https://*.yourplatform.com for subdomains. Only a single "*" label is
 * matched (never a bare "*"). If it is unset, no Access-Control-Allow-Origin header is returned.
 */
function originAllowed(origin: string, allowed: string[]): boolean {
  return allowed.some((entry) => {
    if (entry === origin) return true;
    if (!entry.includes('*') || entry === '*') return false;
    const pattern = entry
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('[a-z0-9-]+');
    return new RegExp(`^${pattern}$`, 'i').test(origin);
  });
}

export function corsHeaders(req: Request): Record<string, string> {
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = req.headers.get('Origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (allowed.length > 0) {
    headers['Access-Control-Allow-Origin'] = originAllowed(origin, allowed) ? origin : allowed[0];
  }
  return headers;
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Returns the authenticated caller, or null if the bearer token is missing/invalid. */
export async function authenticate(req: Request, admin: SupabaseClient): Promise<User | null> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

export const ADMIN_ROLES = ['super_admin', 'school_admin', 'sub_admin'];

/**
 * Checks whether a school is allowed operational access (true for trial, trial_ending,
 * active, due_soon, and grace; false for suspended). Fails open only if the RPC does not exist yet.
 */
export async function schoolHasAccess(admin: SupabaseClient, schoolId: string): Promise<boolean> {
  const { data, error } = await admin.rpc('school_has_access', { p_school_id: schoolId });
  if (error) {
    console.warn('school_has_access RPC failed', error.message);
    return !/suspended/i.test(error.message);
  }
  return data !== false;
}

/** Checks whether the caller is listed in public.platform_admins. */
export async function isPlatformAdmin(admin: SupabaseClient, user: User): Promise<boolean> {
  const email = (user.email ?? '').trim().toLowerCase();
  const { data: byId } = await admin
    .from('platform_admins')
    .select('id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (byId) return true;
  if (!email) return false;
  const { data: byEmail } = await admin
    .from('platform_admins')
    .select('id')
    .ilike('email', email)
    .maybeSingle();
  return Boolean(byEmail);
}

