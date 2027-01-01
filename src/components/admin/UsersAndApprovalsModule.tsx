import { useCallback, useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fetchAllRows } from '../../lib/fetchAll';
import { formatDate } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { Profile, SchoolMembership, UserRole } from '../../types/database';
import { PageBand, StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { btnMain, btnPlain } from '../ui/buttons';
import { Chips } from '../ui/Chips';
import { List, ListRow } from '../ui/ListRow';
import { Avatar, ConfirmDialog, EmptyState, PageHeader, SearchInput, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

type View = 'waiting' | 'staff' | 'parents' | 'off';

const ROLES: Record<UserRole, { label: string; can: string }> = {
  super_admin: { label: 'Head admin', can: 'Runs the whole school' },
  school_admin: { label: 'Admin', can: 'Can do everything, including settings and money' },
  sub_admin: { label: 'Assistant admin', can: 'Helps run the school, but cannot choose admins' },
  teacher: { label: 'Teacher', can: 'Marks attendance and enters scores' },
  parent: { label: 'Parent', can: 'Sees only their own children' },
};

const viewOf = (m: SchoolMembership): View =>
  m.status === 'pending' ? 'waiting' : m.status !== 'active' ? 'off' : m.role === 'parent' ? 'parents' : 'staff';

const nameOf = (m: SchoolMembership) => m.profile?.full_name || m.profile?.email || 'No name yet';

export function UsersAndApprovalsModule() {
  const { activeSchool, activeMembership, user } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();

  const [loading, setLoading] = useState(true);
  const [memberships, setMemberships] = useState<SchoolMembership[]>([]);
  const [view, setView] = useState<View | null>(null);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole>('parent');
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);

  const isFullAdmin = activeMembership?.role === 'super_admin' || activeMembership?.role === 'school_admin';
  const choices: UserRole[] = isFullAdmin ? ['parent', 'teacher', 'sub_admin', 'school_admin'] : ['parent', 'teacher'];

  const loadMemberships = useCallback(async () => {
    if (!activeSchool) return;
    try {
      const sb = requireSupabase();
      const rows = await fetchAllRows(() =>
        sb
          .from('school_memberships')
          .select('id, school_id, user_id, role, status, created_at, profile:profiles(id, email, full_name, phone, avatar_url, is_active)')
          .eq('school_id', activeSchool.id)
          .order('created_at', { ascending: false })
          .order('id')
      );
      const list = (rows as unknown as Array<Omit<SchoolMembership, 'profile'> & { profile?: Profile | Profile[] | null }>).map((row) => ({
        ...row,
        profile: Array.isArray(row.profile) ? row.profile[0] : row.profile || undefined,
      }));
      setMemberships(list);
      // Open on the people who need an answer, if there are any.
      setView((v) => v ?? (list.some((m) => m.status === 'pending') ? 'waiting' : 'staff'));
    } catch (err) {
      notify('error', 'Could not load the list', err instanceof Error ? err.message : 'Check your network and try again.');
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    void loadMemberships();
  }, [loadMemberships]);

  const counts = useMemo(() => {
    const c: Record<View, number> = { waiting: 0, staff: 0, parents: 0, off: 0 };
    memberships.forEach((m) => (c[viewOf(m)] += 1));
    return c;
  }, [memberships]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    // A search looks through everyone, so nobody is missed by being on the wrong list.
    if (!q) return memberships.filter((m) => viewOf(m) === (view ?? 'staff'));
    return memberships.filter((m) =>
      [m.profile?.full_name, m.profile?.email, m.profile?.phone, ROLES[m.role].label].some((v) => v?.toLowerCase().includes(q))
    );
  }, [memberships, search, view]);

  const person = memberships.find((m) => m.id === openId) || null;

  const openPerson = (m: SchoolMembership) => {
    setRole(m.role);
    setOpenId(m.id);
  };

  const update = async (m: SchoolMembership, nextRole: UserRole, status: SchoolMembership['status'], done: string) => {
    setBusy(true);
    try {
      const { error } = await requireSupabase().rpc('manage_school_user_membership', {
        p_membership_id: m.id,
        p_new_role: nextRole,
        p_new_status: status,
      });
      if (error) throw error;
      notify('success', done);
      await loadMemberships();
      window.history.back();
    } catch (err) {
      notify('error', 'Not saved', err instanceof Error ? err.message : 'Check your network and try again.');
    } finally {
      setBusy(false);
      setConfirmOff(false);
    }
  };

  if (person) {
    const name = nameOf(person);
    const isHead = person.role === 'super_admin';
    const isSelf = person.user_id === user?.id;
    const isOtherAdmin = !isFullAdmin && (person.role === 'school_admin' || person.role === 'sub_admin');
    const locked = isHead || isSelf || isOtherAdmin;
    const pending = person.status === 'pending';
    const active = person.status === 'active';

    const main = locked ? null : (
      <button
        type="button"
        disabled={busy || (active && role === person.role)}
        onClick={() =>
          void update(person, role, 'active', pending ? `${name} can now sign in` : active ? `${name} is now ${ROLES[role].label.toLowerCase()}` : `${name} can sign in again`)
        }
        className={btnMain}
      >
        {busy ? 'Saving...' : pending ? 'Let them in' : active ? 'Save' : 'Let them sign in again'}
      </button>
    );

    return (
      <SubPage key={person.id} id={`person-${person.id}`} onClose={() => setOpenId(null)}>
        <PageHeader title={name} actions={desktop ? main : undefined} barActions={null} />
        <div className="max-w-2xl">
          <div className="flex items-center gap-4">
            <Avatar name={name} src={person.profile?.avatar_url} />
            <div className="min-w-0">
              <p className="[overflow-wrap:anywhere]">{person.profile?.email || 'No email'}</p>
              {person.profile?.phone && (
                <a href={`tel:${person.profile.phone}`} className="inline-flex min-h-[44px] items-center font-bold text-brand underline underline-offset-4">
                  {person.profile.phone}
                </a>
              )}
              {person.created_at && <p className="text-sm text-slate-600">Signed up {formatDate(person.created_at)}</p>}
            </div>
          </div>

          {locked ? (
            <div className="mt-6 rounded-xl bg-slate-100 p-4">
              <p className="font-bold">{ROLES[person.role].label}</p>
              <p className="mt-0.5 text-sm text-slate-600">
                {isSelf
                  ? 'This is you. You cannot change your own access.'
                  : isHead
                  ? 'Nobody can change the head admin here.'
                  : 'Only the head admin or an admin can change this person.'}
              </p>
            </div>
          ) : (
            <>
              <fieldset className="mt-6">
                <legend className="text-lg font-bold">{pending ? 'Let them in as' : 'They sign in as'}</legend>
                <div className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
                  {choices.map((r) => (
                    <label key={r} className="flex min-h-[64px] cursor-pointer items-center gap-3.5 py-2">
                      <input type="radio" name="person-role" checked={role === r} onChange={() => setRole(r)} className="h-6 w-6 shrink-0 accent-[var(--brand)]" />
                      <span>
                        <span className="block font-bold">{ROLES[r].label}</span>
                        <span className="block text-sm text-slate-600">{ROLES[r].can}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {(pending || active) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => (pending ? void update(person, person.role, 'rejected', `${name} was not let in`) : setConfirmOff(true))}
                  className={`${btnPlain} btn-red mt-5 w-full sm:w-auto`}
                >
                  {pending ? 'Do not let them in' : 'Stop them signing in'}
                </button>
              )}
            </>
          )}
        </div>
        {main && <StickyAction>{main}</StickyAction>}
        <ConfirmDialog
          open={confirmOff}
          onClose={() => setConfirmOff(false)}
          title={`Stop ${name} signing in?`}
          message="Their records stay. You can let them in again at any time."
          confirmLabel="Stop them"
          onConfirm={() => void update(person, person.role, 'inactive', `${name} can no longer sign in`)}
        />
      </SubPage>
    );
  }

  const chips = (onBand: boolean) => (
    <Chips<View>
      label="People"
      value={view ?? 'staff'}
      onBand={onBand}
      onChange={(v) => {
        setSearch('');
        setView(v);
      }}
      options={[
        { id: 'waiting', label: `Waiting ${counts.waiting}` },
        { id: 'staff', label: `Staff ${counts.staff}` },
        { id: 'parents', label: `Parents ${counts.parents}` },
        ...(counts.off ? [{ id: 'off' as const, label: `Cannot sign in ${counts.off}` }] : []),
      ]}
    />
  );

  return (
    <div>
      <PageHeader title="Who can sign in" />
      {!desktop && <PageBand>{chips(true)}</PageBand>}
      <div className="mb-3 lg:mb-4 lg:flex lg:items-center lg:justify-between lg:gap-4">
        {desktop && chips(false)}
        <SearchInput value={search} onChange={setSearch} placeholder="Name, email or phone" />
      </div>

      {loading ? (
        <SkeletonRows rows={5} cols={2} />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search ? 'Nobody found' : view === 'waiting' ? 'Nobody is waiting' : 'Nobody here yet'}
          description={
            search
              ? 'Check the spelling, or try their phone number.'
              : view === 'waiting'
              ? 'When a teacher or parent signs up, they wait here until you let them in.'
              : 'People show here after they sign up and you let them in.'
          }
        />
      ) : (
        <List columns>
          {shown.map((m) => (
            <ListRow
              key={m.id}
              lead={<Avatar name={nameOf(m)} src={m.profile?.avatar_url} />}
              title={nameOf(m)}
              detail={m.user_id === user?.id ? `${ROLES[m.role].label}, you` : ROLES[m.role].label}
              side={m.status === 'pending' ? 'Waiting' : m.status === 'active' ? undefined : m.status === 'rejected' ? 'Not let in' : 'Turned off'}
              sideTone={m.status === 'pending' ? 'warn' : 'neutral'}
              onClick={() => openPerson(m)}
            />
          ))}
        </List>
      )}
    </div>
  );
}
