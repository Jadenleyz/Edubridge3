import { subjectsForClass } from '../../lib/scope';
import React, { useCallback, useEffect, useState } from 'react';
import {
  BookText,
  CheckCircle2,
  ClipboardList,
  Download,
  FilePlus2,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { displayHomeworkTitle, formatDateTime, formatDueChip } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type {
  Assignment,
  AssignmentSubmission,
  LessonNote,
  SchoolClass,
  Subject,
  Teacher,
} from '../../types/database';
import { ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, SkeletonRows, StatusText } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

export function TeacherAssignmentsView({
  teacher,
  classes,
  subjects,
  links,
}: {
  teacher: Teacher | null;
  classes: SchoolClass[];
  subjects: Subject[];
  links: Array<{ class_id: string; subject_id: string | null; teacher_id: string }>;
}) {
  const { activeSchool, currentTerm } = useAuth();
  const { notify } = useToast();

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissionCounts, setSubmissionCounts] = useState<Record<string, number>>({});
  const [classCounts, setClassCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reviewAssignment, setReviewAssignment] = useState<Assignment | null>(null);
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>([]);
  const [saving, setSaving] = useState(false);

  // Create / edit fields
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  useEffect(() => {
    if (editingId) return;
    const valid = subjectsForClass(subjects, links, classId);
    if (valid.length && !valid.some((s) => s.id === subjectId)) setSubjectId(valid[0].id);
  }, [classId, subjectId, subjects, links, editingId]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState('');

  const toDateTimeLocal = (value?: string | null) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value.slice(0, 16);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openCreateModal = () => {
    setEditingId(null);
    const nextClass = classes[0]?.id || '';
    setClassId(nextClass);
    const valid = subjectsForClass(subjects, links, nextClass);
    setSubjectId(valid[0]?.id || subjects[0]?.id || '');
    setTitle('');
    setInstructions('');
    setDueDate('');
    setCreateOpen(true);
  };

  const openEditModal = (a: Assignment) => {
    setEditingId(a.id);
    setClassId(a.class_id);
    setSubjectId(a.subject_id);
    setTitle(a.title);
    setInstructions(a.instructions || '');
    setDueDate(toDateTimeLocal(a.due_date));
    setCreateOpen(true);
  };

  const loadAssignments = useCallback(async () => {
    if (!activeSchool || !teacher) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const { data, error: fetchErr } = await sb
        .from('assignments')
        .select('*, class:classes(name, arm), subject:subjects(name)')
        .eq('school_id', activeSchool.id)
        .eq('teacher_id', teacher.id)
        .order('due_date', { ascending: false });
      if (fetchErr) throw fetchErr;

      const list = (data as Assignment[]) || [];
      setAssignments(list);

      if (list.length > 0) {
        const assignmentIds = list.map((a) => a.id);
        const classIds = Array.from(new Set(list.map((a) => a.class_id).filter(Boolean)));
        const [subsRes, stuRes] = await Promise.all([
          sb.from('assignment_submissions').select('assignment_id').in('assignment_id', assignmentIds),
          classIds.length > 0
            ? sb
                .from('students')
                .select('current_class_id')
                .eq('school_id', activeSchool.id)
                .eq('status', 'active')
                .in('current_class_id', classIds)
            : Promise.resolve({ data: [], error: null }),
        ]);

        const nextSubCounts: Record<string, number> = {};
        for (const row of (subsRes.data || []) as Array<{ assignment_id: string }>) {
          nextSubCounts[row.assignment_id] = (nextSubCounts[row.assignment_id] || 0) + 1;
        }
        const nextClassCounts: Record<string, number> = {};
        for (const row of (stuRes.data || []) as Array<{ current_class_id: string | null }>) {
          if (row.current_class_id) {
            nextClassCounts[row.current_class_id] = (nextClassCounts[row.current_class_id] || 0) + 1;
          }
        }
        setSubmissionCounts(nextSubCounts);
        setClassCounts(nextClassCounts);
      } else {
        setSubmissionCounts({});
        setClassCounts({});
      }

      if (classes.length > 0 && !classId) setClassId(classes[0].id);
      if (subjects.length > 0 && !subjectId) setSubjectId(subjects[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load homework right now.');
    } finally {
      setLoading(false);
    }
  }, [activeSchool, classId, classes, subjectId, subjects, teacher]);

  useEffect(() => {
    loadAssignments();
  }, [loadAssignments]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !teacher) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const payload = {
        class_id: classId,
        subject_id: subjectId,
        title: title.trim(),
        instructions: instructions.trim(),
        due_date: dueDate,
      };
      if (editingId) {
        const { error: updateErr } = await sb
          .from('assignments')
          .update(payload)
          .eq('id', editingId)
          .eq('school_id', activeSchool.id);
        if (updateErr) throw updateErr;
        notify('success', 'Homework updated', title.trim());
      } else {
        const { error: insertErr } = await sb.from('assignments').insert({
          school_id: activeSchool.id,
          teacher_id: teacher.id,
          term_id: currentTerm?.id || null,
          ...payload,
          max_score: 0,
          status: 'published',
        });
        if (insertErr) throw insertErr;
        notify('success', 'Homework published', title.trim());
      }
      setCreateOpen(false);
      setEditingId(null);
      setTitle('');
      setInstructions('');
      setDueDate('');
      await loadAssignments();
    } catch (err) {
      notify('error', editingId ? 'Failed to update homework' : 'Failed to create homework', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const openSubmissions = async (a: Assignment) => {
    setReviewAssignment(a);
    const sb = requireSupabase();
    const { data } = await sb
      .from('assignment_submissions')
      .select('*, student:students(first_name, last_name, admission_number)')
      .eq('assignment_id', a.id)
      .order('submitted_at', { ascending: false });
    setSubmissions((data as AssignmentSubmission[]) || []);
  };

  return (
    <div>
      <PageHeader
        title="Homework"
        subtitle="Post homework to inform parents. Parents tap Confirm done once their child finishes."
        helpId="teacher-homework"
        actions={
          <button
            type="button"
            disabled={classes.length === 0 || subjects.length === 0}
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>New Homework</span>
          </button>
        }
      />

      {error ? (
        <ErrorState message={error} onRetry={loadAssignments} />
      ) : loading ? (
        <SkeletonRows rows={4} cols={3} />
      ) : assignments.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No homework posted yet"
          description={
            classes.length === 0 || subjects.length === 0
              ? 'You need at least one class and subject assigned before posting homework. Ask your administrator to assign them.'
              : 'Post short homework tasks so parents can see what is due and tap Confirm done.'
          }
          steps={
            classes.length > 0 && subjects.length > 0
              ? [
                  'Pick the class, subject, and due date',
                  'Write clear instructions parents can follow at home',
                  'Track which families tapped Confirm done from this card',
                ]
              : undefined
          }
          helpId="teacher-homework"
          action={
            classes.length > 0 && subjects.length > 0 ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[44px] rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
              >
                New Homework
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {assignments.map((a) => {
            const cleanTitle = displayHomeworkTitle(a.title, a.subject?.name);
            const due = formatDueChip(a.due_date);
            const submitted = submissionCounts[a.id] ?? 0;
            const totalStudents = classCounts[a.class_id] ?? 0;
            const subLabel =
              totalStudents > 0
                ? `Done confirmations · ${submitted}/${totalStudents} done`
                : `Done confirmations · ${submitted} done`;
            return (
              <div key={a.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-brand">
                      {a.class ? `${a.class.name} ${a.class.arm}` : ''}
                      {a.subject?.name ? ` · ${a.subject.name}` : ''}
                    </p>
                    <h3 className="mt-1 text-base font-bold text-slate-900">{cleanTitle}</h3>
                  </div>
                  <StatusText tone={a.status === 'published' ? 'success' : 'neutral'} label={a.status} />
                </div>

                {a.instructions && (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">{a.instructions}</p>
                )}

                {due && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium tabular-nums ${
                        due.isOverdue
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span>{due.label}</span>
                      <span className={due.isOverdue ? 'text-red-600' : 'text-slate-500'}>· {due.relative}</span>
                    </span>
                  </div>
                )}

                <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => openSubmissions(a)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-100 tabular-nums"
                  >
                    {subLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(a)}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingId(null);
        }}
        title={editingId ? 'Edit Homework' : 'New Class Homework'}
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Class</label>
              <select value={classId} onChange={(e) => setClassId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} {c.arm}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Subject</label>
              <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
                {subjectsForClass(subjects, links, classId).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Title</label>
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fractions Worksheet 2" className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Instructions</label>
            <textarea required rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Due Date</label>
            <input type="datetime-local" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
          </div>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Parents will see this homework in their portal and can tap <span className="font-semibold text-slate-800">Confirm done</span> when completed.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setEditingId(null);
              }}
              className="min-h-[44px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="min-h-[44px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover">
              {saving ? (editingId ? 'Saving...' : 'Publishing...') : editingId ? 'Save Changes' : 'Publish Homework'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(reviewAssignment)}
        onClose={() => setReviewAssignment(null)}
        title={`Done Confirmations · ${reviewAssignment ? displayHomeworkTitle(reviewAssignment.title, reviewAssignment.subject?.name) : ''}`}
        subtitle="Parents who confirmed their child completed this homework."
        size="lg"
      >
        {submissions.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">No parent confirmations yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {submissions.map((sub) => (
              <div key={sub.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">
                    {sub.student?.first_name} {sub.student?.last_name}{' '}
                    {sub.student?.admission_number && (
                      <span className="font-mono font-normal text-slate-500">({sub.student.admission_number})</span>
                    )}
                  </p>
                  {sub.submitted_at && (
                    <p className="mt-0.5 text-[11px] text-slate-500">Confirmed {formatDateTime(sub.submitted_at)}</p>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Done</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

export function TeacherLessonsView({
  teacher,
  classes,
  subjects,
  links,
  initialSeed,
  onClearSeed,
}: {
  teacher: Teacher | null;
  classes: SchoolClass[];
  subjects: Subject[];
  links: Array<{ class_id: string; subject_id: string | null; teacher_id: string }>;
  initialSeed?: { classId: string; subjectId: string; timetableSlotId: string } | null;
  onClearSeed?: () => void;
}) {
  const { activeSchool, currentTerm } = useAuth();
  const { notify } = useToast();

  const [statusFilter, setStatusFilter] = useState<'draft' | 'submitted' | 'approved'>('draft');
  const [notes, setNotes] = useState<LessonNote[]>([]);
  const [timetableSlots, setTimetableSlots] = useState<
    Array<{ id: string; class_id: string; subject_id: string; day_of_week: number; period_index: number; start_time: string; end_time: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [savingMode, setSavingMode] = useState<'draft' | 'submitted' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LessonNote | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exitPromptOpen, setExitPromptOpen] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState<string>('');

  // Editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<'draft' | 'submitted' | 'approved' | null>(null);
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [timetableSlotId, setTimetableSlotId] = useState('');
  const [weekNumber, setWeekNumber] = useState(1);
  const [durationMinutes, setDurationMinutes] = useState(40);
  const [topic, setTopic] = useState('');
  const [objectives, setObjectives] = useState('');
  const [content, setContent] = useState('');
  const [resources, setResources] = useState('');
  const [assessment, setAssessment] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [existingMaterialUrl, setExistingMaterialUrl] = useState<string | null>(null);
  const [aiGenerated, setAiGenerated] = useState(false);
  const [aiReviewed, setAiReviewed] = useState(true);
  const [aiDirtyAfterGen, setAiDirtyAfterGen] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [lastReviewerComment, setLastReviewerComment] = useState<string | null>(null);

  const buildSnapshot = (vals: {
    classId: string;
    subjectId: string;
    timetableSlotId: string;
    weekNumber: number;
    durationMinutes: number;
    topic: string;
    objectives: string;
    content: string;
    resources: string;
    assessment: string;
    scheduledFor: string;
  }) => JSON.stringify(vals);

  const DAY_SHORT: Record<number, string> = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri' };

  useEffect(() => {
    if (editingId) return;
    const valid = subjectsForClass(subjects, links, classId);
    if (valid.length && !valid.some((s) => s.id === subjectId)) setSubjectId(valid[0].id);
  }, [classId, subjectId, subjects, links, editingId]);

  const loadNotes = useCallback(async () => {
    if (!activeSchool || !teacher) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const sb = requireSupabase();
      const [mineRes, ttRes] = await Promise.all([
        sb
          .from('lesson_notes')
          .select('*, class:classes(id, name, arm), subject:subjects(id, name)')
          .eq('school_id', activeSchool.id)
          .eq('teacher_id', teacher.id)
          .order('week_number', { ascending: false }),
        sb
          .from('timetable_slots')
          .select('id, class_id, subject_id, day_of_week, period_index, start_time, end_time')
          .eq('school_id', activeSchool.id)
          .eq('teacher_id', teacher.id)
          .order('day_of_week')
          .order('period_index'),
      ]);
      setNotes((mineRes.data as LessonNote[]) || []);
      setTimetableSlots(
        (ttRes.data as Array<{
          id: string;
          class_id: string;
          subject_id: string;
          day_of_week: number;
          period_index: number;
          start_time: string;
          end_time: string;
        }>) || []
      );

      if (classes.length > 0 && !classId) setClassId(classes[0].id);
      if (subjects.length > 0 && !subjectId) setSubjectId(subjects[0].id);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, classId, classes, subjectId, subjects, teacher]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const resetForm = useCallback(
    (seed?: { classId: string; subjectId: string; timetableSlotId: string }) => {
      const nextClassId = seed?.classId || classes[0]?.id || '';
      const nextSubjectId = seed?.subjectId || subjects[0]?.id || '';
      const nextSlotId = seed?.timetableSlotId || '';
      setEditingId(null);
      setEditingStatus(null);
      setClassId(nextClassId);
      setSubjectId(nextSubjectId);
      setTimetableSlotId(nextSlotId);
      setWeekNumber(1);
      setDurationMinutes(40);
      setTopic('');
      setObjectives('');
      setContent('');
      setResources('');
      setAssessment('');
      setScheduledFor('');
      setFile(null);
      setExistingMaterialUrl(null);
      setAiGenerated(false);
      setAiReviewed(true);
      setAiDirtyAfterGen(false);
      setLastReviewerComment(null);
      setInitialSnapshot(
        buildSnapshot({
          classId: nextClassId,
          subjectId: nextSubjectId,
          timetableSlotId: nextSlotId,
          weekNumber: 1,
          durationMinutes: 40,
          topic: '',
          objectives: '',
          content: '',
          resources: '',
          assessment: '',
          scheduledFor: '',
        })
      );
    },
    [classes, subjects]
  );

  const openEditPlan = useCallback((plan: LessonNote) => {
    setEditingId(plan.id);
    setEditingStatus((plan.status as 'draft' | 'submitted' | 'approved') || 'draft');
    setClassId(plan.class_id);
    setSubjectId(plan.subject_id);
    setTimetableSlotId(plan.timetable_slot_id || '');
    setWeekNumber(plan.week_number);
    setDurationMinutes(plan.duration_minutes || 40);
    setTopic(plan.topic);
    setObjectives(plan.objectives || '');
    setContent(plan.content || '');
    setResources(plan.resources || '');
    setAssessment(plan.assessment || '');
    setScheduledFor(plan.scheduled_for || '');
    setFile(null);
    setExistingMaterialUrl(plan.material_url);
    setAiGenerated(Boolean(plan.ai_generated));
    setAiReviewed(plan.ai_reviewed ?? true);
    setAiDirtyAfterGen(false);
    setLastReviewerComment(plan.reviewer_comment || null);
    setInitialSnapshot(
      buildSnapshot({
        classId: plan.class_id,
        subjectId: plan.subject_id,
        timetableSlotId: plan.timetable_slot_id || '',
        weekNumber: plan.week_number,
        durationMinutes: plan.duration_minutes || 40,
        topic: plan.topic,
        objectives: plan.objectives || '',
        content: plan.content || '',
        resources: plan.resources || '',
        assessment: plan.assessment || '',
        scheduledFor: plan.scheduled_for || '',
      })
    );
    setModalOpen(true);
  }, []);

  // Auto-open prefilled lesson plan modal when arriving from a timetable slot
  useEffect(() => {
    if (!initialSeed || loading) return;
    const existing = notes.find(
      (n) =>
        n.timetable_slot_id === initialSeed.timetableSlotId ||
        (n.class_id === initialSeed.classId && n.subject_id === initialSeed.subjectId)
    );
    if (existing && existing.timetable_slot_id === initialSeed.timetableSlotId) {
      openEditPlan(existing);
    } else {
      resetForm(initialSeed);
      setModalOpen(true);
    }
    onClearSeed?.();
  }, [initialSeed, loading, notes, onClearSeed, openEditPlan, resetForm]);

  const markContentEdited = () => {
    if (aiGenerated) setAiDirtyAfterGen(true);
  };

  const handleGenerateDraft = async () => {
    if (!activeSchool) return;
    if (!topic.trim()) {
      notify('info', 'Enter a topic first', 'Add the lesson topic so the AI draft matches what you are teaching.');
      return;
    }
    const cls = classes.find((c) => c.id === classId);
    const subj = subjects.find((s) => s.id === subjectId);
    setAiBusy('all');
    try {
      const { generateLessonPlanDraft } = await import('../../lib/aiClient');
      const draft = await generateLessonPlanDraft({
        schoolId: activeSchool.id,
        className: cls ? `${cls.name} ${cls.arm}`.trim() : 'Class',
        subject: subj?.name || 'Subject',
        topic: topic.trim(),
        durationMinutes,
        weekNumber,
      });
      setObjectives(draft.objectives);
      setContent(draft.content);
      setResources(draft.resources);
      setAssessment(draft.assessment);
      setAiGenerated(true);
      setAiReviewed(false);
      setAiDirtyAfterGen(false);
      notify('success', 'AI draft ready', 'Review and edit the sections before submitting.');
    } catch (err) {
      notify('error', 'AI draft unavailable', err instanceof Error ? err.message : undefined);
    } finally {
      setAiBusy(null);
    }
  };

  const handleRegenerateSection = async (section: 'objectives' | 'content' | 'resources' | 'assessment') => {
    if (!activeSchool) return;
    if (!topic.trim()) {
      notify('info', 'Enter a topic first');
      return;
    }
    const cls = classes.find((c) => c.id === classId);
    const subj = subjects.find((s) => s.id === subjectId);
    setAiBusy(section);
    try {
      const { regenerateLessonPlanSection } = await import('../../lib/aiClient');
      const text = await regenerateLessonPlanSection({
        schoolId: activeSchool.id,
        className: cls ? `${cls.name} ${cls.arm}`.trim() : 'Class',
        subject: subj?.name || 'Subject',
        topic: topic.trim(),
        durationMinutes,
        weekNumber,
        section,
        existingPlan: { objectives, content, resources, assessment },
      });
      if (section === 'objectives') setObjectives(text);
      if (section === 'content') setContent(text);
      if (section === 'resources') setResources(text);
      if (section === 'assessment') setAssessment(text);
      setAiGenerated(true);
      setAiReviewed(false);
      setAiDirtyAfterGen(false);
      notify('success', 'Section updated', 'Please review before saving.');
    } catch (err) {
      notify('error', 'Could not regenerate section', err instanceof Error ? err.message : undefined);
    } finally {
      setAiBusy(null);
    }
  };

  const handleSavePlan = async (status: 'draft' | 'submitted') => {
    if (!activeSchool || !teacher) return;
    if (!topic.trim() || !content.trim()) {
      notify('error', 'Topic and content are required');
      return;
    }
    setSavingMode(status);
    try {
      const sb = requireSupabase();
      let materialUrl: string | null = existingMaterialUrl;
      if (file) {
        const path = `${activeSchool.id}/${teacher.id}-${Date.now()}-${file.name}`;
        const { error: upErr } = await sb.storage.from('lesson-materials').upload(path, file);
        if (upErr) throw upErr;
        materialUrl = path;
      }

      const finalAiReviewed = aiGenerated ? aiReviewed || aiDirtyAfterGen : true;
      const payload = {
        school_id: activeSchool.id,
        teacher_id: teacher.id,
        class_id: classId,
        subject_id: subjectId,
        term_id: currentTerm?.id || null,
        week_number: weekNumber,
        duration_minutes: durationMinutes,
        topic: topic.trim(),
        objectives: objectives.trim() || null,
        content: content.trim(),
        resources: resources.trim() || null,
        assessment: assessment.trim() || null,
        material_url: materialUrl,
        scheduled_for: scheduledFor || null,
        timetable_slot_id: timetableSlotId || null,
        status,
        ai_generated: aiGenerated,
        ai_reviewed: finalAiReviewed,
      };

      const { error } = editingId
        ? await sb.from('lesson_notes').update(payload).eq('id', editingId)
        : await sb.from('lesson_notes').insert(payload);

      if (error) {
        if (/duration_minutes|resources|assessment|status|ai_generated|timetable_slot_id/i.test(error.message || '')) {
          const fallbackPayload = {
            school_id: activeSchool.id,
            teacher_id: teacher.id,
            class_id: classId,
            subject_id: subjectId,
            term_id: currentTerm?.id || null,
            week_number: weekNumber,
            topic: topic.trim(),
            objectives: objectives.trim() || null,
            content: content.trim(),
            material_url: materialUrl,
            scheduled_for: scheduledFor || null,
          };
          const fb = editingId
            ? await sb.from('lesson_notes').update(fallbackPayload).eq('id', editingId)
            : await sb.from('lesson_notes').insert(fallbackPayload);
          if (fb.error) throw fb.error;
        } else {
          throw error;
        }
      }

      const successTitle =
        status === 'submitted'
          ? editingStatus === 'submitted'
            ? 'Lesson plan updated'
            : editingStatus === 'approved'
              ? 'Updated lesson plan resubmitted'
              : 'Lesson plan submitted for approval'
          : 'Lesson plan draft saved';
      notify('success', successTitle, topic.trim());
      setModalOpen(false);
      setExitPromptOpen(false);
      setStatusFilter(status);
      resetForm();
      await loadNotes();
    } catch (err) {
      notify('error', 'Failed to save lesson plan', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingMode(null);
    }
  };

  const handleDeleteDraft = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('lesson_notes').delete().eq('id', deleteTarget.id);
      if (error) throw error;
      notify('success', 'Draft deleted', deleteTarget.topic);
      setDeleteTarget(null);
      await loadNotes();
    } catch (err) {
      notify('error', 'Could not delete draft', err instanceof Error ? err.message : undefined);
    } finally {
      setDeleting(false);
    }
  };

  const currentSnapshot = buildSnapshot({
    classId,
    subjectId,
    timetableSlotId,
    weekNumber,
    durationMinutes,
    topic,
    objectives,
    content,
    resources,
    assessment,
    scheduledFor,
  });
  const hasUnsavedChanges =
    modalOpen && (currentSnapshot !== initialSnapshot || file !== null);

  const requestCloseModal = () => {
    if (savingMode !== null) return;
    if (hasUnsavedChanges) {
      setExitPromptOpen(true);
    } else {
      setModalOpen(false);
    }
  };

  const handleDownloadMaterial = async (path: string) => {
    const sb = requireSupabase();
    const { data, error } = await sb.storage.from('lesson-materials').createSignedUrl(path, 120);
    if (error || !data?.signedUrl) {
      notify('error', 'Could not open file', error?.message);
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const statusMeta = (st?: string) => {
    if (st === 'approved') return { label: 'Approved', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' };
    if (st === 'submitted') return { label: 'Submitted', cls: 'border-amber-200 bg-amber-50 text-amber-800' };
    return { label: 'Draft', cls: 'border-slate-200 bg-slate-100 text-slate-700' };
  };

  const draftCount = notes.filter((n) => (n.status || 'draft') === 'draft').length;
  const submittedCount = notes.filter((n) => n.status === 'submitted').length;
  const approvedCount = notes.filter((n) => n.status === 'approved').length;
  const filteredNotes = notes.filter((n) => (n.status || 'draft') === statusFilter);
  const matchingSlots = timetableSlots.filter((s) => s.class_id === classId && s.subject_id === subjectId);

  const showAiBanner = aiGenerated && !aiReviewed && !aiDirtyAfterGen;

  return (
    <div>
      <PageHeader
        title="Lesson Plans"
        subtitle="Draft weekly lesson plans aligned to the Nigerian NERDC curriculum, link them to timetable periods, and submit for approval."
        actions={
          <button
            type="button"
            disabled={classes.length === 0 || subjects.length === 0}
            onClick={() => {
              resetForm();
              setModalOpen(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>New Lesson Plan</span>
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'draft' as const, label: `Draft (${draftCount})` },
            { id: 'submitted' as const, label: `Submitted (${submittedCount})` },
            { id: 'approved' as const, label: `Approved (${approvedCount})` },
          ]).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold ${
                statusFilter === opt.id
                  ? 'border-brand bg-brand text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonRows rows={4} cols={3} />
      ) : filteredNotes.length === 0 ? (
        <EmptyState
          icon={BookText}
          title="No lesson plans yet"
          description="Create weekly lesson plans manually or click Generate Draft with AI to start faster."
          action={
            classes.length > 0 && subjects.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setModalOpen(true);
                }}
                className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
              >
                New Lesson Plan
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredNotes.map((n) => {
            const sm = statusMeta(n.status);
            return (
              <div key={n.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-brand">
                      Week {n.week_number} · {n.class ? `${n.class.name} ${n.class.arm}` : ''} · {n.subject?.name}
                    </p>
                    <h3 className="mt-1 text-base font-bold text-slate-900">{n.topic}</h3>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {n.duration_minutes || 40} mins
                      {n.scheduled_for ? ` · ${n.scheduled_for}` : ''}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${sm.cls}`}>
                    {sm.label}
                  </span>
                </div>

                {n.ai_generated && !n.ai_reviewed && (
                  <p className="mt-2 inline-flex w-fit items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                    <span>AI generated, please review</span>
                  </p>
                )}

                {n.objectives && (
                  <p className="mt-2 line-clamp-2 text-xs text-slate-500">
                    <strong className="text-slate-700">Objectives:</strong> {n.objectives}
                  </p>
                )}
                <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                  {n.content}
                </p>

                {n.reviewer_comment && (
                  <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-900">
                    <strong>Reviewer comment:</strong> {n.reviewer_comment}
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  {n.material_url ? (
                    <button
                      type="button"
                      onClick={() => handleDownloadMaterial(n.material_url!)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Material</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-2">
                    {(n.status === 'draft' || !n.status) && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(n)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditPlan(n)}
                      className="min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {n.status === 'approved' ? 'View / Edit' : 'Edit Plan'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Lesson Plan Modal */}
      <Modal
        open={modalOpen}
        onClose={requestCloseModal}
        title={editingId ? 'Edit Lesson Plan' : 'New Lesson Plan'}
        subtitle="Fill in the topic and optionally generate a Nigerian NERDC-aligned draft with AI."
        size="lg"
      >
        <div className="space-y-3.5 text-xs">
          {lastReviewerComment && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-blue-900">
              <strong>Reviewer comment:</strong> {lastReviewerComment}
            </div>
          )}

          {showAiBanner && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-950">
              <span className="font-semibold">AI generated, please review — edit any section before saving to confirm.</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="block font-medium text-slate-700">Class</label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700">Subject</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm"
              >
                {subjectsForClass(subjects, links, classId).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700">Week #</label>
              <input
                type="number"
                min={1}
                max={15}
                value={weekNumber}
                onChange={(e) => setWeekNumber(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Duration (mins)</label>
              <input
                type="number"
                min={15}
                max={180}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(15, Number(e.target.value) || 40))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">Topic *</label>
              <input
                type="text"
                required
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Introduction to Algebraic Expressions"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Scheduled Date</label>
              <input
                type="date"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <label className="flex flex-1 flex-wrap items-center gap-2 font-medium text-slate-700">
              <span>Linked Timetable Period:</span>
              <select
                value={timetableSlotId}
                onChange={(e) => setTimetableSlotId(e.target.value)}
                className="min-h-[36px] min-w-[180px] rounded-md border border-slate-200 bg-white px-2 text-xs"
              >
                <option value="">None</option>
                {matchingSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {DAY_SHORT[slot.day_of_week] || `Day ${slot.day_of_week}`} P{slot.period_index} ({slot.start_time}–{slot.end_time})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={aiBusy !== null}
              onClick={handleGenerateDraft}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-3.5 text-xs font-semibold text-brand hover:bg-brand/10 disabled:opacity-50"
            >
              <span className="font-semibold">
                {aiBusy === 'all' ? 'Generating draft...' : 'Generate Draft with AI'}
              </span>
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="font-medium text-slate-700">Learning Objectives</label>
              <button
                type="button"
                disabled={aiBusy !== null}
                onClick={() => handleRegenerateSection('objectives')}
                className="text-[11px] font-semibold text-brand hover:underline disabled:opacity-50"
              >
                {aiBusy === 'objectives' ? 'Regenerating...' : 'Regenerate'}
              </button>
            </div>
            <textarea
              rows={2}
              value={objectives}
              onChange={(e) => {
                setObjectives(e.target.value);
                markContentEdited();
              }}
              placeholder="By the end of the lesson, students should be able to..."
              className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="font-medium text-slate-700">Lesson Content & Activities *</label>
              <button
                type="button"
                disabled={aiBusy !== null}
                onClick={() => handleRegenerateSection('content')}
                className="text-[11px] font-semibold text-brand hover:underline disabled:opacity-50"
              >
                {aiBusy === 'content' ? 'Regenerating...' : 'Regenerate'}
              </button>
            </div>
            <textarea
              required
              rows={5}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                markContentEdited();
              }}
              placeholder="Step-by-step introduction, explanation, teacher & student activities..."
              className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label className="font-medium text-slate-700">Teaching Resources</label>
                <button
                  type="button"
                  disabled={aiBusy !== null}
                  onClick={() => handleRegenerateSection('resources')}
                  className="text-[11px] font-semibold text-brand hover:underline disabled:opacity-50"
                >
                  {aiBusy === 'resources' ? 'Regenerating...' : 'Regenerate'}
                </button>
              </div>
              <textarea
                rows={2}
                value={resources}
                onChange={(e) => {
                  setResources(e.target.value);
                  markContentEdited();
                }}
                placeholder="Charts, textbooks, chalkboard, flashcards..."
                className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"
              />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="font-medium text-slate-700">Assessment / Evaluation</label>
                <button
                  type="button"
                  disabled={aiBusy !== null}
                  onClick={() => handleRegenerateSection('assessment')}
                  className="text-[11px] font-semibold text-brand hover:underline disabled:opacity-50"
                >
                  {aiBusy === 'assessment' ? 'Regenerating...' : 'Regenerate'}
                </button>
              </div>
              <textarea
                rows={2}
                value={assessment}
                onChange={(e) => {
                  setAssessment(e.target.value);
                  markContentEdited();
                }}
                placeholder="Classwork questions, exit ticket, homework..."
                className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <Upload className="h-3.5 w-3.5" />
              <span>Attach PDF / Document (optional)</span>
            </label>
            <input
              type="file"
              accept=".pdf,.doc,.docx,image/png,image/jpeg"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1 block w-full text-xs text-slate-600"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={requestCloseModal}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingMode !== null}
              onClick={() => handleSavePlan('draft')}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {savingMode === 'draft'
                ? 'Saving...'
                : editingStatus === 'submitted' || editingStatus === 'approved'
                  ? 'Save as Draft'
                  : 'Save Draft'}
            </button>
            <button
              type="button"
              disabled={savingMode !== null}
              onClick={() => handleSavePlan('submitted')}
              className="min-h-[40px] rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {savingMode === 'submitted'
                ? editingStatus === 'submitted'
                  ? 'Updating...'
                  : 'Submitting...'
                : editingStatus === 'submitted'
                  ? 'Update Plan'
                  : editingStatus === 'approved'
                    ? 'Save & Resubmit'
                    : 'Submit for Approval'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Unsaved draft prompt */}
      <Modal
        open={exitPromptOpen}
        onClose={() => setExitPromptOpen(false)}
        title="Save this lesson plan draft?"
        subtitle="You have unsaved changes. Save as a draft before leaving, or discard them."
        size="sm"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => setExitPromptOpen(false)}
            className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Keep editing
          </button>
          <button
            type="button"
            onClick={() => {
              setExitPromptOpen(false);
              setModalOpen(false);
              resetForm();
            }}
            className="min-h-[40px] rounded-lg border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={savingMode !== null}
            onClick={async () => {
              if (!topic.trim() || !content.trim()) {
                setExitPromptOpen(false);
                notify('info', 'Add topic and content first', 'Both Topic and Lesson Content are needed to save a draft.');
                return;
              }
              await handleSavePlan('draft');
            }}
            className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
          >
            {savingMode === 'draft' ? 'Saving...' : 'Save draft'}
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteDraft()}
        loading={deleting}
        title="Delete draft lesson plan?"
        message={`Delete "${deleteTarget?.topic || 'this draft'}"? This cannot be undone.`}
        confirmLabel="Delete draft"
        destructive
      />
    </div>
  );
}
