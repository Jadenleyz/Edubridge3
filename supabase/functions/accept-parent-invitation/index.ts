// Supabase Edge Function: accept-parent-invitation (public, deploy with --no-verify-jwt)
// Supports two actions:
//   - preview: validates a parent invitation token and returns school name + link state.
//   - accept:  creates the parent user, atomically claims one slot of the link,
//              creates the active parent membership + parents row, and logs who joined.
import { adminClient, corsHeaders, json, schoolHasAccess } from '../_shared/http.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface InvitationRow {
  id: string;
  school_id: string;
  token: string;
  label: string;
  expires_at: string;
  max_uses: number | null;
  use_count: number;
  revoked_at: string | null;
}

type InviteState = 'valid' | 'expired' | 'revoked' | 'full' | 'invalid';

function evaluateInvitation(row: InvitationRow | null): InviteState {
  if (!row) return 'invalid';
  if (row.revoked_at) return 'revoked';
  if (new Date(row.expires_at).getTime() <= Date.now()) return 'expired';
  if (row.max_uses !== null && row.use_count >= row.max_uses) return 'full';
  return 'valid';
}

function stateMessage(state: InviteState): string {
  switch (state) {
    case 'expired':
      return 'This invitation link has expired. Please ask the school office for a new link.';
    case 'revoked':
      return 'This invitation link is no longer active. Please contact the school office.';
    case 'full':
      return 'This invitation link has reached its maximum number of parents. Please ask the school office for a new link.';
    case 'invalid':
      return 'This invitation link is invalid. Check that you copied the full link from the school.';
    default:
      return '';
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  try {
    const admin = adminClient();
    const body = await req.json().catch(() => null);
    const action = typeof body?.action === 'string' ? body.action.trim().toLowerCase() : '';
    const token = typeof body?.token === 'string' ? body.token.trim() : '';

    if (!token || token.length < 16 || token.length > 200) {
      return json(req, { status: 'invalid', error: stateMessage('invalid') }, 404);
    }

    if (action === 'preview') {
      const { data: invite, error } = await admin
        .from('parent_invitations')
        .select('id, school_id, token, label, expires_at, max_uses, use_count, revoked_at')
        .eq('token', token)
        .maybeSingle();

      if (error) throw error;
      const row = invite as InvitationRow | null;
      const status = evaluateInvitation(row);

      if (!row) {
        return json(req, { status: 'invalid', error: stateMessage('invalid') }, 200);
      }

      const { data: school } = await admin
        .from('schools')
        .select('name, logo_url, motto')
        .eq('id', row.school_id)
        .maybeSingle();

      return json(
        req,
        {
          status,
          error: status === 'valid' ? undefined : stateMessage(status),
          school_name: school?.name || 'School Portal',
          school_logo_url: school?.logo_url || null,
          label: row.label,
          expires_at: row.expires_at,
          remaining_uses: row.max_uses === null ? null : Math.max(0, row.max_uses - row.use_count),
        },
        200
      );
    }

    if (action === 'accept') {
      const fullName = typeof body?.full_name === 'string' ? body.full_name.trim().slice(0, 120) : '';
      const phone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 30) : '';
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body?.password === 'string' ? body.password : '';

      if (fullName.length < 2) {
        return json(req, { error: 'Please enter your full name.' }, 400);
      }
      if (phone.length < 7) {
        return json(req, { error: 'Please enter a valid phone number.' }, 400);
      }
      if (!EMAIL_RE.test(email) || email.length > 254) {
        return json(req, { error: 'Please enter a valid email address.' }, 400);
      }
      if (password.length < 8 || password.length > 72) {
        return json(req, { error: 'Password must be between 8 and 72 characters.' }, 400);
      }

      // Check invitation state before creating any auth user
      const { data: inviteCheck, error: inviteErr } = await admin
        .from('parent_invitations')
        .select('id, school_id, token, label, expires_at, max_uses, use_count, revoked_at')
        .eq('token', token)
        .maybeSingle();

      if (inviteErr) throw inviteErr;
      const checkRow = inviteCheck as InvitationRow | null;
      const initialState = evaluateInvitation(checkRow);
      if (initialState !== 'valid' || !checkRow) {
        return json(req, { status: initialState, error: stateMessage(initialState) }, 400);
      }

      if (!(await schoolHasAccess(admin, checkRow.school_id))) {
        return json(
          req,
          { error: 'This school portal is temporarily unavailable. Please contact the school office.' },
          403
        );
      }

      // Reject if an account with this email already exists
      const { data: existingProfile } = await admin
        .from('profiles')
        .select('id')
        .ilike('email', email)
        .maybeSingle();
      if (existingProfile) {
        return json(
          req,
          { error: 'An account with this email already exists. Please sign in instead.' },
          409
        );
      }

      // 1. Create the auth user (confirmed immediately so the parent can sign in right away)
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, phone },
      });

      if (createErr || !created.user) {
        const msg = createErr?.message || '';
        if (/already|registered|exists/i.test(msg)) {
          return json(
            req,
            { error: 'An account with this email already exists. Please sign in instead.' },
            409
          );
        }
        throw createErr ?? new Error('Could not create account');
      }

      const newUserId = created.user.id;
      let claimedInvite: InvitationRow | null = null;

      try {
        // 2. Atomically claim one slot (single SQL UPDATE so two concurrent parents cannot take the last slot)
        const { data: claimed, error: claimErr } = await admin.rpc('claim_parent_invitation_slot', {
          p_token: token,
        });
        if (claimErr) throw claimErr;

        claimedInvite = claimed && claimed.id ? (claimed as InvitationRow) : null;
        if (!claimedInvite) {
          // Re-check latest state for a helpful message
          const { data: latest } = await admin
            .from('parent_invitations')
            .select('id, school_id, token, label, expires_at, max_uses, use_count, revoked_at')
            .eq('token', token)
            .maybeSingle();
          const latestState = evaluateInvitation(latest as InvitationRow | null);
          const resolvedState: InviteState = latestState === 'valid' ? 'full' : latestState;
          await admin.auth.admin.deleteUser(newUserId).catch(() => undefined);
          return json(req, { status: resolvedState, error: stateMessage(resolvedState) }, 409);
        }

        // 3. Ensure profile row exists
        const { error: profileErr } = await admin.from('profiles').upsert(
          {
            id: newUserId,
            email,
            full_name: fullName,
            phone,
            is_active: true,
          },
          { onConflict: 'id' }
        );
        if (profileErr) throw profileErr;

        // 4. Create active parent membership
        const { error: memberErr } = await admin.from('school_memberships').upsert(
          {
            school_id: claimedInvite.school_id,
            user_id: newUserId,
            role: 'parent',
            status: 'active',
          },
          { onConflict: 'school_id,user_id' }
        );
        if (memberErr) throw memberErr;

        // 5. Create parents row
        const { data: parentRow, error: parentErr } = await admin
          .from('parents')
          .upsert(
            {
              school_id: claimedInvite.school_id,
              user_id: newUserId,
              full_name: fullName,
              email,
              phone,
              is_active: true,
            },
            { onConflict: 'school_id,email' }
          )
          .select('id')
          .single();
        if (parentErr) throw parentErr;

        // 6. Record who joined via this invitation link
        const { error: useErr } = await admin.from('parent_invitation_uses').insert({
          invitation_id: claimedInvite.id,
          school_id: claimedInvite.school_id,
          user_id: newUserId,
          parent_id: parentRow?.id ?? null,
          full_name: fullName,
          email,
          phone,
        });
        if (useErr) throw useErr;

        const { data: school } = await admin
          .from('schools')
          .select('name')
          .eq('id', claimedInvite.school_id)
          .maybeSingle();

        return json(
          req,
          {
            success: true,
            school_name: school?.name || 'School Portal',
            email,
          },
          201
        );
      } catch (innerErr) {
        if (claimedInvite?.id) {
          await admin.rpc('release_parent_invitation_slot', { p_invitation_id: claimedInvite.id });
        }
        await admin.auth.admin.deleteUser(newUserId).catch(() => undefined);
        throw innerErr;
      }
    }

    return json(req, { error: 'Unsupported action. Use preview or accept.' }, 400);
  } catch (err) {
    console.error('accept-parent-invitation error', err);
    return json(req, { error: 'Something went wrong. Please try again.' }, 500);
  }
});
