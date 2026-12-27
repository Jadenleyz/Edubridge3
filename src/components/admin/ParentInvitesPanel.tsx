import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import { parentInviteWhatsAppHref } from '../../lib/inviteMessage';
import { Ban, ChevronDown, ChevronUp, Copy, Link2, MessageCircle, Plus, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatDateTime } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { ParentInvitation, ParentInvitationUse } from '../../types/database';
import { ConfirmDialog, EmptyState, Modal, SkeletonRows, StatusText } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

function inviteStatus(inv: ParentInvitation): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } {
  if (inv.revoked_at) return { label: 'Revoked', tone: 'danger' };
  if (new Date(inv.expires_at).getTime() <= Date.now()) return { label: 'Expired', tone: 'neutral' };
  if (inv.max_uses !== null && inv.use_count >= inv.max_uses) return { label: 'Full', tone: 'warning' };
  return { label: 'Active', tone: 'success' };
}

export function ParentInvitesPanel() {
  const { activeSchool } = useAuth();
  const { notify } = useToast();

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
      notify('error', 'Could not load invitation links', err instanceof Error ? err.message : undefined);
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
        throw new Error('Maximum people must be a whole number of at least 1, or leave blank.');
      }
      const { error } = await sb.rpc('create_parent_invitation', {
        p_school_id: activeSchool.id,
        p_label: label.trim(),
        p_expiry_days: expiryDays,
        p_max_uses: parsedMax,
      });
      if (error) throw error;
      notify('success', 'Invitation link created', 'Copy it or share it on WhatsApp.');
      setCreateOpen(false);
      setLabel('');
      setExpiryDays(30);
      setMaxUses('');
      await loadInvites();
    } catch (err) {
      notify('error', 'Could not create link', err instanceof Error ? err.message : undefined);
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
      notify('success', 'Invitation link revoked', 'No new parents can use this link.');
      setRevokeTarget(null);
      await loadInvites();
    } catch (err) {
      notify('error', 'Could not revoke link', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Reusable parent invitation links</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            One link works for many parents. Post it in a WhatsApp group and see who joined.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
        >
          <Plus className="h-4 w-4" />
          <span>Create invite link</span>
        </button>
      </div>

      {loading ? (
        <SkeletonRows rows={4} cols={4} />
      ) : invites.length === 0 ? (
        <EmptyState
          icon={Link2}
          title="No invitation links yet"
          description="Create a link to share in your parent WhatsApp group so parents can sign up safely."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="min-h-[42px] rounded-lg bg-brand px-4 text-sm font-semibold text-white"
            >
              Create invite link
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {invites.map((inv) => {
            const st = inviteStatus(inv);
            const uses = usesByInvite[inv.id] || [];
            const isExpanded = expandedId === inv.id;
            const isActive = st.label === 'Active';

            return (
              <div key={inv.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900">{inv.label}</p>
                      <StatusText tone={st.tone} label={st.label} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500 tabular-nums">
                      Expires {formatDate(inv.expires_at)} ·{' '}
                      <span className="font-semibold text-slate-700">
                        {inv.use_count}
                        {inv.max_uses !== null ? ` / ${inv.max_uses}` : ''} joined
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopy(inv)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </button>
                    {isActive && (
                      <a
                        href={whatsappHref(inv)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Share on WhatsApp</span>
                      </a>
                    )}
                    {!inv.revoked_at && (
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(inv)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>Revoke</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : inv.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900"
                  >
                    <Users className="h-3.5 w-3.5 text-slate-500" />
                    <span>
                      {uses.length === 0 ? 'No parents joined yet' : `See who joined (${uses.length})`}
                    </span>
                    {uses.length > 0 &&
                      (isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />)}
                  </button>

                  {isExpanded && uses.length > 0 && (
                    <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/50">
                      {uses.map((u) => (
                        <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">{u.full_name}</p>
                            <p className="truncate text-slate-600">
                              {u.email} · {u.phone}
                            </p>
                          </div>
                          <span className="text-[11px] text-slate-500 tabular-nums">{formatDateTime(u.created_at)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create parent invitation link">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="invite-label" className="block text-xs font-medium text-slate-700">
              Label
            </label>
            <input
              id="invite-label"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. JSS 1 Parents WhatsApp Group"
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="invite-expiry" className="block text-xs font-medium text-slate-700">
                Expires in
              </label>
              <select
                id="invite-expiry"
                value={expiryDays}
                onChange={(e) => setExpiryDays(Number(e.target.value) as 7 | 30 | 90)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
              </select>
            </div>
            <div>
              <label htmlFor="invite-max" className="block text-xs font-medium text-slate-700">
                Max people (optional)
              </label>
              <input
                id="invite-max"
                type="number"
                min={1}
                step={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="No limit"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create link'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleRevoke()}
        destructive
        loading={saving}
        title="Revoke invitation link?"
        message={
          revokeTarget
            ? `Parents will no longer be able to sign up with "${revokeTarget.label}". Accounts already created stay active.`
            : ''
        }
        confirmLabel="Revoke link"
      />
    </div>
  );
}
