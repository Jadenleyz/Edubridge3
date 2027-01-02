import { TeacherNextStep } from './TeacherNextStep';
import { examsForTerm, subjectsForClass } from '../../lib/scope';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  BookText,
  Check,
  CalendarCheck,
  CalendarDays,
  Clock,
  GraduationCap,
  House,
  MessageCircle,
  NotebookPen,
  PencilLine,
  Phone,
  Send,
  SlidersHorizontal,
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
  cellFromSaved,
  cellTotal,
  clearLocalScoreDraft,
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
import { OFFLINE_CODE, isOfflineError } from '../../lib/offline/offlineFetch';
import { attendanceId, keepSheet, rowValue, scoresId, waitingFor } from '../../lib/offline/outbox';
import {
  canSaveDirectly,
  keepTeacherPages,
  lessonsQuery,
  loadAttendanceSheet,
  loadScoreRows,
  type LoadedSheet,
} from '../../lib/offline/sheets';
import { useNet, useWaiting } from '../../hooks/useOffline';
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
import { ScoreSheet } from '../shared/ScoreSheet';
import { AttendanceRoster } from '../shared/AttendanceRoster';
import {
  confirmDiscard,
  isValidSchoolDay,
  nearestSchoolDay,
  useUnsavedChangesWarning,
  type AttendanceStatus,
} from '../shared/AttendanceTools';
import { CalendarModule } from '../shared/CalendarModule';
import { CommandLauncher } from '../shared/CommandLauncher';
import { CommunicationModule } from '../shared/CommunicationModule';
import { TimetableModule } from '../shared/TimetableModule';
import { TodayList } from '../shared/TodayList';
import { noticesFor } from '../../lib/notices';
import { NoticeList } from '../shared/NoticeList';
import { Chips } from '../ui/Chips';
import { barIcon, btnMain, btnPlain, textLink } from '../ui/buttons';
import { HomeGreeting, Meter, PageBand, StickyAction, useIsDesktop } from '../layout/Band';
import { greetingFor, todayLine } from '../../lib/greeting';
import { Avatar, ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, SkeletonRows, StatCard, StatusText } from '../ui/Primitives';
import { VoiceScoreEntry } from '../shared/VoiceScoreEntry';
import { useToast } from '../ui/Toast';
import { TeacherAssignmentsView, TeacherLessonsView } from './TeacherLessonsAndAssignments';
import { ClassResultsPage } from './ClassResultsPage';
import { ExportButton } from '../ui/ExportButton';
import { ProductTour } from '../help/ProductTour';
import { triggerReplayTour } from '../../lib/tours';

const TEACHER_NAV: NavItem[] = [
  { id: 'overview', label: 'Today', icon: House },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck, group: 'Every day' },
  { id: 'academics', label: 'Scores', icon: PencilLine, group: 'Every day' },
  { id: 'assignments', label: 'Homework', icon: NotebookPen, group: 'Every day' },
  { id: 'classes', label: 'My classes', icon: BookOpen, group: 'My classes' },
  { id: 'timetable', label: 'Timetable', icon: Clock, group: 'My classes' },
  { id: 'lessons', label: 'Lesson plans', icon: BookText, group: 'My classes' },
  { id: 'class-results', label: 'Class results', icon: Award, group: 'My classes' },
  { id: 'communication', label: 'Messages', icon: MessageCircle, group: 'School' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'School' },
];

const TEACHER_TAB_IDS = TEACHER_NAV.map((i) => i.id);

// Quick-access tabs for phones; everything else is under "Menu".
const TEACHER_BOTTOM_TABS: NavItem[] = TEACHER_NAV.filter((i) =>
  ['overview', 'attendance', 'academics', 'assignments'].includes(i.id)
);

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + (m || 0);
};
/** "13:10:00" reads as 1:10. */
const clockTime = (time: string) => {
  const [h, m] = time.split(':');
  return `${Number(h) % 12 || 12}:${m}`;
};
const periodTitle = (slot: TimetableSlot) =>
  [slot.subject?.name || 'Lesson', slot.class ? `${slot.class.name} ${slot.class.arm}`.trim() : ''].filter(Boolean).join(', ');

export function TeacherDashboard() {
  const { activeSchool, user, profile, settings, currentTerm } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();
  const device = desktop ? 'computer' : 'phone';
  const { online } = useNet();
  const waiting = useWaiting(user?.id);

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
  const [attMarks, setAttMarks] = useState<Record<string, AttendanceStatus>>({});
  const [attNotes, setAttNotes] = useState<Record<string, string>>({});
  const [attSubmitted, setAttSubmitted] = useState(false);
  const [attDirty, setAttDirty] = useState(false);
  /** Today's own lessons, for the Today page. `todayPeriods` follows the date chosen on the Attendance page. */
  const [homePeriods, setHomePeriods] = useState<TimetableSlot[]>([]);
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
  /** What the database had when each sheet was opened. */
  const attSheetRef = useRef<LoadedSheet<AttendanceRecord> | null>(null);
  const scoreSheetRef = useRef<LoadedSheet<StudentScore> | null>(null);
  const [scoreDirty, setScoreDirty] = useState(false);
  const [tooHigh, setTooHigh] = useState<Record<string, string>>({});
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
        sb.from('announcements').select('*').eq('school_id', activeSchool.id).order('published_at', { ascending: false }).limit(20),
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
        // Without internet, today has usually not been opened yet. That is not a fault.
        if (stRes.error || (attRes.error && attRes.error.code !== OFFLINE_CODE)) setWorkspaceFailed(true);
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

      const scoresError = 'error' in scoresCheckRes ? scoresCheckRes.error : null;
      if (taRes.error || formClsRes.error || examRes.error || (scoresError && scoresError.code !== OFFLINE_CODE)) {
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

      if (!isOffline()) {
        void keepTeacherPages({
          schoolId: activeSchool.id,
          teacherId: tch.id,
          date: localIsoDate(),
          classIds,
          scoreSheets: computedIncompleteScores,
        });
      }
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

  // Back online, or something kept here has now been sent: show what the school has.
  const waitingCount = waiting.length;
  const beforeRef = useRef({ online, waitingCount });
  useEffect(() => {
    const before = beforeRef.current;
    beforeRef.current = { online, waitingCount };
    if (online && (!before.online || waitingCount < before.waitingCount)) void loadTeacherWorkspace();
  }, [loadTeacherWorkspace, online, waitingCount]);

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

  useEffect(() => {
    const dow = new Date().getDay();
    if (!activeSchool || !teacher || activeTab !== 'overview' || dow < 1 || dow > 5) return;
    let active = true;
    void lessonsQuery(activeSchool.id, teacher.id, dow).then(({ data }) => {
        if (active) setHomePeriods(((data as TimetableSlot[]) || []).filter((slot) => slot.status !== 'draft'));
      });
    return () => {
      active = false;
    };
  }, [activeSchool, activeTab, teacher]);

  // Load daily attendance marks for selected class + date
  const attWaiting = waiting.find((e) => e.id === attendanceId(attClassId, attDate));
  useEffect(() => {
    if (!activeSchool || !attClassId) return;
    let active = true;
    const loadAtt = async () => {
      const classStuds = students.filter((s) => s.current_class_id === attClassId);
      const sheet = await loadAttendanceSheet(activeSchool.id, attClassId, attDate, classStuds.map((s) => s.id));
      if (!active) return;
      attSheetRef.current = sheet;
      const existing = sheet.rows;
      const map: Record<string, AttendanceStatus> = {};
      const noteMap: Record<string, string> = {};
      classStuds.forEach((s) => {
        const match = existing.find((a) => a.student_id === s.id);
        map[s.id] = match ? match.status : 'present';
        if (match?.remarks) noteMap[s.id] = match.remarks;
      });
      const kept = waitingFor(user?.id, attendanceId(attClassId, attDate));
      kept?.rows.forEach((r) => {
        map[r.student_id] = r.status as AttendanceStatus;
        noteMap[r.student_id] = (r.remarks as string) || '';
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
      setAttSubmitted(Boolean(kept) || existing.some((a) => a.is_submitted));
    };
    void loadAtt();
    return () => {
      active = false;
    };
  }, [activeSchool, attClassId, attDate, attOfflineKey, attWaiting?.rev, students, user?.id]);

  const teacherScoreDraftKey = useMemo(
    () =>
      activeSchool && scoreExamId && scoreClassId && scoreSubjectId
        ? `${scoreDraftStorageKey(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId)}:teacher`
        : '',
    [activeSchool, scoreClassId, scoreExamId, scoreSubjectId]
  );

  // Load scores for selected exam + class + subject
  const scoreWaiting = waiting.find((e) => e.id === scoresId(scoreExamId, scoreClassId, scoreSubjectId));
  useEffect(() => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    let active = true;
    const loadSc = async () => {
      const classStuds = students.filter((s) => s.current_class_id === scoreClassId);
      const sheet = await loadScoreRows(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId, classStuds.map((s) => s.id));
      if (!active) return;
      scoreSheetRef.current = sheet;
      const existing = sheet.rows;
      existingScoreIdsRef.current = new Set(existing.map((s) => s.student_id));
      const draft: Record<string, ScoreDraftCell> = {};
      classStuds.forEach((st) => {
        const match = existing.find((s) => s.student_id === st.id);
        draft[st.id] = match ? cellFromSaved(match) : { ca1: null, ca2: null, exam: null, locked: false };
      });
      waitingFor(user?.id, scoresId(scoreExamId, scoreClassId, scoreSubjectId))?.rows.forEach((r) => {
        if (!draft[r.student_id]?.locked) draft[r.student_id] = cellFromSaved(r as unknown as StudentScore);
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
      setTooHigh({});
    };
    void loadSc();
    return () => {
      active = false;
    };
  }, [activeSchool, scoreClassId, scoreExamId, scoreSubjectId, scoreWaiting?.rev, students, user?.id]);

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
    const rows = classStuds.map((st) => ({
      school_id: activeSchool.id,
      student_id: st.id,
      class_id: attClassId,
      term_id: currentTerm?.id || null,
      attendance_date: attDate,
      status: attMarks[st.id] || 'present',
      remarks: attNotes[st.id]?.trim() || null,
      marked_by: user?.id || null,
      is_submitted: submitFinal,
    }));
    const keepForLater = (alreadyTried: boolean) => {
      if (!user) return false;
      const cls = assignedClasses.find((c) => c.id === attClassId);
      const kept = keepSheet({
        id: attendanceId(attClassId, attDate),
        kind: 'attendance',
        userId: user.id,
        label: `Attendance, ${cls ? `${cls.name} ${cls.arm}`.trim() : 'class'}, ${todayLine(null, new Date(`${attDate}T12:00:00`))}`,
        names: Object.fromEntries(classStuds.map((s) => [s.id, `${s.first_name} ${s.last_name}`])),
        rows,
        base: attSheetRef.current?.base || {},
        alreadyTried,
      });
      if (!kept) return false;
      if (attOfflineKey) {
        try { localStorage.removeItem(attOfflineKey); } catch { /* ignore */ }
      }
      setAttSubmitted(true);
      setAttDirty(false);
      notify('success', `Saved on this ${device}`, isOffline() ? 'It goes to the school by itself when you have internet.' : 'Sending it to the school now.');
      return true;
    };
    if ((attWaiting || !canSaveDirectly(attSheetRef.current)) && keepForLater(false)) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('attendance').upsert(rows, { onConflict: 'student_id,attendance_date' });
      if (error) throw error;
      if (attOfflineKey) {
        try { localStorage.removeItem(attOfflineKey); } catch { /* ignore */ }
      }
      setAttSubmitted(submitFinal);
      setAttDirty(false);
      invalidateCachePrefix(`${activeSchool.id}:teacher-ws`);
      void loadAttendanceSheet(activeSchool.id, attClassId, attDate, classStuds.map((s) => s.id)).then((sheet) => {
        attSheetRef.current = sheet;
      });
      notify('success', 'Attendance saved');
    } catch (err) {
      if (isOfflineError(err) && keepForLater(true)) return;
      saveAttOffline(attMarks, attNotes);
      if ((err as { code?: string })?.code === '42501') {
        notify('error', 'Not saved', 'This attendance was already saved. Ask the school office to correct it.');
      } else {
        notify('error', 'Not sent yet', `Your marks are kept on this ${device}. Try again in a little while.`);
      }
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
      const cur = prev[studentId] || { ca1: null, ca2: null, exam: null, locked: false };
      const next = { ...prev, [studentId]: { ...cur, [field]: val } };
      if (teacherScoreDraftKey) saveLocalScoreDraft(teacherScoreDraftKey, next);
      return next;
    });
  };

  const handleSaveScores = async (submitFinal: boolean) => {
    if (!activeSchool || !scoreExamId || !scoreClassId || !scoreSubjectId) return;
    if (Object.keys(tooHigh).length > 0) {
      notify('error', 'Check the score in red', 'It is more than the highest mark allowed.');
      return;
    }
    const classStuds = students.filter((s) => s.current_class_id === scoreClassId);
    if (classStuds.length === 0) return;
    setSaving(true);
    let keepForLater: (alreadyTried: boolean) => boolean = () => false;
    try {
      const sb = requireSupabase();
      const rowsToUpsert = classStuds
        .filter((st) => hasAnyScore(scoreDrafts[st.id]) && !scoreDrafts[st.id]?.locked)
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

      let notRemoved = 0;
      const clearedExistingIds = classStuds
        .filter(
          (st) =>
            existingScoreIdsRef.current.has(st.id) &&
            !hasAnyScore(scoreDrafts[st.id]) &&
            !scoreDrafts[st.id]?.locked
        )
        .map((st) => st.id);

      keepForLater = (alreadyTried) => {
        // Handing in is final, so it is only done while the school can confirm it.
        if (!user || submitFinal) return false;
        const before = new Map((scoreSheetRef.current?.rows || []).map((r) => [r.student_id, rowValue('scores', { ...r })]));
        const kept = keepSheet({
          id: scoresId(scoreExamId, scoreClassId, scoreSubjectId),
          kind: 'scores',
          userId: user.id,
          label: `${activeSubjectLabel} scores, ${activeClassLabel}, ${activeExamLabel}`,
          names: Object.fromEntries(classStuds.map((s) => [s.id, `${s.first_name} ${s.last_name}`])),
          rows: rowsToUpsert.filter((r) => before.get(r.student_id) !== rowValue('scores', r)),
          base: scoreSheetRef.current?.base || {},
          alreadyTried,
        });
        if (!kept) return false;
        if (teacherScoreDraftKey) clearLocalScoreDraft(teacherScoreDraftKey);
        setScoreDirty(false);
        notify(
          'success',
          `Saved on this ${device}`,
          clearedExistingIds.length > 0
            ? 'Scores you emptied are still in the school’s records. Only the school office can remove them.'
            : isOffline()
            ? 'They go to the school by themselves when you have internet.'
            : 'Sending them to the school now.'
        );
        return true;
      };
      if (!submitFinal && (scoreWaiting || !canSaveDirectly(scoreSheetRef.current)) && keepForLater(false)) return;

      if (rowsToUpsert.length > 0) {
        const { error } = await sb
          .from('student_scores')
          .upsert(rowsToUpsert, { onConflict: 'examination_id,student_id,subject_id' });
        if (error) throw error;
      }

      if (clearedExistingIds.length > 0) {
        const { data: removed, error: delErr } = await sb
          .from('student_scores')
          .delete()
          .eq('school_id', activeSchool.id)
          .eq('examination_id', scoreExamId)
          .eq('subject_id', scoreSubjectId)
          .in('student_id', clearedExistingIds)
          .select('student_id');
        if (delErr) throw delErr;
        notRemoved = clearedExistingIds.length - (removed?.length ?? 0);
      }

      rowsToUpsert.forEach((r) => existingScoreIdsRef.current.add(r.student_id));
      if (teacherScoreDraftKey) clearLocalScoreDraft(teacherScoreDraftKey);
      setScoreDirty(false);
      setSubmitScoresConfirmOpen(false);
      invalidateCachePrefix(`${activeSchool.id}:teacher-ws`);
      void loadScoreRows(activeSchool.id, scoreExamId, scoreClassId, scoreSubjectId, classStuds.map((s) => s.id)).then((sheet) => {
        scoreSheetRef.current = sheet;
      });
      if (notRemoved > 0) {
        notify(
          'info',
          'Saved, but some old scores are still there',
          `Only the school office can remove a score that was already saved (${notRemoved} student${notRemoved === 1 ? '' : 's'}).`
        );
      } else {
        notify('success', submitFinal ? 'Scores handed in' : 'Scores saved');
      }
      if (submitFinal) {
        setScoreDrafts((prev) => {
          const next = { ...prev };
          rowsToUpsert.forEach((r) => {
            if (next[r.student_id]) {
              next[r.student_id] = { ca1: r.ca1_score, ca2: r.ca2_score, exam: r.exam_score, locked: true };
            }
          });
          return next;
        });
      }
    } catch (err) {
      if (isOfflineError(err)) {
        if (keepForLater(true)) return;
        setSubmitScoresConfirmOpen(false);
        notify('error', submitFinal ? 'Not handed in yet' : 'Scores not sent yet', `You need internet to ${submitFinal ? 'hand in scores' : 'send them'}. They are safe on this ${device}.`);
        return;
      }
      notify('error', 'Scores not sent yet', `They are kept on this ${device}. Try again in a little while.`);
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
  const completeCount = scoreClassStudents.filter((s) => isScoreComplete(scoreDrafts[s.id])).length;
  const toHandIn = scoreClassStudents.filter((s) => hasAnyScore(scoreDrafts[s.id]) && !scoreDrafts[s.id]?.locked).length;
  const handedIn = scoreClassStudents.filter((s) => scoreDrafts[s.id]?.locked).length;

  const activeExamLabel = exams.find((ex) => ex.id === scoreExamId)?.title || 'Select exam';
  const activeClassObj = assignedClasses.find((c) => c.id === scoreClassId);
  const activeClassLabel = activeClassObj ? `${activeClassObj.name} ${activeClassObj.arm}`.trim() : 'Select class';
  const activeSubjectLabel = assignedSubjects.find((s) => s.id === scoreSubjectId)?.name || 'Select subject';

  const confirmDiscardScores = () =>
    !scoreDirty || window.confirm('You have scores that are not saved. Leave them and continue?');

  const allTeacherReminders = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    const schoolDay = isValidSchoolDay(localIsoDate(), { start: currentTerm?.start_date, end: currentTerm?.end_date });
    for (const cls of schoolDay ? unmarkedAttClasses : []) {
      if (waiting.some((e) => e.id === attendanceId(cls.id, localIsoDate()))) continue;
      items.push({
        key: `teacher-att:${cls.id}`,
        level: 'urgent',
        label: `Take attendance for ${cls.label}`,
        detail: `${cls.studentCount} student${cls.studentCount === 1 ? '' : 's'}, not marked today`,
        action: 'Mark attendance',
        tab: 'attendance',
      });
    }
    for (const all of incompleteScoreTasks) {
      const kept = waiting.find((e) => e.id === scoresId(all.examId, all.classId, all.subjectId));
      const added = kept ? kept.rows.filter((r) => !kept.base[r.student_id]).length : 0;
      const task = { ...all, missingCount: all.missingCount - added };
      if (task.missingCount <= 0) continue;
      items.push({
        key: `teacher-score:${task.examId}:${task.classId}:${task.subjectId}`,
        level: 'soon',
        label: `Enter ${task.subjectName} scores`,
        detail: `${task.classLabel}, ${task.missingCount} student${task.missingCount === 1 ? '' : 's'} left, ${task.examTitle}`,
        action: 'Enter scores',
        tab: 'academics',
      });
    }
    return items;
  }, [currentTerm?.end_date, currentTerm?.start_date, incompleteScoreTasks, unmarkedAttClasses, waiting]);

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
      openAttendanceFor(item.key.slice('teacher-att:'.length));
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

  const notices = noticesFor(announcements, 'teachers', assignedClasses.map((c) => c.id));

  const openAttendanceFor = (classId: string) => {
    setAttDate(localIsoDate());
    setAttClassId(classId);
    setActiveTab('attendance');
  };
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nextPeriod = homePeriods.find((slot) => toMinutes(slot.end_time) > nowMinutes);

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

  const classChips = assignedClasses.map((c) => ({ id: c.id, label: `${c.name} ${c.arm}`.trim() }));
  const openClass = assignedClasses.find((c) => c.id === assignedClassFilter) || assignedClasses[0];
  const openRoster = openClass ? students.filter((s) => s.current_class_id === openClass.id) : [];
  const attClass = assignedClasses.find((c) => c.id === attClassId);
  const classList = openClass && (
    <ExportButton
      label="Class list"
      title={`Class list, ${openClass.name} ${openClass.arm}`}
      filename={`class-register-${openClass.name}-${openClass.arm}`}
      load={() => ({
        headers: ['Admission No', 'First Name', 'Last Name', 'Gender', 'Guardian Phone'],
        rows: openRoster.map((r) => [r.admission_number, r.first_name, r.last_name, r.gender, r.guardian_phone || '']),
      })}
    />
  );
  const attDay = (className: string) => (
    <input
      type="date"
      aria-label="School day"
      value={attDate}
      min={currentTerm?.start_date?.slice(0, 10) || undefined}
      max={currentTerm?.end_date?.slice(0, 10) || undefined}
      onClick={(e) => {
        try {
          e.currentTarget.showPicker();
        } catch {
          /* older browsers open it themselves */
        }
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (!next || !confirmDiscard(attDirty)) return;
        if (isValidSchoolDay(next, { start: currentTerm?.start_date, end: currentTerm?.end_date })) {
          setAttDate(next);
          return;
        }
        notify('info', 'Not a school day', 'That day is a weekend or outside this term. The nearest school day is shown.');
        setAttDate(nearestSchoolDay(next));
      }}
      className={className}
    />
  );

  // One button at a time: save what was typed, then hand the scores in once they are saved.
  const scoreState = scoreDirty
    ? 'Not saved yet'
    : scoreWaiting
    ? 'Waiting to be sent'
    : handedIn > 0 && toHandIn === 0
    ? 'Handed in'
    : toHandIn > 0
    ? 'Saved'
    : 'Not started';
  const scoreAction = scoreDirty ? (
    <button type="button" disabled={saving} onClick={() => void handleSaveScores(false)} className={btnMain}>
      <Check className="h-5 w-5" />
      {saving ? 'Saving...' : 'Save scores'}
    </button>
  ) : toHandIn > 0 && !scoreWaiting ? (
    <button type="button" disabled={saving} onClick={() => setSubmitScoresConfirmOpen(true)} className={btnMain}>
      <Send className="h-5 w-5" />
      Hand in scores
    </button>
  ) : null;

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
      roleLabel="Teacher"
      helpRole="teacher"
    >
      {loading ? (
        <SkeletonRows rows={6} cols={4} />
      ) : !teacher && workspaceFailed ? (
        <ErrorState message="Connect to the internet and try again." onRetry={() => void loadTeacherWorkspace()} />
      ) : !teacher ? (
        <EmptyState
          icon={GraduationCap}
          title="Teacher profile pending assignment"
          description="Your school membership is active, but your Teacher staff profile has not been linked yet. Ask your School Administrator to link your account under Teacher Management."
        />
      ) : activeTab === 'overview' ? (
        <div>
          <HomeGreeting
            greeting={greetingFor(profile?.full_name || `${teacher.first_name} ${teacher.last_name}`)}
            date={todayLine(currentTerm?.name)}
          />
          {nextPeriod && (
            <PageBand>
              <div className="rounded-2xl bg-white p-4 text-slate-900 lg:flex lg:items-center lg:justify-between lg:gap-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm text-slate-600">
                      {toMinutes(nextPeriod.start_time) <= nowMinutes ? 'Your class now' : 'Your next class'}, {clockTime(nextPeriod.start_time)}
                    </p>
                    <p className="font-display text-xl font-bold leading-snug">{periodTitle(nextPeriod)}</p>
                  </div>
                  <Clock className="mt-1 h-6 w-6 shrink-0 text-brand lg:hidden" />
                </div>
                <button
                  type="button"
                  onClick={() => openAttendanceFor(nextPeriod.class_id)}
                  className={`${btnMain} mt-3 w-full lg:mt-0 lg:w-auto`}
                >
                  <CalendarCheck className="h-5 w-5" />
                  Take attendance
                </button>
              </div>
            </PageBand>
          )}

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

          {homePeriods.length > 0 && (
            <section className="mb-8">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-bold">Today</h2>
                <button type="button" onClick={() => setActiveTab('timetable')} className={textLink}>
                  Full week
                </button>
              </div>
              <ul className="divide-y divide-slate-200">
                {homePeriods.map((slot) => {
                  const done = toMinutes(slot.end_time) <= nowMinutes;
                  const next = slot.id === nextPeriod?.id;
                  return (
                    <li key={slot.id} className={`flex min-h-[54px] items-center gap-4 py-2 text-base ${done ? 'text-slate-600' : ''}`}>
                      <span className="w-14 shrink-0 font-bold">{clockTime(slot.start_time)}</span>
                      <span className={`min-w-0 flex-1 ${next ? 'font-bold' : ''}`}>{periodTitle(slot)}</span>
                      {done && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-emerald-700">
                          <Check className="h-4 w-4" /> Over
                        </span>
                      )}
                      {next && <span className="shrink-0 text-sm font-bold text-brand">Next</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {assignedClasses.length === 0 ? (
            <div className="mb-8 rounded-2xl bg-amber-50 p-5">
              <h2 className="text-lg font-bold">You have no classes yet</h2>
              <p className="mt-1 text-sm text-slate-700">
                Once the school gives you your classes and subjects, they will show here with attendance, homework and scores.
              </p>
              <button type="button" onClick={() => setActiveTab('communication')} className={`${btnPlain} mt-4`}>
                <MessageCircle className="h-5 w-5" />
                Message the school
              </button>
            </div>
          ) : !welcomeDismissed ? (
            <div className="mb-8 rounded-2xl bg-slate-100 p-5">
              <h2 className="text-lg font-bold">You are ready to start</h2>
              <p className="mt-1 text-sm text-slate-700">
                You teach {assignedClasses.map((c) => `${c.name} ${c.arm}`.trim()).join(', ')}.
                {assignedSubjects.length > 0 && ` Your subjects are ${assignedSubjects.map((s) => s.name).join(', ')}.`}
                {formClasses.length > 0 &&
                  ` You are the form teacher of ${formClasses.map((c) => `${c.name} ${c.arm}`.trim()).join(', ')}.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  dismissTeacherWelcome();
                  triggerReplayTour();
                }}
                className={`${btnPlain} mt-4`}
              >
                Show me around
              </button>
            </div>
          ) : null}

          {assignedClasses.length > 0 && (
            <section className="mb-8">
              <h2 className="mb-3 text-xl font-bold">Your classes</h2>
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <StatCard label="Classes" value={assignedClasses.length} icon={BookOpen} onClick={() => setActiveTab('classes')} />
                <StatCard label="Students" value={students.length} icon={GraduationCap} onClick={() => setActiveTab('classes')} />
                <StatCard label="Marked today" value={todayAttCount} icon={CalendarCheck} onClick={() => setActiveTab('attendance')} />
                <StatCard label="Homework open" value={pendingHwCount} icon={NotebookPen} onClick={() => setActiveTab('assignments')} />
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-10">
            {notices.length > 0 && (
              <section>
                <h2 className="text-xl font-bold">From the school</h2>
                <NoticeList items={notices.slice(0, 3)} />
              </section>
            )}
            {exams.length > 0 && (
              <section>
                <h2 className="text-xl font-bold">Exams</h2>
                <ul className="mt-1 divide-y divide-slate-200">
                  {exams.slice(0, 4).map((ex) => (
                    <li key={ex.id} className="flex min-h-[54px] items-center justify-between gap-3 py-2">
                      <span className="font-semibold">{ex.title}</span>
                      <StatusText tone={ex.results_published ? 'success' : 'info'} label={ex.results_published ? 'Results out' : 'Results not out'} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      ) : activeTab === 'classes' ? (
        <div>
          <PageHeader
            title="My classes"
            subtitle={openClass ? `${openClass.name} ${openClass.arm}, ${openRoster.length} student${openRoster.length === 1 ? '' : 's'}` : undefined}
            actions={classList}
            barActions={null}
          />
          {!openClass ? (
            <EmptyState
              icon={BookOpen}
              title="No classes yet"
              description="Ask the school office to give you your classes and subjects."
            />
          ) : (
            <div className="space-y-6">
              {assignedClasses.length > 1 && (
                <Chips label="Class" value={openClass.id} options={classChips} onChange={setAssignedClassFilter} />
              )}
              <div className="flex flex-wrap gap-3 [&>button]:flex-1 sm:[&>button]:flex-none">
                <button type="button" onClick={() => openAttendanceFor(openClass.id)} className={btnMain}>
                  <CalendarCheck className="h-5 w-5" />
                  Take attendance
                </button>
                {openClass.class_teacher_id === teacher.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedResultsClassId(openClass.id);
                      setActiveTab('class-results');
                    }}
                    className={btnPlain}
                  >
                    <Award className="h-5 w-5" />
                    Class results
                  </button>
                )}
              </div>
              {openRoster.length === 0 ? (
                <p className="text-slate-600">No students in this class yet.</p>
              ) : (
                <ul className="divide-y divide-slate-200 lg:grid lg:grid-cols-2 lg:gap-x-12 lg:divide-y-0 lg:[&>li]:border-b lg:[&>li]:border-slate-200">
                  {openRoster.map((st) => {
                    const name = `${st.first_name} ${st.last_name}`;
                    return (
                      <li key={st.id} className="flex min-h-[64px] items-center gap-3 py-2.5">
                        <Avatar name={name} src={st.photo_url} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-base font-bold">{name}</span>
                          <span className="block truncate text-sm text-slate-600">{st.guardian_name || st.admission_number}</span>
                        </span>
                        {st.guardian_phone && (
                          <a
                            href={`tel:${st.guardian_phone.replace(/\s+/g, '')}`}
                            aria-label={`Call ${name}’s parent`}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-brand hover:bg-slate-200"
                          >
                            <Phone className="h-5 w-5" />
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {!desktop && classList}
            </div>
          )}
        </div>
      ) : activeTab === 'attendance' ? (
        <div className="space-y-4">
          <PageHeader
            title={attClass ? `${attClass.name} ${attClass.arm}`.trim() : 'Attendance'}
            subtitle={`Attendance, ${todayLine(null, new Date(`${attDate}T12:00:00`))}`}
            barActions={
              <span className={`relative ${barIcon}`}>
                <CalendarDays className="h-6 w-6" />
                {attDay('absolute inset-0 h-full w-full cursor-pointer opacity-0')}
              </span>
            }
            actions={attDay('field !w-[170px] font-bold')}
          />
          {assignedClasses.length > 1 && (
            <Chips
              label="Class"
              value={attClassId}
              options={classChips}
              onChange={(id) => {
                if (id !== attClassId && confirmDiscard(attDirty)) setAttClassId(id);
              }}
            />
          )}
          {attClassStudents.length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title={assignedClasses.length === 0 ? 'No classes yet' : 'No students in this class yet'}
              description={
                assignedClasses.length === 0
                  ? 'Ask the school office to give you your classes and subjects.'
                  : 'Ask the school office to add students to this class.'
              }
            />
          ) : (
            <AttendanceRoster
              key={attClassId}
              students={attClassStudents}
              marks={attMarks}
              notes={attNotes}
              dirty={attDirty}
              submitted={attSubmitted}
              waiting={Boolean(attWaiting)}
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
            />
          )}
        </div>
      ) : activeTab === 'academics' ? (
        <div>
          <PageHeader
            title={activeClassObj ? `${activeClassLabel} scores` : 'Scores'}
            subtitle={activeClassObj ? `${activeSubjectLabel}, ${activeExamLabel}` : undefined}
            barActions={
              <button type="button" aria-label="Choose class, subject and exam" onClick={() => setGradePickerOpen(true)} className={barIcon}>
                <SlidersHorizontal className="h-6 w-6" />
              </button>
            }
            actions={
              <>
                <button type="button" onClick={() => setGradePickerOpen(true)} className={btnPlain}>
                  <SlidersHorizontal className="h-5 w-5" />
                  Change class or subject
                </button>
                {scoreClassStudents.length > 0 && scoreAction}
              </>
            }
          />
          {scoreClassStudents.length === 0 || !scoreExamId || !scoreSubjectId ? (
            <EmptyState
              icon={Award}
              title={
                assignedClasses.length === 0 || assignedSubjects.length === 0
                  ? 'No classes or subjects yet'
                  : !scoreExamId
                  ? 'No exam yet'
                  : 'No students in this class yet'
              }
              description={
                assignedClasses.length === 0 || assignedSubjects.length === 0
                  ? 'Ask the school office to give you your classes and subjects. Then you can enter scores here.'
                  : !scoreExamId
                  ? 'The school office has not added an exam for this term.'
                  : 'Choose another class at the top.'
              }
              helpId="teacher-scores"
            />
          ) : (
            <>
              <PageBand>
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <p>
                    <span className="font-display text-[28px] font-bold leading-none">{completeCount}</span> of {scoreClassStudents.length} students
                    complete
                  </p>
                  <p className="text-sm text-white/80">{scoreState}</p>
                </div>
                <Meter onBand label="Students with all their scores" value={completeCount} max={scoreClassStudents.length} />
              </PageBand>
              <button
                type="button"
                onClick={() => setGradePickerOpen(true)}
                className="mb-2 flex min-h-[44px] w-full items-center justify-between gap-3 text-left lg:hidden"
              >
                <span className="min-w-0 truncate text-slate-600">{activeExamLabel}</span>
                <span className={textLink}>Change</span>
              </button>
              <VoiceScoreEntry students={scoreClassStudents} drafts={scoreDrafts} onScore={updateTeacherScoreCell} />
              <ScoreSheet
                students={scoreClassStudents}
                drafts={scoreDrafts}
                tooHigh={tooHigh}
                gradingScale={settings?.grading_scale}
                onChange={updateTeacherScoreCell}
              />
              <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
                {scoreSummary.enteredCount > 0 ? (
                  <p className="text-slate-600">
                    Class average {scoreSummary.avg.toFixed(1)}%. {scoreSummary.passRate}% have 50 or more.
                  </p>
                ) : (
                  <span />
                )}
                <ExportButton
                  label="Download"
                  title={`${activeClassLabel}, ${activeSubjectLabel}, ${activeExamLabel}`}
                  filename={`class-performance-${new Date().toISOString().slice(0, 10)}`}
                  load={() => ({
                    headers: ['Admission No', 'Student', 'CA1', 'CA2', 'Exam', 'Total', 'Grade'],
                    rows: scoreClassStudents.map((st) => {
                      const d = scoreDrafts[st.id] || { ca1: null, ca2: null, exam: null };
                      const tot = cellTotal(d);
                      return [
                        st.admission_number,
                        `${st.first_name} ${st.last_name}`,
                        d.ca1 ?? '',
                        d.ca2 ?? '',
                        d.exam ?? '',
                        tot ?? '',
                        tot !== null ? calculateGrade(tot, settings?.grading_scale).grade : '',
                      ];
                    }),
                  })}
                />
              </div>
              {scoreAction && (
                <StickyAction note={!scoreDirty ? 'You cannot change scores after you hand them in.' : undefined}>{scoreAction}</StickyAction>
              )}
            </>
          )}

          <Modal open={gradePickerOpen} onClose={() => setGradePickerOpen(false)} title="Which scores?" size="sm">
            <div className="space-y-4">
              <label className="label block">
                Class
                <select
                  value={scoreClassId}
                  onChange={(e) => {
                    if (confirmDiscardScores()) setScoreClassId(e.target.value);
                  }}
                  className="field mt-1.5"
                >
                  {assignedClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.arm}
                    </option>
                  ))}
                </select>
              </label>
              <label className="label block">
                Subject
                <select
                  value={scoreSubjectId}
                  onChange={(e) => {
                    if (confirmDiscardScores()) setScoreSubjectId(e.target.value);
                  }}
                  className="field mt-1.5"
                >
                  {subjectsForClass(assignedSubjects, assignments, scoreClassId).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="label block">
                Exam
                <select
                  value={scoreExamId}
                  onChange={(e) => {
                    if (confirmDiscardScores()) setScoreExamId(e.target.value);
                  }}
                  className="field mt-1.5"
                >
                  {examsForTerm(exams, currentTerm?.id).map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={() => setGradePickerOpen(false)} className="btn-main w-full">
                Show scores
              </button>
            </div>
          </Modal>

          <ConfirmDialog
            open={submitScoresConfirmOpen}
            onClose={() => setSubmitScoresConfirmOpen(false)}
            onConfirm={() => handleSaveScores(true)}
            loading={saving}
            title="Hand in these scores?"
            message={
              completeCount < scoreClassStudents.length
                ? `${scoreClassStudents.length - completeCount} of ${scoreClassStudents.length} students are not finished. An empty box next to a filled one counts as 0. You cannot change scores after this.`
                : `All ${scoreClassStudents.length} students are complete for ${activeSubjectLabel}, ${activeClassLabel}. You cannot change scores after this.`
            }
            confirmLabel="Hand in"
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
        <CommunicationModule allowAnnouncements={false} notices={notices} />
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
