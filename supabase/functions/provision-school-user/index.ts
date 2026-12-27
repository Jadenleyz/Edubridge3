// Supabase Edge Function: provision-school-user
// Lets an active School Admin / Sub-Admin / Ultimate Admin create Teacher or Parent accounts
// without disturbing their own session.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { ADMIN_ROLES, adminClient, authenticate, corsHeaders, isUuid, json, schoolHasAccess } from '../_shared/http.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STAFF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PROVISIONS_PER_HOUR = 30;

/** Paginated lookup: auth.admin.listUsers() only returns the first page by default. */
async function findAuthUserByEmail(admin: SupabaseClient, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 1000) break;
  }
  return null;
}

function generateStaffNumber(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => STAFF_CHARS[b % STAFF_CHARS.length]).join('');
  return `TCH-${suffix}`;
}

const clean = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const caller = await authenticate(req, admin);
    if (!caller) return json(req, { error: 'Please sign in again.' }, 401);

    const body = await req.json().catch(() => null);
    const schoolId = body?.school_id;
    const role = body?.role;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const fullName = clean(body?.full_name, 120);
    const phone = clean(body?.phone, 30);
    const temporaryPassword = typeof body?.temporary_password === 'string' ? body.temporary_password : '';

    if (!isUuid(schoolId) || !role || !email || !fullName) {
      return json(req, { error: 'school_id, role, email, and full_name are required' }, 400);
    }
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return json(req, { error: 'Enter a valid email address' }, 400);
    }
    if (!['teacher', 'parent'].includes(role)) {
      return json(req, { error: 'Only teacher or parent accounts can be provisioned here' }, 400);
    }
    if (temporaryPassword && (temporaryPassword.length < 8 || temporaryPassword.length > 72)) {
      return json(req, { error: 'Temporary password must be 8 to 72 characters' }, 400);
    }

    // Caller must be an active admin of this school
    const { data: callerMembership } = await admin
      .from('school_memberships')
      .select('role')
      .eq('school_id', schoolId)
      .eq('user_id', caller.id)
      .eq('status', 'active')
      .in('role', ADMIN_ROLES)
      .maybeSingle();
    if (!callerMembership) {
      return json(req, { error: 'Forbidden: school administrator permission required' }, 403);
    }

    if (!(await schoolHasAccess(admin, schoolId))) {
      return json(req, { error: 'This school subscription is currently suspended. Renew to add or invite users.' }, 403);
    }

    // One-time set-password link, only for a teacher of this school who has never signed in
    // and belongs to no other school (so an admin can never take over an existing account).
    if (body?.action === 'invite_link') {
      const { data: profile } = await admin.from('profiles').select('id').ilike('email', email.replace(/[\\%_]/g, '\\$&')).maybeSingle();
      if (!profile) return json(req, { token_hash: null });
      const { data: rows } = await admin.from('school_memberships').select('school_id, role').eq('user_id', profile.id);
      const { data: account } = await admin.auth.admin.getUserById(profile.id);
      const safe = !!rows?.length && rows.every((r) => r.school_id === schoolId && r.role === 'teacher') && !account?.user?.last_sign_in_at;
      if (!safe) return json(req, { token_hash: null });
      const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'recovery', email });
      if (linkErr) throw linkErr;
      return json(req, { token_hash: link.properties.hashed_token });
    }

    // Rate limit: at most 30 provisions per admin per hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: recentCount, error: rateErr } = await admin
      .from('provision_audit')
      .select('id', { count: 'exact', head: true })
      .eq('admin_user_id', caller.id)
      .gte('created_at', oneHourAgo);
    if (rateErr) throw rateErr;
    if ((recentCount ?? 0) >= MAX_PROVISIONS_PER_HOUR) {
      return json(
        req,
        { error: 'Rate limit exceeded: at most 30 accounts can be provisioned per hour. Please try again later.' },
        429
      );
    }

    // Resolve an existing account (profiles first, then a paginated auth lookup) or create one
    let targetUserId: string | null = null;
    let accountCreated = false;
    const { data: existingProfile } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (existingProfile) targetUserId = existingProfile.id;

    if (!targetUserId) {
      const existingAuth = await findAuthUserByEmail(admin, email);
      if (existingAuth) targetUserId = existingAuth.id;
    }

    if (!targetUserId) {
      if (temporaryPassword) {
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email,
          password: temporaryPassword,
          email_confirm: true,
          user_metadata: { full_name: fullName, phone, must_change_password: true },
        });
        if (createErr) throw createErr;
        targetUserId = created.user.id;
        accountCreated = true;
      } else {
        const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(email, {
          data: { full_name: fullName, phone },
        });
        if (inviteErr) throw inviteErr;
        targetUserId = invited.user.id;
        accountCreated = true;
      }
    }

    // Never let this endpoint overwrite an administrator's membership (e.g. demote the Ultimate Admin)
    const { data: existingMembership } = await admin
      .from('school_memberships')
      .select('role')
      .eq('school_id', schoolId)
      .eq('user_id', targetUserId)
      .maybeSingle();
    if (existingMembership && ADMIN_ROLES.includes(existingMembership.role)) {
      return json(req, { error: 'This account already holds an administrator role and cannot be changed here' }, 409);
    }

    if (accountCreated) {
      await admin.from('profiles').upsert(
        {
          id: targetUserId,
          email,
          full_name: fullName,
          phone,
          is_active: true,
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
    }

    const { error: membershipErr } = await admin
      .from('school_memberships')
      .upsert({ school_id: schoolId, user_id: targetUserId, role, status: 'active' }, { onConflict: 'school_id,user_id' });
    if (membershipErr) throw membershipErr;

    if (role === 'teacher') {
      const parts = fullName.split(/\s+/);
      const explicitStaffNumber = clean(body?.staff_number, 30);
      const teacherPayload = {
        school_id: schoolId,
        user_id: targetUserId,
        staff_number: explicitStaffNumber || generateStaffNumber(),
        first_name: parts[0] || fullName,
        last_name: parts.slice(1).join(' ') || '-',
        email,
        phone,
        qualification: clean(body?.qualification, 120),
        specialization: clean(body?.specialization, 120),
        is_active: true,
      };

      let { error: teacherErr } = await admin
        .from('teachers')
        .upsert(teacherPayload, { onConflict: 'school_id,email' });

      if (teacherErr && teacherErr.code === '23505' && !explicitStaffNumber) {
        const retryPayload = { ...teacherPayload, staff_number: generateStaffNumber() };
        const retryRes = await admin
          .from('teachers')
          .upsert(retryPayload, { onConflict: 'school_id,email' });
        teacherErr = retryRes.error;
      }

      if (teacherErr) throw teacherErr;
    }

    if (role === 'parent') {
      const { data: parentRow, error: parentErr } = await admin
        .from('parents')
        .upsert(
          {
            school_id: schoolId,
            user_id: targetUserId,
            full_name: fullName,
            email,
            phone,
            occupation: clean(body?.occupation, 120),
            address: clean(body?.address, 300),
            is_active: true,
          },
          { onConflict: 'school_id,email' }
        )
        .select('id')
        .single();
      if (parentErr) throw parentErr;

      // Only link students that really belong to this school
      const requested: unknown[] = Array.isArray(body?.student_ids) ? body.student_ids.slice(0, 20) : [];
      const requestedIds = requested.filter(isUuid);
      if (requestedIds.length > 0 && parentRow) {
        const { data: validStudents } = await admin
          .from('students')
          .select('id')
          .eq('school_id', schoolId)
          .in('id', requestedIds);
        const links = (validStudents ?? []).map((s: { id: string }) => ({
          school_id: schoolId,
          student_id: s.id,
          parent_id: parentRow.id,
          relationship: 'Parent',
          is_primary: true,
        }));
        if (links.length > 0) {
          const { error: linkErr } = await admin
            .from('student_guardians')
            .upsert(links, { onConflict: 'student_id,parent_id' });
          if (linkErr) throw linkErr;
        }
      }
    }

    const { error: auditErr } = await admin.from('provision_audit').insert({
      school_id: schoolId,
      admin_user_id: caller.id,
      target_user_id: targetUserId,
      target_email: email,
      role,
    });
    if (auditErr) console.error('provision_audit insert failed', auditErr);

    return json(req, { success: true, user_id: targetUserId, role, account_created: accountCreated });
  } catch (err) {
    console.error('provision-school-user error', err);
    const message = err instanceof Error ? err.message : '';
    // Surface only safe, actionable auth messages; hide everything else
    const friendly = /already|registered|invalid|rate limit/i.test(message)
      ? message
      : 'Could not provision the account. Please try again.';
    return json(req, { error: friendly }, 500);
  }
});
