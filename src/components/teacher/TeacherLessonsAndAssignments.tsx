import { subjectsForClass } from '../../lib/scope';
import React, { useCallback, useEffect, useState } from 'react';
import { BookText, NotebookPen, Pencil, Plus, Sparkles } from 'lucide-react';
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
import { StickyAction } from '../layout/Band';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { Chips } from '../ui/Chips';
import { List, ListRow } from '../ui/ListRow';
import { Avatar, ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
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
  const [submissions, setSubmissions] = useState<AssignmentSubmission[] | null>(null);
  const [showAll, setShowAll] = useState(false);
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
        notify('success', 'Homework saved');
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
        notify('success', 'Homework given', 'Parents of this class can see it now.');
      }
      setCreateOpen(false);
      setEditingId(null);
      setTitle('');
      setInstructions('');
      setDueDate('');
      await loadAssignments();
    } catch (err) {
      notify('error', 'Homework not saved', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const openSubmissions = async (a: Assignment) => {
    setReviewAssignment(a);
    setSubmissions(null);
    const sb = requireSupabase();
    const { data } = await sb
      .from('assignment_submissions')
      .select('*, student:students(first_name, last_name, admission_number)')
      .eq('assignment_id', a.id)
      .order('submitted_at', { ascending: false });
    setSubmissions((data as AssignmentSubmission[]) || []);
  };

  const canPost = classes.length > 0 && subjects.length > 0;
  const addButton = canPost && !error && !loading && (
    <button type="button" onClick={openCreateModal} className={btnMain}>
      <Plus className="h-5 w-5" />
      Give homework
    </button>
  );
  const row = (a: Assignment) => {
    const due = formatDueChip(a.due_date);
    const total = classCounts[a.class_id] ?? 0;
    const done = submissionCounts[a.id] ?? 0;
    return (
      <ListRow
        key={a.id}
        icon={NotebookPen}
        title={displayHomeworkTitle(a.title, a.subject?.name)}
        detail={
          <>
            {[a.class ? `${a.class.name} ${a.class.arm}`.trim() : '', a.subject?.name].filter(Boolean).join(', ')}
            {due && <span className="block">{due.isOverdue ? due.label : `${due.label}, ${due.relative}`}</span>}
          </>
        }
        side={total > 0 ? `${done} of ${total} done` : `${done} done`}
        sideTone={total > 0 && done >= total ? 'good' : 'neutral'}
        onClick={() => void openSubmissions(a)}
      />
    );
  };
  const current = assignments.filter((a) => !formatDueChip(a.due_date)?.isOverdue).reverse();
  const earlier = assignments.filter((a) => formatDueChip(a.due_date)?.isOverdue);

  return (
    <div>
      <PageHeader title="Homework" barActions={null} actions={addButton} />

      {error ? (
        <ErrorState message={error} onRetry={loadAssignments} />
      ) : loading ? (
        <SkeletonRows rows={4} cols={3} />
      ) : assignments.length === 0 ? (
        <EmptyState
          icon={NotebookPen}
          title="No homework yet"
          description={
            canPost
              ? 'Give homework and the parents of that class see it at once. They tap Done when their child finishes.'
              : 'Ask the school office to give you your classes and subjects. Then you can give homework here.'
          }
          helpId="teacher-homework"
        />
      ) : (
        <div className="space-y-9">
          {current.length > 0 && (
            <section>
              <h2 className="text-lg font-bold">Not due yet</h2>
              <List columns>{current.map(row)}</List>
            </section>
          )}
          {earlier.length > 0 && (
            <section>
              <h2 className="text-lg font-bold">Past homework</h2>
              <List columns>{(showAll ? earlier : earlier.slice(0, 10)).map(row)}</List>
              {earlier.length > 10 && (
                <button type="button" onClick={() => setShowAll((v) => !v)} className={textLink}>
                  {showAll ? 'Show fewer' : `See all ${earlier.length}`}
                </button>
              )}
            </section>
          )}
        </div>
      )}
      {addButton && <StickyAction>{addButton}</StickyAction>}

      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingId(null);
        }}
        title={editingId ? 'Change homework' : 'Give homework'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="label block">
              Class
              <select value={classId} onChange={(e) => setClassId(e.target.value)} className="field mt-1.5">
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </label>
            <label className="label block">
              Subject
              <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="field mt-1.5">
                {subjectsForClass(subjects, links, classId).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="label block">
            Title
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example, Fractions" className="field mt-1.5" />
          </label>
          <label className="label block">
            What should they do?
            <textarea required rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="For example, page 24, questions 1 to 10" className="field mt-1.5" />
          </label>
          <label className="label block">
            When is it due?
            <input type="datetime-local" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="field mt-1.5" />
          </label>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Saving...' : editingId ? 'Save changes' : 'Give homework'}
          </button>
          {!editingId && <p className="text-center text-sm text-slate-600">Parents of this class will see it.</p>}
        </form>
      </Modal>

      <Modal
        open={Boolean(reviewAssignment)}
        onClose={() => setReviewAssignment(null)}
        title={reviewAssignment ? displayHomeworkTitle(reviewAssignment.title, reviewAssignment.subject?.name) : ''}
        subtitle={
          reviewAssignment
            ? [
                reviewAssignment.class ? `${reviewAssignment.class.name} ${reviewAssignment.class.arm}`.trim() : '',
                reviewAssignment.subject?.name,
                formatDueChip(reviewAssignment.due_date)?.label,
              ]
                .filter(Boolean)
                .join(', ')
            : undefined
        }
      >
        {reviewAssignment && (
          <div className="space-y-5">
            {reviewAssignment.instructions && <p className="whitespace-pre-wrap">{reviewAssignment.instructions}</p>}
            <button
              type="button"
              onClick={() => {
                const a = reviewAssignment;
                setReviewAssignment(null);
                openEditModal(a);
              }}
              className={`${btnPlain} w-full`}
            >
              <Pencil className="h-5 w-5" />
              Change this homework
            </button>
            <section>
              <h3 className="text-base font-bold">Done</h3>
              {submissions === null ? (
                <p className="text-sm text-slate-600">Loading...</p>
              ) : submissions.length === 0 ? (
                <p className="text-sm text-slate-600">No parent has said it is done yet.</p>
              ) : (
                <List>
                  {submissions.map((sub) => {
                    const name = `${sub.student?.first_name ?? ''} ${sub.student?.last_name ?? ''}`.trim();
                    return (
                      <ListRow
                        key={sub.id}
                        lead={<Avatar name={name} />}
                        title={name}
                        detail={sub.submitted_at ? formatDateTime(sub.submitted_at) : undefined}
                        side="Done"
                        sideTone="good"
                      />
                    );
                  })}
                </List>
              )}
            </section>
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
      notify('info', 'Type the topic first');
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
      notify('success', 'The plan is written', 'Read it and correct it before you send it.');
    } catch (err) {
      notify('error', 'AI could not write it', err instanceof Error ? err.message : undefined);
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
      notify('success', 'Written again', 'Read it before you save.');
    } catch (err) {
      notify('error', 'AI could not write it', err instanceof Error ? err.message : undefined);
    } finally {
      setAiBusy(null);
    }
  };

  const handleSavePlan = async (status: 'draft' | 'submitted') => {
    if (!activeSchool || !teacher) return;
    if (!topic.trim() || !content.trim()) {
      notify('error', 'Not finished yet', 'Add the topic and what happens in the lesson.');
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
            ? 'Lesson plan saved'
            : editingStatus === 'approved'
              ? 'Lesson plan sent again'
              : 'Lesson plan sent to the school'
          : 'Lesson plan saved';
      notify('success', successTitle, topic.trim());
      setModalOpen(false);
      setExitPromptOpen(false);
      setStatusFilter(status);
      resetForm();
      await loadNotes();
    } catch (err) {
      notify('error', 'Lesson plan not saved', err instanceof Error ? err.message : undefined);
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
      notify('success', 'Lesson plan deleted');
      setDeleteTarget(null);
      await loadNotes();
    } catch (err) {
      notify('error', 'Could not delete it', err instanceof Error ? err.message : undefined);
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

  const draftCount = notes.filter((n) => (n.status || 'draft') === 'draft').length;
  const submittedCount = notes.filter((n) => n.status === 'submitted').length;
  const approvedCount = notes.filter((n) => n.status === 'approved').length;
  const filteredNotes = notes.filter((n) => (n.status || 'draft') === statusFilter);
  const matchingSlots = timetableSlots.filter((s) => s.class_id === classId && s.subject_id === subjectId);

  const showAiBanner = aiGenerated && !aiReviewed && !aiDirtyAfterGen;

  const canWrite = classes.length > 0 && subjects.length > 0;
  const addButton = canWrite && (
    <button
      type="button"
      onClick={() => {
        resetForm();
        setModalOpen(true);
      }}
      className={btnMain}
    >
      <Plus className="h-5 w-5" />
      Write a lesson plan
    </button>
  );
  const EMPTY_TEXT = {
    draft: ['No plans in progress', 'Plans you save but do not send stay here.'],
    submitted: ['Nothing waiting', 'Plans you send to the school stay here until they are approved.'],
    approved: ['No approved plans yet', 'Plans the school approves show here.'],
  }[statusFilter];
  const againLink = (section: 'objectives' | 'content' | 'resources' | 'assessment') =>
    aiGenerated ? (
      <button type="button" disabled={aiBusy !== null} onClick={() => handleRegenerateSection(section)} className={`${textLink} text-sm disabled:opacity-50`}>
        {aiBusy === section ? 'Writing...' : 'Write again'}
      </button>
    ) : null;
  const section = (
    id: 'objectives' | 'content' | 'resources' | 'assessment',
    label: string,
    value: string,
    set: (v: string) => void,
    placeholder: string,
    rows: number
  ) => (
    <div>
      <div className="flex min-h-[28px] items-center justify-between gap-3">
        <label htmlFor={`plan-${id}`} className="label">
          {label}
        </label>
        {againLink(id)}
      </div>
      <textarea
        id={`plan-${id}`}
        rows={rows}
        value={value}
        onChange={(e) => {
          set(e.target.value);
          markContentEdited();
        }}
        placeholder={placeholder}
        className="field mt-1.5"
      />
    </div>
  );

  return (
    <div>
      <PageHeader title="Lesson plans" barActions={null} actions={addButton} />
      <div className="mb-5">
        <Chips
          label="Lesson plans"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { id: 'draft', label: draftCount ? `Not sent, ${draftCount}` : 'Not sent' },
            { id: 'submitted', label: submittedCount ? `Waiting, ${submittedCount}` : 'Waiting' },
            { id: 'approved', label: approvedCount ? `Approved, ${approvedCount}` : 'Approved' },
          ]}
        />
      </div>

      {loading ? (
        <SkeletonRows rows={4} cols={3} />
      ) : filteredNotes.length === 0 ? (
        <EmptyState
          icon={BookText}
          title={EMPTY_TEXT[0]}
          description={canWrite ? EMPTY_TEXT[1] : 'Ask the school office to give you your classes and subjects first.'}
        />
      ) : (
        <List columns>
          {filteredNotes.map((n) => (
            <ListRow
              key={n.id}
              icon={BookText}
              title={n.topic}
              detail={
                <>
                  {[n.class ? `${n.class.name} ${n.class.arm}`.trim() : '', n.subject?.name, `week ${n.week_number}`].filter(Boolean).join(', ')}
                  {n.reviewer_comment && <span className="block font-semibold text-slate-900">The school wrote: {n.reviewer_comment}</span>}
                </>
              }
              side={n.ai_generated && !n.ai_reviewed ? 'Read it first' : undefined}
              sideTone="warn"
              onClick={() => openEditPlan(n)}
            />
          ))}
        </List>
      )}
      {addButton && <StickyAction>{addButton}</StickyAction>}

      <Modal open={modalOpen} onClose={requestCloseModal} title={editingId ? 'Lesson plan' : 'Write a lesson plan'} size="lg">
        <div className="space-y-4">
          {lastReviewerComment && (
            <div className="rounded-xl bg-slate-100 p-4">
              <p className="text-sm text-slate-600">The school wrote</p>
              <p>{lastReviewerComment}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="label block">
              Class
              <select value={classId} onChange={(e) => setClassId(e.target.value)} className="field mt-1.5">
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </label>
            <label className="label block">
              Subject
              <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="field mt-1.5">
                {subjectsForClass(subjects, links, classId).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="label block">
              Week
              <input
                type="number"
                min={1}
                max={15}
                value={weekNumber}
                onChange={(e) => setWeekNumber(Math.max(1, Number(e.target.value) || 1))}
                className="field mt-1.5"
              />
            </label>
            <label className="label block">
              Minutes
              <input
                type="number"
                min={15}
                max={180}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(15, Number(e.target.value) || 40))}
                className="field mt-1.5"
              />
            </label>
          </div>
          <label className="label block">
            Topic
            <input
              type="text"
              required
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="For example, Adding fractions"
              className="field mt-1.5"
            />
          </label>
          <div>
            <button type="button" disabled={aiBusy !== null} onClick={handleGenerateDraft} className={`${btnPlain} w-full`}>
              <Sparkles className="h-5 w-5" />
              {aiBusy === 'all' ? 'Writing...' : 'Write it for me with AI'}
            </button>
            <p className="mt-2 text-sm text-slate-600">
              {showAiBanner ? 'AI wrote this. Read it and correct it before you send it.' : 'Type the topic first. You can change everything after.'}
            </p>
          </div>
          {section('objectives', 'What will they learn?', objectives, setObjectives, 'After this lesson, students can...', 2)}
          {section('content', 'What happens in the lesson?', content, setContent, 'How you start, what you explain, what students do', 5)}
          {section('resources', 'What do you need?', resources, setResources, 'Textbook, charts, chalkboard', 2)}
          {section('assessment', 'How will you check they understood?', assessment, setAssessment, 'Classwork questions or homework', 2)}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="label block">
              Date
              <input type="date" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} className="field mt-1.5" />
            </label>
            <label className="label block">
              Period on your timetable
              <select value={timetableSlotId} onChange={(e) => setTimetableSlotId(e.target.value)} className="field mt-1.5">
                <option value="">None</option>
                {matchingSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {DAY_SHORT[slot.day_of_week] || `Day ${slot.day_of_week}`}, {slot.start_time.slice(0, 5)} to {slot.end_time.slice(0, 5)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="label block">
            Add a file (PDF, Word or picture)
            <input
              type="file"
              accept=".pdf,.doc,.docx,image/png,image/jpeg"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1.5 block w-full text-sm text-slate-600 file:mr-3 file:min-h-[44px] file:rounded-xl file:border-0 file:bg-slate-100 file:px-4 file:font-bold file:text-slate-900"
            />
          </label>
          {existingMaterialUrl && !file && (
            <button type="button" onClick={() => void handleDownloadMaterial(existingMaterialUrl)} className={textLink}>
              Open the file you added
            </button>
          )}

          <div className="grid gap-2.5 border-t border-slate-200 pt-4 sm:grid-cols-2">
            <button type="button" disabled={savingMode !== null} onClick={() => handleSavePlan('submitted')} className="btn-main sm:order-last">
              {savingMode === 'submitted'
                ? 'Sending...'
                : editingStatus === 'submitted'
                ? 'Save changes'
                : editingStatus === 'approved'
                ? 'Save and send again'
                : 'Send to the school'}
            </button>
            <button type="button" disabled={savingMode !== null} onClick={() => handleSavePlan('draft')} className="btn-plain">
              {savingMode === 'draft' ? 'Saving...' : editingStatus === 'submitted' || editingStatus === 'approved' ? 'Take back and save' : 'Save for later'}
            </button>
          </div>
          {editingId && editingStatus === 'draft' && (
            <button
              type="button"
              onClick={() => {
                const plan = notes.find((n) => n.id === editingId);
                setModalOpen(false);
                if (plan) setDeleteTarget(plan);
              }}
              className="min-h-[44px] text-sm font-bold text-red-700 underline underline-offset-4"
            >
              Delete this plan
            </button>
          )}
        </div>
      </Modal>

      <Modal open={exitPromptOpen} onClose={() => setExitPromptOpen(false)} title="Save this lesson plan?" size="sm">
        <div className="grid gap-2.5">
          <button
            type="button"
            disabled={savingMode !== null}
            onClick={async () => {
              if (!topic.trim() || !content.trim()) {
                setExitPromptOpen(false);
                notify('info', 'Not finished yet', 'Add the topic and what happens in the lesson, then save.');
                return;
              }
              await handleSavePlan('draft');
            }}
            className="btn-main"
          >
            {savingMode === 'draft' ? 'Saving...' : 'Save for later'}
          </button>
          <button type="button" onClick={() => setExitPromptOpen(false)} className="btn-plain">
            Keep writing
          </button>
          <button
            type="button"
            onClick={() => {
              setExitPromptOpen(false);
              setModalOpen(false);
              resetForm();
            }}
            className="btn-plain btn-red"
          >
            Do not save
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteDraft()}
        loading={deleting}
        title="Delete this plan?"
        message={`"${deleteTarget?.topic || 'This plan'}" will be deleted. You cannot get it back.`}
        confirmLabel="Delete"
        destructive
      />
    </div>
  );
}
