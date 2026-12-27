import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Copy,
  Download,
  MessageCircle,
  Plus,
  Power,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { downloadCsv } from '../../lib/formatters';
import { generateTempPassword } from '../../lib/parentAccounts';
import { requireSupabase } from '../../lib/supabase';
import type { SchoolClass, Subject, Teacher, TeacherAssignment } from '../../types/database';
import {
  Avatar,
  EmptyState,
  Modal,
  PageHeader,
  SearchInput,
  SkeletonRows,
  StatusText,
} from '../ui/Primitives';
import { useToast } from '../ui/Toast';

export function TeacherManagement() {
  const { activeSchool } = useAuth();
  const { notify } = useToast();

  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResults, setBulkResults] = useState<
    Array<{
      name: string;
      email: string;
      phone: string;
      password: string;
      status: 'created' | 'existing' | 'failed';
      error?: string;
      teacher?: Teacher | null;
    }>
  | null>(null);
  const [assignTeacher, setAssignTeacher] = useState<Teacher | null>(null);
  const [saving, setSaving] = useState(false);
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [showAssignmentOptions, setShowAssignmentOptions] = useState(false);

  // Create form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [qualification, setQualification] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [tempPassword, setTempPassword] = useState('');

  // Assign form
  const [assignClassId, setAssignClassId] = useState('');
  const [assignSubjectId, setAssignSubjectId] = useState('');
  const [isClassTeacher, setIsClassTeacher] = useState(false);
  const [scheduleSummary, setScheduleSummary] = useState('');

  const loadData = useCallback(async (quiet?: boolean) => {
    if (!activeSchool) return;
    if (quiet !== true) setLoading(true);
    try {
      const sb = requireSupabase();
      const [tRes, cRes, sRes, aRes] = await Promise.all([
        sb.from('teachers').select('*').eq('school_id', activeSchool.id).order('first_name'),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
        sb.from('subjects').select('*').eq('school_id', activeSchool.id).order('name'),
        sb
          .from('teacher_assignments')
          .select('*, class:classes(id, name, arm), subject:subjects(id, name, code)')
          .eq('school_id', activeSchool.id),
      ]);
      setTeachers((tRes.data as Teacher[]) || []);
      setClasses((cRes.data as SchoolClass[]) || []);
      setSubjects((sRes.data as Subject[]) || []);
      setAssignments((aRes.data as TeacherAssignment[]) || []);
    } catch (err) {
      notify('error', 'Failed to load teachers', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);
  useLiveRefresh(() => loadData(true));

  const [invite, setInvite] = useState<{ name: string; href: string } | null>(null);

  const prepareInvite = async (name: string, mail: string, mobile?: string | null) => {
    if (!activeSchool) return;
    const { data } = await requireSupabase().functions.invoke('provision-school-user', {
      body: { action: 'invite_link', school_id: activeSchool.id, role: 'teacher', email: mail, full_name: name },
    });
    const hash = (data as { token_hash?: string } | null)?.token_hash;
    const site = window.location.origin;
    const text = [
      `Hello ${name}, ${activeSchool.name} has set up your teacher account.`,
      '',
      hash
        ? `Tap to set your password: ${site}/?teacher_invite=${hash}`
        : `Sign in here: ${site}/portal\nUse "Forgot password" if you need a new one.`,
      `Your login email: ${mail}`,
    ].join('\n');
    const digits = (mobile || '').replace(/\D/g, '').replace(/^0/, '234');
    setInvite({ name, href: `https://wa.me/${digits}?text=${encodeURIComponent(text)}` });
  };

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      // Invoke server-side Edge Function so Admin session stays active
      const { data, error } = await sb.functions.invoke('provision-school-user', {
        body: {
          school_id: activeSchool.id,
          role: 'teacher',
          email: email.trim(),
          full_name: fullName.trim(),
          phone: phone.trim() || null,
          staff_number: `TCH-${Date.now().toString().slice(-4)}` ,
          qualification: qualification.trim() || null,
          specialization: specialization.trim() || null,
          temporary_password: tempPassword.trim() || generateTempPassword(),
        },
      });
      if (error || data?.error) {
        throw new Error(data?.error || error?.message || 'Edge Function provision-school-user failed');
      }
      notify('success', 'Teacher account ready', `${fullName} can now sign in to the Teacher Portal.`);
      setCreateOpen(false);
      setShowOptionalDetails(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setTempPassword('');
      await loadData();
      await prepareInvite(fullName.trim(), email.trim().toLowerCase(), phone.trim());
    } catch (err) {
      notify(
        'error',
        'Could not add teacher',
        err instanceof Error
          ? `${err.message}. Ensure the provision-school-user Edge Function is deployed.`
          : undefined
      );
    } finally {
      setSaving(false);
    }
  };

  const parsedBulkLines = React.useMemo(() => {
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    const seen = new Set<string>();
    const rawLines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return rawLines.slice(0, 20).map((line, idx) => {
      const parts = line.split(/[,;\t]+/).map((p) => p.trim()).filter(Boolean);
      // Email and phone are recognised wherever they appear on the line.
      const lineEmail = (parts.find((p) => p.includes('@')) || '').toLowerCase();
      const linePhone = parts.find((p) => /^\+?[\d\s()-]{7,}$/.test(p)) || '';
      const name = parts.find((p) => !p.includes('@') && p !== linePhone) || '';
      const issues: string[] = [];
      if (!name) issues.push('Missing name');
      if (!emailRe.test(lineEmail)) issues.push('Invalid email');
      else if (seen.has(lineEmail)) issues.push('Duplicate email');
      if (lineEmail) seen.add(lineEmail);
      return { index: idx, name, email: lineEmail, phone: linePhone, valid: issues.length === 0, issues };
    });
  }, [bulkText]);

  const totalBulkLines = bulkText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean).length;

  const handleBulkCreate = async () => {
    if (!activeSchool) return;
    const valid = parsedBulkLines.filter((l) => l.valid);
    if (valid.length === 0) return;
    setBulkBusy(true);
    try {
      const sb = requireSupabase();
      const results: NonNullable<typeof bulkResults> = [];
      for (let i = 0; i < valid.length; i += 1) {
        const row = valid[i];
        const generatedPw = generateTempPassword();
        try {
          const { data, error } = await sb.functions.invoke('provision-school-user', {
            body: {
              school_id: activeSchool.id,
              role: 'teacher',
              email: row.email,
              full_name: row.name,
              phone: row.phone || null,
              staff_number: `TCH-${Date.now().toString().slice(-4)}${i}`,
              temporary_password: generatedPw,
            },
          });
          if (error || data?.error) {
            throw new Error(data?.error || error?.message || 'Could not create teacher');
          }
          const created = data?.account_created !== false;
          results.push({
            name: row.name,
            email: row.email,
            phone: row.phone,
            password: created ? generatedPw : '',
            status: created ? 'created' : 'existing',
          });
        } catch (err) {
          results.push({
            name: row.name,
            email: row.email,
            phone: row.phone,
            password: '',
            status: 'failed',
            error: err instanceof Error ? err.message : 'Failed',
          });
        }
      }

      // Reload teachers so we can offer one-tap "Assign classes and subjects"
      const { data: latestTeachers } = await sb
        .from('teachers')
        .select('*')
        .eq('school_id', activeSchool.id)
        .order('first_name');
      const tList = (latestTeachers as Teacher[]) || [];
      setTeachers(tList);
      const byEmail = new Map(tList.map((t) => [t.email.toLowerCase(), t]));
      setBulkResults(
        results.map((r) => ({ ...r, teacher: byEmail.get(r.email.toLowerCase()) || null }))
      );
      await loadData();
    } finally {
      setBulkBusy(false);
    }
  };

  const teacherShareText = (r: { name: string; email: string; password: string }) =>
    [
      `Hello ${r.name}, your ${activeSchool?.name || 'school'} teacher portal account is ready.`,
      `Website: ${window.location.origin}`,
      `Email: ${r.email}`,
      r.password ? `Temporary password: ${r.password}` : 'Sign in with your existing password.',
      'Please sign in and change your password.',
    ].join('\n');

  const teacherWaHref = (r: { name: string; email: string; phone: string; password: string }) => {
    const digits = r.phone.replace(/\D/g, '');
    const intl = digits.startsWith('234') ? digits : digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
    return `https://wa.me/${intl}?text=${encodeURIComponent(teacherShareText(r))}`;
  };

  const handleToggleActive = async (teacher: Teacher) => {
    if (!activeSchool) return;
    const nextState = !teacher.is_active;
    const sb = requireSupabase();
    const { error } = await sb.from('teachers').update({ is_active: nextState }).eq('id', teacher.id);
    if (error) {
      notify('error', 'Update failed', error.message);
      return;
    }
    if (teacher.user_id) {
      await sb
        .from('school_memberships')
        .update({ status: nextState ? 'active' : 'inactive' })
        .eq('school_id', activeSchool.id)
        .eq('user_id', teacher.user_id);
    }
    notify('success', nextState ? 'Teacher activated' : 'Teacher deactivated', `${teacher.first_name} ${teacher.last_name}`);
    await loadData();
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !assignTeacher || !assignClassId) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('teacher_assignments').upsert(
        {
          school_id: activeSchool.id,
          teacher_id: assignTeacher.id,
          class_id: assignClassId,
          subject_id: assignSubjectId || null,
          is_class_teacher: isClassTeacher,
          schedule_summary: scheduleSummary.trim() || null,
        },
        { onConflict: 'teacher_id,class_id,subject_id' }
      );
      if (error) throw error;

      if (isClassTeacher) {
        await sb.from('classes').update({ class_teacher_id: assignTeacher.id }).eq('id', assignClassId);
      }

      notify('success', 'Assignment saved', 'Class and subject responsibility updated.');
      setAssignTeacher(null);
      await loadData();
    } catch (err) {
      notify('error', 'Assignment failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const filtered = teachers.filter((t) => {
    if (subjectFilter) {
      const teachesSubject = assignments.some(
        (a) => a.teacher_id === t.id && a.subject_id === subjectFilter
      );
      if (!teachesSubject) return false;
    }
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      t.first_name.toLowerCase().includes(q) ||
      t.last_name.toLowerCase().includes(q) ||
      t.staff_number.toLowerCase().includes(q) ||
      t.email.toLowerCase().includes(q)
    );
  });

  const summarizeTeacher = (tAssign: TeacherAssignment[]) => {
    const grouped = new Map<string, string[]>();
    const subjectNames = new Set<string>();
    const classIds = new Set<string>();
    const formTeacherClasses: string[] = [];

    for (const a of tAssign) {
      const clsLabel = a.class ? `${a.class.name}${a.class.arm ? a.class.arm : ''}`.trim() : '';
      if (a.class_id) classIds.add(a.class_id);
      if (a.subject?.name) {
        subjectNames.add(a.subject.name);
        const list = grouped.get(a.subject.name) || [];
        if (clsLabel && !list.includes(clsLabel)) list.push(clsLabel);
        grouped.set(a.subject.name, list);
      } else if (clsLabel && !formTeacherClasses.includes(clsLabel)) {
        formTeacherClasses.push(clsLabel);
      }
    }

    const subjectsList = Array.from(subjectNames).sort((a, b) => a.localeCompare(b));
    const groups = subjectsList.map((name) => ({
      subject: name,
      classes: grouped.get(name) || [],
    }));
    if (formTeacherClasses.length > 0) {
      groups.push({ subject: 'Class teacher', classes: formTeacherClasses });
    }

    const sCount = subjectsList.length;
    const cCount = classIds.size;
    const summary =
      tAssign.length === 0
        ? ''
        : `${sCount} ${sCount === 1 ? 'subject' : 'subjects'}, ${cCount} ${cCount === 1 ? 'class' : 'classes'}`;

    return { subjectsList, groups, summary };
  };

  const openAssign = (t: Teacher) => {
    setAssignTeacher(t);
    setShowAssignmentOptions(false);
    setAssignClassId(classes[0]?.id || '');
    setAssignSubjectId('');
    setIsClassTeacher(false);
    setScheduleSummary('');
  };

  return (
    <div>
      <PageHeader
        title="Teachers"
        subtitle="Add teachers first, then assign each teacher their classes, subjects, and form class."
        helpId="admin-add-teacher"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBulkResults(null);
                setBulkText('');
                setBulkOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Users className="h-4 w-4 text-brand" />
              <span>Paste teacher list</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOptionalDetails(false);
                setCreateOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>Add teacher</span>
            </button>
          </div>
        }
      />

      <div className="mb-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={search} onChange={setSearch} placeholder="Search teacher name, staff ID, email..." />
        <select
          aria-label="Filter teachers by subject"
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 sm:w-auto sm:min-w-[180px]"
        >
          <option value="">All Subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No teachers added yet"
          description="Add your teaching staff so they can take daily attendance, post homework, and enter scores."
          helpId="admin-add-teacher"
          steps={[
            'Tap "Add teacher" or paste up to 20 staff lines with "Add several teachers".',
            'Share each teacher’s temporary password on WhatsApp.',
            'Assign each teacher their classes, subjects, and form teacher role.',
          ]}
          action={
            <>
              <button
                type="button"
                onClick={() => {
                  setBulkResults(null);
                  setBulkText('');
                  setBulkOpen(true);
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Users className="h-4 w-4" />
                <span>Paste teacher list</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white"
              >
                <Plus className="h-4 w-4" />
                <span>Add first teacher</span>
              </button>
            </>
          }
        />
      ) : (
        <>
        {/* Phones: one card per teacher, nothing to scroll sideways */}
        <div className="space-y-3 md:hidden">
          {filtered.map((t) => {
            const tAssign = assignments.filter((a) => a.teacher_id === t.id);
            const { subjectsList, groups, summary } = summarizeTeacher(tAssign);
            return (
              <article key={t.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start gap-3">
                  <Avatar name={`${t.first_name} ${t.last_name}`} src={t.avatar_url} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {t.first_name} {t.last_name}
                    </p>
                    {summary ? (
                      <p className="text-xs font-medium text-slate-600 tabular-nums">{summary}</p>
                    ) : (
                      <p className="text-xs text-slate-400">No subjects yet</p>
                    )}
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {t.staff_number} · {t.email}
                    </p>
                    <button type="button" onClick={() => void prepareInvite(`${t.first_name} ${t.last_name}`, t.email, t.phone)} className="mt-1 min-h-[36px] text-xs font-semibold text-emerald-700 hover:underline">WhatsApp invite</button>
                  </div>
                  <StatusText tone={t.is_active ? 'success' : 'danger'} label={t.is_active ? 'Active' : 'Inactive'} />
                </div>

                {tAssign.length === 0 ? (
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-xs text-slate-500">No subjects yet</span>
                    <button
                      type="button"
                      onClick={() => openAssign(t)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Assign</span>
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Subjects</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {subjectsList.length > 0 ? (
                          subjectsList.map((sub) => (
                            <span
                              key={sub}
                              className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900"
                            >
                              {sub}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">No subjects yet</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Classes</p>
                      <div className="mt-1 space-y-1 text-xs text-slate-700">
                        {groups.map((g) => (
                          <p key={g.subject} className="break-words">
                            <span className="font-semibold text-slate-900">{g.subject}:</span>{' '}
                            {g.classes.join(', ')}
                          </p>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openAssign(t)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>Set classes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(t)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Power className="h-3.5 w-3.5" />
                    <span>{t.is_active ? 'Deactivate' : 'Activate'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white md:block">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Teacher</th>
                  <th className="px-4 py-3">Subjects</th>
                  <th className="min-w-[220px] px-4 py-3">Classes</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((t) => {
                  const tAssign = assignments.filter((a) => a.teacher_id === t.id);
                  const { subjectsList, groups, summary } = summarizeTeacher(tAssign);
                  return (
                    <tr key={t.id} className="align-top hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={`${t.first_name} ${t.last_name}`} src={t.avatar_url} size="sm" />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">
                              {t.first_name} {t.last_name}
                            </p>
                            {summary ? (
                              <p className="text-xs font-medium text-slate-600 tabular-nums">{summary}</p>
                            ) : (
                              <p className="text-xs text-slate-400">No subjects yet</p>
                            )}
                            <p className="text-[11px] text-slate-500">
                              {t.staff_number} · {t.email}
                            </p>
                            <button type="button" onClick={() => void prepareInvite(`${t.first_name} ${t.last_name}`, t.email, t.phone)} className="mt-1 min-h-[36px] text-xs font-semibold text-emerald-700 hover:underline">WhatsApp invite</button>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {subjectsList.length === 0 ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-400">No subjects yet</span>
                            {tAssign.length === 0 && (
                              <button
                                type="button"
                                onClick={() => openAssign(t)}
                                className="inline-flex min-h-[30px] items-center rounded-md bg-brand px-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
                              >
                                Assign
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {subjectsList.map((sub) => (
                              <span
                                key={sub}
                                className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900"
                              >
                                {sub}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {groups.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="space-y-1">
                            {groups.map((g) => (
                              <p key={g.subject}>
                                <span className="font-semibold text-slate-900">{g.subject}:</span>{' '}
                                {g.classes.join(', ')}
                              </p>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText tone={t.is_active ? 'success' : 'danger'} label={t.is_active ? 'Active' : 'Inactive'} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openAssign(t)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Set classes</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(t)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title={t.is_active ? 'Deactivate account' : 'Activate account'}
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span>{t.is_active ? 'Deactivate' : 'Activate'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      <Modal open={Boolean(invite)} onClose={() => setInvite(null)} title="Invite on WhatsApp" subtitle={invite?.name}>
        <a href={invite?.href} target="_blank" rel="noreferrer" onClick={() => setInvite(null)} className="flex min-h-[46px] items-center justify-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white">
          Open WhatsApp
        </a>
        <p className="mt-2 text-xs text-slate-500">The password link works once and expires. Send it again from the teacher list if needed.</p>
      </Modal>

      {/* Provision Teacher Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Provision Teacher Account"
        subtitle="Creates the teacher login cleanly via Edge Function without affecting your admin session."
      >
        <form onSubmit={handleCreateTeacher} className="space-y-3.5">
          <p className="text-sm text-slate-600">Start with the teacher's name and email. You can add the remaining details later.</p>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Teacher's full name</label>
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Chinedu Okafor" className="mt-1 min-h-[46px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Email address</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teacher@school.com" className="mt-1 min-h-[46px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Phone number <span className="font-normal text-slate-400">· optional</span></label>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="080..." className="mt-1 min-h-[46px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
          </div>
          <div className="rounded-xl border border-slate-200">
            <button type="button" onClick={() => setShowOptionalDetails((v) => !v)} aria-expanded={showOptionalDetails} className="flex min-h-[46px] w-full items-center justify-between px-3.5 text-left text-sm font-semibold text-slate-700">
              <span>Additional details <span className="font-normal text-slate-400">· optional</span></span>
              <span className="text-slate-400">{showOptionalDetails ? '−' : '+'}</span>
            </button>
            {showOptionalDetails && <div className="space-y-3 border-t border-slate-100 p-3.5">
              <div><label className="block text-xs font-medium text-slate-700">Qualification</label><input type="text" value={qualification} onChange={(e) => setQualification(e.target.value)} placeholder="e.g. B.Ed Mathematics" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" /></div>
              <div><label className="block text-xs font-medium text-slate-700">Teaching specialisation</label><input type="text" value={specialization} onChange={(e) => setSpecialization(e.target.value)} placeholder="e.g. Sciences / JSS" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" /></div>
              <div><label className="block text-xs font-medium text-slate-700">Temporary password <span className="font-normal text-slate-400">· optional</span></label><input type="password" minLength={8} value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} placeholder="Leave blank to use an invite link" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" /></div>
            </div>}
          </div>
          <p className="text-xs text-slate-500">A staff number will be generated automatically. Next, you can send the invite on WhatsApp.</p>
          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <UserCheck className="h-4 w-4" />
              <span>{saving ? 'Provisioning...' : 'Provision Teacher'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Assign Class & Subject Modal */}
      <Modal
        open={Boolean(assignTeacher)}
        onClose={() => setAssignTeacher(null)}
        title={`Set teaching responsibilities` }
        subtitle={`Choose the class and subject for ${assignTeacher?.first_name || 'this teacher'}. You can update assignments later.`}
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Class Arm</label>
            <select
              required
              value={assignClassId}
              onChange={(e) => setAssignClassId(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.arm}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Subject</label>
            <select
              value={assignSubjectId}
              onChange={(e) => setAssignSubjectId(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
            >
              <option value="">General / Class Form Teacher Only</option>
              {subjects.map((s) => {
                const held = assignments.find((a) => a.class_id === assignClassId && a.subject_id === s.id);
                const who = held && teachers.find((t) => t.id === held.teacher_id);
                return (
                  <option key={s.id} value={s.id} disabled={held?.teacher_id === assignTeacher?.id}>
                    {s.name} ({s.code}){held ? held.teacher_id === assignTeacher?.id ? ' · already assigned' : ` · also ${who ? who.last_name : 'another teacher'}` : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div className="rounded-xl border border-slate-200">
            <button type="button" onClick={() => setShowAssignmentOptions((v) => !v)} aria-expanded={showAssignmentOptions} className="flex min-h-[44px] w-full items-center justify-between px-3.5 text-left text-xs font-semibold text-slate-700">
              <span>More assignment options <span className="font-normal text-slate-400">· optional</span></span>
              <span className="text-slate-400">{showAssignmentOptions ? '−' : '+'}</span>
            </button>
            {showAssignmentOptions && <div className="space-y-3 border-t border-slate-100 p-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700">Timetable note</label>
                <input type="text" value={scheduleSummary} onChange={(e) => setScheduleSummary(e.target.value)} placeholder="e.g. Monday and Wednesday" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={isClassTeacher} onChange={(e) => setIsClassTeacher(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600" />
                <span>Also make this teacher the class teacher</span>
              </label>
            </div>}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssignTeacher(null)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white"
            >
              {saving ? 'Saving...' : 'Save responsibilities'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Add Several Teachers Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        size="lg"
        title={bulkResults ? 'Teacher logins ready' : 'Add several teachers'}
        subtitle={
          bulkResults
            ? 'Copy or download temporary passwords before closing this window.'
            : 'Paste one teacher per line: Name, Email, Phone (up to 20 teachers).'
        }
      >
        {!bulkResults ? (
          <div className="space-y-4">
            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`Mrs. Ngozi Okafor, ngozi@school.edu.ng, 08031234567\nMr. Tunde Adeyemi, tunde@school.edu.ng, 08051234567`}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            />
            {totalBulkLines > 20 && (
              <p className="text-xs font-medium text-amber-700">
                Only the first 20 lines will be added in this batch ({totalBulkLines} entered).
              </p>
            )}
            {parsedBulkLines.length > 0 && (
              <div className="max-h-52 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Email</th>
                      <th className="px-3 py-2">Phone</th>
                      <th className="px-3 py-2">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedBulkLines.map((row) => (
                      <tr key={row.index} className={row.valid ? '' : 'bg-red-50/60'}>
                        <td className="px-3 py-2 font-medium text-slate-900">{row.name || '—'}</td>
                        <td className="px-3 py-2 text-slate-700">{row.email || '—'}</td>
                        <td className="px-3 py-2 text-slate-600">{row.phone || '—'}</td>
                        <td className="px-3 py-2">
                          {row.valid ? (
                            <span className="font-semibold text-emerald-700">Ready</span>
                          ) : (
                            <span className="text-red-700">{row.issues.join(', ')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy || parsedBulkLines.filter((l) => l.valid).length === 0}
                onClick={() => void handleBulkCreate()}
                className="min-h-[42px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
              >
                {bulkBusy
                  ? 'Creating accounts...'
                  : `Create ${parsedBulkLines.filter((l) => l.valid).length} teacher(s)`}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {bulkResults.filter((r) => r.status === 'created').length} created ·{' '}
                {bulkResults.filter((r) => r.status === 'existing').length} already existed ·{' '}
                {bulkResults.filter((r) => r.status === 'failed').length} failed
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const text = bulkResults
                      .filter((r) => r.status !== 'failed')
                      .map((r) => teacherShareText(r))
                      .join('\n\n---\n\n');
                    try {
                      await navigator.clipboard.writeText(text);
                      notify('success', 'All teacher logins copied');
                    } catch {
                      notify('error', 'Could not copy');
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy all</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      `teacher-logins-${new Date().toISOString().slice(0, 10)}.csv`,
                      ['Name', 'Email', 'Phone', 'Status', 'Temporary password', 'Website'],
                      bulkResults.map((r) => [
                        r.name,
                        r.email,
                        r.phone,
                        r.status,
                        r.password,
                        window.location.origin,
                      ])
                    )
                  }
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download CSV</span>
                </button>
              </div>
            </div>

            <div className="max-h-72 space-y-2 overflow-auto">
              {bulkResults.map((r) => (
                <div
                  key={r.email}
                  className={`rounded-xl border p-3 text-xs ${
                    r.status === 'failed' ? 'border-red-200 bg-red-50/60' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{r.name}</p>
                      <p className="mt-0.5 text-slate-600">
                        {r.email}
                        {r.password && (
                          <>
                            {' · '}
                            <span className="font-mono font-semibold text-slate-900">{r.password}</span>
                          </>
                        )}
                      </p>
                      {r.status === 'existing' && (
                        <p className="mt-0.5 text-amber-700">Already had an account — password unchanged.</p>
                      )}
                      {r.status === 'failed' && (
                        <p className="mt-0.5 text-red-700">{r.error || 'Could not create account.'}</p>
                      )}
                    </div>
                    {r.status !== 'failed' && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(teacherShareText(r));
                              notify('success', 'Copied');
                            } catch {
                              notify('error', 'Could not copy');
                            }
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-200 px-2.5 font-medium text-slate-700"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </button>
                        {r.phone && (
                          <a
                            href={r.password ? teacherWaHref(r) : undefined}
                            onClick={(e) => {
                              if (r.password) return;
                              e.preventDefault();
                              void prepareInvite(r.name, r.email, r.phone);
                            }}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-emerald-600 px-2.5 font-medium text-white"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        {r.teacher && (
                          <button
                            type="button"
                            onClick={() => {
                              setBulkOpen(false);
                              openAssign(r.teacher!);
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-brand px-2.5 font-semibold text-white hover:bg-brand-hover"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Assign classes and subjects</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="min-h-[42px] rounded-lg bg-brand px-5 text-xs font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
