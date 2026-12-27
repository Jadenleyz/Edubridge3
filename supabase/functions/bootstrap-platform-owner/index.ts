// Supabase Edge Function: bootstrap-platform-owner
// 1. Public bootstrap mode (unauthenticated):
//    Accepts { email }. Checks PLATFORM_OWNER_EMAIL secret (case-insensitive, constant-time).
//    Rate-limited to 3 requests/hour per IP hash and per email hash.
//    If matched: syncs platform_owner_config, creates the auth user if missing (email confirmed, no password),
//    inserts into platform_admins idempotently, and triggers a password-setup email link to /platform.
//    ALWAYS returns the same generic response so callers cannot discover the owner email,
//    and never returns tokens or links in the response body.
// 2. Admin invite mode (authenticated platform_admin only):
//    Accepts { action: 'invite_admin', email }. Verifies caller is an existing platform_admin,
//    creates auth user if missing (email confirmed), inserts into platform_admins, and sends setup link email.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  adminClient,
  authenticate,
  corsHeaders,
  isPlatformAdmin,
  json,
} from '../_shared/http.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_ATTEMPTS_PER_WINDOW = 3;
const GENERIC_MESSAGE = 'If this email is the platform owner, a link has been sent.';

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) {
    diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  }
  return diff === 0;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for') ?? '';
  const first = forwarded.split(',')[0]?.trim();
  return first || req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function originMatchesAllowlist(origin: string, allowed: string[]): boolean {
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

function resolvePlatformRedirectUrl(req: Request): string | undefined {
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const origin = (req.headers.get('Origin') ?? '').trim().replace(/\/+$/, '');

  let base = '';
  if (origin && /^https?:\/\//i.test(origin) && (allowed.length === 0 || originMatchesAllowlist(origin, allowed))) {
    base = origin;
  } else if (allowed.length > 0 && !allowed[0].includes('*')) {
    base = allowed[0];
  } else {
    const siteUrl = (Deno.env.get('PUBLIC_SITE_URL') ?? '').trim().replace(/\/+$/, '');
    if (siteUrl && /^https?:\/\//i.test(siteUrl)) {
      base = siteUrl;
    }
  }
  return base ? `${base}/platform` : undefined;
}

async function findAuthUserByEmail(admin: SupabaseClient, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((u) => (u.email ?? '').trim().toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 1000) break;
  }
  return null;
}

function publicAuthClient(): SupabaseClient | null {
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function ensureUserAdminAndSendLink(
  admin: SupabaseClient,
  email: string,
  redirectTo?: string
): Promise<{ userCreated: boolean }> {
  let userCreated = false;
  let userId: string | null = null;

  const existing = await findAuthUserByEmail(admin, email);
  if (existing) {
    userId = existing.id;
  } else {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { must_change_password: true },
    });
    if (createErr) {
      // Handle race condition if user was created concurrently
      const retry = await findAuthUserByEmail(admin, email);
      if (!retry) throw createErr;
      userId = retry.id;
    } else {
      userId = created.user.id;
      userCreated = true;
    }
  }

  // Ensure platform_admins row exists without duplicating
  const { data: existingAdmin } = await admin
    .from('platform_admins')
    .select('id, user_id')
    .ilike('email', email)
    .maybeSingle();

  if (!existingAdmin) {
    const { error: insertErr } = await admin
      .from('platform_admins')
      .insert({ user_id: userId, email });
    if (insertErr && insertErr.code !== '23505') throw insertErr;
  } else if (!existingAdmin.user_id && userId) {
    await admin.from('platform_admins').update({ user_id: userId }).eq('id', existingAdmin.id);
  }

  // Trigger Supabase Auth to send a recovery email (never returns tokens/links in our response).
  const anon = publicAuthClient();
  if (anon) {
    const { error: mailErr } = await anon.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
    if (mailErr) {
      console.error('resetPasswordForEmail failed', mailErr.message);
    }
  } else {
    console.error('SUPABASE_ANON_KEY missing; could not dispatch recovery email');
  }

  return { userCreated };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action : 'bootstrap';
    const email = normalizeEmail(body?.email);

    // -----------------------------------------------------------------------
    // Mode 2: Existing platform admin invites another platform admin by email
    // -----------------------------------------------------------------------
    if (action === 'invite_admin') {
      const caller = await authenticate(req, admin);
      if (!caller) return json(req, { error: 'Please sign in again.' }, 401);
      if (!(await isPlatformAdmin(admin, caller))) {
        return json(req, { error: 'Forbidden: platform administrator access required.' }, 403);
      }
      if (!email || !EMAIL_RE.test(email) || email.length > 254) {
        return json(req, { error: 'Enter a valid email address.' }, 400);
      }

      const redirectTo = resolvePlatformRedirectUrl(req);
      const { userCreated } = await ensureUserAdminAndSendLink(admin, email, redirectTo);
      return json(req, {
        ok: true,
        user_created: userCreated,
        message: 'Platform admin added and setup email sent.',
      });
    }

    // -----------------------------------------------------------------------
    // Mode 1: Public bootstrap (unauthenticated, generic response always)
    // -----------------------------------------------------------------------
    if (!email || !EMAIL_RE.test(email) || email.length > 254) {
      return json(req, { ok: true, message: GENERIC_MESSAGE }, 200);
    }

    const ipHash = await sha256Hex(`ip:${getClientIp(req)}`);
    const emailHash = await sha256Hex(`email:${email}`);
    const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();

    // Check rate limit BEFORE matching owner email so attackers cannot probe via 429 differences.
    const [ipCountRes, emailCountRes] = await Promise.all([
      admin
        .from('platform_owner_bootstrap_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('ip_hash', ipHash)
        .gte('created_at', windowStart),
      admin
        .from('platform_owner_bootstrap_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('email_hash', emailHash)
        .gte('created_at', windowStart),
    ]);

    if (
      (ipCountRes.count ?? 0) >= MAX_ATTEMPTS_PER_WINDOW ||
      (emailCountRes.count ?? 0) >= MAX_ATTEMPTS_PER_WINDOW
    ) {
      return json(
        req,
        { ok: false, message: 'Too many requests. Please wait an hour and try again.' },
        429
      );
    }

    // Record attempt and opportunistically prune rows older than 24 hours.
    await admin.from('platform_owner_bootstrap_attempts').insert({
      ip_hash: ipHash,
      email_hash: emailHash,
    });
    const pruneBefore = new Date(Date.now() - 24 * RATE_LIMIT_WINDOW_MS).toISOString();
    void admin.from('platform_owner_bootstrap_attempts').delete().lt('created_at', pruneBefore);

    // The secret wins; otherwise use the owner saved in the database.
    let configuredOwnerEmail = normalizeEmail(Deno.env.get('PLATFORM_OWNER_EMAIL'));
    if (!configuredOwnerEmail) {
      const { data: row } = await admin.from('platform_owner_config').select('owner_email').maybeSingle();
      configuredOwnerEmail = normalizeEmail(row?.owner_email);
    }
    if (!configuredOwnerEmail || !EMAIL_RE.test(configuredOwnerEmail)) {
      return json(req, { ok: true, message: GENERIC_MESSAGE }, 200);
    }

    const isMatch = await constantTimeEqual(email, configuredOwnerEmail);
    if (!isMatch) {
      return json(req, { ok: true, message: GENERIC_MESSAGE }, 200);
    }

    // Keep private DB safety-net table synced with the secret.
    await admin
      .from('platform_owner_config')
      .upsert(
        { id: true, owner_email: configuredOwnerEmail, updated_at: new Date().toISOString() },
        { onConflict: 'id' }
      );

    const redirectTo = resolvePlatformRedirectUrl(req);
    await ensureUserAdminAndSendLink(admin, configuredOwnerEmail, redirectTo);

    return json(req, { ok: true, message: GENERIC_MESSAGE }, 200);
  } catch (err) {
    console.error('bootstrap-platform-owner error', err instanceof Error ? err.message : err);
    return json(req, { ok: true, message: GENERIC_MESSAGE }, 200);
  }
});
