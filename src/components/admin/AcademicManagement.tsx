import { examsForTerm, subjectsForClass } from '../../lib/scope';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Award, CheckCircle2, Eye, FileText, Plus, Printer, RotateCcw, Save, Send } from 'lucide-react';
import { useAuth, useSchool } from '../../context/AuthContext';
import { calculateGrade, formatDateTime } from '../../lib/formatters';
import { LEVEL_LABELS, type LevelKey } from '../../lib/school';
import {
  cellTotal,
  clearLocalScoreDraft,
  formatDraftSavedTime,
  formatScoreInput,
  hasAnyScore,
  loadLocalScoreDraftEntry,
  parseScoreInput,
  saveLocalScoreDraft,
  scoreDraftStorageKey,
  summarizeScores,
  type ScoreDraftCell,
} from '../../lib/scoreDrafts';
import { requireSupabase } from '../../lib/supabase';
import type {
  AcademicSession,
  Examination,
  ReportCard,
  SchoolClass,
  Student,
  StudentScore,
  Subject,
  Teacher,
  Term,
} from '../../types/database';
import { useStickyBarOffset, useUnsavedChangesWarning } from '../shared/AttendanceTools';
import { buildReportCardPdf, downloadPdfFile } from '../../lib/sharePdf';
import { BatchReportCardsModal, ReportCardModal, ReportSheetContent, type BatchReportItem } from '../shared/PrintViews';
import { ClassResultsSheet, type ClassResultSubmissionRow } from '../teacher/ClassResultsPage';
import { ConfirmDialog, EmptyState, Modal, PageHeader, ResponsiveTable, SkeletonRows, StatusText } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

export function AcademicManagement({ onNavigate }: { onNavigate?: (tab: string) => void } = {}) {
  const { activeSchool, settings, currentAcademicSession, currentTerm, refreshWorkspace, user } = useAuth();
  const { meta } = useSchool();
  const { notify } = useToast();

  const [tab, setTab] = useState<'exams' | 'scores' | 'reports' | 'subjects' | 'sessions'>('exams');
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [links, setLinks] = useState<Array<{ class_id: string; subject_id: string | null; teacher_id: string }>>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [reportCards, setReportCards] = useState<ReportCard[]>([]);
  const [submissions, setSubmissions] = useState<ClassResultSubmissionRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Score entry state
  const [scoreExamId, setScoreExamId] = useState('');
  const [scoreClassId, setScoreClassId] = useState('');
  const [scoreSubjectId, setScoreSubjectId] = useState('');
  const [classStudents, setClassStudents] = useState<Student[]>([]);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, ScoreDraftCell>>({});
  const existingScoreIdsRef = useRef<Set<string>>(new Set());
  const [scoreDirty, setScoreDirty] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [scorePickerOpen, setScorePickerOpen] = useState(false);
  const [saveScoresConfirmOpen, setSaveScoresConfirmOpen] = useState(false);
  useUnsavedChangesWarning(scoreDirty);

  // Report pack filtering
  const [reportExamFilter, setReportExamFilter] = useState('');
  const [reportClassFilter, setReportClassFilter] = useState('');
  const [batchPack, setBatchPack] = useState<BatchReportItem[] | null>(null);
  const [preparingPack, setPreparingPack] = useState(false);

  // Modals
  const [examModal, setExamModal] = useState(false);
  const [subjectModal, setSubjectModal] = useState(false);
  const [sessionModal, setSessionModal] = useState(false);
  const [publishExam, setPublishExam] = useState<Examination | null>(null);
  const [publishAuditLoading, setPublishAuditLoading] = useState(false);
  const [publishUnassignedWithScores, setPublishUnassignedWithScores] = useState<Set<string>>(() => new Set());
  const [publishingClassId, setPublishingClassId] = useState<string | null>(null);
  const [reviewContext, setReviewContext] = useState<{
    exam: Examination;
    cls: SchoolClass;
    students: Student[];
    subjects: Subject[];
    scores: StudentScore[];
    reportCards: ReportCard[];
  } | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [sendBackTarget, setSendBackTarget] = useState<{ exam: Examination; cls: SchoolClass } | null>(null);
  const [sendBackNote, setSendBackNote] = useState('');
  const [viewReport, setViewReport] = useState<{ card: ReportCard; scores: StudentScore[] } | null>(null);
  const [editingRemarksCard, setEditingRemarksCard] = useState<ReportCard | null>(null);
  const [editingRemarksScores, setEditingRemarksScores] = useState<StudentScore[]>([]);
  const [editingRemarksLoading, setEditingRemarksLoading] = useState(false);
  const [classTeacherRemarkInput, setClassTeacherRemarkInput] = useState('');
  const [principalRemarkInput, setPrincipalRemarkInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Form states
  const [examTitle, setExamTitle] = useState('First Term Terminal Examination');
  const [examStart, setExamStart] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjCode, setSubjCode] = useState('');
  const [subjLevel, setSubjLevel] = useState<'all' | LevelKey>('all');
  const [sessName, setSessName] = useState('2026/2027');
  const [sessStart, setSessStart] = useState('');
  const [sessEnd, setSessEnd] = useState('');

  const loadBase = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
    try {
      const sb = requireSupabase();
      const [sessRes, termRes, subjRes, clsRes, tchRes, examRes, rcRes, subRes] = await Promise.all([
        sb.from('academic_sessions').select('*').eq('school_id', activeSchool.id).order('start_date', { ascending: false }),
        sb.from('terms').select('*').eq('school_id', activeSchool.id).order('term_order'),
        sb.from('subjects').select('*').eq('school_id', activeSchool.id).order('name'),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
        sb.from('teachers').select('*').eq('school_id', activeSchool.id),
        sb.from('examinations').select('*').eq('school_id', activeSchool.id).order('created_at', { ascending: false }),
        sb
          .from('report_cards')
          .select('*, student:students(*), class:classes(*), examination:examinations(*)')
          .eq('school_id', activeSchool.id)
          .order('average_score', { ascending: false }),
        sb.from('class_result_submissions').select('*').eq('school_id', activeSchool.id),
      ]);
      const exList = (examRes.data as Examination[]) || [];
      const clList = (clsRes.data as SchoolClass[]) || [];
      const sbList = (subjRes.data as Subject[]) || [];
      setSessions((sessRes.data as AcademicSession[]) || []);
      setTerms((termRes.data as Term[]) || []);
      setSubjects(sbList);
      const linkRes = await sb.from('teacher_assignments').select('class_id, subject_id, teacher_id').eq('school_id', activeSchool.id);
      setLinks(linkRes.data || []);
      setClasses(clList);
      setTeachers((tchRes.data as Teacher[]) || []);
      setExams(exList);
      setReportCards((rcRes.data as ReportCard[]) || []);
      setSubmissions(subRes.error ? [] : ((subRes.data as ClassResultSubmissionRow[]) || []));
      if (exList.length > 0 && !scoreExamId) setScoreExamId(exList[0].id);
      if (clList.length > 0 && !scoreClassId) setScoreClassId(clList[0].id);
      if (sbList.length > 0 && !scoreSubjectId) setScoreSubjectId(sbList[0].id);
    } catch (err) {
      notify('error', 'Failed to load academics', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify, scoreClassId, scoreExamId, scoreSubjectId]);

  useEffect(() => {
    const valid = subjectsForClass(subjects, links, scoreClassId);
    if (valid.length && !valid.some((s) => s.id === scoreSubjectId)) setScoreSubjectId(valid[0].id);
  }, [scoreClassId, scoreSubjectId, subjects, links]);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  const currentDraftKey = useMemo(
    () =>
      activeSchool && scoreExamId && scoreClassId && scoreSubjectId
        ? scoreDraftStorageKey(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId)
        : '',
    [activeSchool, scoreClassId, scoreExamId, scoreSubjectId]
  );

  const loadScoreSheet = useCallback(async () => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    const sb = requireSupabase();
    const [studRes, scRes] = await Promise.all([
      sb
        .from('students')
        .select('*')
        .eq('school_id', activeSchool.id)
        .eq('current_class_id', scoreClassId)
        .eq('status', 'active')
        .order('last_name'),
      sb
        .from('student_scores')
        .select('*')
        .eq('school_id', activeSchool.id)
        .eq('examination_id', scoreExamId)
        .eq('class_id', scoreClassId)
        .eq('subject_id', scoreSubjectId),
    ]);
    const stList = (studRes.data as Student[]) || [];
    const existing = (scRes.data as StudentScore[]) || [];
    existingScoreIdsRef.current = new Set(existing.map((s) => s.student_id));

    const draftMap: Record<string, ScoreDraftCell> = {};
    stList.forEach((st) => {
      const found = existing.find((s) => s.student_id === st.id);
      draftMap[st.id] = found
        ? {
            ca1: Number(found.ca1_score ?? 0),
            ca2: Number(found.ca2_score ?? 0),
            exam: Number(found.exam_score ?? 0),
          }
        : { ca1: null, ca2: null, exam: null };
    });

    const localKey = scoreDraftStorageKey(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId);
    const localEntry = loadLocalScoreDraftEntry(localKey);
    let restored = false;
    if (localEntry?.drafts) {
      stList.forEach((st) => {
        if (localEntry.drafts[st.id]) {
          draftMap[st.id] = localEntry.drafts[st.id];
          restored = true;
        }
      });
    }

    setClassStudents(stList);
    setScoreDrafts(draftMap);
    setScoreDirty(restored);
    setDraftSavedAt(restored ? localEntry?.savedAt ?? Date.now() : null);
  }, [activeSchool, scoreClassId, scoreExamId, scoreSubjectId]);

  useEffect(() => {
    if (tab === 'scores') loadScoreSheet();
  }, [loadScoreSheet, tab]);

  const confirmDiscardScores = () =>
    !scoreDirty || window.confirm('You have unsaved score changes. Discard them and continue?');

  const updateScoreCell = (
    studentId: string,
    field: 'ca1' | 'ca2' | 'exam',
    raw: string,
    max: number
  ) => {
    const val = parseScoreInput(raw, max);
    setScoreDirty(true);
    setScoreDrafts((prev) => {
      const cur = prev[studentId] || { ca1: null, ca2: null, exam: null };
      const next = { ...prev, [studentId]: { ...cur, [field]: val } };
      if (currentDraftKey) {
        const savedAt = saveLocalScoreDraft(currentDraftKey, next);
        setDraftSavedAt(savedAt);
      }
      return next;
    });
  };

  const handleGradeKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    let nextRow = rowIdx;
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      nextRow = Math.min(classStudents.length - 1, rowIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      nextRow = Math.max(0, rowIdx - 1);
    } else {
      return;
    }
    const target = document.querySelector<HTMLInputElement>(
      `[data-admin-grade="${nextRow}-${colIdx}"]`
    );
    target?.focus();
    target?.select();
  };

  const handleMobileGradeNext = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const nextCol = colIdx < 2 ? colIdx + 1 : 0;
    const nextRow = colIdx < 2 ? rowIdx : rowIdx + 1;
    const target = document.querySelector<HTMLInputElement>(
      `[data-admin-mobile-grade="${nextRow}-${nextCol}"]`
    );
    if (target) {
      target.focus();
      target.select();
    } else {
      e.currentTarget.blur();
    }
  };

  const gradeSummary = useMemo(
    () => summarizeScores(classStudents.map((s) => s.id), scoreDrafts),
    [classStudents, scoreDrafts]
  );

  useStickyBarOffset(tab === 'scores' && classStudents.length > 0, 88);

  const selectedExamLabel = exams.find((ex) => ex.id === scoreExamId)?.title || 'Select exam';
  const selectedClassObj = classes.find((c) => c.id === scoreClassId);
  const selectedClassLabel = selectedClassObj ? `${selectedClassObj.name} ${selectedClassObj.arm}`.trim() : 'Select class';
  const selectedSubjectLabel = subjects.find((s) => s.id === scoreSubjectId)?.name || 'Select subject';

  const filteredReportCards = useMemo(() => {
    return reportCards.filter((rc) => {
      if (reportExamFilter && rc.examination_id !== reportExamFilter) return false;
      if (reportClassFilter && rc.class_id !== reportClassFilter) return false;
      return true;
    });
  }, [reportCards, reportClassFilter, reportExamFilter]);

  const handleBatchPrintPack = async () => {
    if (!activeSchool || filteredReportCards.length === 0) return;
    setPreparingPack(true);
    try {
      const sb = requireSupabase();
      const examIds = Array.from(new Set(filteredReportCards.map((r) => r.examination_id)));
      const studentIds = Array.from(new Set(filteredReportCards.map((r) => r.student_id)));
      const { data, error } = await sb
        .from('student_scores')
        .select('*, subject:subjects(name, code)')
        .eq('school_id', activeSchool.id)
        .in('examination_id', examIds)
        .in('student_id', studentIds);
      if (error) throw error;
      const allScores = (data as StudentScore[]) || [];
      const items: BatchReportItem[] = filteredReportCards.map((card) => ({
        card,
        scores: allScores.filter(
          (sc) => sc.examination_id === card.examination_id && sc.student_id === card.student_id
        ),
      }));
      setBatchPack(items);
    } catch (err) {
      notify('error', 'Could not prepare batch pack', err instanceof Error ? err.message : undefined);
    } finally {
      setPreparingPack(false);
    }
  };

  const handleSaveScores = async () => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const rowsToUpsert = classStudents
        .filter((st) => hasAnyScore(scoreDrafts[st.id]))
        .map((st) => {
          const d = scoreDrafts[st.id]!;
          const ca1 = Math.min(20, Math.max(0, d.ca1 ?? 0));
          const ca2 = Math.min(20, Math.max(0, d.ca2 ?? 0));
          const exam = Math.min(60, Math.max(0, d.exam ?? 0));
          const total = ca1 + ca2 + exam;
          const { grade, remark } = calculateGrade(total, settings?.grading_scale);
          return {
            school_id: activeSchool.id,
            examination_id: scoreExamId,
            student_id: st.id,
            class_id: scoreClassId,
            subject_id: scoreSubjectId,
            ca1_score: ca1,
            ca2_score: ca2,
            exam_score: exam,
            grade,
            remark,
            entered_by: user?.id || null,
          };
        });

      const clearedExistingIds = classStudents
        .filter((st) => existingScoreIdsRef.current.has(st.id) && !hasAnyScore(scoreDrafts[st.id]))
        .map((st) => st.id);

      if (rowsToUpsert.length > 0) {
        const { error } = await sb
          .from('student_scores')
          .upsert(rowsToUpsert, { onConflict: 'examination_id,student_id,subject_id' });
        if (error) throw error;
      }

      if (clearedExistingIds.length > 0) {
        const { error: delErr } = await sb
          .from('student_scores')
          .delete()
          .eq('school_id', activeSchool.id)
          .eq('examination_id', scoreExamId)
          .eq('subject_id', scoreSubjectId)
          .in('student_id', clearedExistingIds);
        if (delErr) throw delErr;
      }

      existingScoreIdsRef.current = new Set(rowsToUpsert.map((r) => r.student_id));
      if (currentDraftKey) clearLocalScoreDraft(currentDraftKey);
      setScoreDirty(false);
      setDraftSavedAt(null);
      setSaveScoresConfirmOpen(false);
      notify(
        'success',
        'Scores saved',
        `${rowsToUpsert.length} entered score record${rowsToUpsert.length === 1 ? '' : 's'} saved (${classStudents.length - rowsToUpsert.length} left blank).`
      );
    } catch (err) {
      notify('error', 'Score entry failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const teacherById = useMemo(() => {
    const map = new Map<string, Teacher>();
    teachers.forEach((t) => map.set(t.id, t));
    return map;
  }, [teachers]);

  const submissionByExamClass = useMemo(() => {
    const map = new Map<string, ClassResultSubmissionRow>();
    submissions.forEach((sub) => map.set(`${sub.examination_id}:${sub.class_id}`, sub));
    return map;
  }, [submissions]);

  const openPublishModal = async (ex: Examination) => {
    setPublishExam(ex);
    setPublishUnassignedWithScores(new Set());
    if (!activeSchool) return;
    setPublishAuditLoading(true);
    try {
      const sb = requireSupabase();
      const unassignedIds = classes.filter((c) => !c.class_teacher_id).map((c) => c.id);
      if (unassignedIds.length > 0) {
        const { data } = await sb
          .from('student_scores')
          .select('class_id')
          .eq('school_id', activeSchool.id)
          .eq('examination_id', ex.id)
          .in('class_id', unassignedIds);
        const set = new Set<string>();
        ((data || []) as Array<{ class_id: string }>).forEach((r) => set.add(r.class_id));
        setPublishUnassignedWithScores(set);
      }
    } catch {
      // Non-blocking
    } finally {
      setPublishAuditLoading(false);
    }
  };

  const handlePublishResults = async () => {
    if (!activeSchool || !publishExam) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('publish_examination_results', {
        p_school_id: activeSchool.id,
        p_examination_id: publishExam.id,
      });
      if (error) throw error;
      notify('success', 'Submitted results published', `${data ?? 0} report cards published & parents notified.`);
      setPublishExam(null);
      await loadBase();
    } catch (err) {
      notify('error', 'Publishing failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handlePublishSingleClass = async (ex: Examination, cls: SchoolClass) => {
    if (!activeSchool) return;
    setPublishingClassId(`${ex.id}:${cls.id}`);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('publish_class_results', {
        p_school_id: activeSchool.id,
        p_examination_id: ex.id,
        p_class_id: cls.id,
      });
      if (error) throw error;
      notify(
        'success',
        `${cls.name} ${cls.arm} published`,
        `${data ?? 0} report cards published & parents notified.`
      );
      await loadBase();
    } catch (err) {
      notify('error', 'Could not publish class', err instanceof Error ? err.message : undefined);
    } finally {
      setPublishingClassId(null);
    }
  };

  const handleCompileUnassignedClass = async (ex: Examination, cls: SchoolClass) => {
    if (!activeSchool) return;
    setPublishingClassId(`${ex.id}:${cls.id}`);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('compile_class_results', {
        p_school_id: activeSchool.id,
        p_examination_id: ex.id,
        p_class_id: cls.id,
      });
      if (error) throw error;
      notify('success', `${cls.name} ${cls.arm} compiled`, 'Draft results updated. You can review or publish now.');
      await loadBase();
    } catch (err) {
      notify('error', 'Could not compile class', err instanceof Error ? err.message : undefined);
    } finally {
      setPublishingClassId(null);
    }
  };

  const handleSendBackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !sendBackTarget) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('send_back_class_results', {
        p_school_id: activeSchool.id,
        p_examination_id: sendBackTarget.exam.id,
        p_class_id: sendBackTarget.cls.id,
        p_note: sendBackNote.trim(),
      });
      if (error) throw error;
      notify(
        'success',
        'Sent back to form teacher',
        `${sendBackTarget.cls.name} ${sendBackTarget.cls.arm} can now edit and resubmit.`
      );
      setSendBackTarget(null);
      setSendBackNote('');
      await loadBase();
    } catch (err) {
      notify('error', 'Could not send back results', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const openClassReview = async (ex: Examination, cls: SchoolClass) => {
    if (!activeSchool) return;
    setReviewLoading(true);
    setReviewContext({ exam: ex, cls, students: [], subjects: [], scores: [], reportCards: [] });
    try {
      const sb = requireSupabase();
      const [stuRes, scoreRes, rcRes] = await Promise.all([
        sb
          .from('students')
          .select('*')
          .eq('school_id', activeSchool.id)
          .eq('current_class_id', cls.id)
          .eq('status', 'active')
          .order('last_name'),
        sb
          .from('student_scores')
          .select('*')
          .eq('school_id', activeSchool.id)
          .eq('examination_id', ex.id)
          .eq('class_id', cls.id),
        sb
          .from('report_cards')
          .select('*, student:students(*), class:classes(*), examination:examinations(*)')
          .eq('school_id', activeSchool.id)
          .eq('examination_id', ex.id)
          .eq('class_id', cls.id)
          .order('average_score', { ascending: false }),
      ]);
      const scoreRows = (scoreRes.data as StudentScore[]) || [];
      const classSubjects = subjectsForClass(subjects, links, cls.id);
      const subjMap = new Map(classSubjects.map((s) => [s.id, s]));
      const allSubjById = new Map(subjects.map((s) => [s.id, s]));
      scoreRows.forEach((sc) => {
        const found = allSubjById.get(sc.subject_id);
        if (found) subjMap.set(found.id, found);
      });
      setReviewContext({
        exam: ex,
        cls,
        students: (stuRes.data as Student[]) || [],
        subjects: Array.from(subjMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
        scores: scoreRows,
        reportCards: (rcRes.data as ReportCard[]) || [],
      });
    } catch (err) {
      notify('error', 'Could not load class results', err instanceof Error ? err.message : undefined);
      setReviewContext(null);
    } finally {
      setReviewLoading(false);
    }
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !currentAcademicSession || !currentTerm) {
      notify('error', 'Session & Term required', 'Ensure an active session and term are set.');
      return;
    }
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('examinations').insert({
        school_id: activeSchool.id,
        session_id: currentAcademicSession.id,
        term_id: currentTerm.id,
        title: examTitle.trim(),
        start_date: examStart || null,
        status: 'ongoing',
      });
      if (error) throw error;
      notify('success', 'Examination created', examTitle.trim());
      setExamModal(false);
      await loadBase();
    } catch (err) {
      notify('error', 'Could not create exam', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('subjects').insert({
        school_id: activeSchool.id,
        name: subjName.trim(),
        code: subjCode.trim().toUpperCase(),
        level_category: subjLevel,
      });
      if (error) throw error;
      notify('success', 'Subject added', subjName.trim());
      setSubjectModal(false);
      setSubjName('');
      setSubjCode('');
      await loadBase();
    } catch (err) {
      notify('error', 'Could not add subject', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      await sb.from('academic_sessions').update({ is_current: false }).eq('school_id', activeSchool.id);
      const { data: newSess, error } = await sb
        .from('academic_sessions')
        .insert({
          school_id: activeSchool.id,
          name: sessName.trim(),
          start_date: sessStart,
          end_date: sessEnd,
          is_current: true,
        })
        .select()
        .single();
      if (error) throw error;
      await sb.from('terms').insert([
        { school_id: activeSchool.id, session_id: newSess.id, name: 'First Term', term_order: 1, start_date: sessStart, end_date: sessEnd, is_current: true },
        { school_id: activeSchool.id, session_id: newSess.id, name: 'Second Term', term_order: 2, start_date: sessStart, end_date: sessEnd, is_current: false },
        { school_id: activeSchool.id, session_id: newSess.id, name: 'Third Term', term_order: 3, start_date: sessStart, end_date: sessEnd, is_current: false },
      ]);
      notify('success', 'Academic session created', `${sessName} with 3 Nigerian terms provisioned.`);
      setSessionModal(false);
      await loadBase();
      await refreshWorkspace();
    } catch (err) {
      notify('error', 'Session creation failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchCurrentTerm = async (term: Term) => {
    if (!activeSchool) return;
    const sb = requireSupabase();
    await sb.from('terms').update({ is_current: false }).eq('school_id', activeSchool.id);
    await sb.from('terms').update({ is_current: true }).eq('id', term.id);
    notify('success', 'Active term updated', term.name);
    await loadBase();
    await refreshWorkspace();
  };

  const downloadReportCardPdf = async (rc: ReportCard) => {
    try {
      const sb = requireSupabase();
      const { data } = await sb
        .from('student_scores')
        .select('*, subject:subjects(name, code)')
        .eq('examination_id', rc.examination_id)
        .eq('student_id', rc.student_id);
      const file = await buildReportCardPdf({
        schoolName: activeSchool?.name || 'School',
        schoolMotto: activeSchool?.motto,
        schoolAddress: activeSchool?.address,
        schoolState: activeSchool?.state,
        reportCard: rc,
        scores: (data as StudentScore[]) || [],
        showRankings: settings?.show_class_rankings !== false,
      });
      downloadPdfFile(file);
    } catch (err) {
      notify('error', 'Could not build the PDF', err instanceof Error ? err.message : undefined);
    }
  };

  const openReportModal = async (rc: ReportCard) => {
    const sb = requireSupabase();
    const { data } = await sb
      .from('student_scores')
      .select('*, subject:subjects(name, code)')
      .eq('examination_id', rc.examination_id)
      .eq('student_id', rc.student_id);
    setViewReport({ card: rc, scores: (data as StudentScore[]) || [] });
  };

  const openRemarksWithReport = async (rc: ReportCard, localScores?: StudentScore[]) => {
    setEditingRemarksCard(rc);
    setClassTeacherRemarkInput(rc.class_teacher_remark || '');
    setPrincipalRemarkInput(rc.principal_remark || '');
    if (localScores) {
      setEditingRemarksScores(localScores);
      setEditingRemarksLoading(false);
      return;
    }
    setEditingRemarksScores([]);
    setEditingRemarksLoading(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb
        .from('student_scores')
        .select('*, subject:subjects(name, code)')
        .eq('examination_id', rc.examination_id)
        .eq('student_id', rc.student_id);
      if (error) throw error;
      setEditingRemarksScores((data as StudentScore[]) || []);
    } catch (err) {
      notify('error', 'Could not load subject scores', err instanceof Error ? err.message : undefined);
    } finally {
      setEditingRemarksLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Academic Management"
        subtitle="Subject teachers enter scores, form teachers review and submit each class, then you publish results to parents."
        helpId="admin-publish-results"
        actions={
          <>
            <button
              type="button"
              onClick={() => setSubjectModal(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Subject</span>
            </button>
            <button
              type="button"
              onClick={() => setExamModal(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>Create Examination</span>
            </button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap gap-1 rounded-lg bg-slate-200/60 p-1 w-fit">
        {[
          { id: 'exams', label: 'Examinations' },
          { id: 'scores', label: 'Enter Scores' },
          { id: 'reports', label: 'Results & Report Cards' },
          { id: 'subjects', label: 'Subjects' },
          { id: 'sessions', label: 'Sessions & Terms' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded-md px-3 py-2 text-xs font-semibold ${
              tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : tab === 'exams' ? (
        exams.length === 0 ? (
          <EmptyState
            icon={Award}
            title="No examinations scheduled"
            description="Create a terminal examination to begin recording CA1, CA2, and Exam scores."
            action={
              <button
                type="button"
                onClick={() => setExamModal(true)}
                className="min-h-[42px] rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white"
              >
                Create Examination
              </button>
            }
          />
        ) : (
          <div className="space-y-6">
            {exams.map((ex) => {
              const submittedCount = classes.filter(
                (c) => submissionByExamClass.get(`${ex.id}:${c.id}`)?.status === 'submitted'
              ).length;
              const publishedCount = classes.filter(
                (c) => submissionByExamClass.get(`${ex.id}:${c.id}`)?.status === 'published'
              ).length;

              return (
                <div key={ex.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{ex.title}</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Status: {ex.status} · {publishedCount}/{classes.length} published
                        {submittedCount > 0 ? ` · ${submittedCount} ready to publish` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusText
                        tone={ex.results_published ? 'success' : submittedCount > 0 ? 'info' : 'warning'}
                        label={
                          ex.results_published
                            ? 'Published'
                            : submittedCount > 0
                            ? `${submittedCount} Submitted`
                            : 'Waiting for teachers'
                        }
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setScoreExamId(ex.id);
                          setTab('scores');
                        }}
                        className="min-h-[38px] rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Enter Scores
                      </button>
                      <button
                        type="button"
                        onClick={() => void openPublishModal(ex)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Publish Results</span>
                      </button>
                    </div>
                  </div>

                  {/* Class submissions panel */}
                  <div className="bg-slate-50/50 px-5 py-3">
                    <p className="mb-2.5 text-xs font-semibold text-slate-700">Class submissions</p>
                    <ResponsiveTable
                      rows={classes}
                      rowKey={(c) => `${ex.id}:${c.id}`}
                      empty={<p className="py-4 text-center text-xs text-slate-500">No classes created yet.</p>}
                      columns={[
                        {
                          key: 'class',
                          header: 'Class',
                          mobileRole: 'primary',
                          render: (cls) => (
                            <div>
                              <p className="text-xs font-semibold text-slate-900">
                                {cls.name} {cls.arm}
                              </p>
                              {!cls.class_teacher_id && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate?.('classes')}
                                  className="mt-0.5 text-[11px] font-medium text-brand hover:underline"
                                >
                                  Assign a form teacher
                                </button>
                              )}
                            </div>
                          ),
                        },
                        {
                          key: 'teacher',
                          header: 'Form Teacher',
                          mobileRole: 'secondary',
                          render: (cls) => {
                            const tch = cls.class_teacher_id ? teacherById.get(cls.class_teacher_id) : null;
                            return (
                              <span className={`text-xs ${tch ? 'text-slate-700' : 'text-amber-700'}`}>
                                {tch ? `${tch.first_name} ${tch.last_name}` : 'None assigned'}
                              </span>
                            );
                          },
                        },
                        {
                          key: 'status',
                          header: 'Status',
                          mobileRole: 'meta',
                          render: (cls) => {
                            const sub = submissionByExamClass.get(`${ex.id}:${cls.id}`);
                            if (sub?.status === 'published') {
                              return <StatusText tone="success" label="Published" />;
                            }
                            if (sub?.status === 'submitted') {
                              return <StatusText tone="info" label="Submitted" />;
                            }
                            return (
                              <StatusText
                                tone="warning"
                                label={cls.class_teacher_id ? 'Waiting for teacher' : 'Ready (admin direct)'}
                              />
                            );
                          },
                        },
                        {
                          key: 'submitted_at',
                          header: 'Submitted At',
                          mobileRole: 'detail',
                          render: (cls) => {
                            const sub = submissionByExamClass.get(`${ex.id}:${cls.id}`);
                            return (
                              <span className="text-xs text-slate-600 tabular-nums">
                                {sub?.submitted_at ? formatDateTime(sub.submitted_at) : '—'}
                              </span>
                            );
                          },
                        },
                        {
                          key: 'remarks',
                          header: 'Remarks',
                          mobileRole: 'detail',
                          render: (cls) => {
                            const cards = reportCards.filter(
                              (rc) => rc.examination_id === ex.id && rc.class_id === cls.id
                            );
                            const done = cards.filter(
                              (rc) => (rc.class_teacher_remark || '').trim().length > 0
                            ).length;
                            return (
                              <span className="text-xs font-medium text-slate-700 tabular-nums">
                                {done}/{cards.length}
                              </span>
                            );
                          },
                        },
                        {
                          key: 'actions',
                          header: 'Actions',
                          align: 'right',
                          mobileRole: 'actions',
                          render: (cls) => {
                            const sub = submissionByExamClass.get(`${ex.id}:${cls.id}`);
                            const isNoFormTeacher = !cls.class_teacher_id;
                            const isSubmitted = sub?.status === 'submitted';
                            const isPublished = sub?.status === 'published';
                            const busy = publishingClassId === `${ex.id}:${cls.id}`;

                            return (
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void openClassReview(ex, cls)}
                                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  <span>Review</span>
                                </button>

                                {isNoFormTeacher && !isPublished && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleCompileUnassignedClass(ex, cls)}
                                    className="min-h-[38px] rounded-lg border border-brand/30 bg-blue-50 px-2.5 text-xs font-semibold text-brand hover:bg-blue-100 disabled:opacity-50"
                                  >
                                    {busy ? '...' : 'Compile'}
                                  </button>
                                )}

                                {(isSubmitted || (isNoFormTeacher && !isPublished)) && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handlePublishSingleClass(ex, cls)}
                                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    <Send className="h-3 w-3" />
                                    <span>{busy ? 'Publishing...' : 'Publish class'}</span>
                                  </button>
                                )}

                                {isSubmitted && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSendBackNote('');
                                      setSendBackTarget({ exam: ex, cls });
                                    }}
                                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Send back</span>
                                  </button>
                                )}
                              </div>
                            );
                          },
                        },
                      ]}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : tab === 'scores' ? (
        <div className="space-y-3">
          {/* Summary row opening bottom sheet */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-3.5">
            <button
              type="button"
              onClick={() => setScorePickerOpen(true)}
              className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center rounded-lg px-1 text-left hover:bg-slate-50"
            >
              <span className="truncate text-sm font-bold text-slate-900">
                {selectedClassLabel} · {selectedSubjectLabel}
              </span>
              <span className="truncate text-xs text-slate-600">{selectedExamLabel}</span>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setScorePickerOpen(true)}
                className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                Change
              </button>
              <button
                type="button"
                disabled={saving || classStudents.length === 0}
                onClick={() => setSaveScoresConfirmOpen(true)}
                className="hidden min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50 lg:inline-flex"
              >
                <Save className="h-4 w-4" />
                <span>{saving ? 'Saving...' : 'Save Scores'}</span>
              </button>
            </div>
          </div>

          {/* Sticky Summary Bar */}
          <div className="sticky top-[56px] z-20 -mx-3.5 border-y border-slate-200/80 bg-slate-50/95 px-3.5 py-2 text-xs text-slate-700 backdrop-blur sm:top-[64px] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Entered <strong className="text-slate-900">{gradeSummary.enteredCount} of {gradeSummary.totalStudents}</strong>
                </span>
                <span>
                  Avg <strong className="text-slate-900">{gradeSummary.enteredCount > 0 ? `${gradeSummary.avg.toFixed(1)}%` : '—'}</strong>
                </span>
                <span>
                  Pass <strong className="text-emerald-700">{gradeSummary.enteredCount > 0 ? `${gradeSummary.passRate}%` : '—'}</strong>
                </span>
              </div>
              {draftSavedAt && (
                <span className="text-[11px] font-medium text-amber-800">
                  Draft saved on this device · {formatDraftSavedTime(draftSavedAt)}
                </span>
              )}
            </div>
          </div>

          {classStudents.length === 0 ? (
            <EmptyState
              icon={Award}
              title="No students in this class"
              description="Tap Change above to pick another class or subject."
            />
          ) : (
            <>
              {/* Mobile Student Cards (< 768px) */}
              <div className="space-y-2.5 md:hidden">
                {classStudents.map((st, rowIdx) => {
                  const d = scoreDrafts[st.id] || { ca1: null, ca2: null, exam: null };
                  const total = cellTotal(d);
                  const { grade } = total !== null ? calculateGrade(total, settings?.grading_scale) : { grade: '—' };
                  return (
                    <div key={st.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {st.first_name} {st.last_name}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{st.admission_number}</p>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-base font-bold text-slate-900">{total !== null ? total : '—'}</p>
                          <p className="text-[11px] font-semibold text-brand">{grade}</p>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { field: 'ca1' as const, label: 'CA1 (20)', max: 20, colIdx: 0, val: d.ca1 },
                          { field: 'ca2' as const, label: 'CA2 (20)', max: 20, colIdx: 1, val: d.ca2 },
                          { field: 'exam' as const, label: 'Exam (60)', max: 60, colIdx: 2, val: d.exam },
                        ].map((inp) => (
                          <label key={inp.field} className="block">
                            <span className="mb-1 block text-[11px] font-semibold text-slate-600">{inp.label}</span>
                            <input
                              type="number"
                              inputMode="decimal"
                              enterKeyHint={rowIdx === classStudents.length - 1 && inp.colIdx === 2 ? 'done' : 'next'}
                              min={0}
                              max={inp.max}
                              step="any"
                              placeholder="—"
                              data-admin-mobile-grade={`${rowIdx}-${inp.colIdx}`}
                              value={formatScoreInput(inp.val)}
                              onFocus={(e) => e.currentTarget.select()}
                              onKeyDown={(e) => handleMobileGradeNext(e, rowIdx, inp.colIdx)}
                              onChange={(e) => updateScoreCell(st.id, inp.field, e.target.value, inp.max)}
                              className={`min-h-[44px] w-full rounded-lg border px-2.5 text-center text-sm font-semibold tabular-nums focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 ${
                                inp.val === null ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400' : 'border-slate-200 bg-white'
                              }`}
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Keyboard-Fast Table (>= 768px) */}
              <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white md:block">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Student</th>
                        <th className="px-4 py-3">CA 1 (20)</th>
                        <th className="px-4 py-3">CA 2 (20)</th>
                        <th className="px-4 py-3">Exam (60)</th>
                        <th className="px-4 py-3 text-right">Total (100)</th>
                        <th className="px-4 py-3">Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {classStudents.map((st, rowIdx) => {
                        const d = scoreDrafts[st.id] || { ca1: null, ca2: null, exam: null };
                        const total = cellTotal(d);
                        const { grade } = total !== null ? calculateGrade(total, settings?.grading_scale) : { grade: '—' };
                        return (
                          <tr key={st.id} className="focus-within:bg-blue-50/40">
                            <td className="px-4 py-3 font-medium text-slate-900">
                              {st.first_name} {st.last_name}
                            </td>
                            <td className="px-4 py-2">
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                max={20}
                                step="any"
                                placeholder="—"
                                data-admin-grade={`${rowIdx}-0`}
                                value={formatScoreInput(d.ca1)}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => handleGradeKeyDown(e, rowIdx, 0)}
                                onChange={(e) => updateScoreCell(st.id, 'ca1', e.target.value, 20)}
                                className={`w-20 rounded-lg border px-2.5 py-2 text-xs font-medium tabular-nums focus:border-brand focus:outline-none ${
                                  d.ca1 === null ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400' : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-4 py-2">
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                max={20}
                                step="any"
                                placeholder="—"
                                data-admin-grade={`${rowIdx}-1`}
                                value={formatScoreInput(d.ca2)}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => handleGradeKeyDown(e, rowIdx, 1)}
                                onChange={(e) => updateScoreCell(st.id, 'ca2', e.target.value, 20)}
                                className={`w-20 rounded-lg border px-2.5 py-2 text-xs font-medium tabular-nums focus:border-brand focus:outline-none ${
                                  d.ca2 === null ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400' : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-4 py-2">
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                max={60}
                                step="any"
                                placeholder="—"
                                data-admin-grade={`${rowIdx}-2`}
                                value={formatScoreInput(d.exam)}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => handleGradeKeyDown(e, rowIdx, 2)}
                                onChange={(e) => updateScoreCell(st.id, 'exam', e.target.value, 60)}
                                className={`w-20 rounded-lg border px-2.5 py-2 text-xs font-medium tabular-nums focus:border-brand focus:outline-none ${
                                  d.exam === null ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400' : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                              {total !== null ? total : <span className="font-normal text-slate-400">—</span>}
                            </td>
                            <td className="px-4 py-3 text-xs font-bold text-brand">{grade}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Sticky Bottom Save Bar on Mobile/Tablet */}
              <div className="h-24 lg:hidden" aria-hidden="true" />
              <div className="no-print fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-3 py-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
                <div className="mx-auto flex max-w-xl items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setSaveScoresConfirmOpen(true)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    <span>{saving ? 'Saving...' : 'Save Subject Scores'}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          <Modal
            open={scorePickerOpen}
            onClose={() => setScorePickerOpen(false)}
            title="Select exam, class & subject"
            size="sm"
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Examination / Term</label>
                <select
                  value={scoreExamId}
                  onChange={(e) => {
                    if (confirmDiscardScores()) setScoreExamId(e.target.value);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  {examsForTerm(exams, currentTerm?.id).map((ex) => (
                    <option key={ex.id} value={ex.id}>{ex.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Class</label>
                <select
                  value={scoreClassId}
                  onChange={(e) => {
                    if (confirmDiscardScores()) setScoreClassId(e.target.value);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} {c.arm}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Subject</label>
                <select
                  value={scoreSubjectId}
                  onChange={(e) => {
                    if (confirmDiscardScores()) setScoreSubjectId(e.target.value);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  {subjectsForClass(subjects, links, scoreClassId).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => setScorePickerOpen(false)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-brand text-sm font-semibold text-white hover:bg-brand-hover"
              >
                Done
              </button>
            </div>
          </Modal>

          <ConfirmDialog
            open={saveScoresConfirmOpen}
            onClose={() => setSaveScoresConfirmOpen(false)}
            onConfirm={handleSaveScores}
            loading={saving}
            title="Save subject scores?"
            message={
              gradeSummary.missingCount > 0
                ? `${gradeSummary.enteredCount} of ${gradeSummary.totalStudents} students have scores entered. ${gradeSummary.missingCount} score${gradeSummary.missingCount === 1 ? ' is' : 's are'} still blank. Save now?`
                : `All ${gradeSummary.totalStudents} students have scores entered for ${selectedSubjectLabel} (${selectedClassLabel}). Save now?`
            }
            confirmLabel={gradeSummary.missingCount > 0 ? 'Save Anyway' : 'Save Scores'}
          />
        </div>
      ) : tab === 'reports' ? (
        reportCards.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No report cards generated yet"
            description="Publish an examination from the Examinations tab to compute grades, rankings, and report cards."
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap gap-2.5">
                <select
                  value={reportExamFilter}
                  onChange={(e) => setReportExamFilter(e.target.value)}
                  className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium"
                >
                  <option value="">All Examinations</option>
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title}
                    </option>
                  ))}
                </select>
                <select
                  value={reportClassFilter}
                  onChange={(e) => setReportClassFilter(e.target.value)}
                  className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium"
                >
                  <option value="">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.arm}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={preparingPack || filteredReportCards.length === 0}
                onClick={handleBatchPrintPack}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                <span>
                  {preparingPack
                    ? 'Preparing Pack...'
                    : `Batch Print Pack (${filteredReportCards.length})`}
                </span>
              </button>
            </div>

            <ResponsiveTable
              rows={filteredReportCards}
              rowKey={(rc) => rc.id}
              columns={[
                {
                  key: 'student',
                  header: 'Student',
                  mobileRole: 'primary',
                  className: 'font-medium text-slate-900',
                  render: (rc) => `${rc.student?.first_name || ''} ${rc.student?.last_name || ''}`.trim(),
                },
                {
                  key: 'class',
                  header: 'Class',
                  mobileRole: 'secondary',
                  className: 'text-xs text-slate-600',
                  render: (rc) => (rc.class ? `${rc.class.name} ${rc.class.arm}` : '—'),
                },
                {
                  key: 'average',
                  header: 'Average',
                  align: 'right',
                  mobileRole: 'meta',
                  className: 'text-xs font-semibold text-brand tabular-nums',
                  render: (rc) => (
                    <span className="text-sm font-bold text-brand tabular-nums">
                      {Number(rc.average_score).toFixed(1)}%
                    </span>
                  ),
                },
                {
                  key: 'total',
                  header: 'Total Obtained',
                  align: 'right',
                  mobileRole: 'detail',
                  className: 'text-xs tabular-nums',
                  render: (rc) => <span className="tabular-nums">{rc.total_obtained}</span>,
                },
                ...(settings?.show_class_rankings !== false
                  ? [
                      {
                        key: 'position',
                        header: 'Position',
                        align: 'right' as const,
                        mobileRole: 'detail' as const,
                        className: 'text-xs tabular-nums',
                        render: (rc: ReportCard) =>
                          rc.class_position ? `${rc.class_position} / ${rc.total_students_in_class}` : '—',
                      },
                    ]
                  : []),
                {
                  key: 'remarks',
                  header: 'Remarks',
                  mobileRole: 'detail',
                  className: 'max-w-[220px] text-[11px] text-slate-600',
                  render: (rc) => (
                    <div className="space-y-0.5">
                      <p className="truncate">
                        <span className="font-semibold text-slate-700">Teacher:</span>{' '}
                        {rc.class_teacher_remark || <span className="text-slate-400">Not set</span>}
                      </p>
                      <p className="truncate">
                        <span className="font-semibold text-slate-700">Principal:</span>{' '}
                        {rc.principal_remark || <span className="text-slate-400">Not set</span>}
                      </p>
                    </div>
                  ),
                },
                {
                  key: 'action',
                  header: 'Report Card',
                  align: 'right',
                  mobileRole: 'actions',
                  render: (rc) => (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => void openRemarksWithReport(rc)}
                        className="min-h-[44px] rounded-lg border border-brand/30 bg-blue-50 px-3 text-xs font-semibold text-brand hover:bg-blue-100 md:min-h-[36px]"
                      >
                        Edit Remarks
                      </button>
                      <button
                        type="button"
                        onClick={() => openReportModal(rc)}
                        className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 md:min-h-[36px]"
                      >
                        View report card
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadReportCardPdf(rc)}
                        className="min-h-[44px] rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover md:min-h-[36px]"
                      >
                        Download PDF
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )
      ) : tab === 'subjects' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {subjects.map((s) => (
            <div key={s.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="font-mono text-xs font-semibold text-blue-700">{s.code}</p>
              <h3 className="mt-1 text-base font-bold text-slate-900">{s.name}</h3>
              <p className="mt-1 text-xs capitalize text-slate-500">Level: {s.level_category}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setSessionModal(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              <span>New Academic Session</span>
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {sessions.map((sess) => (
              <div key={sess.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">{sess.name} Session</h3>
                  {sess.is_current && <StatusText tone="success" label="Active Session" />}
                </div>
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                  {terms
                    .filter((t) => t.session_id === sess.id)
                    .map((tm) => (
                      <div key={tm.id} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{tm.name}</span>
                        {tm.is_current ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Current Term
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSwitchCurrentTerm(tm)}
                            className="font-medium text-blue-600 hover:underline"
                          >
                            Set Current
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modals */}
      <Modal open={examModal} onClose={() => setExamModal(false)} title="Create Examination">
        <form onSubmit={handleCreateExam} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Examination Title</label>
            <input
              type="text"
              required
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Start Date</label>
            <input
              type="date"
              value={examStart}
              onChange={(e) => setExamStart(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setExamModal(false)} className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white">
              {saving ? 'Creating...' : 'Create Exam'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={subjectModal} onClose={() => setSubjectModal(false)} title="Add Subject">
        <form onSubmit={handleCreateSubject} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Subject Name</label>
            <input type="text" required value={subjName} onChange={(e) => setSubjName(e.target.value)} placeholder="e.g. Physics" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Code</label>
              <input type="text" required value={subjCode} onChange={(e) => setSubjCode(e.target.value)} placeholder="PHY" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Level</label>
              <select
                value={subjLevel}
                onChange={(e) => setSubjLevel(e.target.value as 'all' | LevelKey)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="all">All Active Levels</option>
                {meta.levels.map((lv) => (
                  <option key={lv} value={lv}>
                    {LEVEL_LABELS[lv]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSubjectModal(false)} className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs">Cancel</button>
            <button type="submit" disabled={saving} className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white">Add Subject</button>
          </div>
        </form>
      </Modal>

      <Modal open={sessionModal} onClose={() => setSessionModal(false)} title="New Academic Session">
        <form onSubmit={handleCreateSession} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Session Name</label>
            <input type="text" required value={sessName} onChange={(e) => setSessName(e.target.value)} placeholder="2026/2027" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Start Date</label>
              <input type="date" required value={sessStart} onChange={(e) => setSessStart(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">End Date</label>
              <input type="date" required value={sessEnd} onChange={(e) => setSessEnd(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSessionModal(false)} className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs">Cancel</button>
            <button type="submit" disabled={saving} className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white">Create Session</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(publishExam)}
        onClose={() => setPublishExam(null)}
        title="Publish Examination Results"
        size="md"
      >
        {publishExam && (() => {
          const readyClasses = classes.filter((cls) => {
            const sub = submissionByExamClass.get(`${publishExam.id}:${cls.id}`);
            if (sub?.status === 'submitted') return true;
            if (!cls.class_teacher_id && sub?.status !== 'published' && publishUnassignedWithScores.has(cls.id)) return true;
            return false;
          });
          const waitingClasses = classes.filter((cls) => {
            const sub = submissionByExamClass.get(`${publishExam.id}:${cls.id}`);
            return Boolean(cls.class_teacher_id) && sub?.status !== 'submitted' && sub?.status !== 'published';
          });
          const publishedClasses = classes.filter(
            (cls) => submissionByExamClass.get(`${publishExam.id}:${cls.id}`)?.status === 'published'
          );

          return (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-600">
                Only classes submitted by their form teacher (or classes with no form teacher assigned) can be published for{' '}
                <span className="font-semibold text-slate-900">{publishExam.title}</span>. Existing remarks are preserved.
              </p>

              {publishAuditLoading ? (
                <p className="text-xs text-slate-500">Checking class submission statuses...</p>
              ) : (
                <>
                  {readyClasses.length > 0 ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                      <p className="text-xs font-semibold text-emerald-950">
                        Ready to publish ({readyClasses.length})
                      </p>
                      <div className="mt-2 space-y-2">
                        {readyClasses.map((cls) => {
                          const sub = submissionByExamClass.get(`${publishExam.id}:${cls.id}`);
                          const busy = publishingClassId === `${publishExam.id}:${cls.id}`;
                          return (
                            <div
                              key={cls.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-slate-900">
                                  {cls.name} {cls.arm}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {sub?.status === 'submitted'
                                    ? 'Submitted by form teacher'
                                    : 'No form teacher (direct admin publish)'}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={busy || saving}
                                onClick={() => void handlePublishSingleClass(publishExam, cls)}
                                className="min-h-[36px] shrink-0 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {busy ? 'Publishing...' : 'Publish'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                      No classes have submitted results waiting to be published right now.
                    </div>
                  )}

                  {waitingClasses.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">
                            Waiting for form teacher ({waitingClasses.length}) — will NOT be published
                          </p>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-amber-900">
                            {waitingClasses.map((cls) => {
                              const tch = cls.class_teacher_id ? teacherById.get(cls.class_teacher_id) : null;
                              return (
                                <li key={cls.id}>
                                  <span className="font-semibold">
                                    {cls.name} {cls.arm}
                                  </span>
                                  {tch ? ` (${tch.first_name} ${tch.last_name})` : ''}
                                </li>
                              );
                            })}
                          </ul>
                          <p className="mt-2 text-[11px] text-amber-800">
                            These classes will NOT be published until their form teacher compiles results, adds remarks, and submits to admin.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {publishedClasses.length > 0 && (
                    <p className="text-[11px] text-slate-500">
                      Already published: {publishedClasses.map((c) => `${c.name} ${c.arm}`).join(', ')}.
                    </p>
                  )}
                </>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setPublishExam(null)}
                  className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || publishAuditLoading || readyClasses.length === 0}
                  onClick={handlePublishResults}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{saving ? 'Publishing...' : 'Publish all submitted classes'}</span>
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={Boolean(reviewContext)}
        onClose={() => setReviewContext(null)}
        title={
          reviewContext
            ? `Review · ${reviewContext.cls.name} ${reviewContext.cls.arm}`
            : 'Review Class Results'
        }
        subtitle={reviewContext?.exam.title}
        size="xl"
      >
        {reviewLoading ? (
          <SkeletonRows rows={6} cols={5} />
        ) : reviewContext ? (
          <ClassResultsSheet
            readOnly
            classLabel={`${reviewContext.cls.name} ${reviewContext.cls.arm}`.trim()}
            examTitle={reviewContext.exam.title}
            students={reviewContext.students}
            subjects={reviewContext.subjects}
            scores={reviewContext.scores}
            reportCards={reviewContext.reportCards}
            gradingScale={settings?.grading_scale}
            showRankings={settings?.show_class_rankings !== false}
            onSelectStudent={(_st, rc) => {
              if (!rc) return;
              const subjectMap = new Map(reviewContext.subjects.map((sub) => [sub.id, sub]));
              const localScores = reviewContext.scores
                .filter((s) => s.student_id === rc.student_id)
                .map((s) => {
                  const sub = subjectMap.get(s.subject_id);
                  return s.subject || !sub ? s : { ...s, subject: sub };
                });
              void openRemarksWithReport(
                {
                  ...rc,
                  class: rc.class || reviewContext.cls,
                  examination: rc.examination || reviewContext.exam,
                  total_students_in_class: rc.total_students_in_class || reviewContext.students.length,
                },
                localScores
              );
            }}
            onEditRemark={(rc) => {
              const subjectMap = new Map(reviewContext.subjects.map((sub) => [sub.id, sub]));
              const localScores = reviewContext.scores
                .filter((s) => s.student_id === rc.student_id)
                .map((s) => {
                  const sub = subjectMap.get(s.subject_id);
                  return s.subject || !sub ? s : { ...s, subject: sub };
                });
              void openRemarksWithReport(
                {
                  ...rc,
                  class: rc.class || reviewContext.cls,
                  examination: rc.examination || reviewContext.exam,
                  total_students_in_class: rc.total_students_in_class || reviewContext.students.length,
                },
                localScores
              );
            }}
          />
        ) : null}
      </Modal>

      <Modal
        open={Boolean(sendBackTarget)}
        onClose={() => setSendBackTarget(null)}
        title={
          sendBackTarget
            ? `Send back · ${sendBackTarget.cls.name} ${sendBackTarget.cls.arm}`
            : 'Send Back Results'
        }
        subtitle="The form teacher will be notified with your note so they can update and resubmit."
        size="sm"
      >
        <form onSubmit={handleSendBackSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Note to form teacher</label>
            <textarea
              required
              rows={3}
              value={sendBackNote}
              onChange={(e) => setSendBackNote(e.target.value)}
              placeholder="e.g. Please check Maths scores for two students and update remarks."
              className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSendBackTarget(null)}
              className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !sendBackNote.trim()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{saving ? 'Sending...' : 'Send back'}</span>
            </button>
          </div>
        </form>
      </Modal>

      <ReportCardModal
        open={Boolean(viewReport)}
        onClose={() => setViewReport(null)}
        school={activeSchool}
        reportCard={viewReport?.card || null}
        scores={viewReport?.scores || []}
        showRankings={settings?.show_class_rankings !== false}
        gradingScale={settings?.grading_scale}
      />

      <Modal
        open={Boolean(editingRemarksCard)}
        onClose={() => setEditingRemarksCard(null)}
        title="Report Card & Remarks"
        subtitle={
          editingRemarksCard
            ? `${editingRemarksCard.student?.first_name || ''} ${editingRemarksCard.student?.last_name || ''}`.trim() +
              (editingRemarksCard.class ? ` · ${editingRemarksCard.class.name} ${editingRemarksCard.class.arm}` : '')
            : undefined
        }
        size="xl"
        printable
      >
        {editingRemarksCard && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const sb = requireSupabase();
                const nextTeacherRemark = classTeacherRemarkInput.trim() || null;
                const nextPrincipalRemark = principalRemarkInput.trim() || null;
                const { error } = await sb
                  .from('report_cards')
                  .update({
                    class_teacher_remark: nextTeacherRemark,
                    principal_remark: nextPrincipalRemark,
                  })
                  .eq('id', editingRemarksCard.id);
                if (error) throw error;

                setReportCards((prev) =>
                  prev.map((row) =>
                    row.id === editingRemarksCard.id
                      ? {
                          ...row,
                          class_teacher_remark: nextTeacherRemark,
                          principal_remark: nextPrincipalRemark,
                        }
                      : row
                  )
                );
                if (viewReport && viewReport.card.id === editingRemarksCard.id) {
                  setViewReport({
                    ...viewReport,
                    card: {
                      ...viewReport.card,
                      class_teacher_remark: nextTeacherRemark,
                      principal_remark: nextPrincipalRemark,
                    },
                  });
                }
                if (reviewContext) {
                  setReviewContext({
                    ...reviewContext,
                    reportCards: reviewContext.reportCards.map((row) =>
                      row.id === editingRemarksCard.id
                        ? {
                            ...row,
                            class_teacher_remark: nextTeacherRemark,
                            principal_remark: nextPrincipalRemark,
                          }
                        : row
                    ),
                  });
                }
                notify('success', 'Report card remarks saved');
                setEditingRemarksCard(null);
              } catch (err) {
                notify('error', 'Could not save remarks', err instanceof Error ? err.message : undefined);
              } finally {
                setSaving(false);
              }
            }}
            className="space-y-4"
          >
            <div className="no-print flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print report card</span>
              </button>
            </div>
            {editingRemarksLoading ? (
              <div className="no-print">
                <SkeletonRows rows={4} />
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white print:rounded-none print:border-0">
                <ReportSheetContent
                  school={activeSchool}
                  reportCard={{
                    ...editingRemarksCard,
                    class_teacher_remark: classTeacherRemarkInput || editingRemarksCard.class_teacher_remark,
                    principal_remark: principalRemarkInput || editingRemarksCard.principal_remark,
                  }}
                  scores={editingRemarksScores}
                  showRankings={settings?.show_class_rankings !== false}
                  gradingScale={settings?.grading_scale}
                />
              </div>
            )}
            <div className="no-print space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Class Teacher&apos;s Remark</label>
                <textarea
                  rows={3}
                  value={classTeacherRemarkInput}
                  onChange={(e) => setClassTeacherRemarkInput(e.target.value)}
                  placeholder="e.g. A focused and respectful student who participates actively in class."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Principal&apos;s Remark</label>
                <textarea
                  rows={3}
                  value={principalRemarkInput}
                  onChange={(e) => setPrincipalRemarkInput(e.target.value)}
                  placeholder="e.g. Good performance this term. Keep it up!"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingRemarksCard(null)}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? 'Saving...' : 'Save Remarks'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      <BatchReportCardsModal
        open={Boolean(batchPack)}
        onClose={() => setBatchPack(null)}
        school={activeSchool}
        items={batchPack || []}
        showRankings={settings?.show_class_rankings !== false}
        gradingScale={settings?.grading_scale}
        title="Batch Class Report Cards Pack"
      />
    </div>
  );
}
