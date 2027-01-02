import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarCheck, CalendarDays, CalendarX, ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { remindLabel, teacherReminders, type ReminderTeacher } from '../../lib/attendanceReminder';
import { fetchAllRows } from '../../lib/fetchAll';
import { todayLine } from '../../lib/greeting';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { localIsoDate } from '../../lib/today';
import { requireSupabase } from '../../lib/supabase';
import { isOffline } from '../../lib/offline/net';
import { isOfflineError } from '../../lib/offline/offlineFetch';
import { attendanceId, keepSheet, waitingFor } from '../../lib/offline/outbox';
import { canSaveDirectly, loadAttendanceSheet, type LoadedSheet } from '../../lib/offline/sheets';
import { useWaiting } from '../../hooks/useOffline';
import type { AttendanceRecord, SchoolClass, Student } from '../../types/database';
import { Meter, SubPage, useIsDesktop } from '../layout/Band';
import { Avatar, EmptyState, ErrorState, PageHeader, ResponsiveTable, SkeletonRows } from '../ui/Primitives';
import { barIcon, btnPlain, textLink } from '../ui/buttons';
import { useToast } from '../ui/Toast';
import { ExportButton } from '../ui/ExportButton';
import { AttendanceRoster } from '../shared/AttendanceRoster';
import {
  confirmDiscard,
  isValidSchoolDay,
  isHere,
  nearestSchoolDay,
  useUnsavedChangesWarning,
  type AttendanceStatus,
} from '../shared/AttendanceTools';

type ViewMode = 'overview' | 'register' | 'monthly';

type DayRecord = Pick<AttendanceRecord, 'student_id' | 'class_id' | 'attendance_date' | 'status'>;
const TREND_DAYS = 10;
const shortDay = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${d.getDate()}`;
};

export function AttendanceManagement({ onOpenStudent }: { onOpenStudent?: (student: Student) => void } = {}) {
  const { activeSchool, user, currentTerm } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();
  const device = desktop ? 'computer' : 'phone';
  const waiting = useWaiting(user?.id);
  const sheetRef = useRef<LoadedSheet<AttendanceRecord> | null>(null);

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [date, setDate] = useState(() => nearestSchoolDay());
  const [viewMode, setViewMode] = useState<ViewMode>('overview');

  const [students, setStudents] = useState<Student[]>([]);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [submittedFlag, setSubmittedFlag] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notifiedFlag, setNotifiedFlag] = useState(false);
  useUnsavedChangesWarning(dirty && viewMode === 'register');

  const [monthlyRows, setMonthlyRows] = useState<
    Array<{ student: Student; present: number; absent: number; late: number; excused: number; pct: number }>
  >([]);

  // Overview analytics state
  const [dateRows, setDateRows] = useState<DayRecord[]>([]);
  const [recentRows, setRecentRows] = useState<DayRecord[]>([]);
  const [teachers, setTeachers] = useState<ReminderTeacher[]>([]);
  const [reminding, setReminding] = useState(false);
  const [remindedAt, setRemindedAt] = useState<string | null>(null);
  const [allMarked, setAllMarked] = useState(false);
  const [allAbsent, setAllAbsent] = useState(false);
  const oftenRef = useRef<HTMLElement>(null);
  const [handoff] = useState(() => takeSearchHandoff('attendance'));
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(true);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const offlineKey = activeSchool && selectedClassId ? `edubridge:att-draft:${activeSchool.id}:${selectedClassId}:${date}` : '';

  const loadClasses = useCallback(async () => {
    if (!activeSchool) return;
    const sb = requireSupabase();
    const { data } = await sb
      .from('classes')
      .select('*')
      .eq('school_id', activeSchool.id)
      .order('level_order');
    const list = (data as SchoolClass[]) || [];
    setClasses(list);
    if (list.length > 0 && !selectedClassId) setSelectedClassId(list[0].id);
  }, [activeSchool, selectedClassId]);

  const registerWaiting = waiting.find((e) => e.id === attendanceId(selectedClassId, date));

  const loadDay = useCallback(async () => {
    if (!activeSchool) return;
    const rows = await fetchAllRows(() =>
      requireSupabase()
        .from('attendance')
        .select('student_id, class_id, attendance_date, status')
        .eq('school_id', activeSchool.id)
        .eq('attendance_date', date)
        .order('id')
    ).catch((err) => {
      // Without internet, a day that was never opened here starts empty.
      if (isOfflineError(err)) return [];
      throw err;
    });
    setDateRows(rows as DayRecord[]);
  }, [activeSchool, date]);

  const loadOverview = useCallback(async () => {
    if (!activeSchool) return;
    setLoadError(null);
    try {
      const sb = requireSupabase();
      const [studentRows, teacherRes] = await Promise.all([
        fetchAllRows(() =>
          sb
            .from('students')
            .select('*, class:classes(id, name, arm)')
            .eq('school_id', activeSchool.id)
            .eq('status', 'active')
            .order('last_name')
            .order('id')
        ),
        sb.from('teachers').select('id, user_id, first_name, last_name').eq('school_id', activeSchool.id).eq('is_active', true),
        loadDay(),
      ]);
      setAllStudents(studentRows as unknown as Student[]);
      setTeachers((teacherRes.data as ReminderTeacher[]) || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Check your connection and try again.');
    } finally {
      setOverviewLoading(false);
    }
  }, [activeSchool, loadDay]);
  useLiveRefresh(() => loadDay().catch(() => undefined));

  // The last weeks are only for the side lists, so they load after the day itself and never block it.
  const schoolId = activeSchool?.id;
  useEffect(() => {
    if (!schoolId || viewMode !== 'overview') return;
    let active = true;
    const from = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
    fetchAllRows(() =>
      requireSupabase()
        .from('attendance')
        .select('student_id, class_id, attendance_date, status')
        .eq('school_id', schoolId)
        .gte('attendance_date', from)
        .order('attendance_date', { ascending: false })
        .order('id')
    )
      .then((rows) => active && setRecentRows(rows as DayRecord[]))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [schoolId, viewMode]);

  const loadRegister = useCallback(async () => {
    if (!activeSchool || !selectedClassId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const sb = requireSupabase();
      const studRes = await sb
        .from('students')
        .select('*')
        .eq('school_id', activeSchool.id)
        .eq('current_class_id', selectedClassId)
        .eq('status', 'active')
        .order('last_name');
      if (studRes.error) throw studRes.error;
      const studList = (studRes.data as Student[]) || [];
      const sheet = await loadAttendanceSheet(activeSchool.id, selectedClassId, date, studList.map((s) => s.id));
      if (!sheet.known && !isOffline()) throw new Error('Check your connection and try again.');
      sheetRef.current = sheet;
      const existing = sheet.rows;
      const map: Record<string, AttendanceStatus> = {};
      const noteMap: Record<string, string> = {};
      studList.forEach((s) => {
        const match = existing.find((a) => a.student_id === s.id);
        map[s.id] = match ? match.status : 'present';
        if (match?.remarks) noteMap[s.id] = match.remarks;
      });

      const kept = waitingFor(user?.id, attendanceId(selectedClassId, date));
      kept?.rows.forEach((r) => {
        map[r.student_id] = r.status as AttendanceStatus;
        noteMap[r.student_id] = (r.remarks as string) || '';
      });

      let restored = false;
      if (offlineKey) {
        try {
          const cached = JSON.parse(localStorage.getItem(offlineKey) || 'null') as {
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

      setStudents(studList);
      setMarks(map);
      setNotes(noteMap);
      setDirty(restored);
      setNotifiedFlag(false);
      setSubmittedFlag(Boolean(kept) || existing.some((a) => a.is_submitted));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load attendance register.';
      setLoadError(msg);
      notify('error', 'Failed to load attendance register', msg);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, date, notify, offlineKey, registerWaiting?.rev, selectedClassId, user?.id]);

  const loadMonthly = useCallback(async () => {
    if (!activeSchool || !selectedClassId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const sb = requireSupabase();
      const monthPrefix = date.slice(0, 7);
      const [studRes, attRes] = await Promise.all([
        sb
          .from('students')
          .select('*')
          .eq('school_id', activeSchool.id)
          .eq('current_class_id', selectedClassId)
          .eq('status', 'active')
          .order('last_name'),
        sb
          .from('attendance')
          .select('*')
          .eq('school_id', activeSchool.id)
          .eq('class_id', selectedClassId)
          .gte('attendance_date', `${monthPrefix}-01`)
          .lte('attendance_date', `${monthPrefix}-31`),
      ]);
      if (studRes.error) throw studRes.error;
      if (attRes.error) throw attRes.error;
      const studList = (studRes.data as Student[]) || [];
      const records = (attRes.data as AttendanceRecord[]) || [];

      const summary = studList.map((st) => {
        const mine = records.filter((r) => r.student_id === st.id);
        const present = mine.filter((r) => r.status === 'present').length;
        const late = mine.filter((r) => r.status === 'late').length;
        const excused = mine.filter((r) => r.status === 'excused').length;
        const absent = mine.filter((r) => r.status === 'absent').length;
        const total = mine.length;
        const pct = total > 0 ? Math.round(((present + late + excused) / total) * 100) : 0;
        return { student: st, present, absent, late, excused, pct };
      });
      setMonthlyRows(summary);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load monthly attendance report.');
    } finally {
      setLoading(false);
    }
  }, [activeSchool, date, selectedClassId]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    if (viewMode !== 'register') setDirty(false);
    if (viewMode === 'overview') void loadOverview();
    else if (viewMode === 'register') void loadRegister();
    else void loadMonthly();
  }, [loadMonthly, loadOverview, loadRegister, viewMode]);

  const persistLocalDraft = (nextMarks: Record<string, AttendanceStatus>, nextNotes: Record<string, string>) => {
    if (!offlineKey) return;
    try {
      localStorage.setItem(offlineKey, JSON.stringify({ marks: nextMarks, notes: nextNotes, savedAt: Date.now() }));
    } catch {
      // ignore storage errors
    }
  };

  const clearLocalDraft = () => {
    if (!offlineKey) return;
    try {
      localStorage.removeItem(offlineKey);
    } catch {
      // ignore
    }
  };

  const handleDateChange = (next: string) => {
    if (!next) return;
    if (!isValidSchoolDay(next, { start: currentTerm?.start_date, end: currentTerm?.end_date })) {
      const clamped = nearestSchoolDay(next);
      notify('info', 'Not a school day', 'That day is a weekend or outside this term. The nearest school day is shown.');
      if (confirmDiscard(dirty)) setDate(clamped);
      return;
    }
    if (confirmDiscard(dirty)) setDate(next);
  };

  const handleSaveAttendance = async (notifyAbsentParents: boolean) => {
    if (!activeSchool || !selectedClassId || students.length === 0) return;
    const rows = students.map((st) => ({
      school_id: activeSchool.id,
      student_id: st.id,
      class_id: selectedClassId,
      term_id: currentTerm?.id || null,
      attendance_date: date,
      status: marks[st.id] || 'present',
      remarks: notes[st.id]?.trim() || null,
      marked_by: user?.id || null,
      is_submitted: true,
    }));
    const keepForLater = (alreadyTried: boolean) => {
      if (!user) return false;
      const cls = classes.find((c) => c.id === selectedClassId);
      const kept = keepSheet({
        id: attendanceId(selectedClassId, date),
        kind: 'attendance',
        userId: user.id,
        label: `Attendance, ${cls ? `${cls.name} ${cls.arm}`.trim() : 'class'}, ${todayLine(null, new Date(`${date}T12:00:00`))}`,
        names: Object.fromEntries(students.map((s) => [s.id, `${s.first_name} ${s.last_name}`])),
        rows,
        base: sheetRef.current?.base || {},
        alreadyTried,
      });
      if (!kept) return false;
      clearLocalDraft();
      setSubmittedFlag(true);
      setDirty(false);
      notify(
        'success',
        `Saved on this ${device}`,
        notifyAbsentParents
          ? 'Parents have not been told yet. Do that when you have internet.'
          : isOffline()
          ? 'It goes to the school’s records by itself when you have internet.'
          : 'Sending it now.'
      );
      return true;
    };
    if ((registerWaiting || !canSaveDirectly(sheetRef.current)) && keepForLater(false)) return;
    setSaving(true);
    try {
      const sb = requireSupabase();

      const { error } = await sb.from('attendance').upsert(rows, { onConflict: 'student_id,attendance_date' });
      if (error) throw error;

      if (notifyAbsentParents) {
        const absentStudentIds = students.filter((s) => marks[s.id] === 'absent').map((s) => s.id);
        if (absentStudentIds.length > 0) {
          const { data: guardianLinks } = await sb
            .from('student_guardians')
            .select('student_id, parent:parents(user_id)')
            .in('student_id', absentStudentIds);

          const notifications = (guardianLinks || [])
            .map((g: { student_id: string; parent: { user_id: string | null } | { user_id: string | null }[] | null }) => {
              const parentObj = Array.isArray(g.parent) ? g.parent[0] : g.parent;
              if (!parentObj?.user_id) return null;
              const st = students.find((s) => s.id === g.student_id);
              return {
                school_id: activeSchool.id,
                user_id: parentObj.user_id,
                category: 'absence',
                title: 'Student Absence Alert',
                message: `${st?.first_name || 'Your child'} was marked absent on ${date}.`,
                link_path: '/attendance',
              };
            })
            .filter((n): n is NonNullable<typeof n> => n !== null);

          if (notifications.length > 0) {
            await sb.from('notifications').insert(notifications);
          }
        }
      }

      void loadAttendanceSheet(activeSchool.id, selectedClassId, date, students.map((s) => s.id)).then((sheet) => {
        sheetRef.current = sheet;
      });
      clearLocalDraft();
      setSubmittedFlag(true);
      setDirty(false);
      if (notifyAbsentParents) setNotifiedFlag(true);
      notify(
        'success',
        'Attendance saved',
        notifyAbsentParents ? 'Parents of absent students have been told.' : undefined
      );
    } catch (err) {
      if (isOfflineError(err) && keepForLater(true)) return;
      persistLocalDraft(marks, notes);
      notify('error', 'Not saved yet', `Your marks are kept on this ${device}. Try again in a little while.`);
    } finally {
      setSaving(false);
    }
  };

  // Attendance that is still waiting on this device counts here too.
  const dayRows = useMemo(() => {
    const kept = waiting.filter((e) => e.kind === 'attendance' && e.id.endsWith(`:${date}`)).flatMap((e) => e.rows as unknown as DayRecord[]);
    const ids = new Set(kept.map((r) => r.student_id));
    return [...dateRows.filter((r) => !ids.has(r.student_id)), ...kept];
  }, [date, dateRows, waiting]);

  const byClassOnDate = useMemo(() => {
    return classes.map((cls) => {
      const clsStudents = allStudents.filter((s) => s.current_class_id === cls.id);
      const clsAtt = dayRows.filter((r) => r.class_id === cls.id);
      const present = clsAtt.filter((r) => r.status === 'present').length;
      const late = clsAtt.filter((r) => r.status === 'late').length;
      const excused = clsAtt.filter((r) => r.status === 'excused').length;
      const absent = clsAtt.filter((r) => r.status === 'absent').length;
      const total = clsAtt.length;
      const pct = total > 0 ? Math.round(((present + late + excused) / total) * 100) : null;
      return {
        classObj: cls,
        enrolled: clsStudents.length,
        marked: total,
        present,
        late,
        excused,
        absent,
        pct,
      };
    });
  }, [allStudents, classes, dayRows]);

  const trendData = useMemo(() => {
    const byDay = new Map<string, { here: number; total: number }>();
    for (const r of recentRows) {
      const day = byDay.get(r.attendance_date) || { here: 0, total: 0 };
      day.total += 1;
      if (isHere(r.status)) day.here += 1;
      byDay.set(r.attendance_date, day);
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-TREND_DAYS)
      .map(([day, v]) => ({ date: day, rate: Math.round((v.here / v.total) * 100) }));
  }, [recentRows]);

  const oftenAbsent = useMemo(() => {
    const days = new Map<string, number>();
    recentRows.forEach((r) => r.status === 'absent' && days.set(r.student_id, (days.get(r.student_id) || 0) + 1));
    return allStudents
      .map((student) => ({ student, absent: days.get(student.id) || 0 }))
      .filter((r) => r.absent >= 3)
      .sort((a, b) => b.absent - a.absent);
  }, [allStudents, recentRows]);

  // "See who" on the Today page lands on the list of names.
  const showAbsentRef = useRef(handoff?.view === 'absent');
  useEffect(() => {
    if (!showAbsentRef.current || oftenAbsent.length === 0) return;
    showAbsentRef.current = false;
    window.setTimeout(() => oftenRef.current?.scrollIntoView({ block: 'start' }), 50);
  }, [oftenAbsent.length]);

  const backToOverview = () => {
    setViewMode('overview');
    setLoadError(null);
  };
  useEffect(() => setRemindedAt(null), [date]);

  const absentCount = students.filter((st) => marks[st.id] === 'absent').length;
  const canNotify = absentCount > 0 && !notifiedFlag && !registerWaiting;

  const className = (c: SchoolClass) => `${c.name} ${c.arm}`.trim();
  const isToday = date === localIsoDate();
  const withStudents = byClassOnDate.filter((r) => r.enrolled > 0);
  const unmarked = withStudents.filter((r) => r.marked === 0);
  const marked = withStudents.filter((r) => r.marked > 0);
  const reminders = teacherReminders(unmarked.map((r) => r.classObj), teachers);
  const selectedClass = classes.find((c) => c.id === selectedClassId);
  const shownMarked = allMarked ? marked : marked.slice(0, desktop ? 8 : 4);
  const longDate = (iso: string) => todayLine(null, new Date(`${iso}T12:00:00`));

  const sendReminders = async () => {
    if (!activeSchool) return;
    setReminding(true);
    const sb = requireSupabase();
    // One at a time, so a teacher whose account is closed does not stop the others.
    const results = await Promise.all(
      reminders.map((r) =>
        sb
          .from('notifications')
          .insert({
            school_id: activeSchool.id,
            user_id: r.userId,
            category: 'absence',
            title: 'Attendance not taken yet',
            message: r.message,
            link_path: '/attendance',
          })
          .then(
            ({ error }) => !error,
            () => false
          )
      )
    );
    setReminding(false);
    const sent = results.filter(Boolean).length;
    if (sent === 0) {
      notify('error', 'Reminder not sent', 'Check your connection and try again.');
      return;
    }
    const at = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    setRemindedAt(at);
    notify(
      'success',
      `Reminder sent to ${sent} teacher${sent === 1 ? '' : 's'}`,
      sent < results.length ? `${results.length - sent} could not be reached.` : undefined
    );
  };

  const openRegister = (classId: string) => {
    setSelectedClassId(classId);
    setViewMode('register');
  };

  const chooseDate = (
    <input
      type="date"
      aria-label="School day"
      value={date}
      min={currentTerm?.start_date?.slice(0, 10) || undefined}
      max={currentTerm?.end_date?.slice(0, 10) || undefined}
      onChange={(e) => handleDateChange(e.target.value)}
      onClick={(e) => {
        try {
          e.currentTarget.showPicker();
        } catch {
          /* older browsers open it themselves */
        }
      }}
      className={desktop ? 'field !w-[170px] font-bold' : 'absolute inset-0 h-full w-full cursor-pointer opacity-0'}
    />
  );
  const dateInBar = (
    <span className={`relative ${barIcon}`}>
      <CalendarDays className="h-6 w-6" />
      {chooseDate}
    </span>
  );

  if (viewMode === 'register' && selectedClass) {
    return (
      <SubPage id="attendance-class" onClose={backToOverview}>
        <PageHeader
          title={className(selectedClass)}
          subtitle={`Attendance, ${longDate(date)}`}
          barActions={dateInBar}
          actions={chooseDate}
        />
        {loadError ? (
          <ErrorState message={loadError} onRetry={loadRegister} />
        ) : loading ? (
          <SkeletonRows rows={6} cols={2} />
        ) : students.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            title="No students in this class yet"
            description="Add students to this class first."
            helpId="admin-take-attendance"
          />
        ) : (
          <AttendanceRoster
            students={students}
            marks={marks}
            notes={notes}
            dirty={dirty}
            submitted={submittedFlag}
            waiting={Boolean(registerWaiting)}
            saving={saving}
            onChangeMark={(studentId, next) => {
              const updated = { ...marks, [studentId]: next };
              setMarks(updated);
              persistLocalDraft(updated, notes);
              setDirty(true);
              setNotifiedFlag(false);
            }}
            onChangeNote={(studentId, note) => {
              const updated = { ...notes, [studentId]: note };
              setNotes(updated);
              persistLocalDraft(marks, updated);
              setDirty(true);
            }}
            onMarkAllPresent={() => {
              const updated = Object.fromEntries(students.map((st) => [st.id, 'present' as const]));
              setMarks(updated);
              persistLocalDraft(updated, notes);
              setDirty(true);
              setNotifiedFlag(false);
            }}
            onSave={() => void handleSaveAttendance(false)}
            savedText={notifiedFlag ? 'Attendance saved and parents told' : 'Attendance saved'}
            savedAction={
              canNotify
                ? {
                    label: absentCount === 1 ? 'Tell the absent student’s parent' : `Tell parents of the ${absentCount} absent`,
                    onClick: () => void handleSaveAttendance(true),
                  }
                : null
            }
          />
        )}
      </SubPage>
    );
  }

  if (viewMode === 'monthly') {
    const month = new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    return (
      <SubPage id="attendance-month" onClose={backToOverview}>
        <PageHeader title="Month report" subtitle={month} barActions={dateInBar} actions={chooseDate} />
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <label className="label min-w-[200px] flex-1 sm:max-w-xs">
            Class
            <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="field mt-1.5">
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {className(c)}
                </option>
              ))}
            </select>
          </label>
          <ExportButton
            label="Download"
            title={`Attendance, ${selectedClass ? className(selectedClass) : ''}, ${month}`}
            filename={`monthly-attendance-${date.slice(0, 7)}`}
            load={() => ({
              headers: ['Admission No', 'Student', 'Present', 'Absent', 'Late', 'Excused', 'Attendance %'],
              rows: monthlyRows.map((r) => [
                r.student.admission_number,
                `${r.student.first_name} ${r.student.last_name}`,
                r.present,
                r.absent,
                r.late,
                r.excused,
                `${r.pct}%`,
              ]),
            })}
          />
        </div>
        {loadError ? (
          <ErrorState message={loadError} onRetry={loadMonthly} />
        ) : loading ? (
          <SkeletonRows rows={6} cols={3} />
        ) : (
          <ResponsiveTable
            rows={monthlyRows}
            rowKey={(row) => row.student.id}
            empty={<EmptyState icon={CalendarCheck} title="No students in this class yet" description="Choose another class." />}
            columns={[
              { key: 'student', header: 'Student', mobileRole: 'primary', render: (row) => <strong>{row.student.first_name} {row.student.last_name}</strong> },
              {
                key: 'summary',
                header: '',
                headerClassName: 'hidden',
                className: 'hidden',
                mobileRole: 'secondary',
                render: (row) =>
                  row.present + row.absent + row.late + row.excused === 0
                    ? 'Not marked this month'
                    : [
                        `${row.absent} absent`,
                        row.late && `${row.late} late`,
                        row.excused && `${row.excused} excused`,
                      ]
                        .filter(Boolean)
                        .join(', '),
              },
              { key: 'present', header: 'Present', align: 'right', mobileRole: 'hidden', render: (row) => row.present },
              { key: 'absent', header: 'Absent', align: 'right', mobileRole: 'hidden', render: (row) => row.absent },
              { key: 'late', header: 'Late', align: 'right', mobileRole: 'hidden', render: (row) => row.late },
              { key: 'excused', header: 'Excused', align: 'right', mobileRole: 'hidden', render: (row) => row.excused },
              {
                key: 'pct',
                header: 'Attendance',
                align: 'right',
                mobileRole: 'meta',
                render: (row) =>
                  row.present + row.absent + row.late + row.excused === 0 ? null : (
                    <span className={`text-base font-bold tabular-nums ${row.pct < 80 ? 'text-red-700' : ''}`}>{row.pct}%</span>
                  ),
              },
            ]}
          />
        )}
      </SubPage>
    );
  }

  const exportDay = (
    <ExportButton
      label="Download"
      title={`Attendance, ${longDate(date)}`}
      filename={`attendance-overview-${date}`}
      load={() => ({
        headers: ['Class', 'Enrolled', 'Marked', 'Present', 'Absent', 'Late', 'Excused', 'Rate %'],
        rows: byClassOnDate.map((row) => [
          className(row.classObj),
          row.enrolled,
          row.marked,
          row.present,
          row.absent,
          row.late,
          row.excused,
          row.pct === null ? '' : `${row.pct}%`,
        ]),
      })}
    />
  );

  return (
    <div>
      <PageHeader
        title="Attendance"
        subtitle={currentTerm ? `${longDate(date)}, ${currentTerm.name}` : longDate(date)}
        barActions={dateInBar}
        actions={
          <>
            {chooseDate}
            <button type="button" onClick={() => setViewMode('monthly')} className={btnPlain}>
              Month report
            </button>
          </>
        }
      />
      {loadError ? (
        <ErrorState message={loadError} onRetry={() => void loadOverview()} />
      ) : overviewLoading ? (
        <SkeletonRows rows={5} cols={2} />
      ) : withStudents.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title="No classes with students yet"
          description="Make your classes and add students first. Then attendance shows here."
          helpId="admin-take-attendance"
        />
      ) : (
        <div className="grid gap-x-12 gap-y-9 lg:grid-cols-2 [&>*]:min-w-0">
          <div className="space-y-9">
            <section>
              <h2 className="text-lg font-bold">{unmarked.length ? 'Not marked yet' : 'All classes are marked'}</h2>
              {unmarked.length === 0 && <p className="mt-1 text-sm text-slate-600">Nothing is left to do for this day.</p>}
              <ul className="divide-y divide-slate-200">
                {unmarked.map((r) => {
                  const teacher = teachers.find((t) => t.id === r.classObj.class_teacher_id);
                  return (
                    <li key={r.classObj.id}>
                      <button
                        type="button"
                        onClick={() => openRegister(r.classObj.id)}
                        className="flex min-h-[72px] w-full items-center gap-3.5 py-3 text-left hover:bg-slate-50"
                      >
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent">
                          <CalendarX className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-bold">{className(r.classObj)}</span>
                          <span className="block text-sm text-slate-600">
                            {teacher ? `${teacher.first_name} ${teacher.last_name}` : 'No form teacher'}, {r.enrolled} student
                            {r.enrolled === 1 ? '' : 's'}
                          </span>
                        </span>
                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {isToday && unmarked.length > 0 && (
                <>
                  {reminders.length > 0 && (
                    <button type="button" disabled={reminding} onClick={() => void sendReminders()} className={`${btnPlain} mt-3 w-full`}>
                      <Bell className="h-5 w-5" />
                      {reminding ? 'Sending...' : remindedAt ? 'Remind again' : remindLabel(reminders.length)}
                    </button>
                  )}
                  <p className="mt-2 text-sm text-slate-600">
                    {remindedAt
                      ? `Reminder sent at ${remindedAt}.`
                      : reminders.length === 0
                      ? 'These classes have no form teacher to remind. Choose one under Classes.'
                      : ''}
                  </p>
                </>
              )}
            </section>

            {marked.length > 0 && (
              <section>
                <div className="flex min-h-[44px] items-center justify-between gap-3">
                  <h2 className="text-lg font-bold">Marked</h2>
                  {marked.length > shownMarked.length || allMarked ? (
                    <button type="button" onClick={() => setAllMarked((v) => !v)} className={textLink}>
                      {allMarked ? 'Show fewer' : `See all ${marked.length}`}
                    </button>
                  ) : null}
                </div>
                <ul className="divide-y divide-slate-200">
                  {shownMarked.map((r) => {
                    const here = r.present + r.late;
                    const others = [
                      r.absent && `${r.absent} absent`,
                      r.late && `${r.late} late`,
                      r.excused && `${r.excused} excused`,
                    ].filter(Boolean);
                    return (
                      <li key={r.classObj.id}>
                        <button type="button" onClick={() => openRegister(r.classObj.id)} className="block w-full py-3.5 text-left hover:bg-slate-50">
                          <span className="mb-2 flex items-baseline justify-between gap-3">
                            <span className="text-base font-bold">{className(r.classObj)}</span>
                            <span className="text-sm text-slate-600">{[`${here} of ${r.marked}`, ...others].join(', ')}</span>
                          </span>
                          <Meter label={`${className(r.classObj)}, students here`} value={here} max={r.marked} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          <div className="space-y-9">
            {trendData.length > 1 && (
              <section>
                <h2 className="mb-2 text-lg font-bold">Last {trendData.length} school days</h2>
                <ul className="space-y-3.5">
                  {trendData.map((d) => (
                    <li key={d.date} className={`flex items-center gap-3 text-sm ${d.date === localIsoDate() ? 'font-bold' : ''}`}>
                      <span className="w-16 shrink-0">{d.date === localIsoDate() ? 'Today' : shortDay(d.date)}</span>
                      <Meter
                        tone={d.date === localIsoDate() ? 'accent' : 'brand'}
                        label={`Attendance on ${longDate(d.date)}`}
                        value={d.rate}
                        max={100}
                      />
                      <span className="w-11 shrink-0 text-right font-bold tabular-nums">{d.rate}%</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section ref={oftenRef} className="scroll-mt-24">
              <h2 className="text-lg font-bold">Often absent</h2>
              <p className="text-sm text-slate-600">
                {oftenAbsent.length ? '3 or more days in the last two weeks' : 'No student has missed 3 or more days in the last two weeks.'}
              </p>
              <ul className="divide-y divide-slate-200">
                {(allAbsent ? oftenAbsent : oftenAbsent.slice(0, 6)).map((r) => {
                  const name = `${r.student.first_name} ${r.student.last_name}`;
                  return (
                    <li key={r.student.id}>
                      <button
                        type="button"
                        onClick={() => onOpenStudent?.(r.student)}
                        className="flex min-h-[68px] w-full items-center gap-3 py-3 text-left hover:bg-slate-50"
                      >
                        <Avatar name={name} src={r.student.photo_url} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-bold">{name}</span>
                          <span className="block text-sm text-slate-600">{r.student.class ? className(r.student.class) : 'No class'}</span>
                        </span>
                        <span className="shrink-0 text-sm font-bold text-red-700">{r.absent} days</span>
                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {oftenAbsent.length > 6 && (
                <button type="button" onClick={() => setAllAbsent((v) => !v)} className={textLink}>
                  {allAbsent ? 'Show fewer' : `See all ${oftenAbsent.length}`}
                </button>
              )}
            </section>
            <section className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
              {!desktop && (
                <button type="button" onClick={() => setViewMode('monthly')} className={btnPlain}>
                  Month report
                </button>
              )}
              {exportDay}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
