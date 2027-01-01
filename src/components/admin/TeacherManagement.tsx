import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Copy,
  Download,
  MessageCircle,
  Phone,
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
  ConfirmDialog,
  EmptyState,
  Modal,
  PageHeader,
  SearchInput,
  SkeletonRows,
} from '../ui/Primitives';
import { PageBand, StickyAction, SubPage } from '../layout/Band';
import { Fold } from '../ui/Fold';
import { List, ListRow } from '../ui/ListRow';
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
  const [openId, setOpenId] = useState<string | null>(null);
  const [turnOff, setTurnOff] = useState<Teacher | null>(null);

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
      notify('error', 'Teachers did not load', err instanceof Error ? err.message : undefined);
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
      notify('success', 'Teacher added', `${fullName} can now sign in.`);
      setCreateOpen(false);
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
          ? err.message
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
      if (!name) issues.push('No name');
      if (!emailRe.test(lineEmail)) issues.push('Check the email');
      else if (seen.has(lineEmail)) issues.push('Email used twice');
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
      `Hello ${r.name}, your ${activeSchool?.name || 'school'} teacher account is ready.`,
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
      notify('error', 'Nothing was changed', error.message);
      return;
    }
    if (teacher.user_id) {
      await sb
        .from('school_memberships')
        .update({ status: nextState ? 'active' : 'inactive' })
        .eq('school_id', activeSchool.id)
        .eq('user_id', teacher.user_id);
    }
    notify('success', nextState ? 'Account is on' : 'Account is off', `${teacher.first_name} ${teacher.last_name}`);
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

      notify('success', 'Class given');
      setAssignTeacher(null);
      await loadData();
    } catch (err) {
      notify('error', 'The class was not saved', err instanceof Error ? err.message : undefined);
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
      `${t.first_name} ${t.last_name}`.toLowerCase().includes(q) ||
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
      const clsLabel = a.class ? `${a.class.name} ${a.class.arm || ''}`.trim() : '';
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
    setAssignClassId(classes[0]?.id || '');
    setAssignSubjectId('');
    setIsClassTeacher(false);
    setScheduleSummary('');
  };

  const readyLines = parsedBulkLines.filter((l) => l.valid).length;
  const copyText = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('success', done);
    } catch {
      notify('error', 'Could not copy');
    }
  };
  const closeTeacher = useCallback(() => setOpenId(null), []);
  const openBulk = () => {
    setBulkResults(null);
    setBulkText('');
    setBulkOpen(true);
  };
  const formClassOf = (t: Teacher) =>
    classes.filter((c) => c.class_teacher_id === t.id).map((c) => `${c.name} ${c.arm}`.trim());

  const dialogs = (
    <>
      <Modal open={Boolean(invite)} onClose={() => setInvite(null)} title="Invite on WhatsApp" subtitle={invite?.name}>
        <p className="mb-4 text-slate-700">
          The message has a link for setting a password. The link works once. You can send it again from the teacher’s page.
        </p>
        <a href={invite?.href} target="_blank" rel="noreferrer" onClick={() => setInvite(null)} className="btn-main w-full">
          <MessageCircle className="h-5 w-5" />
          Open WhatsApp
        </a>
      </Modal>

      <ConfirmDialog
        open={Boolean(turnOff)}
        onClose={() => setTurnOff(null)}
        onConfirm={() => {
          if (turnOff) void handleToggleActive(turnOff);
          setTurnOff(null);
        }}
        title={`Turn off ${turnOff?.first_name || 'this'}’s account?`}
        message="They can no longer sign in. Their past work stays, and you can turn the account on again."
        confirmLabel="Turn off account"
        destructive
      />

      <Modal
        open={Boolean(assignTeacher)}
        onClose={() => setAssignTeacher(null)}
        title="Give a class"
        subtitle={assignTeacher ? `${assignTeacher.first_name} ${assignTeacher.last_name}` : undefined}
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          <div>
            <label className="label" htmlFor="assign-class">Class</label>
            <select
              id="assign-class"
              required
              value={assignClassId}
              onChange={(e) => setAssignClassId(e.target.value)}
              className="field mt-1.5 w-full"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.arm}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="assign-subject">Subject</label>
            <select
              id="assign-subject"
              value={assignSubjectId}
              onChange={(e) => setAssignSubjectId(e.target.value)}
              className="field mt-1.5 w-full"
            >
              <option value="">No subject, form teacher only</option>
              {subjects.map((s) => {
                const held = assignments.find((a) => a.class_id === assignClassId && a.subject_id === s.id);
                const who = held && teachers.find((t) => t.id === held.teacher_id);
                const mine = held?.teacher_id === assignTeacher?.id;
                return (
                  <option key={s.id} value={s.id} disabled={Boolean(held) && mine}>
                    {s.name}
                    {held ? (mine ? ' (already theirs)' : ` (also ${who ? who.last_name : 'another teacher'})`) : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <label className="flex min-h-[52px] items-center gap-3 rounded-xl bg-slate-100 px-4 py-3">
            <input
              type="checkbox"
              checked={isClassTeacher}
              onChange={(e) => setIsClassTeacher(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[var(--brand)]"
            />
            <span>Also the form teacher of this class</span>
          </label>
          <div>
            <label className="label" htmlFor="assign-note">Days or times (you can leave this empty)</label>
            <input
              id="assign-note"
              type="text"
              value={scheduleSummary}
              onChange={(e) => setScheduleSummary(e.target.value)}
              placeholder="Monday and Wednesday"
              className="field mt-1.5 w-full"
            />
          </div>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Saving' : 'Save'}
          </button>
        </form>
      </Modal>
    </>
  );

  const shown = openId ? teachers.find((t) => t.id === openId) : undefined;
  if (shown) {
    const name = `${shown.first_name} ${shown.last_name}`;
    const { groups } = summarizeTeacher(assignments.filter((a) => a.teacher_id === shown.id));
    const teaches = groups.filter((g) => g.subject !== 'Class teacher');
    const formClasses = formClassOf(shown);
    return (
      <SubPage key={shown.id} id={`teacher:${shown.id}`} onClose={closeTeacher}>
        <PageHeader
          title={name}
          subtitle={shown.is_active ? 'Teacher' : 'Account is off'}
          barActions={null}
          actions={
            <button type="button" onClick={() => openAssign(shown)} className="btn-main">
              <BookOpen className="h-5 w-5" />
              Give a class
            </button>
          }
        />
        <PageBand>
          <div className="flex items-center gap-4">
            <Avatar name={name} src={shown.avatar_url} size="lg" tone="accent" />
            <div className="min-w-0">
              <p className="text-xl font-bold">
                {formClasses.length > 0 ? `Form teacher of ${formClasses.join(' and ')}` : 'No form class'}
              </p>
              <p className="text-white/80">Staff number {shown.staff_number}</p>
            </div>
          </div>
        </PageBand>

        <div className="grid grid-cols-2 gap-2.5 lg:max-w-md">
          {shown.phone ? (
            <a href={`tel:${shown.phone}`} className="btn-plain">
              <Phone className="h-5 w-5" />
              Call
            </a>
          ) : (
            <span className="flex items-center justify-center rounded-xl bg-slate-100 text-sm text-slate-600">No phone</span>
          )}
          <button type="button" onClick={() => void prepareInvite(name, shown.email, shown.phone)} className="btn-plain">
            <MessageCircle className="h-5 w-5" />
            Invite
          </button>
        </div>

        <h2 className="mt-8 text-xl font-bold">What {shown.first_name} teaches</h2>
        {teaches.length === 0 ? (
          <p className="mt-3 rounded-xl bg-slate-100 p-4 text-slate-700">
            No classes yet. {shown.first_name} cannot enter scores until you give a class and subject.
          </p>
        ) : (
          <List columns>
            {teaches.map((g) => (
              <ListRow key={g.subject} icon={BookOpen} title={g.subject} detail={g.classes.join(', ')} />
            ))}
          </List>
        )}

        <h2 className="mt-8 text-xl font-bold">Details</h2>
        <dl className="mt-1 divide-y divide-slate-200">
          {[
            ['Email', shown.email],
            ['Phone', shown.phone],
            ['Qualification', shown.qualification],
            ['Teaches best', shown.specialization],
          ]
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 py-3">
                <dt className="shrink-0 text-slate-600">{label}</dt>
                <dd className="min-w-0 text-right font-bold [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
        </dl>

        {shown.is_active ? (
          <button type="button" onClick={() => setTurnOff(shown)} className="btn-plain btn-red mt-6 w-full lg:w-auto">
            <Power className="h-5 w-5" />
            Turn off account
          </button>
        ) : (
          <button type="button" onClick={() => void handleToggleActive(shown)} className="btn-plain mt-6 w-full lg:w-auto">
            <Power className="h-5 w-5" />
            Turn on account
          </button>
        )}
        <StickyAction>
          <button type="button" onClick={() => openAssign(shown)} className="btn-main">
            <BookOpen className="h-5 w-5" />
            Give a class
          </button>
        </StickyAction>
        {dialogs}
      </SubPage>
    );
  }

  const addButton = (
    <button type="button" onClick={() => setCreateOpen(true)} className="btn-main">
      <Plus className="h-5 w-5" />
      <span>Add a teacher</span>
    </button>
  );

  return (
    <div>
      <PageHeader
        title="Teachers"
        helpId="admin-add-teacher"
        actions={
          <>
            <button type="button" onClick={openBulk} className="btn-plain">
              <Users className="h-5 w-5" />
              <span>Add many</span>
            </button>
            {addButton}
          </>
        }
        barActions={null}
      />

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : teachers.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No teachers yet"
          description="Add your teachers so they can mark attendance, set homework and enter scores."
          action={
            <button type="button" onClick={openBulk} className="btn-plain">
              <Users className="h-5 w-5" />
              <span>Add many at once</span>
            </button>
          }
        />
      ) : (
        <>
          <div className="mb-3 flex flex-col gap-2.5 sm:flex-row">
            <SearchInput value={search} onChange={setSearch} placeholder="Find a teacher" />
            <select
              aria-label="Show teachers of"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="field w-full sm:w-auto"
            >
              <option value="">All subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-slate-600">No teacher matches.</p>
          ) : (
            <List columns>
              {filtered.map((t) => {
                const { summary } = summarizeTeacher(assignments.filter((a) => a.teacher_id === t.id));
                const formClasses = formClassOf(t);
                return (
                  <ListRow
                    key={t.id}
                    lead={<Avatar name={`${t.first_name} ${t.last_name}`} src={t.avatar_url} />}
                    title={`${t.first_name} ${t.last_name}`}
                    detail={
                      [formClasses.length > 0 ? `Form teacher, ${formClasses.join(', ')}` : '', summary]
                        .filter(Boolean)
                        .join('. ') || t.email
                    }
                    side={!t.is_active ? 'Off' : summary ? undefined : 'No classes'}
                    sideTone={!t.is_active ? 'bad' : 'warn'}
                    onClick={() => setOpenId(t.id)}
                  />
                );
              })}
            </List>
          )}
          <button type="button" onClick={openBulk} className="btn-plain mt-5 w-full lg:hidden">
            <Users className="h-5 w-5" />
            <span>Add many at once</span>
          </button>
        </>
      )}
      <StickyAction>{addButton}</StickyAction>
      {dialogs}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add a teacher" subtitle="Next, you can invite them on WhatsApp.">
        <form onSubmit={handleCreateTeacher} className="space-y-4">
          <div>
            <label className="label" htmlFor="teacher-name">Full name</label>
            <input id="teacher-name" type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="field mt-1.5 w-full" />
          </div>
          <div>
            <label className="label" htmlFor="teacher-email">Email</label>
            <input id="teacher-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1.5 w-full" />
          </div>
          <div>
            <label className="label" htmlFor="teacher-phone">Phone (for WhatsApp)</label>
            <input id="teacher-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="field mt-1.5 w-full" />
          </div>
          <Fold title="More details" detail="You can leave these empty">
            <div>
              <label className="label" htmlFor="teacher-qualification">Qualification</label>
              <input id="teacher-qualification" type="text" value={qualification} onChange={(e) => setQualification(e.target.value)} placeholder="B.Ed Mathematics" className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="teacher-best">Teaches best</label>
              <input id="teacher-best" type="text" value={specialization} onChange={(e) => setSpecialization(e.target.value)} placeholder="Sciences, JSS" className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="teacher-password">First password (8 letters or more)</label>
              <input id="teacher-password" type="password" autoComplete="new-password" minLength={8} value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} className="field mt-1.5 w-full" />
              <p className="mt-1.5 text-sm text-slate-600">Leave it empty and they choose their own from the invite.</p>
            </div>
          </Fold>
          <button type="submit" disabled={saving} className="btn-main w-full">
            <UserCheck className="h-5 w-5" />
            <span>{saving ? 'Adding' : 'Add teacher'}</span>
          </button>
        </form>
      </Modal>

      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        size="lg"
        title={bulkResults ? 'Teachers added' : 'Add many teachers'}
        subtitle={bulkResults ? 'Send or save the passwords before you close this.' : 'One teacher on each line, up to 20.'}
      >
        {!bulkResults ? (
          <div className="space-y-4">
            <div>
              <label className="label" htmlFor="bulk-teachers">Name, email, phone</label>
              <textarea
                id="bulk-teachers"
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'Ngozi Okafor, ngozi@school.edu.ng, 08031234567\nTunde Adeyemi, tunde@school.edu.ng, 08051234567'}
                className="field mt-1.5 w-full"
              />
            </div>
            {totalBulkLines > 20 && (
              <p className="text-sm font-bold text-amber-700">
                Only the first 20 of your {totalBulkLines} lines will be added now.
              </p>
            )}
            {parsedBulkLines.length > 0 && (
              <ul className="divide-y divide-slate-200">
                {parsedBulkLines.map((row) => (
                  <li key={row.index} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block font-bold">{row.name || 'No name'}</span>
                      <span className="block text-sm text-slate-600 [overflow-wrap:anywhere]">
                        {[row.email, row.phone].filter(Boolean).join(', ') || 'No email'}
                      </span>
                    </span>
                    <span className={`shrink-0 text-right text-sm font-bold ${row.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                      {row.valid ? 'Ready' : row.issues.join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              disabled={bulkBusy || readyLines === 0}
              onClick={() => void handleBulkCreate()}
              className="btn-main w-full"
            >
              {bulkBusy ? 'Adding' : readyLines === 1 ? 'Add 1 teacher' : `Add ${readyLines} teachers`}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    bulkResults.filter((r) => r.status !== 'failed').map((r) => teacherShareText(r)).join('\n\n---\n\n'),
                    'All copied'
                  )
                }
                className="btn-plain"
              >
                <Copy className="h-5 w-5" />
                <span>Copy all</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `teacher-logins-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Name', 'Email', 'Phone', 'Status', 'Temporary password', 'Website'],
                    bulkResults.map((r) => [r.name, r.email, r.phone, r.status, r.password, window.location.origin])
                  )
                }
                className="btn-plain"
              >
                <Download className="h-5 w-5" />
                <span>Save as file</span>
              </button>
            </div>
            <ul className="divide-y divide-slate-200">
              {bulkResults.map((r) => (
                <li key={r.email} className="py-4">
                  <p className="font-bold">{r.name}</p>
                  <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">{r.email}</p>
                  {r.password && (
                    <p className="text-sm">
                      Password: <span className="font-mono font-bold">{r.password}</span>
                    </p>
                  )}
                  {r.status === 'existing' && (
                    <p className="text-sm text-amber-700">They already had an account. Their password is the same.</p>
                  )}
                  {r.status === 'failed' && <p className="text-sm text-red-700">{r.error || 'This account was not made.'}</p>}
                  {r.status !== 'failed' && (
                    <div className="mt-3 flex flex-wrap gap-2">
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
                          className="btn-plain btn-small"
                        >
                          <MessageCircle className="h-4 w-4" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      <button type="button" onClick={() => void copyText(teacherShareText(r), 'Copied')} className="btn-plain btn-small">
                        <Copy className="h-4 w-4" />
                        <span>Copy</span>
                      </button>
                      {r.teacher && (
                        <button
                          type="button"
                          onClick={() => {
                            setBulkOpen(false);
                            openAssign(r.teacher!);
                          }}
                          className="btn-plain btn-small"
                        >
                          <BookOpen className="h-4 w-4" />
                          <span>Give a class</span>
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setBulkOpen(false)} className="btn-main w-full">
              Done
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
