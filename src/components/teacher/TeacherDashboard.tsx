import { TeacherNextStep } from './TeacherNextStep';
import { examsForTerm, subjectsForClass } from '../../lib/scope';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  BookText,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  GraduationCap,
  LayoutDashboard,
  MessageSquare,
  Save,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  dismissAttentionRule,
  filterActiveAttention,
  loadAttentionRules,
  saveAttentionRules,
  snoozeAttentionRule,
  type AttentionItem,
  type AttentionRule,
} from '../../lib/attention';
import { cacheKey, getCached, invalidateCachePrefix, setCached } from '../../lib/cache';
import { calculateGrade } from '../../lib/formatters';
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
import { localIsoDate } from '../../lib/today';
import type {
  Announcement,
  AttendanceRecord,
  Examination,
  SchoolClass,
  Student,
  StudentScore,
  Subject,
  Teacher,
  TeacherAssignment,
  TimetableSlot,
} from '../../types/database';
import { AppShell, type NavItem } from '../layout/AppShell';
import { useHashTab } from '../../hooks/useHashTab';
import { AttendanceRoster } from '../shared/AttendanceRoster';
import {
  confirmDiscard,
  isValidSchoolDay,
  nearestSchoolDay,
  useStickyBarOffset,
  useUnsavedChangesWarning,
  type AttendanceStatus,
} from '../shared/AttendanceTools';
import { CalendarModule } from '../shared/CalendarModule';
import { CommandLauncher } from '../shared/CommandLauncher';
import { CommunicationModule } from '../shared/CommunicationModule';
import { TimetableModule } from '../shared/TimetableModule';
import { TodayList } from '../shared/TodayList';
import { ConfirmDialog, EmptyState, Modal, PageHeader, ResponsiveTable, SkeletonRows, StatCard, StatusText } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { TeacherAssignmentsView, TeacherLessonsView } from './TeacherLessonsAndAssignments';
import { ClassResultsPage } from './ClassResultsPage';
import { ExportButton } from '../ui/ExportButton';
import { ProductTour } from '../help/ProductTour';
import { triggerReplayTour } from '../../lib/tours';

const TEACHER_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'My Day' },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck, group: 'My Day' },
  { id: 'classes', label: 'My Classes', icon: BookOpen, group: 'My Classes' },
  { id: 'timetable', label: 'Timetable', icon: Clock, group: 'My Classes' },
  { id: 'academics', label: 'Enter Scores', icon: Award, group: 'My Classes' },
  { id: 'class-results', label: 'Class Results', icon: FileText, group: 'My Classes' },
  { id: 'assignments', label: 'Homework', icon: ClipboardList, group: 'My Classes' },
  { id: 'lessons', label: 'Lesson Plans', icon: BookText, group: 'My Classes' },
  { id: 'communication', label: 'Messages', icon: MessageSquare, group: 'School'  },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'School'  },
];

const TEACHER_TAB_IDS = TEACHER_NAV.map((i) => i.id);

// Quick-access tabs for phones; everything else is under "More".
const TEACHER_BOTTOM_TABS: NavItem[] = TEACHER_NAV.filter((i) =>
  ['overview', 'attendance', 'assignments', 'communication'].includes(i.id)
).map((i) => (i.id === 'communication' ? { ...i, label: 'Messages' } : i));

export function TeacherDashboard() {
  const { activeSchool, user, settings, currentTerm } = useAuth();
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useHashTab(TEACHER_TAB_IDS);
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [assignedClasses, setAssignedClasses] = useState<SchoolClass[]>([]);
  const [assignedSubjects, setAssignedSubjects] = useState<Subject[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [todayAttCount, setTodayAttCount] = useState(0);
  const [pendingHwCount, setPendingHwCount] = useState(0);
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);

  const teacherWelcomeKey =
    activeSchool && user ? `edubridge:teacher-welcome:${activeSchool.id}:${user.id}` : '';

  useEffect(() => {
    if (!teacherWelcomeKey) return;
    try {
      setWelcomeDismissed(localStorage.getItem(teacherWelcomeKey) === '1');
    } catch {
      setWelcomeDismissed(false);
    }
  }, [teacherWelcomeKey]);

  const dismissTeacherWelcome = () => {
    setWelcomeDismissed(true);
    if (!teacherWelcomeKey) return;
    try {
      localStorage.setItem(teacherWelcomeKey, '1');
    } catch {
      // ignore storage errors
    }
  };
  const [unmarkedAttClasses, setUnmarkedAttClasses] = useState<Array<{ id: string; label: string; studentCount: number }>>([]);
  const [incompleteScoreTasks, setIncompleteScoreTasks] = useState<
    Array<{
      examId: string;
      examTitle: string;
      classId: string;
      classLabel: string;
      subjectId: string;
      subjectName: string;
      missingCount: number;
      totalCount: number;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [workspaceFailed, setWorkspaceFailed] = useState(false);
  const [attentionRules, setAttentionRules] = useState<Record<string, AttentionRule>>({});

  // Selected class for the form teacher's Class Results page
  const [selectedResultsClassId, setSelectedResultsClassId] = useState('');
  const [assignedClassFilter, setAssignedClassFilter] = useState('all');

  // Attendance state
  const [attClassId, setAttClassId] = useState('');
  const [attDate, setAttDate] = useState(() => nearestSchoolDay());
  const [attPeriodLabel, setAttPeriodLabel] = useState('');
  const [attMarks, setAttMarks] = useState<Record<string, AttendanceStatus>>({});
  const [attNotes, setAttNotes] = useState<Record<string, string>>({});
  const [attSubmitted, setAttSubmitted] = useState(false);
  const [attDirty, setAttDirty] = useState(false);
  const [todayPeriods, setTodayPeriods] = useState<TimetableSlot[]>([]);
  const [lessonPlanSeed, setLessonPlanSeed] = useState<{
    classId: string;
    subjectId: string;
    timetableSlotId: string;
  } | null>(null);

  // Score Entry state
  const [scoreExamId, setScoreExamId] = useState('');
  const [scoreClassId, setScoreClassId] = useState('');
  const [scoreSubjectId, setScoreSubjectId] = useState('');
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, ScoreDraftCell>>({});
  const existingScoreIdsRef = useRef<Set<string>>(new Set());
  const [scoreDirty, setScoreDirty] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [gradePickerOpen, setGradePickerOpen] = useState(false);
  const [submitScoresConfirmOpen, setSubmitScoresConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  useUnsavedChangesWarning(attDirty || scoreDirty);

  useEffect(() => {
    if (!activeSchool?.id || !user?.id) {
      setAttentionRules({});
      return;
    }
    setAttentionRules(loadAttentionRules(activeSchool.id, user.id));
  }, [activeSchool?.id, user?.id]);

  const loadTeacherWorkspace = useCallback(async () => {
    if (!activeSchool || !user) return;
    const wsKey = cacheKey(activeSchool.id, `teacher-ws:${user.id}`);
    const cached = getCached<{
      teacher: Teacher;
      assignments: TeacherAssignment[];
      assignedClasses: SchoolClass[];
      assignedSubjects: Subject[];
      students: Student[];
      exams: Examination[];
      announcements: Announcement[];
      todayAttCount: number;
      pendingHwCount: number;
      unmarkedAttClasses?: Array<{ id: string; label: string; studentCount: number }>;
      incompleteScoreTasks?: Array<{
        examId: string;
        examTitle: string;
        classId: string;
        classLabel: string;
        subjectId: string;
        subjectName: string;
        missingCount: number;
        totalCount: number;
      }>;
    }>(wsKey, 90_000);

    if (cached.hit && cached.data) {
      setTeacher(cached.data.teacher);
      setAssignments(cached.data.assignments);
      setAssignedClasses(cached.data.assignedClasses);
      setAssignedSubjects(cached.data.assignedSubjects);
      setStudents(cached.data.students);
      setExams(cached.data.exams);
      setAnnouncements(cached.data.announcements);
      setTodayAttCount(cached.data.todayAttCount);
      setPendingHwCount(cached.data.pendingHwCount);
      setUnmarkedAttClasses(cached.data.unmarkedAttClasses || []);
      setIncompleteScoreTasks(cached.data.incompleteScoreTasks || []);
      setLoading(false);
    } else {
      setLoading(true);
    }

    try {
      const sb = requireSupabase();
      const { data: tch, error: tchError } = await sb
        .from('teachers')
        .select('*')
        .eq('school_id', activeSchool.id)
        .eq('user_id', user.id)
        .maybeSingle();

      setWorkspaceFailed(Boolean(tchError));
      if (!tch) {
        setTeacher(null);
        setLoading(false);
        return;
      }
      setTeacher(tch as Teacher);

      const [taRes, formClsRes, examRes, annRes, hwRes] = await Promise.all([
        sb
          .from('teacher_assignments')
          .select('*, class:classes(*), subject:subjects(*)')
          .eq('school_id', activeSchool.id)
          .eq('teacher_id', tch.id),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).eq('class_teacher_id', tch.id),
        sb.from('examinations').select('*').eq('school_id', activeSchool.id).order('created_at', { ascending: false }),
        sb.from('announcements').select('*').eq('school_id', activeSchool.id).order('published_at', { ascending: false }).limit(5),
        sb.from('assignments').select('id').eq('school_id', activeSchool.id).eq('teacher_id', tch.id).eq('status', 'published'),
      ]);

      const taList = (taRes.data as TeacherAssignment[]) || [];
      setAssignments(taList);

      // Deduplicate assigned classes & subjects
      const clsMap = new Map<string, SchoolClass>();
      ((formClsRes.data as SchoolClass[]) || []).forEach((c) => clsMap.set(c.id, c));
      taList.forEach((ta) => {
        if (ta.class) clsMap.set(ta.class.id, ta.class);
      });
      const clsList = Array.from(clsMap.values());
      setAssignedClasses(clsList);

      const subjMap = new Map<string, Subject>();
      taList.forEach((ta) => {
        if (ta.subject) subjMap.set(ta.subject.id, ta.subject);
      });
      if (subjMap.size === 0) {
        const { data: allSubj } = await sb.from('subjects').select('*').eq('school_id', activeSchool.id);
        ((allSubj as Subject[]) || []).forEach((s) => subjMap.set(s.id, s));
      }
      const sbjList = Array.from(subjMap.values());
      setAssignedSubjects(sbjList);

      const classIds = clsList.map((c) => c.id);
      let loadedStudents: Student[] = [];
      let loadedAttCount = 0;
      const markedClassIds = new Set<string>();
      if (classIds.length > 0) {
        const today = localIsoDate();
        const [stRes, attRes] = await Promise.all([
          sb
            .from('students')
            .select('*, class:classes(name, arm)')
            .eq('school_id', activeSchool.id)
            .in('current_class_id', classIds)
            .eq('status', 'active')
            .order('last_name'),
          sb
            .from('attendance')
            .select('id, class_id')
            .eq('school_id', activeSchool.id)
            .in('class_id', classIds)
            .eq('attendance_date', today),
        ]);
        if (stRes.error || attRes.error) setWorkspaceFailed(true);
        loadedStudents = (stRes.data as Student[]) || [];
        const attRows = (attRes.data as Array<{ id: string; class_id: string }>) || [];
        loadedAttCount = attRows.length;
        attRows.forEach((a) => markedClassIds.add(a.class_id));
        setStudents(loadedStudents);
        setTodayAttCount(loadedAttCount);
      } else {
        setStudents([]);
        setTodayAttCount(0);
      }

      const exList = (examRes.data as Examination[]) || [];
      const annList = (annRes.data as Announcement[]) || [];
      const hwRows = (hwRes.data as Array<{ id: string }>) || [];
      const hwCount = hwRows.length;
      setExams(exList);
      setAnnouncements(annList);
      setPendingHwCount(hwCount);

      // Compute "Do now" items for today
      const computedUnmarked = clsList
        .map((cls) => ({
          id: cls.id,
          label: `${cls.name} ${cls.arm}`.trim(),
          studentCount: loadedStudents.filter((s) => s.current_class_id === cls.id).length,
        }))
        .filter((item) => item.studentCount > 0 && !markedClassIds.has(item.id));

      const termExams = examsForTerm(exList, currentTerm?.id);
      const activeUnpublishedExams = (termExams.length > 0 ? termExams : exList)
        .filter((ex) => !ex.results_published)
        .slice(0, 2);
      const scoresCheckRes =
        activeUnpublishedExams.length > 0 && classIds.length > 0
          ? await sb
              .from('student_scores')
              .select('examination_id, class_id, subject_id, student_id')
              .eq('school_id', activeSchool.id)
              .in(
                'examination_id',
                activeUnpublishedExams.map((e) => e.id)
              )
              .in('class_id', classIds)
          : { data: [] };

      if (taRes.error || formClsRes.error || examRes.error || ('error' in scoresCheckRes && scoresCheckRes.error)) {
        setWorkspaceFailed(true);
      }

      const scoreRows =
        (scoresCheckRes.data as Array<{
          examination_id: string;
          class_id: string;
          subject_id: string;
          student_id: string;
        }>) || [];
      const scoredByKey = new Map<string, Set<string>>();
      scoreRows.forEach((r) => {
        const key = `${r.examination_id}:${r.class_id}:${r.subject_id}`;
        const set = scoredByKey.get(key) || new Set<string>();
        set.add(r.student_id);
        scoredByKey.set(key, set);
      });

      const computedIncompleteScores: Array<{
        examId: string;
        examTitle: string;
        classId: string;
        classLabel: string;
        subjectId: string;
        subjectName: string;
        missingCount: number;
        totalCount: number;
      }> = [];

      activeUnpublishedExams.forEach((ex) => {
        clsList.forEach((cls) => {
          const classStudentIds = loadedStudents
            .filter((s) => s.current_class_id === cls.id)
            .map((s) => s.id);
          if (classStudentIds.length === 0) return;
          const clsSubjects = subjectsForClass(sbjList, taList, cls.id);
          clsSubjects.forEach((subj) => {
            const entered = scoredByKey.get(`${ex.id}:${cls.id}:${subj.id}`);
            const missingCount = classStudentIds.filter((sid) => !entered?.has(sid)).length;
            if (missingCount > 0) {
              computedIncompleteScores.push({
                examId: ex.id,
                examTitle: ex.title,
                classId: cls.id,
                classLabel: `${cls.name} ${cls.arm}`.trim(),
                subjectId: subj.id,
                subjectName: subj.name,
                missingCount,
                totalCount: classStudentIds.length,
              });
            }
          });
        });
      });

      setUnmarkedAttClasses(computedUnmarked);
      setIncompleteScoreTasks(computedIncompleteScores);

      if (clsList.length > 0 && !attClassId) setAttClassId(clsList[0].id);
      if (clsList.length > 0 && !scoreClassId) setScoreClassId(clsList[0].id);
      if (sbjList.length > 0 && !scoreSubjectId) setScoreSubjectId(sbjList[0].id);
      if (exList.length > 0 && !scoreExamId) setScoreExamId(exList[0].id);

      setCached(wsKey, {
        teacher: tch as Teacher,
        assignments: taList,
        assignedClasses: clsList,
        assignedSubjects: sbjList,
        students: loadedStudents,
        exams: exList,
        announcements: annList,
        todayAttCount: loadedAttCount,
        pendingHwCount: hwCount,
        unmarkedAttClasses: computedUnmarked,
        incompleteScoreTasks: computedIncompleteScores,
      });
    } finally {
      setLoading(false);
    }
  }, [activeSchool, attClassId, currentTerm?.id, scoreClassId, scoreExamId, scoreSubjectId, user]);

  useEffect(() => {
    const valid = subjectsForClass(assignedSubjects, assignments, scoreClassId);
    if (valid.length && !valid.some((s) => s.id === scoreSubjectId)) setScoreSubjectId(valid[0].id);
  }, [scoreClassId, scoreSubjectId, assignedSubjects, assignments]);

  useEffect(() => {
    loadTeacherWorkspace();
  }, [loadTeacherWorkspace]);

  const previousTabRef = useRef(activeTab);
  useEffect(() => {
    const returned = activeTab === 'overview' && previousTabRef.current !== 'overview';
    previousTabRef.current = activeTab;
    // Saving attendance or scores clears this cache, so the Today list needs working out again.
    if (returned && activeSchool && user && !getCached(cacheKey(activeSchool.id, `teacher-ws:${user.id}`)).hit) {
      void loadTeacherWorkspace();
    }
  }, [activeSchool, activeTab, loadTeacherWorkspace, user]);

  const attOfflineKey =
    activeSchool && attClassId ? `edubridge:att-draft:${activeSchool.id}:${attClassId}:${attDate}` : '';

  // Load teacher's periods for the selected date's weekday
  useEffect(() => {
    if (!activeSchool || !teacher) return;
    const [y, m, d] = attDate.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow < 1 || dow > 5) {
      setTodayPeriods([]);
      return;
    }
    void requireSupabase()
      .from('timetable_slots')
      .select('*, class:classes(id, name, arm), subject:subjects(id, name, code)')
      .eq('school_id', activeSchool.id)
      .eq('teacher_id', teacher.id)
      .eq('day_of_week', dow)
      .order('period_index')
      .then(
        ({ data }) => setTodayPeriods((data as TimetableSlot[]) || []),
        () => setTodayPeriods([])
      );
  }, [activeSchool, attDate, teacher]);

  // Load daily attendance marks for selected class + date
  useEffect(() => {
    if (!activeSchool || !attClassId) return;
    const loadAtt = async () => {
      const sb = requireSupabase();
      const { data } = await sb
        .from('attendance')
        .select('*')
        .eq('school_id', activeSchool.id)
        .eq('class_id', attClassId)
        .eq('attendance_date', attDate);
      const existing = (data as AttendanceRecord[]) || [];
      const classStuds = students.filter((s) => s.current_class_id === attClassId);
      const map: Record<string, AttendanceStatus> = {};
      const noteMap: Record<string, string> = {};
      classStuds.forEach((s) => {
        const match = existing.find((a) => a.student_id === s.id);
        map[s.id] = match ? match.status : 'present';
        if (match?.remarks) noteMap[s.id] = match.remarks;
      });
      let restored = false;
      if (attOfflineKey) {
        try {
          const cached = JSON.parse(localStorage.getItem(attOfflineKey) || 'null') as {
            marks?: Record<string, AttendanceStatus>;
            notes?: Record<string, string>;
          } | null;
          if (cached?.marks) {
            Object.assign(map, cached.marks);
            if (cached.notes) Object.assign(noteMap, cached.notes);
            restored = true;
          }
        } catch {
          // ignore
        }
      }
      setAttMarks(map);
      setAttNotes(noteMap);
      setAttDirty(restored);
      setAttSubmitted(existing.some((a) => a.is_submitted));
    };
    void loadAtt();
  }, [activeSchool, attClassId, attDate, attOfflineKey, students]);

  const teacherScoreDraftKey = useMemo(
    () =>
      activeSchool && scoreExamId && scoreClassId && scoreSubjectId
        ? `${scoreDraftStorageKey(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId)}:teacher`
        : '',
    [activeSchool, scoreClassId, scoreExamId, scoreSubjectId]
  );

  // Load scores for selected exam + class + subject
  useEffect(() => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    const loadSc = async () => {
      const sb = requireSupabase();
      const { data } = await sb
        .from('student_scores')
        .select('*')
        .eq('school_id', activeSchool.id)
        .eq('examination_id', scoreExamId)
        .eq('class_id', scoreClassId)
        .eq('subject_id', scoreSubjectId);
      const existing = (data as StudentScore[]) || [];
      existingScoreIdsRef.current = new Set(existing.map((s) => s.student_id));
      const classStuds = students.filter((s) => s.current_class_id === scoreClassId);
      const draft: Record<string, ScoreDraftCell> = {};
      classStuds.forEach((st) => {
        const match = existing.find((s) => s.student_id === st.id);
        draft[st.id] = match
          ? {
              ca1: Number(match.ca1_score ?? 0),
              ca2: Number(match.ca2_score ?? 0),
              exam: Number(match.exam_score ?? 0),
              locked: Boolean(match.is_submitted),
            }
          : { ca1: null, ca2: null, exam: null, locked: false };
      });
      const localKey = `${scoreDraftStorageKey(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId)}:teacher`;
      const localEntry = loadLocalScoreDraftEntry(localKey);
      let restored = false;
      if (localEntry?.drafts) {
        classStuds.forEach((st) => {
          if (localEntry.drafts[st.id] && !draft[st.id]?.locked) {
            draft[st.id] = { ...localEntry.drafts[st.id], locked: false };
            restored = true;
          }
        });
      }
      setScoreDrafts(draft);
      setScoreDirty(restored);
      setDraftSavedAt(restored ? localEntry?.savedAt ?? Date.now() : null);
    };
    loadSc();
  }, [activeSchool, scoreClassId, scoreExamId, scoreSubjectId, students]);

  const saveAttOffline = (nextMarks: Record<string, AttendanceStatus>, nextNotes: Record<string, string>) => {
    if (!attOfflineKey) return;
    try {
      localStorage.setItem(attOfflineKey, JSON.stringify({ marks: nextMarks, notes: nextNotes, savedAt: Date.now() }));
    } catch {
      // ignore
    }
  };

  const handleSaveAttendance = async (submitFinal: boolean) => {
    if (!activeSchool || !attClassId) return;
    const classStuds = students.filter((s) => s.current_class_id === attClassId);
    if (classStuds.length === 0) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const rows = classStuds.map((st) => ({
        school_id: activeSchool.id,
        student_id: st.id,
        class_id: attClassId,
        term_id: currentTerm?.id || null,
        attendance_date: attDate,
        status: attMarks[st.id] || 'present',
        remarks: attNotes[st.id]?.trim() || null,
        period_label: attPeriodLabel || null,
        marked_by: user?.id || null,
        is_submitted: submitFinal,
      }));
      const { error } = await sb.from('attendance').upsert(rows, { onConflict: 'student_id,attendance_date' });
      if (error) throw error;
      if (attOfflineKey) {
        try { localStorage.removeItem(attOfflineKey); } catch { /* ignore */ }
      }
      setAttSubmitted(submitFinal);
      setAttDirty(false);
      invalidateCachePrefix(`${activeSchool.id}:teacher-ws`);
      notify('success', submitFinal ? 'Attendance submitted' : 'Draft saved', `${rows.length} students recorded.`);
    } catch (err) {
      saveAttOffline(attMarks, attNotes);
      notify('error', 'Saved on this device — retry online', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const updateTeacherScoreCell = (
    studentId: string,
    field: 'ca1' | 'ca2' | 'exam',
    raw: string,
    max: number
  ) => {
    const val = parseScoreInput(raw, max);
    setScoreDirty(true);
    setScoreDrafts((prev) => {
      const cur = prev[studentId] || { ca1: null, ca2: null, exam: null, locked: false };
      const next = { ...prev, [studentId]: { ...cur, [field]: val } };
      if (teacherScoreDraftKey) {
        const savedAt = saveLocalScoreDraft(teacherScoreDraftKey, next);
        setDraftSavedAt(savedAt);
      }
      return next;
    });
  };

  const handleSaveScores = async (submitFinal: boolean) => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    const classStuds = students.filter((s) => s.current_class_id === scoreClassId);
    if (classStuds.length === 0) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const rowsToUpsert = classStuds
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
            is_submitted: submitFinal,
            entered_by: user?.id || null,
          };
        });

      const clearedExistingIds = classStuds
        .filter(
          (st) =>
            existingScoreIdsRef.current.has(st.id) &&
            !hasAnyScore(scoreDrafts[st.id]) &&
            !scoreDrafts[st.id]?.locked
        )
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
      if (teacherScoreDraftKey) clearLocalScoreDraft(teacherScoreDraftKey);
      setScoreDirty(false);
      setDraftSavedAt(null);
      setSubmitScoresConfirmOpen(false);
      invalidateCachePrefix(`${activeSchool.id}:teacher-ws`);
      notify(
        'success',
        submitFinal ? 'Scores submitted' : 'Score draft saved',
        `${rowsToUpsert.length} entered score record${rowsToUpsert.length === 1 ? '' : 's'} saved.`
      );
      if (submitFinal) {
        setScoreDrafts((prev) => {
          const next = { ...prev };
          rowsToUpsert.forEach((r) => {
            if (next[r.student_id]) {
              next[r.student_id] = { ...next[r.student_id], locked: true };
            }
          });
          return next;
        });
      }
    } catch (err) {
      notify('error', 'Score save failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const attClassStudents = students.filter((s) => s.current_class_id === attClassId);
  const scoreClassStudents = students.filter((s) => s.current_class_id === scoreClassId);

  const scoreSummary = useMemo(
    () => summarizeScores(scoreClassStudents.map((s) => s.id), scoreDrafts),
    [scoreClassStudents, scoreDrafts]
  );

  useStickyBarOffset(activeTab === 'academics' && scoreClassStudents.length > 0, 88);

  const activeExamLabel = exams.find((ex) => ex.id === scoreExamId)?.title || 'Select exam';
  const activeClassObj = assignedClasses.find((c) => c.id === scoreClassId);
  const activeClassLabel = activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}`.trim() : 'Select class';
  const activeSubjectLabel = assignedSubjects.find((s) => s.id === scoreSubjectId)?.name || 'Select subject';

  const confirmDiscardScores = () =>
    !scoreDirty || window.confirm('You have unsaved score changes. Discard them and continue?');

  const handleTeacherGradeKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    let nextRow = rowIdx;
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      nextRow = Math.min(scoreClassStudents.length - 1, rowIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      nextRow = Math.max(0, rowIdx - 1);
    } else {
      return;
    }
    const target = document.querySelector<HTMLInputElement>(
      `[data-teacher-grade="${nextRow}-${colIdx}"]`
    );
    target?.focus();
    target?.select();
  };

  const handleMobileScoreNext = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const nextCol = colIdx < 2 ? colIdx + 1 : 0;
    const nextRow = colIdx < 2 ? rowIdx : rowIdx + 1;
    const target = document.querySelector<HTMLInputElement>(
      `[data-teacher-mobile-grade="${nextRow}-${nextCol}"]`
    );
    if (target) {
      target.focus();
      target.select();
    } else {
      e.currentTarget.blur();
    }
  };

  const allTeacherReminders = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    const schoolDay = isValidSchoolDay(localIsoDate(), { start: currentTerm?.start_date, end: currentTerm?.end_date });
    for (const cls of schoolDay ? unmarkedAttClasses : []) {
      items.push({
        key: `teacher-att:${cls.id}`,
        level: 'urgent',
        label: `Attendance not marked: ${cls.label}`,
        detail: `${cls.studentCount} active student${cls.studentCount === 1 ? '' : 's'}`,
        action: 'Mark attendance',
        tab: 'attendance',
      });
    }
    for (const task of incompleteScoreTasks) {
      items.push({
        key: `teacher-score:${task.examId}:${task.classId}:${task.subjectId}`,
        level: 'soon',
        label: `Missing scores: ${task.subjectName} · ${task.classLabel}`,
        detail: `${task.missingCount} of ${task.totalCount} missing · ${task.examTitle}`,
        action: 'Enter scores',
        tab: 'academics',
      });
    }
    return items;
  }, [currentTerm?.end_date, currentTerm?.start_date, incompleteScoreTasks, unmarkedAttClasses]);

  const { visible: visibleTeacherReminders, hiddenCount: hiddenTeacherRemindersCount } = useMemo(
    () => filterActiveAttention(allTeacherReminders, attentionRules),
    [allTeacherReminders, attentionRules]
  );

  const persistTeacherRules = (next: Record<string, AttentionRule>) => {
    setAttentionRules(next);
    if (activeSchool?.id && user?.id) saveAttentionRules(activeSchool.id, user.id, next);
  };

  const handleSelectTeacherReminder = (item: AttentionItem) => {
    if (item.key.startsWith('teacher-att:')) {
      const classId = item.key.slice('teacher-att:'.length);
      setAttDate(localIsoDate());
      setAttClassId(classId);
      setActiveTab('attendance');
      return;
    }
    if (item.key.startsWith('teacher-score:')) {
      const [, examId, classId, subjectId] = item.key.split(':');
      if (examId) setScoreExamId(examId);
      if (classId) setScoreClassId(classId);
      if (subjectId) setScoreSubjectId(subjectId);
      setActiveTab('academics');
      return;
    }
    setActiveTab(item.tab);
  };

  const formClasses = useMemo(
    () => (teacher ? assignedClasses.filter((c) => c.class_teacher_id === teacher.id) : []),
    [assignedClasses, teacher]
  );

  const visibleTeacherNav = useMemo(
    () => (formClasses.length > 0 ? TEACHER_NAV : TEACHER_NAV.filter((item) => item.id !== 'class-results')),
    [formClasses.length]
  );

  useEffect(() => {
    if (!loading && activeTab === 'class-results' && formClasses.length === 0) {
      setActiveTab('overview');
    }
  }, [activeTab, formClasses.length, loading, setActiveTab]);

  return (
    <AppShell
      navItems={visibleTeacherNav}
      mobileBottomTabs={TEACHER_BOTTOM_TABS}
      headerExtra={<CommandLauncher role="teacher" onNavigate={setActiveTab} />}
      remindersConfig={{
        items: visibleTeacherReminders,
        hiddenCount: hiddenTeacherRemindersCount,
        loading: loading && allTeacherReminders.length === 0,
        refresh: loadTeacherWorkspace,
        snooze: (key, days) => persistTeacherRules(snoozeAttentionRule(attentionRules, key, days)),
        dismiss: (key) => persistTeacherRules(dismissAttentionRule(attentionRules, key)),
        resetHidden: () => persistTeacherRules({}),
        onSelectItem: handleSelectTeacherReminder,
      }}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      roleLabel="Teacher Portal"
      helpRole="teacher"
    >
      {loading ? (
        <SkeletonRows rows={6} cols={4} />
      ) : !teacher ? (
        <EmptyState
          icon={GraduationCap}
          title="Teacher profile pending assignment"
          description="Your school membership is active, but your Teacher staff profile has not been linked yet. Ask your School Administrator to link your account under Teacher Management."
        />
      ) : activeTab === 'overview' ? (
        <div>
          <PageHeader
            title={`Welcome, ${teacher.first_name} ${teacher.last_name}`}
            subtitle={`Staff No: ${teacher.staff_number} · ${currentTerm?.name || 'Current Term'}`}
          />

          {assignedClasses.length > 0 && (
            <TodayList
              items={visibleTeacherReminders}
              failed={workspaceFailed}
              onRetry={() => void loadTeacherWorkspace()}
              onSelect={handleSelectTeacherReminder}
            />
          )}

          {activeSchool && !workspaceFailed && visibleTeacherReminders.length === 0 && (
            <TeacherNextStep
              schoolId={activeSchool.id}
              classIds={assignedClasses.map((c) => c.id)}
              formClassIds={formClasses.map((c) => c.id)}
              onNavigate={(t) => setActiveTab(t as typeof activeTab)}
            />
          )}

          {assignedClasses.length === 0 ? (
            <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
              <h2 className="text-sm font-bold text-amber-950">Your administrator hasn&apos;t assigned your classes yet</h2>
              <p className="mt-1 text-xs leading-relaxed text-amber-900/90">
                Once your school administrator assigns your classes and subjects, they will show up here along with attendance registers, homework, and score sheets.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('communication')}
                className="mt-3 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
              >
                <MessageSquare className="h-4 w-4" />
                <span>Message School Office</span>
              </button>
            </div>
          ) : !welcomeDismissed ? (
            <div className="mb-5 rounded-2xl border border-blue-200 bg-blue-50/60 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-slate-900">Your teaching setup is ready</h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    Classes:{' '}
                    <strong>{assignedClasses.map((c) => `${c.name} ${c.arm}`.trim()).join(', ')}</strong>
                    {assignedSubjects.length > 0 && (
                      <>
                        {' · '}Subjects: <strong>{assignedSubjects.map((s) => s.name).join(', ')}</strong>
                      </>
                    )}
                    {formClasses.length > 0 && (
                      <>
                        {' · '}Form teacher for:{' '}
                        <strong>{formClasses.map((c) => `${c.name} ${c.arm}`.trim()).join(', ')}</strong>
                      </>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Enter your CA and exam scores under Enter Scores.
                    {formClasses.length > 0 ? ' As a form teacher, review and submit compiled results under Class Results.' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dismissTeacherWelcome();
                    triggerReplayTour();
                  }}
                  className="min-h-[40px] shrink-0 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
                >
                  Start quick tour
                </button>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Assigned Classes" value={assignedClasses.length} icon={BookOpen} tone="blue" onClick={() => setActiveTab('classes')} />
            <StatCard label="Total Students" value={students.length} icon={GraduationCap} tone="slate" onClick={() => setActiveTab('classes')} />
            <StatCard label="Marked Today" value={todayAttCount} icon={CalendarCheck} tone="emerald" onClick={() => setActiveTab('attendance')} />
            <StatCard label="Open Homework" value={pendingHwCount} icon={ClipboardList} tone="amber" onClick={() => setActiveTab('assignments')} />
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Upcoming Examinations</h2>
              <div className="mt-3 space-y-2.5">
                {exams.length === 0 ? (
                  <p className="text-xs text-slate-500">No examinations scheduled yet.</p>
                ) : (
                  exams.slice(0, 4).map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs">
                      <span className="font-medium text-slate-900">{ex.title}</span>
                      <StatusText tone={ex.results_published ? 'success' : 'info'} label={ex.status} />
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Recent Announcements</h2>
              <div className="mt-3 space-y-3">
                {announcements.length === 0 ? (
                  <p className="text-xs text-slate-500">No recent announcements.</p>
                ) : (
                  announcements.map((a) => (
                    <div key={a.id} className="border-b border-slate-100 pb-2.5 last:border-0">
                      <p className="text-xs font-semibold text-slate-900">{a.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{a.body}</p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      ) : activeTab === 'classes' ? (
        <div>
          <PageHeader
            title="My Assigned Classes"
            subtitle="View class rosters, timetable schedules, and export registers for your assigned classes."
          />
          {assignedClasses.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="No classes assigned yet"
              description="Your School Administrator can assign your classes and subjects under Teacher Management."
            />
          ) : (
            <div className="space-y-5">
              {assignedClasses.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
                    <button
                      type="button"
                      onClick={() => setAssignedClassFilter('all')}
                      className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition ${
                        assignedClassFilter === 'all'
                          ? 'border-brand bg-brand text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      All classes ({assignedClasses.length})
                    </button>
                    {assignedClasses.map((cls) => {
                      const label = `${cls.name} ${cls.arm}`.trim();
                      const active = assignedClassFilter === cls.id;
                      return (
                        <button
                          key={cls.id}
                          type="button"
                          onClick={() => setAssignedClassFilter(cls.id)}
                          className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition ${
                            active
                              ? 'border-brand bg-brand text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <select
                    aria-label="Filter assigned classes"
                    value={assignedClassFilter}
                    onChange={(e) => setAssignedClassFilter(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 sm:hidden"
                  >
                    <option value="all">All classes ({assignedClasses.length})</option>
                    {assignedClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} {cls.arm}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {assignedClasses
                .filter((cls) => assignedClassFilter === 'all' || cls.id === assignedClassFilter)
                .map((cls) => {
                const roster = students.filter((s) => s.current_class_id === cls.id);
                const sched = assignments.find((a) => a.class_id === cls.id && a.schedule_summary)?.schedule_summary;
                return (
                  <div key={cls.id} className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {cls.name} {cls.arm}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {roster.length} students {sched ? `· Schedule: ${sched}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {cls.class_teacher_id === teacher.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedResultsClassId(cls.id);
                              setActiveTab('class-results');
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-brand/30 bg-blue-50 px-3 text-xs font-semibold text-brand hover:bg-blue-100"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>Results &amp; Remarks</span>
                          </button>
                        )}
                        <ExportButton
                          label="Register"
                          title={`Class Register · ${cls.name} ${cls.arm}`}
                          filename={`class-register-${cls.name}-${cls.arm}`}
                          load={() => ({
                            headers: ['Admission No', 'First Name', 'Last Name', 'Gender', 'Guardian Phone'],
                            rows: roster.map((r) => [r.admission_number, r.first_name, r.last_name, r.gender, r.guardian_phone || '']),
                          })}
                        />
                      </div>
                    </div>
                    <div className="mt-3">
                      <ResponsiveTable
                        rows={roster}
                        rowKey={(st) => st.id}
                        empty={
                          <p className="py-4 text-center text-xs text-slate-500">No active students in this class yet.</p>
                        }
                        columns={[
                          {
                            key: 'student',
                            header: 'Student Name',
                            mobileRole: 'primary',
                            className: 'font-medium text-slate-900',
                            render: (st) => `${st.first_name} ${st.last_name}`,
                          },
                          {
                            key: 'adm',
                            header: 'Admission No.',
                            mobileRole: 'secondary',
                            className: 'font-mono text-xs text-slate-600',
                            render: (st) => <span className="font-mono text-xs text-slate-600">{st.admission_number}</span>,
                          },
                          {
                            key: 'gender',
                            header: 'Gender',
                            mobileRole: 'meta',
                            className: 'capitalize text-xs text-slate-600',
                            render: (st) => <span className="capitalize text-xs text-slate-600">{st.gender}</span>,
                          },
                          {
                            key: 'guardian',
                            header: 'Guardian Contact',
                            mobileRole: 'detail',
                            render: (st) =>
                              st.guardian_phone ? (
                                <a href={`tel:${st.guardian_phone.replace(/\s+/g, '')}`} className="font-medium text-brand hover:underline">
                                  {st.guardian_phone}
                                </a>
                              ) : (
                                <span className="text-slate-400">—</span>
                              ),
                          },
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'attendance' ? (
        <div className="space-y-4">
          <PageHeader
            title="Daily Attendance"
            subtitle="Pick one of today's classes or periods, then tap each student to mark Present, Absent, Late, or Excused."
          />

          {/* Today's classes & periods quick picker */}
          {todayPeriods.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600">Today&apos;s Scheduled Periods</p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {todayPeriods.map((slot) => {
                  const pLabel = `P${slot.period_index} · ${slot.subject?.name || 'Lesson'}`;
                  const active = attClassId === slot.class_id && attPeriodLabel === pLabel;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => {
                        if (!confirmDiscard(attDirty)) return;
                        setAttClassId(slot.class_id);
                        setAttPeriodLabel(pLabel);
                      }}
                      className={`min-h-[54px] shrink-0 rounded-xl border px-3.5 py-2 text-left transition ${
                        active
                          ? 'border-brand bg-blue-50 text-slate-900 ring-1 ring-brand/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-bold whitespace-nowrap">
                        {slot.class ? `${slot.class.name} ${slot.class.arm}` : 'Class'} · P{slot.period_index}
                      </p>
                      <p className="text-[11px] text-slate-500 whitespace-nowrap">
                        {slot.subject?.name} · {slot.start_time}–{slot.end_time}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Class + valid school day picker */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={attClassId}
                onChange={(e) => {
                  if (confirmDiscard(attDirty)) {
                    setAttClassId(e.target.value);
                    setAttPeriodLabel('');
                  }
                }}
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"
              >
                {assignedClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} {c.arm}</option>
                ))}
              </select>
              <input
                type="date"
                aria-label="School day"
                value={attDate}
                min={currentTerm?.start_date?.slice(0, 10) || undefined}
                max={currentTerm?.end_date?.slice(0, 10) || undefined}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!next) return;
                  if (!isValidSchoolDay(next, { start: currentTerm?.start_date, end: currentTerm?.end_date })) {
                    const clamped = nearestSchoolDay(next);
                    notify('info', 'Valid school days only', `Weekends are skipped. Showing ${clamped}.`);
                    if (confirmDiscard(attDirty)) setAttDate(clamped);
                    return;
                  }
                  if (confirmDiscard(attDirty)) setAttDate(next);
                }}
                className="min-h-[42px] rounded-lg border border-slate-200 px-3 text-sm text-slate-800"
              />
              <StatusText
                tone={attSubmitted && !attDirty ? 'success' : 'warning'}
                label={attSubmitted ? (attDirty ? 'Editing' : 'Submitted') : 'Draft'}
              />
            </div>
          </div>

          {assignedClasses.length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No classes assigned yet"
              description="Ask your school administrator to assign your classes before taking attendance."
            />
          ) : attClassStudents.length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No active students in this class"
              description="Students enrolled in this class will show up here ready for roll call."
            />
          ) : (
            <AttendanceRoster
              students={attClassStudents}
              marks={attMarks}
              notes={attNotes}
              dirty={attDirty}
              submitted={attSubmitted}
              saving={saving}
              onChangeMark={(studentId, next) => {
                setAttMarks((prev) => {
                  const updated = { ...prev, [studentId]: next };
                  saveAttOffline(updated, attNotes);
                  return updated;
                });
                setAttDirty(true);
              }}
              onChangeNote={(studentId, note) => {
                setAttNotes((prev) => {
                  const updated = { ...prev, [studentId]: note };
                  saveAttOffline(attMarks, updated);
                  return updated;
                });
                setAttDirty(true);
              }}
              onMarkAllPresent={() => {
                const updated = Object.fromEntries(attClassStudents.map((st) => [st.id, 'present' as const]));
                setAttMarks(updated);
                saveAttOffline(updated, attNotes);
                setAttDirty(true);
              }}
              onSave={() => void handleSaveAttendance(true)}
              saveLabel={attSubmitted ? 'Update register' : 'Submit attendance'}
            />
          )}
        </div>
      ) : activeTab === 'academics' ? (
        <div>
          <PageHeader
            title="Enter Scores"
            subtitle="Enter CA1 (20), CA2 (20), and Exam (60). Totals and grades update automatically."
            helpId="teacher-scores"
            actions={
              <ExportButton
                label="Performance"
                title="Class Performance"
                filename={`class-performance-${new Date().toISOString().slice(0, 10)}`}
                load={() => ({
                  headers: ['Admission No', 'Student', 'CA1', 'CA2', 'Exam', 'Total', 'Grade'],
                  rows: scoreClassStudents.map((st) => {
                    const d = scoreDrafts[st.id] || { ca1: null, ca2: null, exam: null };
                    const tot = cellTotal(d);
                    return [
                      st.admission_number,
                      `${st.first_name} ${st.last_name}`,
                      d.ca1 ?? '—',
                      d.ca2 ?? '—',
                      d.exam ?? '—',
                      tot ?? '—',
                      tot !== null ? calculateGrade(tot, settings?.grading_scale).grade : '—',
                    ];
                  }),
                })}
              />
            }
          />

          {/* Compact Selection Summary Row (opens bottom sheet on mobile) */}
          <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-3.5">
            <button
              type="button"
              onClick={() => setGradePickerOpen(true)}
              className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center rounded-lg px-1 text-left hover:bg-slate-50"
            >
              <span className="truncate text-sm font-bold text-slate-900">
                {activeClassLabel} · {activeSubjectLabel}
              </span>
              <span className="truncate text-xs text-slate-600">{activeExamLabel}</span>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setGradePickerOpen(true)}
                className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                Change
              </button>
              <button
                type="button"
                disabled={saving || scoreClassStudents.length === 0}
                onClick={() => handleSaveScores(false)}
                className="hidden min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 lg:inline-flex"
              >
                <Save className="h-4 w-4" />
                <span>Save Draft</span>
              </button>
              <button
                type="button"
                disabled={saving || scoreClassStudents.length === 0}
                onClick={() => setSubmitScoresConfirmOpen(true)}
                className="hidden min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50 lg:inline-flex"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Submit Scores</span>
              </button>
            </div>
          </div>

          {/* Sticky Summary Bar */}
          <div className="sticky top-[56px] z-20 -mx-3.5 mb-3 border-y border-slate-200/80 bg-slate-50/95 px-3.5 py-2 text-xs text-slate-700 backdrop-blur sm:top-[64px] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Entered <strong className="text-slate-900">{scoreSummary.enteredCount} of {scoreSummary.totalStudents}</strong>
                </span>
                <span>
                  Avg <strong className="text-slate-900">{scoreSummary.enteredCount > 0 ? `${scoreSummary.avg.toFixed(1)}%` : '—'}</strong>
                </span>
                <span>
                  Pass <strong className="text-emerald-700">{scoreSummary.enteredCount > 0 ? `${scoreSummary.passRate}%` : '—'}</strong>
                </span>
              </div>
              {draftSavedAt && (
                <span className="text-[11px] font-medium text-amber-800">
                  Draft saved on this device · {formatDraftSavedTime(draftSavedAt)}
                </span>
              )}
            </div>
          </div>

          {scoreClassStudents.length === 0 ? (
            <EmptyState
              icon={Award}
              title={assignedClasses.length === 0 || assignedSubjects.length === 0 ? 'No classes or subjects assigned yet' : 'No students in this class'}
              description={
                assignedClasses.length === 0 || assignedSubjects.length === 0
                  ? 'Scores cannot be entered until your administrator assigns you to a class and subject.'
                  : 'Tap Change above to pick another class or subject.'
              }
              steps={
                assignedClasses.length === 0 || assignedSubjects.length === 0
                  ? [
                      'Message the School Office to assign your classes and subjects',
                      'Once assigned, return here to enter CA1, CA2, and Exam scores',
                      'Form teachers then review and submit compiled class results',
                    ]
                  : undefined
              }
              helpId="teacher-scores"
            />
          ) : (
            <>
              {/* Mobile Student Cards (< 768px) */}
              <div className="space-y-2.5 md:hidden">
                {scoreClassStudents.map((st, rowIdx) => {
                  const d = scoreDrafts[st.id] || { ca1: null, ca2: null, exam: null, locked: false };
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
                        <div className="flex shrink-0 items-center gap-2 text-right tabular-nums">
                          <div>
                            <p className="text-base font-bold text-slate-900">{total !== null ? total : '—'}</p>
                            <p className="text-[11px] font-semibold text-brand">{grade}</p>
                          </div>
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
                              enterKeyHint={rowIdx === scoreClassStudents.length - 1 && inp.colIdx === 2 ? 'done' : 'next'}
                              disabled={d.locked}
                              min={0}
                              max={inp.max}
                              step="any"
                              placeholder="—"
                              data-teacher-mobile-grade={`${rowIdx}-${inp.colIdx}`}
                              value={formatScoreInput(inp.val)}
                              onFocus={(e) => e.currentTarget.select()}
                              onKeyDown={(e) => handleMobileScoreNext(e, rowIdx, inp.colIdx)}
                              onChange={(e) => updateTeacherScoreCell(st.id, inp.field, e.target.value, inp.max)}
                              className={`min-h-[44px] w-full rounded-lg border px-2.5 text-center text-sm font-semibold tabular-nums disabled:bg-slate-50 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 ${
                                inp.val === null && !d.locked
                                  ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400'
                                  : 'border-slate-200 bg-white'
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
                        <th className="px-4 py-3">CA1 (20)</th>
                        <th className="px-4 py-3">CA2 (20)</th>
                        <th className="px-4 py-3">Exam (60)</th>
                        <th className="px-4 py-3 text-right">Total</th>
                        <th className="px-4 py-3">Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scoreClassStudents.map((st, rowIdx) => {
                        const d = scoreDrafts[st.id] || { ca1: null, ca2: null, exam: null, locked: false };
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
                                disabled={d.locked}
                                min={0}
                                max={20}
                                step="any"
                                placeholder="—"
                                data-teacher-grade={`${rowIdx}-0`}
                                value={formatScoreInput(d.ca1)}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => handleTeacherGradeKeyDown(e, rowIdx, 0)}
                                onChange={(e) => updateTeacherScoreCell(st.id, 'ca1', e.target.value, 20)}
                                className={`w-20 rounded-lg border px-2.5 py-2 text-xs font-medium tabular-nums disabled:bg-slate-50 focus:border-brand focus:outline-none ${
                                  d.ca1 === null && !d.locked ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400' : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-4 py-2">
                              <input
                                type="number"
                                inputMode="decimal"
                                disabled={d.locked}
                                min={0}
                                max={20}
                                step="any"
                                placeholder="—"
                                data-teacher-grade={`${rowIdx}-1`}
                                value={formatScoreInput(d.ca2)}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => handleTeacherGradeKeyDown(e, rowIdx, 1)}
                                onChange={(e) => updateTeacherScoreCell(st.id, 'ca2', e.target.value, 20)}
                                className={`w-20 rounded-lg border px-2.5 py-2 text-xs font-medium tabular-nums disabled:bg-slate-50 focus:border-brand focus:outline-none ${
                                  d.ca2 === null && !d.locked ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400' : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-4 py-2">
                              <input
                                type="number"
                                inputMode="decimal"
                                disabled={d.locked}
                                min={0}
                                max={60}
                                step="any"
                                placeholder="—"
                                data-teacher-grade={`${rowIdx}-2`}
                                value={formatScoreInput(d.exam)}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => handleTeacherGradeKeyDown(e, rowIdx, 2)}
                                onChange={(e) => updateTeacherScoreCell(st.id, 'exam', e.target.value, 60)}
                                className={`w-20 rounded-lg border px-2.5 py-2 text-xs font-medium tabular-nums disabled:bg-slate-50 focus:border-brand focus:outline-none ${
                                  d.exam === null && !d.locked ? 'border-amber-300/80 bg-amber-50/40 placeholder:text-slate-400' : 'border-slate-200 bg-white'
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

              {/* Sticky Bottom Save Draft / Submit Bar (Mobile & Tablet) */}
              <div className="h-24 lg:hidden" aria-hidden="true" />
              <div className="no-print fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-3 py-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
                <div className="mx-auto flex max-w-xl items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveScores(false)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    <span>Save Draft</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setSubmitScoresConfirmOpen(true)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Submit</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Selection Bottom Sheet */}
          <Modal
            open={gradePickerOpen}
            onClose={() => setGradePickerOpen(false)}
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
                  {assignedClasses.map((c) => (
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
                  {subjectsForClass(assignedSubjects, assignments, scoreClassId).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => setGradePickerOpen(false)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-brand text-sm font-semibold text-white hover:bg-brand-hover"
              >
                Done
              </button>
            </div>
          </Modal>

          <ConfirmDialog
            open={submitScoresConfirmOpen}
            onClose={() => setSubmitScoresConfirmOpen(false)}
            onConfirm={() => handleSaveScores(true)}
            loading={saving}
            title="Submit final scores?"
            message={
              scoreSummary.missingCount > 0
                ? `${scoreSummary.enteredCount} of ${scoreSummary.totalStudents} students have scores entered. ${scoreSummary.missingCount} score${scoreSummary.missingCount === 1 ? ' is' : 's are'} missing and will remain blank. Submit now?`
                : `All ${scoreSummary.totalStudents} students have scores entered for ${activeSubjectLabel} (${activeClassLabel}). Submit final scores now?`
            }
            confirmLabel={scoreSummary.missingCount > 0 ? 'Submit Anyway' : 'Submit Scores'}
          />
        </div>
      ) : activeTab === 'class-results' ? (
        <ClassResultsPage
          formClasses={formClasses}
          exams={exams}
          initialClassId={selectedResultsClassId}
        />
      ) : activeTab === 'timetable' ? (
        <TimetableModule
          mode="teacher"
          teacher={teacher}
          assignedClasses={assignedClasses}
          onOpenLessonPlan={(slot) => {
            setLessonPlanSeed({
              classId: slot.class_id,
              subjectId: slot.subject_id,
              timetableSlotId: slot.id,
            });
            setActiveTab('lessons');
          }}
        />
      ) : activeTab === 'assignments' ? (
        <TeacherAssignmentsView teacher={teacher} classes={assignedClasses} subjects={assignedSubjects} links={assignments} />
      ) : activeTab === 'lessons' ? (
        <TeacherLessonsView
          teacher={teacher}
          classes={assignedClasses}
          subjects={assignedSubjects}
          links={assignments}
          initialSeed={lessonPlanSeed}
          onClearSeed={() => setLessonPlanSeed(null)}
        />
      ) : activeTab === 'communication' ? (
        <CommunicationModule allowAnnouncements={false} />
      ) : (
        <CalendarModule canManage={false} />
      )}
      <ProductTour
        role="teacher"
        isFormTeacher={formClasses.length > 0}
        autoStart={!loading && activeTab === 'overview' && assignedClasses.length > 0 && welcomeDismissed}
        onNavigate={setActiveTab}
      />
    </AppShell>
  );
}
