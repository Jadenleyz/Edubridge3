import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BookOpen, CalendarCheck, ClipboardList, CreditCard, GraduationCap, Printer, Send, UserPlus, Users, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { SetupGuideData } from '../../hooks/useSetupGuideData';
import { cacheKey, getCached, setCached } from '../../lib/cache';
import { fetchAllRows } from '../../lib/fetchAll';
import { formatNaira } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import { ErrorState, SkeletonCards, StatCard } from '../ui/Primitives';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { HomeGreeting, Meter, PageBand, useIsDesktop } from '../layout/Band';
import { greetingFor, todayLine } from '../../lib/greeting';
import { localIsoDate } from '../../lib/today';
import { isHere } from '../shared/AttendanceTools';
import { setSearchHandoff } from '../../lib/searchHandoff';
import type { AttentionItem } from '../../lib/attention';
import { TodayList } from '../shared/TodayList';
import { SetupChecklist } from './SetupChecklist';

const OverviewCharts = lazy(() =>
  import('./OverviewCharts').then((m) => ({ default: m.OverviewCharts }))
);

const TREND_MONTHS = 6;
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (d: Date) => d.toLocaleDateString('en-NG', { month: 'short', year: 'numeric' });

/** Last N calendar months ending this month, oldest first, so trend charts always have a continuous x-axis. */
function recentMonths(n: number): Date[] {
  const now = new Date();
  return Array.from({ length: n }, (_, i) => new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1));
}

/** Parses YYYY-MM-DD / ISO strings as local dates so a date never slips into the previous month. */
function parseLocal(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}


interface DayAttendance {
  date: string;
  pct: number;
  away: number;
}

interface OverviewMetrics {
  totalStudents: number;
  totalTeachers: number;
  totalClasses: number;
  attendancePct: number;
  today: { marked: number; here: number; absent: number; late: number };
  week: DayAttendance[];
  outstandingFees: number;
  feesDue: number;
  feesPaid: number;
  collectedFees: number;
  pendingTasks: number;
  pendingApprovals: number;
  pendingAdmissions: number;
  unpaidInvoices: number;
  unmarkedClassesToday: number;
  enrolmentTrend: Array<{ month: string; students: number }>;
  attendanceTrend: Array<{ date: string; present: number; absent: number; late: number }>;
  feeTrend: Array<{ month: string; amount: number }>;
  classPerformance: Array<{ name: string; average: number }>;
  subjectPerformance: Array<{ subject: string; average: number }>;
}

export function AdminOverview({
  onNavigate,
  guide,
  onOpenSetupGuide,
  setupGuideShown,
  today,
  onOpenReminder,
}: {
  onNavigate: (tab: string) => void;
  guide: SetupGuideData;
  onOpenSetupGuide: () => void;
  setupGuideShown: boolean;
  today: { reminders: AttentionItem[]; loaded: boolean; failed: boolean; refresh: () => Promise<void> };
  onOpenReminder: (item: AttentionItem) => void;
}) {
  const { activeSchool, settings, currentTerm, profile } = useAuth();
  const termId = currentTerm?.id;
  const desktop = useIsDesktop();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [metrics, setMetrics] = useState<OverviewMetrics | null>(null);

  const [tick, setTick] = useState(0);
  useLiveRefresh(() => setTick((t) => t + 1));

  useEffect(() => {
    if (!activeSchool) return;
    let cancelled = false;
    const key = cacheKey(activeSchool.id, 'overview');
    const cached = getCached<OverviewMetrics>(key, 60_000);
    if (cached.hit && cached.data) {
      setMetrics(cached.data);
      setLoading(false);
    }

    const load = async () => {
      if (!cached.hit && tick === 0) setLoading(true);
      setError(null);
      try {
        const sb = requireSupabase();
        const schoolId = activeSchool.id;
        const now = new Date();
        const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        const twoWeeksAgo = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);

        const [
          studentsRes,
          teachersRes,
          classesRes,
          attendanceData,
          feesData,
          paymentsData,
          scoresData,
          examsRes,
          pendingSignupsRes,
          pendingAdmissionsRes,
        ] = await Promise.all([
          sb.from('students').select('id, admission_date, status').eq('school_id', schoolId).eq('status', 'active'),
          sb.from('teachers').select('id, is_active').eq('school_id', schoolId).eq('is_active', true),
          sb.from('classes').select('id, name, arm').eq('school_id', schoolId),
          fetchAllRows(() =>
            sb
              .from('attendance')
              .select('student_id, class_id, attendance_date, status, is_submitted')
              .eq('school_id', schoolId)
              .gte('attendance_date', twoWeeksAgo)
              .order('attendance_date', { ascending: false })
              .order('id')
          ),
          fetchAllRows(() =>
            sb
              .from('student_fees')
              .select('amount_due, amount_paid, status, term_id')
              .eq('school_id', schoolId)
              .order('id')
          ),
          fetchAllRows(() =>
            sb
              .from('payments')
              .select('amount, paid_at, verification_status')
              .eq('school_id', schoolId)
              .eq('verification_status', 'verified')
              .order('paid_at', { ascending: false })
              .order('id')
          ),
          fetchAllRows(() =>
            sb
              .from('student_scores')
              .select('examination_id, student_id, total_score, class:classes(name, arm), subject:subjects(name)')
              .eq('school_id', schoolId)
              .order('id')
          ),
          sb.from('examinations').select('id, title, results_published').eq('school_id', schoolId).eq('results_published', false),
          sb.from('school_memberships').select('id').eq('school_id', schoolId).eq('status', 'pending'),
          sb
            .from('admission_applications')
            .select('id')
            .eq('school_id', schoolId)
            .in('status', ['pending', 'visit_scheduled']),
        ]);

        const students = studentsRes.data || [];
        const teachers = teachersRes.data || [];
        const classes = classesRes.data || [];
        const attendance = attendanceData;
        const fees = feesData;
        const payments = paymentsData;
        const scores = scoresData as unknown as Array<{
          examination_id?: string;
          student_id?: string;
          total_score: number;
          class?: { name: string; arm: string } | Array<{ name: string; arm: string }> | null;
          subject?: { name: string } | Array<{ name: string }> | null;
        }>;
        const unpublishedExams = (examsRes.data || []) as Array<{ id: string; title: string; results_published: boolean }>;
        const pendingApprovals = (pendingSignupsRes.data || []).length;
        const pendingAdmissions = pendingAdmissionsRes.error ? 0 : (pendingAdmissionsRes.data || []).length;

        // Today's attendance % (falls back to recent attendance % if today has none yet)
        const todayAtt = attendance.filter((a) => a.attendance_date === today);
        const markedClassIds = new Set(todayAtt.map((a) => a.class_id).filter(Boolean));
        const unmarkedClassesToday = classes.filter((c) => !markedClassIds.has(c.id)).length;
        const attSource = todayAtt.length > 0 ? todayAtt : attendance;
        const presentCount = attSource.filter((a) => a.status === 'present' || a.status === 'late').length;
        const attendancePct = attSource.length > 0 ? Math.round((presentCount / attSource.length) * 100) : 0;

        const byDay = new Map<string, { marked: number; here: number }>();
        attendance.forEach((a) => {
          const day = byDay.get(a.attendance_date) || { marked: 0, here: 0 };
          day.marked += 1;
          if (isHere(a.status)) day.here += 1;
          byDay.set(a.attendance_date, day);
        });
        const week = [...byDay.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-5)
          .map(([date, d]) => ({ date, pct: Math.round((d.here / d.marked) * 100), away: d.marked - d.here }));
        const todayCounts = {
          marked: todayAtt.length,
          here: todayAtt.filter((a) => isHere(a.status)).length,
          absent: todayAtt.filter((a) => !isHere(a.status)).length,
          late: todayAtt.filter((a) => a.status === 'late').length,
        };

        // The same figure as the Fees page: this term, or every term when this one has no fees yet.
        const thisTerm = fees.filter((f) => f.term_id === termId && f.status !== 'waived');
        const termFees = thisTerm.length ? thisTerm : fees.filter((f) => f.status !== 'waived');
        const totalDue = termFees.reduce((acc, f) => acc + Number(f.amount_due || 0), 0);
        const totalPaidFromFees = termFees.reduce((acc, f) => acc + Number(f.amount_paid || 0), 0);
        const outstandingFees = Math.max(0, totalDue - totalPaidFromFees);
        const collectedFees = payments.reduce((acc, p) => acc + Number(p.amount || 0), 0);

        const unsubmittedRegisters = attendance.filter((a) => !a.is_submitted).length > 0 ? 1 : 0;
        const unpaidInvoices = fees.filter((f) => f.status === 'unpaid' || f.status === 'partial').length;
        const pendingTasks =
          unpublishedExams.length + unsubmittedRegisters + (unpaidInvoices > 0 ? 1 : 0) + pendingApprovals + pendingAdmissions;

        // 1. Enrolment trend: cumulative headcount at the end of each of the last N months
        const months = recentMonths(TREND_MONTHS);
        const admitted = students
          .filter((st) => st.admission_date)
          .map((st) => parseLocal(st.admission_date));
        const enrolmentTrend = months.map((m) => {
          const endOfMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);
          return { month: monthLabel(m), students: admitted.filter((d) => d <= endOfMonth).length };
        });

        // 2. Attendance trend by date
        const attDateMap = new Map<string, { present: number; absent: number; late: number }>();
        attendance.forEach((a) => {
          const cur = attDateMap.get(a.attendance_date) || { present: 0, absent: 0, late: 0 };
          if (a.status === 'present') cur.present += 1;
          else if (a.status === 'absent') cur.absent += 1;
          else cur.late += 1;
          attDateMap.set(a.attendance_date, cur);
        });
        const attendanceTrend = Array.from(attDateMap.entries())
          .sort(([d1], [d2]) => d1.localeCompare(d2))
          .slice(-7)
          .map(([d, counts]) => ({
            date: parseLocal(d).toLocaleDateString('en-NG', { day: '2-digit', month: 'short' }),
            ...counts,
          }));

        // 3. Fee collection trend: verified payments per month, zero-filled for the last N months
        const feeMap = new Map<string, number>();
        payments.forEach((p) => {
          if (!p.paid_at) return;
          const key = monthKey(new Date(p.paid_at));
          feeMap.set(key, (feeMap.get(key) || 0) + Number(p.amount || 0));
        });
        const feeTrend = months.map((m) => ({ month: monthLabel(m), amount: feeMap.get(monthKey(m)) || 0 }));

        // 4. Class performance
        const classPerfMap = new Map<string, { sum: number; count: number }>();
        const subjPerfMap = new Map<string, { sum: number; count: number }>();
        scores.forEach((sc) => {
          const clsObj = Array.isArray(sc.class) ? sc.class[0] : sc.class;
          const subjObj = Array.isArray(sc.subject) ? sc.subject[0] : sc.subject;
          if (clsObj) {
            const cname = `${clsObj.name} ${clsObj.arm}`;
            const cur = classPerfMap.get(cname) || { sum: 0, count: 0 };
            cur.sum += Number(sc.total_score || 0);
            cur.count += 1;
            classPerfMap.set(cname, cur);
          }
          if (subjObj) {
            const sname = subjObj.name;
            const cur = subjPerfMap.get(sname) || { sum: 0, count: 0 };
            cur.sum += Number(sc.total_score || 0);
            cur.count += 1;
            subjPerfMap.set(sname, cur);
          }
        });

        const classPerformance = Array.from(classPerfMap.entries())
          .slice(0, 8)
          .map(([name, val]) => ({ name, average: Math.round(val.sum / val.count) }));
        const subjectPerformance = Array.from(subjPerfMap.entries())
          .slice(0, 8)
          .map(([subject, val]) => ({ subject, average: Math.round(val.sum / val.count) }));

        if (!cancelled) {
          const nextMetrics: OverviewMetrics = {
            totalStudents: students.length,
            totalTeachers: teachers.length,
            totalClasses: classes.length,
            attendancePct,
            today: todayCounts,
            week,
            outstandingFees,
            feesDue: totalDue,
            feesPaid: totalPaidFromFees,
            collectedFees,
            pendingTasks,
            pendingApprovals,
            pendingAdmissions,
            unpaidInvoices,
            unmarkedClassesToday,
            enrolmentTrend,
            attendanceTrend,
            feeTrend,
            classPerformance,
            subjectPerformance,
          };
          setMetrics(nextMetrics);
          setCached(key, nextMetrics);
        }
      } catch (err) {
        if (!cancelled && !cached.hit) {
          setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [activeSchool, retryCount, termId, tick]);

  const symbol = settings?.currency_symbol || '₦';
  const brandColor = settings?.brand_primary || '#0F2547';
  const accentColor = settings?.brand_accent || '#C9A24B';

  const openPayment = () => {
    setSearchHandoff({ tab: 'fees', query: '', view: 'record' });
    onNavigate('fees');
  };
  const openNewStudent = () => {
    setSearchHandoff({ tab: 'students', query: '', view: 'add' });
    onNavigate('students');
  };
  const quickActions = [
    { label: 'Record a payment', icon: Wallet, onClick: openPayment },
    { label: 'Add a student', icon: UserPlus, onClick: openNewStudent },
    { label: 'Send a message', icon: Send, onClick: () => onNavigate('communication') },
    { label: 'Print reports', icon: Printer, onClick: () => onNavigate('reports') },
  ];

  return (
    <div className="min-w-0">
      <HomeGreeting
        greeting={greetingFor(profile?.full_name)}
        date={todayLine(currentTerm?.name)}
        actions={
          <>
            <button type="button" onClick={openNewStudent} className={btnPlain}>
              <UserPlus className="h-5 w-5" />
              Add a student
            </button>
            <button type="button" onClick={openPayment} className={setupGuideShown ? btnPlain : btnMain}>
              <Wallet className="h-5 w-5" />
              Record a payment
            </button>
          </>
        }
      />

      {metrics && (
        <div className="gap-4 lg:flex">
          <PageBand className="lg:flex-1">
            <AttendanceToday metrics={metrics} />
          </PageBand>
          {desktop && metrics.feesDue > 0 && (
            <PageBand className="flex-1">
              <p>
                <span className="font-display text-[34px] font-bold leading-none tracking-tight">{formatNaira(metrics.feesPaid, symbol)}</span>{' '}
                fees paid this term
              </p>
              <div className="my-3">
                <Meter onBand label="Fees paid" value={metrics.feesPaid} max={metrics.feesDue} />
              </div>
              <p className="flex justify-between gap-3 text-sm text-white/80">
                <span>{formatNaira(metrics.outstandingFees, symbol)} left to collect</span>
                <span>{Math.round((metrics.feesPaid / metrics.feesDue) * 100)}% paid</span>
              </p>
            </PageBand>
          )}
        </div>
      )}

      {setupGuideShown && (
        <SetupChecklist guide={guide} onNavigate={onNavigate} onOpenFullGuide={onOpenSetupGuide} />
      )}
      <div className="gap-10 lg:grid lg:grid-cols-2">
        <TodayList
          items={today.reminders}
          loading={!today.loaded && !today.failed}
          failed={today.failed}
          onRetry={() => void today.refresh()}
          onSelect={onOpenReminder}
        />
        {desktop && metrics && metrics.week.length > 0 && <WeekAttendance days={metrics.week} />}
      </div>

      {!desktop && (
        <section className="mb-8">
          <h2 className="mb-3 text-xl font-bold">Quick actions</h2>
          <div className="grid grid-cols-2 gap-2.5">
            {quickActions.map(({ label, icon: Icon, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                className="flex min-h-[96px] flex-col items-start justify-between gap-3 rounded-2xl bg-slate-100 p-4 text-left text-base font-bold leading-tight hover:bg-slate-200"
              >
                <Icon className="h-6 w-6 text-brand" />
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
      {/* Once setup is done this suggests one routine task, so it only shows when nothing is waiting. */}
      {!setupGuideShown && today.loaded && today.reminders.length === 0 && (
        <SetupChecklist guide={guide} onNavigate={onNavigate} onOpenFullGuide={onOpenSetupGuide} />
      )}

      {error && (
        <div className="mb-6">
          <ErrorState message={error} onRetry={() => setRetryCount((n) => n + 1)} />
        </div>
      )}

      {loading && !metrics ? (
        <SkeletonCards count={4} />
      ) : metrics ? (
        <details className="border-t border-slate-200 pt-2">
          <summary className={`${textLink} cursor-pointer`}>School numbers and charts</summary>
          <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <StatCard
            label="Students"
            value={metrics?.totalStudents ?? 0}
            icon={GraduationCap}
            tone="blue"
            onClick={() => onNavigate('students')}
          />
          <StatCard
            label="Teachers"
            value={metrics?.totalTeachers ?? 0}
            icon={Users}
            tone="slate"
            onClick={() => onNavigate('teachers')}
          />
          <StatCard
            label="Classes"
            value={metrics?.totalClasses ?? 0}
            icon={BookOpen}
            tone="blue"
            onClick={() => onNavigate('classes')}
          />
          <StatCard
            label="Attendance"
            value={`${metrics?.attendancePct ?? 0}%`}
            meta="Of students are here"
            icon={CalendarCheck}
            tone="emerald"
            onClick={() => onNavigate('attendance')}
          />
          <StatCard
            label="Fees paid"
            value={formatNaira(metrics?.collectedFees ?? 0, symbol)}
            icon={Wallet}
            tone="emerald"
            onClick={() => onNavigate('fees')}
          />
          <StatCard
            label="Still to pay"
            value={formatNaira(metrics?.outstandingFees ?? 0, symbol)}
            icon={CreditCard}
            tone="red"
            onClick={() => onNavigate('fees')}
          />
          <StatCard
            label="Not finished"
            value={metrics?.pendingTasks ?? 0}
            meta="Results and fees"
            icon={ClipboardList}
            tone="amber"
            onClick={() => onNavigate('academics')}
          />
          </div>
          <Suspense
            fallback={
              <div className="mt-6">
                <SkeletonCards count={4} />
              </div>
            }
          >
          <OverviewCharts
            data={metrics}
            symbol={symbol}
            brandColor={brandColor}
            accentColor={accentColor}
          />
          </Suspense>
        </details>
      ) : null}
    </div>
  );
}

function AttendanceToday({ metrics }: { metrics: OverviewMetrics }) {
  const { marked, here, absent, late } = metrics.today;
  const notMarked = metrics.unmarkedClassesToday;
  const classesLeft = `${notMarked} class${notMarked === 1 ? '' : 'es'} not marked`;
  const weekend = [0, 6].includes(new Date().getDay());

  if (marked === 0) {
    return (
      <p className="text-base">
        {weekend ? 'No school today.' : notMarked > 0 ? `Attendance has not started. ${classesLeft}.` : 'No attendance today yet.'}
      </p>
    );
  }
  return (
    <>
      <p className="text-base">
        <span className="font-display text-[26px] font-bold leading-none tracking-tight lg:text-[34px]">{here}</span> of {marked} students
        marked are in school
      </p>
      <div className="my-3">
        <Meter onBand label="Students in school" value={here} max={marked} />
      </div>
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/80">
        <span>{absent} absent</span>
        <span>{late} late</span>
        <span className="lg:ml-auto">{notMarked > 0 ? classesLeft : 'All classes marked'}</span>
      </p>
    </>
  );
}

function WeekAttendance({ days }: { days: DayAttendance[] }) {
  const today = localIsoDate();
  const lowest = days.length > 2 ? days.reduce((low, d) => (d.pct < low.pct ? d : low)) : null;
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-xl font-bold">Attendance, last 5 school days</h2>
      <ul className="space-y-4">
        {days.map((d) => {
          const isToday = d.date === today;
          return (
            <li key={d.date} className={`flex items-center gap-4 text-sm ${isToday ? 'font-bold' : ''}`}>
              <span className="w-16 shrink-0">
                {isToday ? 'Today' : parseLocal(d.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}
              </span>
              <Meter tone={isToday ? 'accent' : 'brand'} label={`In school, ${d.date}`} value={d.pct} max={100} />
              <span className="w-12 shrink-0 text-right font-bold">{d.pct}%</span>
            </li>
          );
        })}
      </ul>
      {lowest && lowest.away > 0 && (
        <p className="mt-4 text-sm text-slate-600">
          {parseLocal(lowest.date).toLocaleDateString('en-GB', { weekday: 'long' })} was the lowest day. {lowest.away} student
          {lowest.away === 1 ? ' was' : 's were'} away.
        </p>
      )}
    </section>
  );
}
