import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarCheck,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { AttendanceRecord, SchoolClass, Student } from '../../types/database';
import { EmptyState, ErrorState, PageHeader, ResponsiveTable, SkeletonRows, StatCard, StatusText } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ExportButton } from '../ui/ExportButton';
import { AttendanceRoster } from '../shared/AttendanceRoster';
import {
  confirmDiscard,
  isValidSchoolDay,
  nearestSchoolDay,
  useUnsavedChangesWarning,
  type AttendanceStatus,
} from '../shared/AttendanceTools';

type ViewMode = 'overview' | 'register' | 'monthly';

export function AttendanceManagement() {
  const { activeSchool, user, currentTerm } = useAuth();
  const { notify } = useToast();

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
  useUnsavedChangesWarning(dirty);

  const [monthlyRows, setMonthlyRows] = useState<
    Array<{ student: Student; present: number; absent: number; late: number; excused: number; pct: number }>
  >([]);

  // Overview analytics state
  const [overviewRecords, setOverviewRecords] = useState<AttendanceRecord[]>([]);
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

  const loadOverview = useCallback(async (quiet?: boolean) => {
    if (!activeSchool) return;
    if (quiet !== true) setOverviewLoading(true);
    setLoadError(null);
    try {
      const sb = requireSupabase();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 29);
      const fromIso = startDate.toISOString().slice(0, 10);

      const [studRes, attRes] = await Promise.all([
        sb
          .from('students')
          .select('*, class:classes(id, name, arm)')
          .eq('school_id', activeSchool.id)
          .eq('status', 'active')
          .order('last_name'),
        sb
          .from('attendance')
          .select('*')
          .eq('school_id', activeSchool.id)
          .gte('attendance_date', fromIso)
          .order('attendance_date', { ascending: true }),
      ]);
      if (studRes.error) throw studRes.error;
      if (attRes.error) throw attRes.error;
      setAllStudents((studRes.data as Student[]) || []);
      setOverviewRecords((attRes.data as AttendanceRecord[]) || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load attendance overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, [activeSchool]);
  useLiveRefresh(() => loadOverview(true));

  const loadRegister = useCallback(async () => {
    if (!activeSchool || !selectedClassId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const sb = requireSupabase();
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
          .eq('attendance_date', date),
      ]);
      if (studRes.error) throw studRes.error;
      if (attRes.error) throw attRes.error;

      const studList = (studRes.data as Student[]) || [];
      const existing = (attRes.data as AttendanceRecord[]) || [];
      const map: Record<string, AttendanceStatus> = {};
      const noteMap: Record<string, string> = {};
      studList.forEach((s) => {
        const match = existing.find((a) => a.student_id === s.id);
        map[s.id] = match ? match.status : 'present';
        if (match?.remarks) noteMap[s.id] = match.remarks;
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
      setSubmittedFlag(existing.some((a) => a.is_submitted));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load attendance register.';
      setLoadError(msg);
      notify('error', 'Failed to load attendance register', msg);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, date, notify, offlineKey, selectedClassId]);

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
      notify('info', 'Valid school days only', `Weekends and out-of-term dates are skipped. Showing ${clamped}.`);
      if (confirmDiscard(dirty)) setDate(clamped);
      return;
    }
    if (confirmDiscard(dirty)) setDate(next);
  };

  const handleSaveAttendance = async (notifyAbsentParents: boolean) => {
    if (!activeSchool || !selectedClassId || students.length === 0) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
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

      clearLocalDraft();
      setSubmittedFlag(true);
      setDirty(false);
      if (notifyAbsentParents) setNotifiedFlag(true);
      notify(
        'success',
        'Attendance saved',
        notifyAbsentParents ? 'Register recorded and absence alerts sent to parents.' : 'Attendance register saved.'
      );
    } catch (err) {
      persistLocalDraft(marks, notes);
      notify(
        'error',
        'Saved locally — retry when online',
        err instanceof Error ? err.message : 'Unable to reach the server.'
      );
    } finally {
      setSaving(false);
    }
  };

  // Overview derived analytics
  const dateRows = useMemo(
    () => overviewRecords.filter((r) => r.attendance_date === date),
    [date, overviewRecords]
  );

  const byClassOnDate = useMemo(() => {
    return classes.map((cls) => {
      const clsStudents = allStudents.filter((s) => s.current_class_id === cls.id);
      const clsAtt = dateRows.filter((r) => r.class_id === cls.id);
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
  }, [allStudents, classes, dateRows]);

  const trendData = useMemo(() => {
    const byDay = new Map<string, { present: number; late: number; excused: number; total: number }>();
    for (const r of overviewRecords) {
      const cur = byDay.get(r.attendance_date) || { present: 0, late: 0, excused: 0, total: 0 };
      cur.total += 1;
      if (r.status === 'present') cur.present += 1;
      if (r.status === 'late') cur.late += 1;
      if (r.status === 'excused') cur.excused += 1;
      byDay.set(r.attendance_date, cur);
    }
    return Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([d, v]) => ({
        date: d.slice(5),
        rate: v.total > 0 ? Math.round(((v.present + v.late + v.excused) / v.total) * 100) : 0,
        total: v.total,
      }));
  }, [overviewRecords]);

  const lowAttendanceStudents = useMemo(() => {
    const byStudent = new Map<string, { present: number; late: number; excused: number; absent: number; total: number }>();
    for (const r of overviewRecords) {
      const cur = byStudent.get(r.student_id) || { present: 0, late: 0, excused: 0, absent: 0, total: 0 };
      cur.total += 1;
      cur[r.status] += 1;
      byStudent.set(r.student_id, cur);
    }
    const list: Array<{ student: Student; pct: number; absent: number; late: number; total: number }> = [];
    for (const st of allStudents) {
      const stat = byStudent.get(st.id);
      if (!stat || stat.total === 0) continue;
      const pct = Math.round(((stat.present + stat.late + stat.excused) / stat.total) * 100);
      if (pct < 80 || stat.absent >= 3) {
        list.push({ student: st, pct, absent: stat.absent, late: stat.late, total: stat.total });
      }
    }
    return list.sort((a, b) => a.pct - b.pct || b.absent - a.absent).slice(0, 20);
  }, [allStudents, overviewRecords]);

  const schoolRateToday = useMemo(() => {
    if (dateRows.length === 0) return null;
    const good = dateRows.filter((r) => r.status !== 'absent').length;
    return Math.round((good / dateRows.length) * 100);
  }, [dateRows]);

  const absentCount = students.filter((st) => marks[st.id] === 'absent').length;
  const isSaved = submittedFlag && !dirty;
  const canNotify = absentCount > 0 && !notifiedFlag;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance"
        subtitle="Track attendance by class and date, review trends, spot low attendance, and export PDF or CSV."
        helpId="admin-take-attendance"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-slate-200/70 p-1">
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  { id: 'register', label: 'Daily register' },
                  { id: 'monthly', label: 'Monthly' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setViewMode(t.id)}
                  className={`min-h-[38px] whitespace-nowrap rounded-md px-3 text-xs font-semibold ${
                    viewMode === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          {viewMode !== 'overview' && (
            <select
              value={selectedClassId}
              onChange={(e) => { if (confirmDiscard(dirty)) setSelectedClassId(e.target.value); }}
              className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.arm}
                </option>
              ))}
            </select>
          )}
          <input
            type="date"
            aria-label="School day"
            value={date}
            min={currentTerm?.start_date?.slice(0, 10) || undefined}
            max={currentTerm?.end_date?.slice(0, 10) || undefined}
            onChange={(e) => handleDateChange(e.target.value)}
            className="min-h-[42px] rounded-lg border border-slate-200 px-3 text-sm text-slate-800"
          />
          {viewMode === 'register' && (
            <StatusText
              tone={submittedFlag ? 'success' : 'warning'}
              label={submittedFlag ? 'Submitted' : 'Draft'}
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          {viewMode === 'overview' && (
            <ExportButton
              label="Attendance"
              title={`Attendance Overview · ${date}`}
              filename={`attendance-overview-${date}`}
              load={() => ({
                headers: ['Class', 'Enrolled', 'Marked', 'Present', 'Absent', 'Late', 'Excused', 'Rate %'],
                rows: byClassOnDate.map((row) => [
                  `${row.classObj.name} ${row.classObj.arm}`,
                  row.enrolled,
                  row.marked,
                  row.present,
                  row.absent,
                  row.late,
                  row.excused,
                  row.pct === null ? '—' : `${row.pct}%`,
                ]),
              })}
            />
          )}
          {viewMode === 'monthly' && (
            <ExportButton
              label="Monthly"
              title={`Monthly Attendance · ${date.slice(0, 7)}`}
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
          )}
        </div>
      </div>

      {loadError ? (
        <ErrorState
          message={loadError}
          onRetry={() => (viewMode === 'overview' ? loadOverview() : viewMode === 'register' ? loadRegister() : loadMonthly())}
        />
      ) : viewMode === 'overview' ? (
        overviewLoading ? (
          <SkeletonRows rows={5} cols={4} />
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                label={`School Rate (${formatDate(date)})`}
                value={schoolRateToday === null ? '—' : `${schoolRateToday}%`}
                icon={CalendarCheck}
                tone={schoolRateToday !== null && schoolRateToday < 80 ? 'amber' : 'emerald'}
              />
              <StatCard
                label="Marked Records"
                value={dateRows.length}
                meta={`of ${allStudents.length} active students`}
                icon={CalendarCheck}
                tone="blue"
              />
              <StatCard
                label="Absent on Date"
                value={dateRows.filter((r) => r.status === 'absent').length}
                icon={AlertTriangle}
                tone="red"
              />
              <StatCard
                label="Low Attendance (<80%)"
                value={lowAttendanceStudents.length}
                meta="Last 30 days"
                icon={TrendingUp}
                tone={lowAttendanceStudents.length > 0 ? 'amber' : 'slate'}
              />
            </div>

            {/* Trend chart */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-slate-900">Attendance Percentage Trend</h2>
              <p className="mt-0.5 text-xs text-slate-500">Last 14 recorded school days</p>
              {trendData.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No attendance data recorded in the last 30 days yet.
                </p>
              ) : (
                <div className="mt-4 h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendData} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip formatter={(val) => [`${val}%`, 'Attendance']} />
                      <Area type="monotone" dataKey="rate" stroke="#0f2547" fill="#dbeafe" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Attendance by class & date */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">
                Attendance by Class · {formatDate(date)}
              </h2>
              <ResponsiveTable
                rows={byClassOnDate}
                rowKey={(r) => r.classObj.id}
                empty={
                  <EmptyState
                    icon={CalendarCheck}
                    title="No classes found"
                    description="Create classes first to track school-wide attendance."
                  />
                }
                columns={[
                  {
                    key: 'class',
                    header: 'Class',
                    mobileRole: 'primary',
                    render: (r) => (
                      <span className="font-semibold text-slate-900">
                        {r.classObj.name} {r.classObj.arm}
                      </span>
                    ),
                  },
                  {
                    key: 'rate',
                    header: 'Rate',
                    align: 'right',
                    mobileRole: 'meta',
                    render: (r) => (
                      <span className="font-bold text-slate-900 tabular-nums">
                        {r.pct === null ? 'Not marked' : `${r.pct}%`}
                      </span>
                    ),
                  },
                  {
                    key: 'counts',
                    header: 'P / A / L / E',
                    mobileRole: 'secondary',
                    render: (r) =>
                      r.marked > 0 ? (
                        <span className="text-xs text-slate-600 tabular-nums">
                          {r.present} P · {r.absent} A · {r.late} L · {r.excused} E
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">Pending ({r.enrolled} students)</span>
                      ),
                  },
                  {
                    key: 'action',
                    header: 'Action',
                    align: 'right',
                    mobileRole: 'actions',
                    render: (r) => (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedClassId(r.classObj.id);
                          setViewMode('register');
                        }}
                        className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-semibold text-brand hover:bg-blue-50"
                      >
                        {r.marked > 0 ? 'Edit register' : 'Take register'}
                      </button>
                    ),
                  },
                ]}
              />
            </section>

            {/* Low attendance watch list */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Students with Low Attendance</h2>
                  <p className="text-xs text-slate-500">Below 80% attendance or 3+ absences in the last 30 days</p>
                </div>
              </div>
              {lowAttendanceStudents.length === 0 ? (
                <p className="rounded-lg bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-800">
                  No students flagged for low attendance right now.
                </p>
              ) : (
                <ResponsiveTable
                  rows={lowAttendanceStudents}
                  rowKey={(r) => r.student.id}
                  columns={[
                    {
                      key: 'student',
                      header: 'Student',
                      mobileRole: 'primary',
                      render: (r) => (
                        <span className="font-semibold text-slate-900">
                          {r.student.first_name} {r.student.last_name}
                        </span>
                      ),
                    },
                    {
                      key: 'class',
                      header: 'Class',
                      mobileRole: 'secondary',
                      render: (r) => (
                        <span className="text-xs text-slate-600">
                          {r.student.class ? `${r.student.class.name} ${r.student.class.arm}` : '—'}
                        </span>
                      ),
                    },
                    {
                      key: 'rate',
                      header: 'Rate',
                      align: 'right',
                      mobileRole: 'meta',
                      render: (r) => (
                        <span className="font-bold text-red-700 tabular-nums">{r.pct}%</span>
                      ),
                    },
                    {
                      key: 'absent',
                      header: 'Absent',
                      align: 'right',
                      mobileRole: 'detail',
                      render: (r) => <span className="text-xs text-slate-700 tabular-nums">{r.absent} of {r.total}</span>,
                    },
                  ]}
                />
              )}
            </section>
          </div>
        )
      ) : loading ? (
        <SkeletonRows rows={6} cols={4} />
      ) : viewMode === 'register' ? (
        students.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            title="No students in this class yet"
            description="Add active students to this class to start taking daily attendance."
            helpId="admin-take-attendance"
          />
        ) : (
          <AttendanceRoster
            students={students}
            marks={marks}
            notes={notes}
            dirty={dirty}
            submitted={submittedFlag}
            saving={saving}
            onChangeMark={(studentId, next) => {
              setMarks((prev) => {
                const updated = { ...prev, [studentId]: next };
                persistLocalDraft(updated, notes);
                return updated;
              });
              setDirty(true);
              setNotifiedFlag(false);
            }}
            onChangeNote={(studentId, note) => {
              setNotes((prev) => {
                const updated = { ...prev, [studentId]: note };
                persistLocalDraft(marks, updated);
                return updated;
              });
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
            statusLabel={notifiedFlag ? 'Saved · parents notified' : 'Register saved'}
            extraDesktopActions={
              isSaved && canNotify ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveAttendance(true)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                >
                  <BellRing className="h-4 w-4" />
                  <span>Notify absent parents</span>
                </button>
              ) : null
            }
            extraMobileActions={
              isSaved && canNotify
                ? [{ label: 'Notify absent', onClick: () => void handleSaveAttendance(true), primary: true }]
                : []
            }
          />
        )
      ) : (
        <ResponsiveTable
          rows={monthlyRows}
          rowKey={(row) => row.student.id}
          empty={
            <EmptyState
              icon={CalendarCheck}
              title="No attendance records for this month"
              description="Mark daily registers to build monthly attendance summaries."
            />
          }
          columns={[
            {
              key: 'student',
              header: 'Student',
              mobileRole: 'primary',
              render: (row) => `${row.student.first_name} ${row.student.last_name}`,
            },
            {
              key: 'adm',
              header: 'Admission No.',
              mobileRole: 'secondary',
              className: 'font-mono text-xs text-slate-600',
              render: (row) => <span className="font-mono text-xs text-slate-500">{row.student.admission_number}</span>,
            },
            {
              key: 'pct',
              header: 'Rate %',
              align: 'right',
              mobileRole: 'meta',
              render: (row) => (
                <span className={`font-bold tabular-nums ${row.pct < 80 ? 'text-red-700' : 'text-slate-900'}`}>
                  {row.pct}%
                </span>
              ),
            },
            {
              key: 'present',
              header: 'Present',
              align: 'right',
              mobileRole: 'detail',
              render: (row) => <span className="font-medium text-emerald-700 tabular-nums">{row.present}</span>,
            },
            {
              key: 'absent',
              header: 'Absent',
              align: 'right',
              mobileRole: 'detail',
              render: (row) => <span className="font-medium text-red-700 tabular-nums">{row.absent}</span>,
            },
            {
              key: 'late',
              header: 'Late',
              align: 'right',
              mobileRole: 'detail',
              render: (row) => <span className="font-medium text-amber-700 tabular-nums">{row.late}</span>,
            },
            {
              key: 'excused',
              header: 'Excused',
              align: 'right',
              mobileRole: 'detail',
              render: (row) => <span className="font-medium text-blue-700 tabular-nums">{row.excused}</span>,
            },
          ]}
        />
      )}
    </div>
  );
}
