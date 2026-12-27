// Supabase Edge Function: send-push
// Called by the database trigger on public.notifications. Delivers each new notification as a
// Web Push message to every device the recipient has registered.
// Deploy with --no-verify-jwt: the caller authenticates with the x-webhook-secret header.
import webpush from 'npm:web-push@3.6.7';
import { adminClient, isUuid, json, schoolHasAccess } from '../_shared/http.ts';

interface Incoming {
  id: string;
  school_id?: string;
  user_id: string;
  category: string;
  title: string;
  message: string;
  link_path: string | null;
}

interface Subscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const MAX_PER_USER = 3;
const CONCURRENCY = 20;
const USER_CHUNK = 200;

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < Math.max(aBytes.length, bBytes.length); i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

const safePath = (p: unknown): string =>
  typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && p.length <= 200 ? p : '/';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';
  const provided = req.headers.get('x-webhook-secret') ?? '';
  if (!secret || !timingSafeEqual(provided, secret)) return json(req, { error: 'Unauthorized' }, 401);

  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com';
  if (!vapidPublic || !vapidPrivate) return json(req, { error: 'Push is not configured' }, 503);

  try {
    const body = await req.json().catch(() => null);
    const items: Incoming[] = (Array.isArray(body?.notifications) ? body.notifications : []).filter(
      (n: Incoming) => n && isUuid(n.user_id) && typeof n.title === 'string' && typeof n.message === 'string'
    );
    if (items.length === 0) return json(req, { success: true, sent: 0 });

    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const admin = adminClient();

    // Refuse push delivery for suspended schools while allowing platform-level reminders through.
    const schoolIds = [...new Set(items.map((n) => n.school_id).filter((id): id is string => isUuid(id)))];
    const allowedSchools = new Map<string, boolean>();
    await Promise.all(
      schoolIds.map(async (sid) => {
        allowedSchools.set(sid, await schoolHasAccess(admin, sid));
      })
    );
    const activeItems = items.filter(
      (n) => !n.school_id || !isUuid(n.school_id) || allowedSchools.get(n.school_id) !== false
    );
    if (activeItems.length === 0) {
      return json(req, { success: true, sent: 0, skipped: items.length });
    }

    const byUser = new Map<string, Incoming[]>();
    for (const n of activeItems) byUser.set(n.user_id, [...(byUser.get(n.user_id) ?? []), n]);

    const userIds = [...byUser.keys()];
    const subs: Subscription[] = [];
    for (let i = 0; i < userIds.length; i += USER_CHUNK) {
      const { data, error } = await admin
        .from('push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth')
        .in('user_id', userIds.slice(i, i + USER_CHUNK));
      if (error) throw error;
      subs.push(...((data ?? []) as Subscription[]));
    }

    const jobs: Array<{ sub: Subscription; payload: string }> = [];
    for (const sub of subs) {
      const list = byUser.get(sub.user_id) ?? [];
      const payloads =
        list.length <= MAX_PER_USER
          ? list.map((n) => ({
              title: n.title,
              body: n.message,
              url: safePath(n.link_path),
              tag: n.id,
              category: n.category,
            }))
          : [{ title: 'New notifications', body: `You have ${list.length} new notifications.`, url: '/', tag: 'batch' }];
      for (const p of payloads) jobs.push({ sub, payload: JSON.stringify(p) });
    }

    const expired = new Set<string>();
    let sent = 0;
    let cursor = 0;
    const worker = async () => {
      while (cursor < jobs.length) {
        const { sub, payload } = jobs[cursor++];
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: 60 * 60 * 24, urgency: 'high' }
          );
          sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) expired.add(sub.id);
          else console.error('send-push delivery failed', status);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));

    if (expired.size > 0) {
      await admin.from('push_subscriptions').delete().in('id', [...expired]);
    }

    return json(req, { success: true, sent, removed: expired.size });
  } catch (err) {
    console.error('send-push error', err);
    return json(req, { error: 'Push dispatch failed' }, 500);
  }
});
