import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Crown,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { Profile, SchoolMembership, UserRole } from '../../types/database';
import {
  Avatar,
  EmptyState,
  PageHeader,
  SearchInput,
  SkeletonRows,
  StatCard,
  StatusText,
} from '../ui/Primitives';
import { useToast } from '../ui/Toast';

type ViewTab = 'pending' | 'all';

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Head Administrator',
  school_admin: 'School Admin',
  sub_admin: 'Sub-Admin',
  teacher: 'Teacher',
  parent: 'Parent / Guardian',
};

export function UsersAndApprovalsModule() {
  const { activeSchool, activeMembership, user } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [memberships, setMemberships] = useState<SchoolMembership[]>([]);
  const [tab, setTab] = useState<ViewTab>('pending');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [draftRoles, setDraftRoles] = useState<Record<string, UserRole>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const callerRole = activeMembership?.role;
  const isFullAdmin = callerRole === 'super_admin' || callerRole === 'school_admin';

  const loadMemberships = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb
        .from('school_memberships')
        .select('id, school_id, user_id, role, status, created_at, profile:profiles(id, email, full_name, phone, avatar_url, is_active)')
        .eq('school_id', activeSchool.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const normalized = ((data || []) as unknown as Array<
        Omit<SchoolMembership, 'profile'> & { profile?: Profile | Profile[] | null }
      >).map((row) => ({
        ...row,
        profile: Array.isArray(row.profile) ? row.profile[0] : row.profile || undefined,
      }));

      setMemberships(normalized);

      const initialDrafts: Record<string, UserRole> = {};
      normalized.forEach((m) => {
        initialDrafts[m.id] = m.role;
      });
      setDraftRoles(initialDrafts);

      // Default to "all" tab only if there are zero pending signups on initial load
      if (normalized.every((m) => m.status !== 'pending')) {
        setTab((prev) => (prev === 'pending' ? 'all' : prev));
      }
    } catch (err) {
      notify('error', 'Failed to load users', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    loadMemberships();
  }, [loadMemberships]);

  const handleMembershipUpdate = async (
    member: SchoolMembership,
    nextRole: UserRole,
    nextStatus: SchoolMembership['status'],
    successTitle: string
  ) => {
    setBusyId(member.id);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('manage_school_user_membership', {
        p_membership_id: member.id,
        p_new_role: nextRole,
        p_new_status: nextStatus,
      });
      if (error) throw error;
      notify('success', successTitle, `${member.profile?.full_name || 'User'} is now ${ROLE_LABELS[nextRole]} (${nextStatus}).`);
      await loadMemberships();
    } catch (err) {
      notify('error', 'Action failed', err instanceof Error ? err.message : 'Unable to update membership.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingList = useMemo(
    () => memberships.filter((m) => m.status === 'pending'),
    [memberships]
  );

  const activeStaffCount = useMemo(
    () =>
      memberships.filter(
        (m) =>
          m.status === 'active' &&
          (m.role === 'super_admin' ||
            m.role === 'school_admin' ||
            m.role === 'sub_admin' ||
            m.role === 'teacher')
      ).length,
    [memberships]
  );

  const activeParentsCount = useMemo(
    () => memberships.filter((m) => m.status === 'active' && m.role === 'parent').length,
    [memberships]
  );

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = tab === 'pending' ? pendingList : memberships;
    return base.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      const name = m.profile?.full_name?.toLowerCase() || '';
      const email = m.profile?.email?.toLowerCase() || '';
      const phone = m.profile?.phone?.toLowerCase() || '';
      return name.includes(q) || email.includes(q) || phone.includes(q) || m.role.includes(q);
    });
  }, [memberships, pendingList, roleFilter, search, tab]);

  const assignableRoles: Array<{ value: UserRole; label: string }> = isFullAdmin
    ? [
        { value: 'parent', label: 'Parent / Guardian' },
        { value: 'teacher', label: 'Teacher' },
        { value: 'sub_admin', label: 'Sub-Admin' },
        { value: 'school_admin', label: 'School Admin' },
      ]
    : [
        { value: 'parent', label: 'Parent / Guardian' },
        { value: 'teacher', label: 'Teacher' },
      ];

  const getStatusTone = (status: SchoolMembership['status']): 'success' | 'warning' | 'danger' | 'neutral' => {
    if (status === 'active') return 'success';
    if (status === 'pending') return 'warning';
    if (status === 'rejected') return 'danger';
    return 'neutral';
  };

  return (
    <div>
      <PageHeader
        title="Approvals & User Roles"
        subtitle="Manage portal access and assign Sub-Admin, Teacher, or Parent roles."
        actions={
          <button
            type="button"
            onClick={loadMemberships}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Pending Approvals"
          value={pendingList.length}
          meta="Signups awaiting review"
          icon={Clock}
          tone={pendingList.length > 0 ? 'amber' : 'slate'}
        />
        <StatCard
          label="Active Admins & Teachers"
          value={activeStaffCount}
          meta="Head Administrator, Sub-Admins & Teachers"
          icon={ShieldCheck}
          tone="blue"
        />
        <StatCard
          label="Active Parents"
          value={activeParentsCount}
          meta="Approved guardian portal accounts"
          icon={UserCheck}
          tone="emerald"
        />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setTab('pending')}
            className={`min-h-[38px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'pending' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pending Approvals ({pendingList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`min-h-[38px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Users & Roles ({memberships.length})
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <SearchInput value={search} onChange={setSearch} placeholder="Search name, email, phone..." />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by role"
            className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="all">All Roles</option>
            <option value="super_admin">Head Administrator</option>
            <option value="school_admin">School Admin</option>
            <option value="sub_admin">Sub-Admin</option>
            <option value="teacher">Teacher</option>
            <option value="parent">Parent / Guardian</option>
          </select>
        </div>
      </div>

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : filteredList.length === 0 ? (
        <EmptyState
          icon={Users}
          title={tab === 'pending' ? 'No pending signups' : 'No matching users'}
          description={
            tab === 'pending'
              ? 'All Teacher and Parent registration requests have been reviewed.'
              : 'Try adjusting your search query or role filter.'
          }
        />
      ) : tab === 'pending' ? (
        <div className="space-y-3">
          {filteredList.map((member) => {
            const selectedRole = draftRoles[member.id] || member.role;
            const isBusy = busyId === member.id;
            const canAssignTarget =
              isFullAdmin || (selectedRole !== 'school_admin' && selectedRole !== 'sub_admin');

            return (
              <div
                key={member.id}
                className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <Avatar name={member.profile?.full_name || 'User'} src={member.profile?.avatar_url} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {member.profile?.full_name || 'Pending User'}
                    </p>
                    <p className="text-xs text-slate-600">{member.profile?.email || member.user_id}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>Requested: {ROLE_LABELS[member.role]}</span>
                      {member.profile?.phone && <span>Phone: {member.profile.phone}</span>}
                      {member.created_at && <span>Signed up: {formatDate(member.created_at)}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={selectedRole}
                    disabled={isBusy}
                    onChange={(e) =>
                      setDraftRoles((prev) => ({ ...prev, [member.id]: e.target.value as UserRole }))
                    }
                    aria-label="Approve as role"
                    className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                  >
                    {assignableRoles.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        Approve as {opt.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={isBusy || !canAssignTarget}
                    onClick={() => handleMembershipUpdate(member, selectedRole, 'active', 'Account Approved')}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{isBusy ? 'Saving...' : 'Approve'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleMembershipUpdate(member, member.role, 'rejected', 'Signup Declined')}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Decline</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Current Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Change Role</th>
                  <th className="px-4 py-3 text-right">Access Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredList.map((member) => {
                  const isUltimate = member.role === 'super_admin';
                  const isSelf = member.user_id === user?.id;
                  const targetIsProtectedAdmin =
                    !isFullAdmin && (member.role === 'school_admin' || member.role === 'sub_admin');
                  const locked = isUltimate || isSelf || targetIsProtectedAdmin;
                  const draftRole = draftRoles[member.id] || member.role;
                  const roleChanged = draftRole !== member.role;
                  const isBusy = busyId === member.id;

                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={member.profile?.full_name || 'User'} src={member.profile?.avatar_url} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {member.profile?.full_name || 'School User'}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {member.profile?.email || member.user_id}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                          {isUltimate && <Crown className="h-3.5 w-3.5 text-amber-600" />}
                          <span>{ROLE_LABELS[member.role]}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusText
                          tone={getStatusTone(member.status)}
                          label={member.status.charAt(0).toUpperCase() + member.status.slice(1)}
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        {locked ? (
                          <span className="text-xs text-slate-500">
                            {isUltimate
                              ? 'Head Administrator (Protected)'
                              : isSelf
                              ? 'Current Session'
                              : 'Managed by the Head Administrator'}
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <select
                              value={draftRole}
                              disabled={isBusy}
                              onChange={(e) =>
                                setDraftRoles((prev) => ({
                                  ...prev,
                                  [member.id]: e.target.value as UserRole,
                                }))
                              }
                              aria-label={`Role for ${member.profile?.full_name || 'user'}`}
                              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                            >
                              {assignableRoles.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            {roleChanged && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleMembershipUpdate(
                                    member,
                                    draftRole,
                                    member.status === 'pending' ? 'active' : member.status,
                                    'Role Updated'
                                  )
                                }
                                className="min-h-[38px] rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                              >
                                Save
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {!locked && (
                          <div className="inline-flex items-center gap-2">
                            {member.status === 'active' ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleMembershipUpdate(member, member.role, 'inactive', 'User Deactivated')
                                }
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                              >
                                <UserX className="h-3.5 w-3.5 text-red-600" />
                                <span>Deactivate</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleMembershipUpdate(member, draftRole, 'active', 'User Activated')
                                }
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>{member.status === 'pending' ? 'Approve' : 'Activate'}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
