import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import { parentInviteWhatsAppHref } from '../../lib/inviteMessage';
import { Copy, MessageCircle, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatDateTime } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { ParentInvitation, ParentInvitationUse } from '../../types/database';
import { StickyAction, useIsDesktop } from '../layout/Band';
import { textLink } from '../ui/buttons';
import { ConfirmDialog, Modal, SkeletonRows, StatusText } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

function inviteStatus(inv: ParentInvitation): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } {
  if (inv.revoked_at) return { label: 'Stopped', tone: 'danger' };
  if (new Date(inv.expires_at).getTime() <= Date.now()) return { label: 'Ended', tone: 'neutral' };
  if (inv.max_uses !== null && inv.use_count >= inv.max_uses) return { label: 'Full', tone: 'warning' };
  return { label: 'Working', tone: 'success' };
}

export function ParentInvitesPanel() {
  const { activeSchool } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();

  const [invites, setInvites] = useState<ParentInvitation[]>([]);
  const [usesByInvite, setUsesByInvite] = useState<Record<string, ParentInvitationUse[]>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [expiryDays, setExpiryDays] = useState<7 | 30 | 90>(30);
  const [maxUses, setMaxUses] = useState('');
  const [saving, setSaving] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ParentInvitation | null>(null);

  const loadInvites = useCallback(async (quiet?: boolean) => {
    if (!activeSchool) return;
    if (quiet !== true) setLoading(true);
    try {
      const sb = requireSupabase();
      const [invRes, usesRes] = await Promise.all([
        sb
          .from('parent_invitations')
          .select('*')
          .eq('school_id', activeSchool.id)
          .order('created_at', { ascending: false }),
        sb
          .from('parent_invitation_uses')
          .select('*')
          .eq('school_id', activeSchool.id)
          .order('created_at', { ascending: false }),
      ]);
      if (invRes.error) throw invRes.error;
      setInvites((invRes.data as ParentInvitation[]) || []);
      const grouped: Record<string, ParentInvitationUse[]> = {};
      for (const u of ((usesRes.data as ParentInvitationUse[]) || [])) {
        grouped[u.invitation_id] = [...(grouped[u.invitation_id] || []), u];
      }
      setUsesByInvite(grouped);
    } catch (err) {
      notify('error', 'The links did not load', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);
  useLiveRefresh(() => loadInvites(true));

  const inviteUrl = (token: string) =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/?parent_invite=${encodeURIComponent(token)}`;

  const handleCopy = async (inv: ParentInvitation) => {
    try {
      await navigator.clipboard.writeText(inviteUrl(inv.token));
      notify('success', 'Link copied', 'Paste it into your parent WhatsApp group.');
    } catch {
      notify('error', 'Could not copy link', inviteUrl(inv.token));
    }
  };

  const whatsappHref = (inv: ParentInvitation) =>
    parentInviteWhatsAppHref(activeSchool?.name || 'our school', inviteUrl(inv.token));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const parsedMax = maxUses.trim() ? Number(maxUses.trim()) : null;
      if (parsedMax !== null && (!Number.isInteger(parsedMax) || parsedMax < 1)) {
        throw new Error('Type a whole number of people, or leave it empty.');
      }
      const { error } = await sb.rpc('create_parent_invitation', {
        p_school_id: activeSchool.id,
        p_label: label.trim(),
        p_expiry_days: expiryDays,
        p_max_uses: parsedMax,
      });
      if (error) throw error;
      notify('success', 'Link made', 'Send it on WhatsApp or copy it.');
      setCreateOpen(false);
      setLabel('');
      setExpiryDays(30);
      setMaxUses('');
      await loadInvites();
    } catch (err) {
      notify('error', 'The link was not made', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async () => {
    if (!activeSchool || !revokeTarget) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('revoke_parent_invitation', {
        p_school_id: activeSchool.id,
        p_invitation_id: revokeTarget.id,
      });
      if (error) throw error;
      notify('success', 'Link stopped');
      setRevokeTarget(null);
      await loadInvites();
    } catch (err) {
      notify('error', 'The link was not stopped', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const makeButton = (
    <button type="button" onClick={() => setCreateOpen(true)} className="btn-main">
      <Plus className="h-5 w-5" />
      <span>Make an invite link</span>
    </button>
  );

  return (
    <div>
      <p className="max-w-prose text-slate-700">
        One link works for many parents. Send it to a WhatsApp group and see who has joined.
      </p>
      {desktop && <div className="mt-4">{makeButton}</div>}

      {loading ? (
        <div className="mt-5">
          <SkeletonRows rows={4} cols={4} />
        </div>
      ) : invites.length === 0 ? (
        <p className="mt-5 rounded-xl bg-slate-100 p-4 text-slate-700">No links yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-200 lg:grid lg:grid-cols-2 lg:gap-x-12 lg:divide-y-0">
          {invites.map((inv) => {
            const st = inviteStatus(inv);
            const uses = usesByInvite[inv.id] || [];
            const isExpanded = expandedId === inv.id;
            return (
              <li key={inv.id} className="py-4 lg:border-b lg:border-slate-200">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-bold [overflow-wrap:anywhere]">{inv.label}</h2>
                  <StatusText tone={st.tone} label={st.label} />
                </div>
                <p className="text-sm text-slate-600">
                  {inv.use_count}
                  {inv.max_uses !== null ? ` of ${inv.max_uses}` : ''} joined. {st.label === 'Ended' ? 'Ended' : 'Ends'}{' '}
                  {formatDate(inv.expires_at)}.
                </p>
                {st.label === 'Working' && (
                  <div className="mt-3 grid grid-cols-2 gap-2.5">
                    <a href={whatsappHref(inv)} target="_blank" rel="noopener noreferrer" className="btn-plain">
                      <MessageCircle className="h-5 w-5" />
                      <span>WhatsApp</span>
                    </a>
                    <button type="button" onClick={() => void handleCopy(inv)} className="btn-plain">
                      <Copy className="h-5 w-5" />
                      <span>Copy link</span>
                    </button>
                  </div>
                )}
                <div className="mt-1 flex flex-wrap gap-x-5">
                  {uses.length > 0 && (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : inv.id)}
                      className={textLink}
                    >
                      {isExpanded ? 'Hide who joined' : 'See who joined'}
                    </button>
                  )}
                  {!inv.revoked_at && st.label !== 'Ended' && (
                    <button type="button" onClick={() => setRevokeTarget(inv)} className={textLink}>
                      Stop this link
                    </button>
                  )}
                </div>
                {isExpanded && uses.length > 0 && (
                  <ul className="mt-2 divide-y divide-slate-300 rounded-xl bg-slate-100 px-4">
                    {uses.map((u) => (
                      <li key={u.id} className="py-3">
                        <p className="font-bold">{u.full_name}</p>
                        <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">
                          {[u.phone, u.email].filter(Boolean).join(', ')}
                        </p>
                        <p className="text-sm text-slate-600">{formatDateTime(u.created_at)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <StickyAction>{makeButton}</StickyAction>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Make an invite link">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="invite-label" className="label">
              Name of the link
            </label>
            <input
              id="invite-label"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="JSS 1 parents"
              className="field mt-1.5 w-full"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="invite-expiry" className="label">
                Works for
              </label>
              <select
                id="invite-expiry"
                value={expiryDays}
                onChange={(e) => setExpiryDays(Number(e.target.value) as 7 | 30 | 90)}
                className="field mt-1.5 w-full"
              >
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
              </select>
            </div>
            <div>
              <label htmlFor="invite-max" className="label">
                Most people who can join
              </label>
              <input
                id="invite-max"
                type="number"
                min={1}
                step={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="No limit"
                className="field mt-1.5 w-full tabular-nums"
              />
            </div>
          </div>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Making the link' : 'Make link'}
          </button>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleRevoke()}
        destructive
        loading={saving}
        title="Stop this link?"
        message={
          revokeTarget
            ? `No one else can join with “${revokeTarget.label}”. Parents who already joined keep their accounts.`
            : ''
        }
        confirmLabel="Stop link"
      />
    </div>
  );
}
