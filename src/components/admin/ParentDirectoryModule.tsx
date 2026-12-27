import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Link2, Plus, Search, UserCheck, Users, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import type { ParentRecord, SchoolClass, Student } from '../../types/database';
import { EmptyState, Modal, PageHeader, SearchInput, SkeletonRows, StatusText } from '../ui/Primitives';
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
  searchPlaceholder = 'Search by name, admission number, or class...',
}: {
  students: Student[];
  classById: Map<string, SchoolClass>;
  selectedIds: string[];
  onChangeSelected: (next: string[]) => void;
  searchPlaceholder?: string;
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
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-600">
        Every active student already has a guardian.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label="Search unlinked students"
            className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          />
        </div>
        {classOptions.length > 0 && (
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter by class"
            className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 sm:w-44"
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

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span className="tabular-nums">
          {matches.length} of {students.length} unlinked student{students.length === 1 ? '' : 's'}
        </span>
        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="font-semibold text-brand tabular-nums">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => onChangeSelected([])}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-3 w-3" />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>

      <div
        role="listbox"
        aria-multiselectable="true"
        aria-label="Unlinked students"
        className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white"
      >
        {matches.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-slate-500">
            No matching unlinked students found.
          </p>
        ) : (
          matches.map((s) => {
            const isSelected = selectedSet.has(s.id);
            const clsLabel = s.current_class_id ? formatClassLabel(classById.get(s.current_class_id)) : 'No class';
            return (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => toggleStudent(s.id)}
                className={`flex min-h-[48px] w-full items-center gap-3 px-3 py-2 text-left transition ${
                  isSelected ? 'bg-blue-50/90 text-slate-900' : 'hover:bg-slate-50'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
                    isSelected
                      ? 'border-brand bg-brand text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  {isSelected && <Check className="h-3.5 w-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {s.first_name} {s.last_name}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {clsLabel}
                    {s.admission_number ? (
                      <>
                        {' · '}
                        <span className="font-mono">{s.admission_number}</span>
                      </>
                    ) : null}
                  </p>
                </div>
              </button>
            );
          })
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
      notify('error', 'Failed to load parents', err instanceof Error ? err.message : undefined);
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
        throw new Error(data?.error || error?.message || 'Provisioning failed');
      }
      notify('success', 'Parent account provisioned', `${fullName} linked and ready to sign in.`);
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
        'Parent provisioning failed',
        err instanceof Error ? `${err.message}. Check provision-school-user Edge Function.` : undefined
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
        linkStudentIds.length === 1 ? 'Child linked to parent' : `${linkStudentIds.length} children linked to parent`,
        'Guardian access granted via RLS.'
      );
      setLinkParent(null);
      setLinkStudentIds([]);
      await loadData();
    } catch (err) {
      notify('error', 'Linking failed', err instanceof Error ? err.message : undefined);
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

  return (
    <div>
      <PageHeader
        title="Parents & Guardians"
        subtitle="Add parents, share invitation links, review child link requests, and connect families to students."
        actions={
          <button
            type="button"
            onClick={() => {
              setSelectedStudentIds([]);
              setCreateOpen(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Add Parent</span>
          </button>
        }
      />

      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-slate-200/70 p-1">
        {[
          { id: 'parents', label: `Parents (${parents.length})` },
          { id: 'invites', label: 'Invite links' },
          {
            id: 'requests',
            label: pendingRequestsCount > 0 ? `Child requests (${pendingRequestsCount})` : 'Child requests',
          },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as 'parents' | 'invites' | 'requests')}
            className={`min-h-[40px] flex-1 whitespace-nowrap rounded-md px-3 text-xs font-semibold sm:flex-initial ${
              tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'invites' ? (
        <ParentInvitesPanel />
      ) : tab === 'requests' ? (
        <ChildLinkRequestsPanel
          onCountChange={setPendingRequestsCount}
          onApproved={() => {
            void loadData();
          }}
        />
      ) : (
        <>
          <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
            <SearchInput value={search} onChange={setSearch} placeholder="Search parent name, email, phone..." />
          </div>

          {loading ? (
            <SkeletonRows rows={5} cols={4} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No parent accounts yet"
              description="Create parent accounts and link them to their children so guardians can view grades and pay fees."
              action={
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="min-h-[42px] rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white"
                >
                  Add Parent Account
                </button>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Parent / Guardian</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Linked Children</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{p.full_name}</p>
                          <p className="text-xs text-slate-500">{p.occupation || 'Parent / Guardian'}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <p>{p.email}</p>
                          <p className="font-mono text-slate-500">{p.phone || '—'}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {p.children.length === 0 ? (
                            <span className="text-slate-400">No children linked</span>
                          ) : (
                            p.children.map((c) => `${c.first_name} ${c.last_name}`).join(' · ')
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText tone={p.is_active ? 'success' : 'neutral'} label={p.is_active ? 'Active' : 'Inactive'} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setLinkStudentIds([]);
                              setLinkParent(p);
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            <span>Link Child</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Provision Parent Account" size="lg">
        <form onSubmit={handleProvisionParent} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Full Name</label>
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Phone</label>
              <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Occupation</label>
              <input type="text" value={occupation} onChange={(e) => setOccupation(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Temporary Password (optional)</label>
            <input type="password" minLength={8} value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} placeholder="Leave blank to email invitation link" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">Link Children (optional)</label>
            <UnlinkedStudentPicker
              students={unlinkedStudents}
              classById={classById}
              selectedIds={selectedStudentIds}
              onChangeSelected={setSelectedStudentIds}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium">Cancel</button>
            <button type="submit" disabled={saving} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white">
              <UserCheck className="h-4 w-4" />
              <span>{saving ? 'Provisioning...' : 'Provision Parent'}</span>
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(linkParent)}
        onClose={() => {
          setLinkParent(null);
          setLinkStudentIds([]);
        }}
        title={`Link Student to ${linkParent?.full_name || ''}`}
        size="lg"
      >
        <form onSubmit={handleLinkChildren} className="space-y-4">
          <UnlinkedStudentPicker
            students={unlinkedStudents}
            classById={classById}
            selectedIds={linkStudentIds}
            onChangeSelected={setLinkStudentIds}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setLinkParent(null);
                setLinkStudentIds([]);
              }}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || unlinkedStudents.length === 0 || linkStudentIds.length === 0}
              className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving
                ? 'Linking...'
                : linkStudentIds.length > 1
                ? `Link ${linkStudentIds.length} Students`
                : 'Link Student'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
