import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link2, MessageCircle, Phone, Plus, UserCheck, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import type { ParentRecord, SchoolClass, Student } from '../../types/database';
import { normalizeWhatsAppPhone } from '../../lib/sharePdf';
import { PageBand, StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { Chips } from '../ui/Chips';
import { Fold } from '../ui/Fold';
import { List, ListRow } from '../ui/ListRow';
import { Avatar, EmptyState, Modal, PageHeader, SearchInput, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ChildLinkRequestsPanel } from './ChildLinkRequestsPanel';
import { ParentInvitesPanel } from './ParentInvitesPanel';

function formatClassLabel(cls?: Pick<SchoolClass, 'name' | 'arm'> | null): string {
  if (!cls) return 'No class';
  return `${cls.name} ${cls.arm || ''}`.trim();
}

function UnlinkedStudentPicker({
  students,
  classById,
  selectedIds,
  onChangeSelected,
}: {
  students: Student[];
  classById: Map<string, SchoolClass>;
  selectedIds: string[];
  onChangeSelected: (next: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');

  const classOptions = useMemo(() => {
    const seen = new Map<string, SchoolClass>();
    for (const s of students) {
      if (!s.current_class_id) continue;
      const cls = classById.get(s.current_class_id);
      if (cls) seen.set(cls.id, cls);
    }
    return Array.from(seen.values()).sort(
      (a, b) => (a.level_order ?? 999) - (b.level_order ?? 999) || formatClassLabel(a).localeCompare(formatClassLabel(b))
    );
  }, [classById, students]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
    return students.filter((s) => {
      if (classFilter !== 'all' && s.current_class_id !== classFilter) return false;
      if (!q) return true;
      const first = (s.first_name || '').toLowerCase();
      const last = (s.last_name || '').toLowerCase();
      const adm = (s.admission_number || '').toLowerCase();
      const clsLabel = (s.current_class_id ? formatClassLabel(classById.get(s.current_class_id)) : '').toLowerCase();
      const haystack = `${first} ${last} | ${last} ${first} | ${adm} | ${clsLabel}`;
      return haystack.includes(q);
    });
  }, [classById, classFilter, query, students]);

  const toggleStudent = (id: string) => {
    onChangeSelected(selectedSet.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  };

  if (students.length === 0) {
    return <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-700">Every student already has a parent.</p>;
  }

  return (
    <div>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <SearchInput value={query} onChange={setQuery} placeholder="Find a student" wide />
        {classOptions.length > 0 && (
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Show one class"
            className="field sm:w-44"
          >
            <option value="all">All classes</option>
            {classOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {formatClassLabel(c)}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="mt-3 text-sm text-slate-600">
        {selectedIds.length > 0
          ? `${selectedIds.length} chosen`
          : `${matches.length} ${matches.length === 1 ? 'student has' : 'students have'} no parent yet`}
      </p>
      <div role="group" aria-label="Students with no parent" className="max-h-72 divide-y divide-slate-200 overflow-y-auto">
        {matches.length === 0 ? (
          <p className="py-6 text-center text-slate-600">No student matches.</p>
        ) : (
          matches.map((s) => (
            <label key={s.id} className="flex min-h-[60px] cursor-pointer items-center gap-3.5 py-2.5">
              <input
                type="checkbox"
                checked={selectedSet.has(s.id)}
                onChange={() => toggleStudent(s.id)}
                className="h-5 w-5 shrink-0 accent-[var(--brand)]"
              />
              <span className="min-w-0">
                <span className="block font-bold">
                  {s.first_name} {s.last_name}
                </span>
                <span className="block text-sm text-slate-600">
                  {[s.current_class_id ? formatClassLabel(classById.get(s.current_class_id)) : 'No class', s.admission_number]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </span>
            </label>
          ))
        )}
      </div>
    </div>
  );
}

export function ParentDirectoryModule() {
  const { activeSchool } = useAuth();
  const { notify } = useToast();

  const [handoff] = useState(() => takeSearchHandoff('parents'));
  const [tab, setTab] = useState<'parents' | 'invites' | 'requests'>(
    handoff?.view === 'invites' ? 'invites' : handoff?.view === 'requests' ? 'requests' : 'parents'
  );
  const [parents, setParents] = useState<Array<ParentRecord & { children: Student[] }>>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [guardedStudentIds, setGuardedStudentIds] = useState<Set<string>>(new Set());
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(handoff?.query ?? '');

  const desktop = useIsDesktop();
  const [openId, setOpenId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [linkParent, setLinkParent] = useState<ParentRecord | null>(null);
  const [saving, setSaving] = useState(false);

  // Create form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [occupation, setOccupation] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  // Link child form (supports multi-select siblings)
  const [linkStudentIds, setLinkStudentIds] = useState<string[]>([]);

  const loadData = useCallback(async (quiet?: boolean) => {
    if (!activeSchool) return;
    if (quiet !== true) setLoading(true);
    try {
      const sb = requireSupabase();
      const [pRes, sRes, cRes, gRes, reqRes] = await Promise.all([
        sb.from('parents').select('*').eq('school_id', activeSchool.id).order('full_name'),
        sb.from('students').select('*').eq('school_id', activeSchool.id).eq('status', 'active').order('last_name'),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
        sb.from('student_guardians').select('parent_id, student_id, student:students(*)').eq('school_id', activeSchool.id),
        sb
          .from('guardian_link_requests')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', activeSchool.id)
          .eq('status', 'pending'),
      ]);

      const stList = (sRes.data as Student[]) || [];
      const clsList = (cRes.data as SchoolClass[]) || [];
      const links = (gRes.data || []) as Array<{
        parent_id: string;
        student_id: string;
        student: Student | Student[] | null;
      }>;
      const guarded = new Set(links.map((l) => l.student_id));
      const mapped = ((pRes.data as ParentRecord[]) || []).map((p) => ({
        ...p,
        children: links
          .filter((l) => l.parent_id === p.id && l.student)
          .map((l) => (Array.isArray(l.student) ? l.student[0] : l.student))
          .filter(Boolean) as Student[],
      }));
      setParents(mapped);
      setStudents(stList);
      setClasses(clsList);
      setGuardedStudentIds(guarded);
      if (!reqRes.error) {
        setPendingRequestsCount(reqRes.count ?? 0);
      }
    } catch (err) {
      notify('error', 'Parents did not load', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);
  useLiveRefresh(() => loadData(true));

  const classById = useMemo(() => {
    const map = new Map<string, SchoolClass>();
    for (const c of classes) map.set(c.id, c);
    return map;
  }, [classes]);

  const handleProvisionParent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.functions.invoke('provision-school-user', {
        body: {
          school_id: activeSchool.id,
          role: 'parent',
          email: email.trim(),
          full_name: fullName.trim(),
          phone: phone.trim(),
          occupation: occupation.trim() || null,
          temporary_password: tempPassword.trim() || undefined,
          student_ids: selectedStudentIds,
        },
      });
      if (error || data?.error) {
        throw new Error(data?.error || error?.message || 'The parent was not added');
      }
      notify('success', 'Parent added', `${fullName} can now sign in.`);
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setTempPassword('');
      setSelectedStudentIds([]);
      await loadData();
    } catch (err) {
      notify(
        'error',
        'The parent was not added',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSaving(false);
    }
  };

  const handleLinkChildren = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !linkParent || linkStudentIds.length === 0) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const rows = linkStudentIds.map((studentId) => ({
        school_id: activeSchool.id,
        parent_id: linkParent.id,
        student_id: studentId,
        relationship: 'Parent',
        is_primary: true,
      }));
      const { error } = await sb
        .from('student_guardians')
        .upsert(rows, { onConflict: 'student_id,parent_id' });
      if (error) throw error;
      notify(
        'success',
        linkStudentIds.length === 1 ? 'Child added' : `${linkStudentIds.length} children added`,
        `${linkParent.full_name} can see them now.`
      );
      setLinkParent(null);
      setLinkStudentIds([]);
      await loadData();
    } catch (err) {
      notify('error', 'The child was not added', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const unlinkedStudents = useMemo(
    () => students.filter((s) => !guardedStudentIds.has(s.id)),
    [guardedStudentIds, students]
  );

  const filtered = parents.filter((p) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      p.full_name.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      (p.phone ?? '').includes(q)
    );
  });

  const closeParent = useCallback(() => setOpenId(null), []);
  const startLinking = (p: ParentRecord) => {
    setLinkStudentIds([]);
    setLinkParent(p);
  };

  const linkDialog = (
    <Modal
      open={Boolean(linkParent)}
      onClose={() => {
        setLinkParent(null);
        setLinkStudentIds([]);
      }}
      title="Add a child"
      subtitle={linkParent ? `For ${linkParent.full_name}` : undefined}
      size="lg"
    >
      <form onSubmit={handleLinkChildren} className="space-y-4">
        <UnlinkedStudentPicker
          students={unlinkedStudents}
          classById={classById}
          selectedIds={linkStudentIds}
          onChangeSelected={setLinkStudentIds}
        />
        <button type="submit" disabled={saving || linkStudentIds.length === 0} className="btn-main w-full">
          {saving ? 'Adding' : linkStudentIds.length > 1 ? `Add ${linkStudentIds.length} children` : 'Add child'}
        </button>
      </form>
    </Modal>
  );

  const shown = openId ? parents.find((p) => p.id === openId) : undefined;
  if (shown) {
    return (
      <SubPage key={shown.id} id={`parent:${shown.id}`} onClose={closeParent}>
        <PageHeader
          title={shown.full_name}
          subtitle={shown.is_active ? 'Parent' : 'Account is off'}
          barActions={null}
          actions={
            <button type="button" onClick={() => startLinking(shown)} className="btn-main">
              <Plus className="h-5 w-5" />
              Add a child
            </button>
          }
        />
        <div className="grid grid-cols-2 gap-2.5 lg:max-w-md">
          {shown.phone ? (
            <>
              <a href={`tel:${shown.phone}`} className="btn-plain">
                <Phone className="h-5 w-5" />
                Call
              </a>
              <a
                href={`https://wa.me/${normalizeWhatsAppPhone(shown.phone) || ''}`}
                target="_blank"
                rel="noreferrer"
                className="btn-plain"
              >
                <MessageCircle className="h-5 w-5" />
                WhatsApp
              </a>
            </>
          ) : (
            <p className="col-span-2 rounded-xl bg-slate-100 p-4 text-slate-700">No phone number.</p>
          )}
        </div>

        <h2 className="mt-8 text-xl font-bold">Children</h2>
        {shown.children.length === 0 ? (
          <p className="mt-3 rounded-xl bg-amber-50 p-4 text-amber-950">
            No child added yet. This parent sees nothing until you add one.
          </p>
        ) : (
          <List columns>
            {shown.children.map((c) => (
              <ListRow
                key={c.id}
                lead={<Avatar name={`${c.first_name} ${c.last_name}`} src={c.photo_url} />}
                title={`${c.first_name} ${c.last_name}`}
                detail={`${formatClassLabel(c.current_class_id ? classById.get(c.current_class_id) : null)}, ${c.admission_number}`}
              />
            ))}
          </List>
        )}

        <h2 className="mt-8 text-xl font-bold">Details</h2>
        <dl className="mt-1 divide-y divide-slate-200">
          {[
            ['Email', shown.email],
            ['Phone', shown.phone],
            ['Work', shown.occupation],
          ]
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 py-3">
                <dt className="shrink-0 text-slate-600">{label}</dt>
                <dd className="min-w-0 text-right font-bold [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
        </dl>
        <StickyAction>
          <button type="button" onClick={() => startLinking(shown)} className="btn-main">
            <Plus className="h-5 w-5" />
            Add a child
          </button>
        </StickyAction>
        {linkDialog}
      </SubPage>
    );
  }

  const tabs = [
    { id: 'parents' as const, label: 'Parents' },
    { id: 'invites' as const, label: 'Invite links' },
    { id: 'requests' as const, label: pendingRequestsCount > 0 ? `Waiting (${pendingRequestsCount})` : 'Waiting' },
  ];
  const addButton = (
    <button
      type="button"
      onClick={() => {
        setSelectedStudentIds([]);
        setCreateOpen(true);
      }}
      className="btn-main"
    >
      <Plus className="h-5 w-5" />
      <span>Add a parent</span>
    </button>
  );

  return (
    <div>
      <PageHeader title="Parents" actions={tab === 'parents' ? addButton : undefined} barActions={null} />
      {desktop ? (
        <div className="mb-5">
          <Chips label="Show" value={tab} options={tabs} onChange={setTab} />
        </div>
      ) : (
        <PageBand>
          <Chips label="Show" value={tab} options={tabs} onChange={setTab} onBand />
        </PageBand>
      )}

      {tab === 'invites' ? (
        <ParentInvitesPanel />
      ) : tab === 'requests' ? (
        <ChildLinkRequestsPanel onCountChange={setPendingRequestsCount} onApproved={() => void loadData()} />
      ) : loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : parents.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No parents yet"
          description="Send one invite link to your parents’ WhatsApp group, or add parents one by one."
          action={
            <button type="button" onClick={() => setTab('invites')} className="btn-plain">
              <Link2 className="h-5 w-5" />
              Make an invite link
            </button>
          }
        />
      ) : (
        <>
          <div className="mb-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Find a parent" />
          </div>
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-slate-600">No parent matches.</p>
          ) : (
            <List columns>
              {filtered.map((p) => (
                <ListRow
                  key={p.id}
                  lead={<Avatar name={p.full_name} />}
                  title={p.full_name}
                  detail={p.children.map((c) => `${c.first_name} ${c.last_name}`).join(', ') || p.phone || p.email}
                  side={!p.is_active ? 'Off' : p.children.length === 0 ? 'No child' : undefined}
                  sideTone={!p.is_active ? 'bad' : 'warn'}
                  onClick={() => setOpenId(p.id)}
                />
              ))}
            </List>
          )}
        </>
      )}
      {tab === 'parents' && <StickyAction>{addButton}</StickyAction>}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add a parent" size="lg">
        <form onSubmit={handleProvisionParent} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="parent-name">Full name</label>
              <input id="parent-name" type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="parent-phone">Phone</label>
              <input id="parent-phone" type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} className="field mt-1.5 w-full" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="parent-email">Email</label>
            <input id="parent-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1.5 w-full" />
          </div>
          <div>
            <p className="label mb-1.5">Their children</p>
            <UnlinkedStudentPicker
              students={unlinkedStudents}
              classById={classById}
              selectedIds={selectedStudentIds}
              onChangeSelected={setSelectedStudentIds}
            />
          </div>
          <Fold title="More details" detail="You can leave these empty">
            <div>
              <label className="label" htmlFor="parent-work">Work</label>
              <input id="parent-work" type="text" value={occupation} onChange={(e) => setOccupation(e.target.value)} className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="parent-password">First password (8 letters or more)</label>
              <input id="parent-password" type="password" autoComplete="new-password" minLength={8} value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} className="field mt-1.5 w-full" />
              <p className="mt-1.5 text-sm text-slate-600">Leave it empty and we email them a link to choose their own.</p>
            </div>
          </Fold>
          <button type="submit" disabled={saving} className="btn-main w-full">
            <UserCheck className="h-5 w-5" />
            <span>{saving ? 'Adding' : 'Add parent'}</span>
          </button>
        </form>
      </Modal>
      {linkDialog}
    </div>
  );
}
