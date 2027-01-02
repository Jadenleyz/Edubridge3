import { examsForTerm, subjectsForClass } from '../../lib/scope';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, BookOpen, CheckCircle2, Clock, Download, FileText, Plus, Printer, Send, SlidersHorizontal } from 'lucide-react';
import { useAuth, useSchool } from '../../context/AuthContext';
import { fetchAllRows } from '../../lib/fetchAll';
import { calculateGrade } from '../../lib/formatters';
import { CATEGORY_LABELS, categoriesForLevels, type LevelCategory } from '../../lib/school';
import {
  cellFromSaved,
  clearLocalScoreDraft,
  formatDraftSavedTime,
  hasAnyScore,
  isScoreComplete,
  isTooHigh,
  loadLocalScoreDraftEntry,
  parseScoreInput,
  saveLocalScoreDraft,
  scoreDraftStorageKey,
  summarizeScores,
  type ScoreDraftCell,
} from '../../lib/scoreDrafts';
import { requireSupabase } from '../../lib/supabase';
import { isOffline } from '../../lib/offline/net';
import { isOfflineError } from '../../lib/offline/offlineFetch';
import { keepSheet, rowValue, scoresId, waitingFor } from '../../lib/offline/outbox';
import { canSaveDirectly, loadScoreRows, type LoadedSheet } from '../../lib/offline/sheets';
import { useWaiting } from '../../hooks/useOffline';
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
import { useUnsavedChangesWarning } from '../shared/AttendanceTools';
import { buildReportCardPdf, downloadPdfFile } from '../../lib/sharePdf';
import { BatchReportCardsModal, ReportSheetContent, type BatchReportItem } from '../shared/PrintViews';
import { ScoreSheet } from '../shared/ScoreSheet';
import { VoiceScoreEntry } from '../shared/VoiceScoreEntry';
import { ClassResultsSheet, type ClassResultSubmissionRow } from '../teacher/ClassResultsPage';
import { Meter, PageBand, StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { barIcon, btnMain, btnPlain, textLink } from '../ui/buttons';
import { Chips } from '../ui/Chips';
import { Fold } from '../ui/Fold';
import { List, ListRow } from '../ui/ListRow';
import { Avatar, ConfirmDialog, EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

type ResultsTab = 'exams' | 'scores' | 'reports' | 'subjects' | 'sessions';
const TABS: Array<{ id: ResultsTab; label: string }> = [
  { id: 'exams', label: 'Exams' },
  { id: 'scores', label: 'Scores' },
  { id: 'reports', label: 'Report cards' },
  { id: 'subjects', label: 'Subjects' },
  { id: 'sessions', label: 'Terms' },
];
/** Report cards drawn at once, so a big school's page stays quick. */
const PAGE = 60;
const classLabel = (c?: { name: string; arm: string } | null) => (c ? `${c.name} ${c.arm}`.trim() : '');

export function AcademicManagement({ onNavigate }: { onNavigate?: (tab: string) => void } = {}) {
  const { activeSchool, settings, currentAcademicSession, currentTerm, refreshWorkspace, user } = useAuth();
  const { meta } = useSchool();
  const { notify } = useToast();
  const desktop = useIsDesktop();

  const [tab, setTab] = useState<ResultsTab>('exams');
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
  const sheetRef = useRef<LoadedSheet<StudentScore> | null>(null);
  const waiting = useWaiting(user?.id);
  const [scoreDirty, setScoreDirty] = useState(false);
  /** What was typed in boxes that are over the limit, by `studentId:field`. */
  const [tooHigh, setTooHigh] = useState<Record<string, string>>({});
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [scorePickerOpen, setScorePickerOpen] = useState(false);
  const [saveScoresConfirmOpen, setSaveScoresConfirmOpen] = useState(false);
  useUnsavedChangesWarning(scoreDirty);

  // Report pack filtering
  /** Empty means every exam. Null until the newest exam with report cards is known. */
  const [reportExamFilter, setReportExamFilter] = useState<string | null>(null);
  const [reportClassFilter, setReportClassFilter] = useState('');
  const [batchPack, setBatchPack] = useState<BatchReportItem[] | null>(null);
  const [preparingPack, setPreparingPack] = useState(false);

  // Modals
  const [examModal, setExamModal] = useState(false);
  const [subjectModal, setSubjectModal] = useState(false);
  const [sessionModal, setSessionModal] = useState(false);
  const [examId, setExamId] = useState('');
  const [examPickerOpen, setExamPickerOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishClass, setPublishClass] = useState<{ exam: Examination; cls: SchoolClass } | null>(null);
  const [termToSet, setTermToSet] = useState<Term | null>(null);
  const [shownCards, setShownCards] = useState(PAGE);
  /** Classes with no form teacher that already have scores in the chosen exam. */
  const [scoredWithoutTeacher, setScoredWithoutTeacher] = useState<Set<string>>(() => new Set());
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
  const [editingRemarksCard, setEditingRemarksCard] = useState<ReportCard | null>(null);
  const [editingRemarksScores, setEditingRemarksScores] = useState<StudentScore[]>([]);
  const [editingRemarksLoading, setEditingRemarksLoading] = useState(false);
  const [classTeacherRemarkInput, setClassTeacherRemarkInput] = useState('');
  const [principalRemarkInput, setPrincipalRemarkInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Form states
  const [examTitle, setExamTitle] = useState('');
  const [examStart, setExamStart] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjCode, setSubjCode] = useState('');
  const [subjLevel, setSubjLevel] = useState<'all' | LevelCategory>('all');
  const [sessName, setSessName] = useState('');
  const [sessStart, setSessStart] = useState('');
  const [sessEnd, setSessEnd] = useState('');

  const loadBase = useCallback(async () => {
    if (!activeSchool) return;
    try {
      const sb = requireSupabase();
      const [sessRes, termRes, subjRes, clsRes, tchRes, examRes, rcList, subRes] = await Promise.all([
        sb.from('academic_sessions').select('*').eq('school_id', activeSchool.id).order('start_date', { ascending: false }),
        sb.from('terms').select('*').eq('school_id', activeSchool.id).order('term_order'),
        sb.from('subjects').select('*').eq('school_id', activeSchool.id).order('name'),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
        sb.from('teachers').select('*').eq('school_id', activeSchool.id),
        sb.from('examinations').select('*').eq('school_id', activeSchool.id).order('created_at', { ascending: false }),
        fetchAllRows<ReportCard>(() =>
          sb
            .from('report_cards')
            .select('*, student:students(*), class:classes(*), examination:examinations(*)')
            .eq('school_id', activeSchool.id)
            .order('average_score', { ascending: false })
            .order('id')
        ),
        sb.from('class_result_submissions').select('*').eq('school_id', activeSchool.id),
      ]);
      const failed = [sessRes, termRes, subjRes, clsRes, tchRes, examRes].find((res) => res.error);
      if (failed?.error) throw new Error(failed.error.message);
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
      setReportCards(rcList);
      setSubmissions(subRes.error ? [] : ((subRes.data as ClassResultSubmissionRow[]) || []));
      setExamId((cur) => cur || exList[0]?.id || '');
      setReportExamFilter((cur) => cur ?? exList.find((ex) => rcList.some((rc) => rc.examination_id === ex.id))?.id ?? '');
      setScoreExamId((cur) => cur || exList[0]?.id || '');
      setScoreClassId((cur) => cur || clList[0]?.id || '');
      setScoreSubjectId((cur) => cur || sbList[0]?.id || '');
    } catch (err) {
      notify('error', 'Could not load results', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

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

  const scoreWaiting = waiting.find((e) => e.id === scoresId(scoreExamId, scoreClassId, scoreSubjectId));
  const loadScoreSheet = useCallback(async () => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    const sb = requireSupabase();
    const studRes = await sb
      .from('students')
      .select('*')
      .eq('school_id', activeSchool.id)
      .eq('current_class_id', scoreClassId)
      .eq('status', 'active')
      .order('last_name');
    const stList = (studRes.data as Student[]) || [];
    const sheet = await loadScoreRows(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId, stList.map((s) => s.id));
    sheetRef.current = sheet;
    const existing = sheet.rows;
    existingScoreIdsRef.current = new Set(existing.map((s) => s.student_id));

    const draftMap: Record<string, ScoreDraftCell> = {};
    stList.forEach((st) => {
      const found = existing.find((s) => s.student_id === st.id);
      draftMap[st.id] = found
        ? { ...cellFromSaved(found), locked: false }
        : { ca1: null, ca2: null, exam: null };
    });
    waitingFor(user?.id, scoresId(scoreExamId, scoreClassId, scoreSubjectId))?.rows.forEach((r) => {
      draftMap[r.student_id] = { ...cellFromSaved(r as unknown as StudentScore), locked: false };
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
    setTooHigh({});
    setScoreDirty(restored);
    setDraftSavedAt(restored ? localEntry?.savedAt ?? Date.now() : null);
  }, [activeSchool, scoreClassId, scoreExamId, scoreSubjectId, scoreWaiting?.rev, user?.id]);

  useEffect(() => {
    if (tab === 'scores') loadScoreSheet();
  }, [loadScoreSheet, tab]);

  const confirmDiscardScores = () =>
    !scoreDirty || window.confirm('You have scores that are not saved. Leave them and continue?');

  const updateScoreCell = (
    studentId: string,
    field: 'ca1' | 'ca2' | 'exam',
    raw: string,
    max: number
  ) => {
    const over = isTooHigh(raw, max);
    const val = over ? null : parseScoreInput(raw, max);
    setTooHigh((prev) => {
      const key = `${studentId}:${field}`;
      if (!over && prev[key] === undefined) return prev;
      const next = { ...prev };
      if (over) next[key] = raw;
      else delete next[key];
      return next;
    });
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

  const gradeSummary = useMemo(
    () => summarizeScores(classStudents.map((s) => s.id), scoreDrafts),
    [classStudents, scoreDrafts]
  );

  const completeCount = classStudents.filter((st) => isScoreComplete(scoreDrafts[st.id])).length;

  const selectedExamLabel = exams.find((ex) => ex.id === scoreExamId)?.title || 'Choose an exam';
  const selectedClassLabel = classLabel(classes.find((c) => c.id === scoreClassId)) || 'Choose a class';
  const selectedSubjectLabel = subjects.find((s) => s.id === scoreSubjectId)?.name || 'Choose a subject';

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
      // Ask for a few students at a time: one long list makes the web address too long.
      const allScores: StudentScore[] = [];
      for (let from = 0; from < studentIds.length; from += 100) {
        const some = studentIds.slice(from, from + 100);
        allScores.push(
          ...(await fetchAllRows<StudentScore>(() =>
            sb
              .from('student_scores')
              .select('*, subject:subjects(name, code)')
              .eq('school_id', activeSchool.id)
              .in('examination_id', examIds)
              .in('student_id', some)
              .order('id')
          ))
        );
      }
      const scoresByCard = new Map<string, StudentScore[]>();
      allScores.forEach((sc) => {
        const key = `${sc.examination_id}:${sc.student_id}`;
        const list = scoresByCard.get(key);
        if (list) list.push(sc);
        else scoresByCard.set(key, [sc]);
      });
      const items: BatchReportItem[] = filteredReportCards.map((card) => ({
        card,
        scores: scoresByCard.get(`${card.examination_id}:${card.student_id}`) || [],
      }));
      setBatchPack(items);
    } catch (err) {
      notify('error', 'Could not get the report cards', err instanceof Error ? err.message : undefined);
    } finally {
      setPreparingPack(false);
    }
  };

  const handleSaveScores = async () => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    if (Object.keys(tooHigh).length > 0) {
      notify('error', 'Check the score in red', 'It is more than the highest mark allowed.');
      return;
    }
    setSaving(true);
    let keepForLater: (alreadyTried: boolean) => boolean = () => false;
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

      keepForLater = (alreadyTried) => {
        if (!user) return false;
        const before = new Map((sheetRef.current?.rows || []).map((r) => [r.student_id, rowValue('scores', { ...r })]));
        const kept = keepSheet({
          id: scoresId(scoreExamId, scoreClassId, scoreSubjectId),
          kind: 'scores',
          userId: user.id,
          label: `${selectedSubjectLabel} scores, ${selectedClassLabel}, ${selectedExamLabel}`,
          names: Object.fromEntries(classStudents.map((s) => [s.id, `${s.first_name} ${s.last_name}`])),
          rows: rowsToUpsert.filter((r) => before.get(r.student_id) !== rowValue('scores', r)),
          base: sheetRef.current?.base || {},
          alreadyTried,
        });
        if (!kept) return false;
        if (currentDraftKey) clearLocalScoreDraft(currentDraftKey);
        setScoreDirty(false);
        setDraftSavedAt(null);
        setSaveScoresConfirmOpen(false);
        notify(
          'success',
          'Saved on this device',
          clearedExistingIds.length > 0
            ? 'Scores you emptied are still in the records. Empty them again when you have internet.'
            : isOffline()
            ? 'They go to the school’s records by themselves when you have internet.'
            : 'Sending them now.'
        );
        return true;
      };
      if ((scoreWaiting || !canSaveDirectly(sheetRef.current)) && keepForLater(false)) return;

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
      void loadScoreRows(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId, classStudents.map((s) => s.id)).then((sheet) => {
        sheetRef.current = sheet;
      });
      if (currentDraftKey) clearLocalScoreDraft(currentDraftKey);
      setScoreDirty(false);
      setDraftSavedAt(null);
      setSaveScoresConfirmOpen(false);
      notify(
        'success',
        'Scores saved',
        `${rowsToUpsert.length} of ${classStudents.length} students have scores.`
      );
    } catch (err) {
      if (isOfflineError(err) && keepForLater(true)) return;
      notify('error', 'Could not save the scores', err instanceof Error ? err.message : undefined);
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

  const exam = exams.find((ex) => ex.id === examId) || exams[0] || null;
  const chosenExamId = exam?.id || '';

  // A class with no form teacher is published by the office, as soon as it has scores.
  useEffect(() => {
    const noTeacher = classes.filter((c) => !c.class_teacher_id).map((c) => c.id);
    if (!activeSchool || !chosenExamId || noTeacher.length === 0) {
      setScoredWithoutTeacher(new Set());
      return;
    }
    let current = true;
    const sb = requireSupabase();
    void Promise.all(
      noTeacher.map(async (classId) => {
        const { data } = await sb
          .from('student_scores')
          .select('class_id')
          .eq('school_id', activeSchool.id)
          .eq('examination_id', chosenExamId)
          .eq('class_id', classId)
          .limit(1);
        return data?.length ? classId : null;
      })
    ).then(
      (found) => current && setScoredWithoutTeacher(new Set(found.filter((c): c is string => c !== null))),
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [activeSchool, chosenExamId, classes]);

  const classState = (cls: SchoolClass): 'published' | 'ready' | 'waiting' => {
    const status = submissionByExamClass.get(`${chosenExamId}:${cls.id}`)?.status;
    if (status === 'published') return 'published';
    if (status === 'submitted') return 'ready';
    return !cls.class_teacher_id && scoredWithoutTeacher.has(cls.id) ? 'ready' : 'waiting';
  };

  const handlePublishResults = async () => {
    if (!activeSchool || !exam) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('publish_examination_results', {
        p_school_id: activeSchool.id,
        p_examination_id: exam.id,
      });
      if (error) throw error;
      notify('success', 'Results published', `Parents can now see ${data ?? 0} report card${data === 1 ? '' : 's'}.`);
      setPublishOpen(false);
      await loadBase();
    } catch (err) {
      notify('error', 'Could not publish the results', err instanceof Error ? err.message : undefined);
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
        `${classLabel(cls)} published`,
        `Parents can now see ${data ?? 0} report card${data === 1 ? '' : 's'}.`
      );
      setPublishClass(null);
      await loadBase();
    } catch (err) {
      notify('error', 'Could not publish this class', err instanceof Error ? err.message : undefined);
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
      notify('success', `${classLabel(cls)} results are ready`, 'Check them, then publish.');
      await Promise.all([loadBase(), openClassReview(ex, cls, true)]);
    } catch (err) {
      notify('error', 'Could not work out the results', err instanceof Error ? err.message : undefined);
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
        `They can now change ${classLabel(sendBackTarget.cls)} and send it again.`
      );
      setSendBackTarget(null);
      setSendBackNote('');
      await loadBase();
    } catch (err) {
      notify('error', 'Could not send it back', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const openClassReview = async (ex: Examination, cls: SchoolClass, refresh = false) => {
    if (!activeSchool) return;
    if (!refresh) {
      setReviewLoading(true);
      setReviewContext({ exam: ex, cls, students: [], subjects: [], scores: [], reportCards: [] });
    }
    try {
      const sb = requireSupabase();
      const [stuRes, scoreRows, rcRes] = await Promise.all([
        sb
          .from('students')
          .select('*')
          .eq('school_id', activeSchool.id)
          .eq('current_class_id', cls.id)
          .eq('status', 'active')
          .order('last_name'),
        fetchAllRows<StudentScore>(() =>
          sb
            .from('student_scores')
            .select('*')
            .eq('school_id', activeSchool.id)
            .eq('examination_id', ex.id)
            .eq('class_id', cls.id)
            .order('id')
        ),
        sb
          .from('report_cards')
          .select('*, student:students(*), class:classes(*), examination:examinations(*)')
          .eq('school_id', activeSchool.id)
          .eq('examination_id', ex.id)
          .eq('class_id', cls.id)
          .order('average_score', { ascending: false }),
      ]);
      if (stuRes.error) throw new Error(stuRes.error.message);
      if (rcRes.error) throw new Error(rcRes.error.message);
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
      notify('error', 'Could not load this class', err instanceof Error ? err.message : undefined);
      setReviewContext(null);
    } finally {
      setReviewLoading(false);
    }
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !currentAcademicSession || !currentTerm) {
      notify('error', 'Set the current term first', 'Open Terms and add a session, or make one of the terms current.');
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
      notify('success', 'Exam added', examTitle.trim());
      setExamModal(false);
      setExamTitle('');
      setExamId('');
      await loadBase();
    } catch (err) {
      notify('error', 'Could not add the exam', err instanceof Error ? err.message : undefined);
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
      notify('error', 'Could not add the subject', err instanceof Error ? err.message : undefined);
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
      const { error } = await sb.rpc('create_academic_session', {
        p_school_id: activeSchool.id,
        p_name: sessName.trim(),
        p_start_date: sessStart,
        p_end_date: sessEnd,
      });
      if (error) throw new Error(error.message);
      notify('success', 'Session added', `${sessName.trim()} with its three terms.`);
      setSessionModal(false);
      await loadBase();
      await refreshWorkspace();
    } catch (err) {
      notify('error', 'Could not add the session', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchCurrentTerm = async (term: Term) => {
    if (!activeSchool) return;
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('set_current_term', { p_term_id: term.id });
      if (error) throw new Error(error.message);
      notify('success', 'Current term changed', term.name);
      setTermToSet(null);
      await loadBase();
      await refreshWorkspace();
    } catch (err) {
      notify('error', 'Could not change the current term', err instanceof Error ? err.message : undefined);
    }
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
      notify('error', 'Could not load the scores', err instanceof Error ? err.message : undefined);
    } finally {
      setEditingRemarksLoading(false);
    }
  };

  const handleSaveRemarks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRemarksCard) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const remarks = {
        class_teacher_remark: classTeacherRemarkInput.trim() || null,
        principal_remark: principalRemarkInput.trim() || null,
      };
      const { error } = await sb.from('report_cards').update(remarks).eq('id', editingRemarksCard.id);
      if (error) throw new Error(error.message);
      const change = (row: ReportCard) => (row.id === editingRemarksCard.id ? { ...row, ...remarks } : row);
      setReportCards((prev) => prev.map(change));
      setReviewContext((prev) => (prev ? { ...prev, reportCards: prev.reportCards.map(change) } : prev));
      notify('success', 'Comments saved');
      setEditingRemarksCard(null);
    } catch (err) {
      notify('error', 'Could not save the comments', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  /** One student's report card, from the scores already on the class page. */
  const openFromReview = (rc: ReportCard) => {
    if (!reviewContext) return;
    const bySubject = new Map(reviewContext.subjects.map((sub) => [sub.id, sub]));
    const localScores = reviewContext.scores
      .filter((sc) => sc.student_id === rc.student_id)
      .map((sc) => (sc.subject ? sc : { ...sc, subject: bySubject.get(sc.subject_id) }));
    void openRemarksWithReport(
      {
        ...rc,
        class: rc.class || reviewContext.cls,
        examination: rc.examination || reviewContext.exam,
        total_students_in_class: rc.total_students_in_class || reviewContext.students.length,
      },
      localScores
    );
  };

  const groups = {
    ready: classes.filter((c) => classState(c) === 'ready'),
    waiting: classes.filter((c) => classState(c) === 'waiting'),
    published: classes.filter((c) => classState(c) === 'published'),
  };
  const teacherName = (cls: SchoolClass) => {
    const t = cls.class_teacher_id ? teacherById.get(cls.class_teacher_id) : null;
    return t ? `${t.first_name} ${t.last_name}` : '';
  };
  const countClasses = (n: number) => `${n} class${n === 1 ? '' : 'es'}`;
  const termName = (ex: Examination) => terms.find((t) => t.id === ex.term_id)?.name || '';
  const termExams = examsForTerm(exams, currentTerm?.id);

  const addExam = (look: string) => (
    <button type="button" onClick={() => setExamModal(true)} className={look}>
      <Plus className="h-5 w-5" />
      Add an exam
    </button>
  );
  const publishButton = (
    <button type="button" onClick={() => setPublishOpen(true)} className={btnMain}>
      <Send className="h-5 w-5" />
      Publish {countClasses(groups.ready.length)}
    </button>
  );
  const saveScores = (
    <button
      type="button"
      disabled={saving || !scoreDirty}
      onClick={() => (gradeSummary.missingCount > 0 ? setSaveScoresConfirmOpen(true) : void handleSaveScores())}
      className={btnMain}
    >
      {saving ? 'Saving' : scoreWaiting && !scoreDirty ? 'Waiting to be sent' : scoreDirty || gradeSummary.enteredCount === 0 ? 'Save scores' : 'Scores saved'}
    </button>
  );
  const printAll = (
    <button type="button" disabled={preparingPack || filteredReportCards.length === 0} onClick={() => void handleBatchPrintPack()} className={btnMain}>
      <Printer className="h-5 w-5" />
      {preparingPack ? 'Getting them ready' : `Print ${filteredReportCards.length} report card${filteredReportCards.length === 1 ? '' : 's'}`}
    </button>
  );
  const addSubject = (
    <button type="button" onClick={() => setSubjectModal(true)} className={btnMain}>
      <Plus className="h-5 w-5" />
      Add a subject
    </button>
  );
  const addSession = (
    <button type="button" onClick={() => setSessionModal(true)} className={btnMain}>
      <Plus className="h-5 w-5" />
      Add a session
    </button>
  );
  const mainAction = loading
    ? null
    : tab === 'exams'
    ? groups.ready.length > 0
      ? publishButton
      : addExam(btnMain)
    : tab === 'scores'
    ? classStudents.length > 0
      ? saveScores
      : null
    : tab === 'reports'
    ? reportCards.length > 0
      ? printAll
      : null
    : tab === 'subjects'
    ? addSubject
    : addSession;

  const examBand = exam && classes.length > 0 && (
    <>
      <p className="mb-3 mt-5 lg:mt-0">
        <span className="font-display text-[28px] font-bold leading-none">{groups.published.length}</span> of {countClasses(classes.length)} published
      </p>
      <Meter onBand label="Classes published" value={groups.published.length} max={classes.length} />
      <p className="mt-2.5 text-sm text-white/80">
        {groups.ready.length} ready to publish, {groups.waiting.length} still waiting
      </p>
    </>
  );
  const scoreBand = classStudents.length > 0 && (
    <>
      <div className="mb-3 mt-5 flex items-baseline justify-between gap-3 lg:mt-0">
        <p>
          <span className="font-display text-[28px] font-bold leading-none">{completeCount}</span> of {classStudents.length} students complete
        </p>
        {scoreDirty && (
          <p className="text-right text-sm text-white/80">
            {draftSavedAt ? `Kept on this device, ${formatDraftSavedTime(draftSavedAt)}` : 'Not saved yet'}
          </p>
        )}
      </div>
      <Meter onBand label="Students with all their scores" value={completeCount} max={classStudents.length} />
    </>
  );
  const band = loading ? null : tab === 'exams' ? examBand : tab === 'scores' ? scoreBand : null;
  const changeTab = (next: ResultsTab) => {
    if (tab === 'scores' && next !== 'scores' && !confirmDiscardScores()) return;
    setTab(next);
  };

  const classRows = (title: string, list: SchoolClass[], state: 'ready' | 'waiting' | 'published') =>
    list.length > 0 &&
    exam && (
      <section>
        <h2 className="mb-1 text-lg font-bold">{title}</h2>
        <List columns>
          {list.map((cls) => {
            const teacher = teacherName(cls);
            const sent = submissionByExamClass.get(`${exam.id}:${cls.id}`)?.submitted_at;
            const sentOn = sent ? new Date(sent).toLocaleDateString('en-NG', { day: 'numeric', month: 'long' }) : '';
            return (
              <ListRow
                key={cls.id}
                icon={state === 'published' ? CheckCircle2 : state === 'ready' ? Send : Clock}
                highlight={state === 'ready'}
                title={classLabel(cls)}
                detail={
                  state === 'ready'
                    ? teacher
                      ? `Sent by ${teacher}${sentOn ? `, ${sentOn}` : ''}`
                      : 'No form teacher, so you publish it'
                    : state === 'waiting'
                    ? teacher
                      ? `Waiting for ${teacher}`
                      : 'No scores and no form teacher yet'
                    : teacher || 'No form teacher'
                }
                onClick={() => void openClassReview(exam, cls)}
              />
            );
          })}
        </List>
      </section>
    );

  const reviewState = reviewContext ? classState(reviewContext.cls) : 'waiting';
  const reviewBusy = Boolean(publishingClassId);
  const publishThisClass = reviewContext && reviewState === 'ready' && (
    <button type="button" disabled={reviewBusy} onClick={() => setPublishClass({ exam: reviewContext.exam, cls: reviewContext.cls })} className={btnMain}>
      <Send className="h-5 w-5" />
      Publish this class
    </button>
  );

  const dialogs = (
    <>
      <Modal open={examModal} onClose={() => setExamModal(false)} title="Add an exam" size="sm">
        <form onSubmit={handleCreateExam} className="space-y-4">
          <div>
            <label className="label" htmlFor="exam-title">Name</label>
            <input
              id="exam-title"
              type="text"
              required
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              placeholder={`${currentTerm?.name || 'First Term'} Exam`}
              className="field mt-1.5 w-full"
            />
          </div>
          <div>
            <label className="label" htmlFor="exam-start">First day</label>
            <input id="exam-start" type="date" value={examStart} onChange={(e) => setExamStart(e.target.value)} className="field mt-1.5 w-full" />
            <p className="mt-1.5 text-sm text-slate-600">You can leave this empty.</p>
          </div>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Adding' : 'Add exam'}
          </button>
        </form>
      </Modal>

      <Modal open={examPickerOpen} onClose={() => setExamPickerOpen(false)} title="Which exam?" size="sm">
        <List>
          {exams.map((ex) => (
            <ListRow
              key={ex.id}
              title={ex.title}
              detail={termName(ex)}
              side={ex.id === chosenExamId ? 'Showing' : undefined}
              onClick={() => {
                setExamId(ex.id);
                setExamPickerOpen(false);
              }}
            />
          ))}
        </List>
      </Modal>

      <Modal open={subjectModal} onClose={() => setSubjectModal(false)} title="Add a subject" size="sm">
        <form onSubmit={handleCreateSubject} className="space-y-4">
          <div>
            <label className="label" htmlFor="subject-name">Subject</label>
            <input id="subject-name" type="text" required value={subjName} onChange={(e) => setSubjName(e.target.value)} placeholder="Physics" className="field mt-1.5 w-full" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="subject-code">Short name</label>
              <input id="subject-code" type="text" required value={subjCode} onChange={(e) => setSubjCode(e.target.value)} placeholder="PHY" className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="subject-level">For</label>
              <select
                id="subject-level"
                value={subjLevel}
                onChange={(e) => setSubjLevel(e.target.value as 'all' | LevelCategory)}
                className="field mt-1.5 w-full"
              >
                <option value="all">Every level</option>
                {categoriesForLevels(meta.levels).map((lv) => (
                  <option key={lv} value={lv}>
                    {CATEGORY_LABELS[lv]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Adding' : 'Add subject'}
          </button>
        </form>
      </Modal>

      <Modal open={sessionModal} onClose={() => setSessionModal(false)} title="Add a session" size="sm">
        <form onSubmit={handleCreateSession} className="space-y-4">
          <div>
            <label className="label" htmlFor="session-name">School year</label>
            <input id="session-name" type="text" required value={sessName} onChange={(e) => setSessName(e.target.value)} placeholder="2027/2028" className="field mt-1.5 w-full" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="session-start">First day</label>
              <input id="session-start" type="date" required value={sessStart} onChange={(e) => setSessStart(e.target.value)} className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="session-end">Last day</label>
              <input id="session-end" type="date" required value={sessEnd} onChange={(e) => setSessEnd(e.target.value)} className="field mt-1.5 w-full" />
            </div>
          </div>
          <p className="text-sm text-slate-600">We add First, Second and Third Term for you.</p>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Adding' : 'Add session'}
          </button>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(termToSet)}
        onClose={() => setTermToSet(null)}
        onConfirm={() => termToSet && void handleSwitchCurrentTerm(termToSet)}
        title={`Make ${termToSet?.name || 'this'} the current term?`}
        message="The whole school moves to this term: attendance, scores and fees all follow it."
        confirmLabel="Make current"
      />

      <Modal open={publishOpen && Boolean(exam)} onClose={() => setPublishOpen(false)} title={`Publish ${countClasses(groups.ready.length)}?`} size="sm">
        <div className="space-y-4">
          <p>
            Parents will get a message and can open the report cards for <strong>{exam?.title}</strong>.
          </p>
          <div className="rounded-xl bg-slate-100 p-4">
            <p className="font-bold">Publishing now</p>
            <p className="text-slate-600">{groups.ready.map(classLabel).join(', ')}</p>
          </div>
          {groups.waiting.length > 0 && (
            <p className="text-sm text-slate-600">
              Not included, because they are not ready: {groups.waiting.map(classLabel).join(', ')}.
            </p>
          )}
          <button type="button" disabled={saving} onClick={() => void handlePublishResults()} className="btn-main w-full">
            {saving ? 'Publishing' : 'Publish and tell parents'}
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(publishClass)}
        onClose={() => setPublishClass(null)}
        onConfirm={() => publishClass && void handlePublishSingleClass(publishClass.exam, publishClass.cls)}
        loading={reviewBusy}
        title={`Publish ${classLabel(publishClass?.cls)}?`}
        message="Parents will get a message and can open the report cards."
        confirmLabel="Publish and tell parents"
      />

      <Modal
        open={Boolean(sendBackTarget)}
        onClose={() => setSendBackTarget(null)}
        title={`Send ${classLabel(sendBackTarget?.cls)} back?`}
        size="sm"
      >
        <form onSubmit={handleSendBackSubmit} className="space-y-4">
          <div>
            <label className="label" htmlFor="send-back-note">What should the form teacher change?</label>
            <textarea
              id="send-back-note"
              required
              rows={3}
              value={sendBackNote}
              onChange={(e) => setSendBackNote(e.target.value)}
              placeholder="Please check the Maths scores for Ada and Tunde."
              className="field mt-1.5 w-full"
            />
          </div>
          <button type="submit" disabled={saving || !sendBackNote.trim()} className="btn-main w-full">
            {saving ? 'Sending' : 'Send back'}
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingRemarksCard)}
        onClose={() => setEditingRemarksCard(null)}
        title={`${editingRemarksCard?.student?.first_name || ''} ${editingRemarksCard?.student?.last_name || ''}`.trim() || 'Report card'}
        subtitle={[classLabel(editingRemarksCard?.class), editingRemarksCard?.examination?.title].filter(Boolean).join(', ') || undefined}
        size="xl"
        printable
      >
        {editingRemarksCard && (
          <form onSubmit={handleSaveRemarks} className="space-y-5">
            <div className="no-print flex flex-wrap gap-3">
              <button type="button" onClick={() => window.print()} className={btnPlain}>
                <Printer className="h-5 w-5" />
                Print
              </button>
              <button type="button" onClick={() => void downloadReportCardPdf(editingRemarksCard)} className={btnPlain}>
                <Download className="h-5 w-5" />
                Download PDF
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
            <div className="no-print space-y-4">
              <div>
                <label className="label" htmlFor="principal-comment">Principal&apos;s comment</label>
                <textarea
                  id="principal-comment"
                  rows={3}
                  value={principalRemarkInput}
                  onChange={(e) => setPrincipalRemarkInput(e.target.value)}
                  placeholder="Good work this term. Keep it up."
                  className="field mt-1.5 w-full"
                />
              </div>
              <div>
                <label className="label" htmlFor="teacher-comment">Form teacher&apos;s comment</label>
                <textarea
                  id="teacher-comment"
                  rows={3}
                  value={classTeacherRemarkInput}
                  onChange={(e) => setClassTeacherRemarkInput(e.target.value)}
                  placeholder="Works hard and takes part in class."
                  className="field mt-1.5 w-full"
                />
              </div>
              <button type="submit" disabled={saving} className="btn-main w-full sm:w-auto">
                {saving ? 'Saving' : 'Save comments'}
              </button>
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
      />
    </>
  );

  if (reviewContext) {
    const { cls, exam: reviewExam } = reviewContext;
    const teacher = teacherName(cls);
    const written = reviewContext.reportCards.filter((rc) => rc.principal_remark?.trim()).length;
    return (
      <SubPage id="class-results" onClose={() => setReviewContext(null)}>
        <PageHeader title={classLabel(cls)} subtitle={reviewExam.title} actions={publishThisClass || undefined} barActions={null} />
        <div className="mb-6 rounded-xl bg-slate-100 p-4">
          <p className="font-bold">
            {reviewState === 'published'
              ? 'Published. Parents can see these results.'
              : reviewState === 'ready'
              ? teacher
                ? `${teacher} has checked these results and sent them to you.`
                : 'This class has no form teacher, so you check and publish it.'
              : teacher
              ? `${teacher} has not sent these results yet.`
              : 'This class has no form teacher yet.'}
          </p>
          {reviewContext.reportCards.length > 0 && (
            <p className="mt-0.5 text-sm text-slate-600">
              Principal&apos;s comment written for {written} of {reviewContext.reportCards.length} students. Open a student to add one.
            </p>
          )}
          {(!cls.class_teacher_id || reviewState === 'ready') && reviewState !== 'published' && (
            <div className="mt-3 flex flex-wrap gap-3">
              {!cls.class_teacher_id && (
                <>
                  <button type="button" disabled={reviewBusy} onClick={() => void handleCompileUnassignedClass(reviewExam, cls)} className={btnPlain}>
                    {reviewBusy ? 'Working' : 'Work out the results'}
                  </button>
                  <button type="button" onClick={() => onNavigate?.('classes')} className={btnPlain}>
                    Choose a form teacher
                  </button>
                </>
              )}
              {submissionByExamClass.get(`${reviewExam.id}:${cls.id}`)?.status === 'submitted' && (
                <button
                  type="button"
                  onClick={() => {
                    setSendBackNote('');
                    setSendBackTarget({ exam: reviewExam, cls });
                  }}
                  className={btnPlain}
                >
                  Send back to the teacher
                </button>
              )}
            </div>
          )}
        </div>
        {reviewLoading ? (
          <SkeletonRows rows={6} cols={5} />
        ) : (
          <ClassResultsSheet
            readOnly
            classLabel={classLabel(cls)}
            examTitle={reviewExam.title}
            students={reviewContext.students}
            subjects={reviewContext.subjects}
            scores={reviewContext.scores}
            reportCards={reviewContext.reportCards}
            gradingScale={settings?.grading_scale}
            showRankings={settings?.show_class_rankings !== false}
            onSelectStudent={(_student, rc) => rc && openFromReview(rc)}
            onEditRemark={openFromReview}
          />
        )}
        {publishThisClass && <StickyAction>{publishThisClass}</StickyAction>}
        {dialogs}
      </SubPage>
    );
  }

  return (
    <div>
      <PageHeader
        title="Results"
        subtitle={tab === 'scores' ? `${selectedClassLabel}, ${selectedSubjectLabel}` : undefined}
        helpId="admin-publish-results"
        actions={
          <>
            {tab === 'exams' && groups.ready.length > 0 && addExam(btnPlain)}
            {tab === 'scores' && (
              <button type="button" onClick={() => setScorePickerOpen(true)} className={btnPlain}>
                <SlidersHorizontal className="h-5 w-5" />
                Change class or subject
              </button>
            )}
            {mainAction}
          </>
        }
        barActions={
          tab === 'scores' ? (
            <button type="button" aria-label="Choose class, subject and exam" onClick={() => setScorePickerOpen(true)} className={barIcon}>
              <SlidersHorizontal className="h-6 w-6" />
            </button>
          ) : null
        }
      />
      {desktop ? (
        <>
          <div className="mb-6">
            <Chips label="Show" value={tab} options={TABS} onChange={changeTab} />
          </div>
          {band && <PageBand>{band}</PageBand>}
        </>
      ) : (
        <PageBand>
          <Chips label="Show" value={tab} options={TABS} onChange={changeTab} onBand />
          {band}
        </PageBand>
      )}

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : tab === 'exams' ? (
        !exam ? (
          <EmptyState
            icon={Award}
            title="No exams yet"
            description="Add an exam such as First Term Exam. Then teachers can enter scores for it."
            helpId="admin-publish-results"
          />
        ) : (
          <div className="space-y-8">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-lg font-bold">{exam.title}</p>
                {termName(exam) && <p className="text-sm text-slate-600">{termName(exam)}</p>}
              </div>
              {exams.length > 1 && (
                <button type="button" onClick={() => setExamPickerOpen(true)} className={`${textLink} shrink-0`}>
                  Another exam
                </button>
              )}
            </div>
            {classes.length === 0 && (
              <EmptyState icon={BookOpen} title="No classes yet" description="Add your classes first. Then their results will show here." />
            )}
            {classRows('Ready to publish', groups.ready, 'ready')}
            {classRows('Waiting', groups.waiting, 'waiting')}
            {classRows('Published', groups.published, 'published')}
            {!desktop && groups.ready.length > 0 && addExam(btnPlain)}
          </div>
        )
      ) : tab === 'scores' ? (
        classStudents.length === 0 || !scoreExamId || !scoreSubjectId ? (
          <EmptyState
            icon={Award}
            title={exams.length === 0 ? 'No exam yet' : subjects.length === 0 ? 'No subjects yet' : 'No students in this class yet'}
            description={
              exams.length === 0
                ? 'Open Exams and add one. Then you can enter scores.'
                : subjects.length === 0
                ? 'Open Subjects and add one. Then you can enter scores.'
                : 'Choose another class.'
            }
            action={
              exams.length > 0 && subjects.length > 0 ? (
                <button type="button" onClick={() => setScorePickerOpen(true)} className={btnPlain}>
                  Choose another class
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => setScorePickerOpen(true)}
              className="mb-2 flex min-h-[44px] w-full items-center justify-between gap-3 text-left lg:hidden"
            >
              <span className="min-w-0 truncate text-slate-600">{selectedExamLabel}</span>
              <span className={textLink}>Change</span>
            </button>
            <VoiceScoreEntry students={classStudents} drafts={scoreDrafts} onScore={updateScoreCell} />
            <ScoreSheet
              students={classStudents}
              drafts={scoreDrafts}
              tooHigh={tooHigh}
              gradingScale={settings?.grading_scale}
              onChange={updateScoreCell}
            />
            {gradeSummary.enteredCount > 0 && (
              <p className="mt-6 text-slate-600">
                Class average {gradeSummary.avg.toFixed(1)}%. {gradeSummary.passRate}% have 50 or more.
              </p>
            )}
          </>
        )
      ) : tab === 'reports' ? (
        reportCards.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No report cards yet"
            description="They are made when a form teacher sends a class to you, or when you publish it."
          />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:flex">
              <select
                aria-label="Exam"
                value={reportExamFilter ?? ''}
                onChange={(e) => {
                  setReportExamFilter(e.target.value);
                  setShownCards(PAGE);
                }}
                className="field w-full lg:!w-auto"
              >
                <option value="">Every exam</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
              <select
                aria-label="Class"
                value={reportClassFilter}
                onChange={(e) => {
                  setReportClassFilter(e.target.value);
                  setShownCards(PAGE);
                }}
                className="field w-full lg:!w-auto"
              >
                <option value="">Every class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {classLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            {filteredReportCards.length === 0 && <p className="text-slate-600">No report cards here. Choose another exam or class.</p>}
            <List columns>
              {filteredReportCards.slice(0, shownCards).map((rc) => {
                const name = `${rc.student?.first_name || ''} ${rc.student?.last_name || ''}`.trim();
                return (
                  <ListRow
                    key={rc.id}
                    lead={<Avatar name={name} src={rc.student?.photo_url} />}
                    title={name}
                    detail={[
                      classLabel(rc.class),
                      settings?.show_class_rankings !== false && rc.class_position
                        ? `number ${rc.class_position} of ${rc.total_students_in_class}`
                        : '',
                      reportExamFilter ? '' : rc.examination?.title,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    side={<span className="text-base text-slate-900">{Number(rc.average_score).toFixed(1)}%</span>}
                    onClick={() => void openRemarksWithReport(rc)}
                  />
                );
              })}
            </List>
            {filteredReportCards.length > shownCards && (
              <button type="button" onClick={() => setShownCards((n) => n + PAGE)} className={`${btnPlain} mt-5`}>
                Show more
              </button>
            )}
          </>
        )
      ) : tab === 'subjects' ? (
        subjects.length === 0 ? (
          <EmptyState icon={BookOpen} title="No subjects yet" description="Add the subjects your school teaches, such as Mathematics." />
        ) : (
          <List columns>
            {subjects.map((s) => (
              <ListRow
                key={s.id}
                icon={BookOpen}
                title={s.name}
                detail={s.level_category === 'all' ? 'Every level' : CATEGORY_LABELS[s.level_category as LevelCategory] || s.level_category}
                side={s.code}
              />
            ))}
          </List>
        )
      ) : (
        <div className="space-y-6">
          {sessions.length === 0 && (
            <EmptyState icon={Clock} title="No session yet" description="Add this school year. We add its three terms for you." />
          )}
          {sessions.map((sess) => {
            const rows = (
              <List>
                {terms
                  .filter((t) => t.session_id === sess.id)
                  .map((tm) => (
                    <li key={tm.id} className="flex min-h-[60px] items-center justify-between gap-3 py-2">
                      <span className="text-base font-bold">{tm.name}</span>
                      {tm.is_current ? (
                        <span className="text-sm font-bold text-emerald-700">Current term</span>
                      ) : (
                        <button type="button" onClick={() => setTermToSet(tm)} className={textLink}>
                          Make current
                        </button>
                      )}
                    </li>
                  ))}
              </List>
            );
            return sess.is_current ? (
              <section key={sess.id}>
                <h2 className="text-lg font-bold">{sess.name}, this year</h2>
                {rows}
              </section>
            ) : (
              <Fold key={sess.id} title={sess.name}>
                {rows}
              </Fold>
            );
          })}
        </div>
      )}

      {mainAction && <StickyAction>{mainAction}</StickyAction>}

      <Modal open={scorePickerOpen} onClose={() => setScorePickerOpen(false)} title="Which scores?" size="sm">
        <div className="space-y-4">
          {[
            {
              id: 'score-class',
              label: 'Class',
              value: scoreClassId,
              set: setScoreClassId,
              options: classes.map((c) => ({ id: c.id, name: classLabel(c) })),
            },
            {
              id: 'score-subject',
              label: 'Subject',
              value: scoreSubjectId,
              set: setScoreSubjectId,
              options: subjectsForClass(subjects, links, scoreClassId),
            },
            {
              id: 'score-exam',
              label: 'Exam',
              value: scoreExamId,
              set: setScoreExamId,
              options: termExams.map((ex) => ({ id: ex.id, name: ex.title })),
            },
          ].map((pick) => (
            <div key={pick.id}>
              <label className="label" htmlFor={pick.id}>{pick.label}</label>
              <select
                id={pick.id}
                value={pick.value}
                onChange={(e) => {
                  if (confirmDiscardScores()) pick.set(e.target.value);
                }}
                className="field mt-1.5 w-full"
              >
                {pick.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button type="button" onClick={() => setScorePickerOpen(false)} className="btn-main w-full">
            Show scores
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={saveScoresConfirmOpen}
        onClose={() => setSaveScoresConfirmOpen(false)}
        onConfirm={() => void handleSaveScores()}
        loading={saving}
        title="Save these scores?"
        message={`${gradeSummary.missingCount} of ${gradeSummary.totalStudents} students have no scores yet. You can add them later.`}
        confirmLabel="Save scores"
      />
      {dialogs}
    </div>
  );
}
