// Supabase Edge Function: dispatch-notification
// Persists in-app notifications. Only active admins/teachers of a school may notify members of that school.
import { ADMIN_ROLES, adminClient, authenticate, corsHeaders, isUuid, json, schoolHasAccess } from '../_shared/http.ts';

const CATEGORIES = ['announcement', 'absence', 'result', 'assignment', 'fee', 'event', 'message'];
const MAX_RECIPIENTS = 500;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const caller = await authenticate(req, admin);
    if (!caller) return json(req, { error: 'Please sign in again.' }, 401);

    const body = await req.json().catch(() => null);
    const { school_id, user_ids, category, title, message, link_path } = body ?? {};

    if (
      !isUuid(school_id) ||
      !Array.isArray(user_ids) ||
      user_ids.length === 0 ||
      user_ids.length > MAX_RECIPIENTS ||
      !user_ids.every(isUuid) ||
      !CATEGORIES.includes(category) ||
      typeof title !== 'string' ||
      title.trim().length === 0 ||
      title.length > 150 ||
      typeof message !== 'string' ||
      message.trim().length === 0 ||
      message.length > 1000
    ) {
      return json(req, { error: 'Invalid notification payload' }, 400);
    }

    // Only in-app paths, never external URLs
    const safeLink =
      typeof link_path === 'string' &&
      link_path.startsWith('/') &&
      !link_path.startsWith('//') &&
      link_path.length <= 200
        ? link_path
        : null;

    const { data: sender } = await admin
      .from('school_memberships')
      .select('role')
      .eq('school_id', school_id)
      .eq('user_id', caller.id)
      .eq('status', 'active')
      .in('role', [...ADMIN_ROLES, 'teacher'])
      .maybeSingle();
    if (!sender) return json(req, { error: 'You are not allowed to send notifications for this school' }, 403);

    if (!(await schoolHasAccess(admin, school_id))) {
      return json(req, { error: 'This school subscription is currently suspended.' }, 403);
    }

    // Recipients must actually belong to this school
    const { data: members } = await admin
      .from('school_memberships')
      .select('user_id')
      .eq('school_id', school_id)
      .in('user_id', user_ids);
    const validIds = [...new Set((members ?? []).map((m: { user_id: string }) => m.user_id))];
    if (validIds.length === 0) return json(req, { error: 'No valid recipients' }, 400);

    const rows = validIds.map((uid) => ({
      school_id,
      user_id: uid,
      category,
      title: title.trim(),
      message: message.trim(),
      link_path: safeLink,
    }));

    const { error } = await admin.from('notifications').insert(rows);
    if (error) throw error;

    return json(req, { success: true, dispatched: rows.length });
  } catch (err) {
    console.error('dispatch-notification error', err);
    return json(req, { error: 'Notification dispatch failed' }, 500);
  }
});
