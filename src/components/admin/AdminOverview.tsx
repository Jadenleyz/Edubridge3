import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ClipboardList,
  CreditCard,
  GraduationCap,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { SetupGuideData } from '../../hooks/useSetupGuideData';
import { cacheKey, getCached, setCached } from '../../lib/cache';
import { fetchAllRows } from '../../lib/fetchAll';
import { formatNaira } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import { ActionMenu, ActionMenuItem, ErrorState, PageHeader, SkeletonCards, StatCard } from '../ui/Primitives';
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

interface OverviewMetrics {
  totalStudents: number;
  totalTeachers: number;
  totalClasses: number;
  attendancePct: number;
  outstandingFees: number;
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
  const { activeSchool, settings, currentTerm } = useAuth();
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
              .select('amount_due, amount_paid, status')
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

        const totalDue = fees.reduce((acc, f) => acc + Number(f.amount_due || 0), 0);
        const totalPaidFromFees = fees.reduce((acc, f) => acc + Number(f.amount_paid || 0), 0);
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
            outstandingFees,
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
  }, [activeSchool, retryCount, tick]);

  const symbol = settings?.currency_symbol || '₦';
  const brandColor = settings?.brand_primary || '#0F2547';
  const accentColor = settings?.brand_accent || '#C9A24B';

  return (
    <div className="min-w-0">
      <PageHeader
        title="School Overview"
        subtitle={`${activeSchool?.name || ''} · ${currentTerm?.name || 'Current Term'}`}
        actions={
          <div className="flex items-center gap-2">
            <ActionMenu
              title="Quick actions"
              align="right"
              triggerClassName="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              label={
                <>
                  <span>Quick actions</span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </>
              }
            >
              {(close) => (
                <>
                  <ActionMenuItem
                    icon={Wallet}
                    onClick={() => {
                      close();
                      onNavigate('fees');
                    }}
                  >
                    Record fee payment
                  </ActionMenuItem>
                  <ActionMenuItem
                    icon={ClipboardList}
                    onClick={() => {
                      close();
                      onNavigate('admissions');
                    }}
                  >
                    Review admissions ({metrics?.pendingAdmissions ?? 0})
                  </ActionMenuItem>
                  <ActionMenuItem
                    icon={ShieldCheck}
                    onClick={() => {
                      close();
                      onNavigate('approvals');
                    }}
                  >
                    Review user access ({metrics?.pendingApprovals ?? 0})
                  </ActionMenuItem>
                </>
              )}
            </ActionMenu>
            <button type="button" onClick={() => onNavigate('students')} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover">Add Student</button>
          </div>
        }
      />

      {setupGuideShown && (
        <SetupChecklist guide={guide} onNavigate={onNavigate} onOpenFullGuide={onOpenSetupGuide} />
      )}
      <TodayList
        items={today.reminders}
        loading={!today.loaded && !today.failed}
        failed={today.failed}
        onRetry={() => void today.refresh()}
        onSelect={onOpenReminder}
      />
      {/* Once setup is done this suggests one routine task, so it only shows when nothing is waiting. */}
      {!setupGuideShown && today.loaded && today.reminders.length === 0 && (
        <SetupChecklist guide={guide} onNavigate={onNavigate} onOpenFullGuide={onOpenSetupGuide} />
      )}

      {error && (
        <div className="mb-6">
          <ErrorState message={error} onRetry={() => setRetryCount((n) => n + 1)} />
        </div>
      )}

      {/* Keep the four most useful school indicators visible; financial details are optional. */}
      {loading && !metrics ? (
        <SkeletonCards count={4} />
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard
            label="Total Students"
            value={metrics?.totalStudents ?? 0}
            meta="Active enrolled pupils"
            icon={GraduationCap}
            tone="blue"
            onClick={() => onNavigate('students')}
          />
          <StatCard
            label="Total Teachers"
            value={metrics?.totalTeachers ?? 0}
            meta="Active teaching staff"
            icon={Users}
            tone="slate"
            onClick={() => onNavigate('teachers')}
          />
          <StatCard
            label="Total Classes"
            value={metrics?.totalClasses ?? 0}
            meta="Primary, JSS & SSS streams"
            icon={BookOpen}
            tone="blue"
            onClick={() => onNavigate('classes')}
          />
          <StatCard
            label="Daily Attendance"
            value={`${metrics?.attendancePct ?? 0}%`}
            meta="Present & late rate"
            icon={CalendarCheck}
            tone="emerald"
            onClick={() => onNavigate('attendance')}
          />
          </div>
          <details className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">View financial summary and more statistics</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label="Fees Collected"
            value={formatNaira(metrics?.collectedFees ?? 0, symbol)}
            meta="Verified receipts"
            icon={Wallet}
            tone="emerald"
            onClick={() => onNavigate('fees')}
          />
          <StatCard
            label="Outstanding Fees"
            value={formatNaira(metrics?.outstandingFees ?? 0, symbol)}
            meta="Unpaid & partial balances"
            icon={CreditCard}
            tone="red"
            onClick={() => onNavigate('fees')}
          />
          <StatCard
            label="Pending Tasks"
            value={metrics?.pendingTasks ?? 0}
            meta="Unpublished exams & invoices"
            icon={ClipboardList}
            tone="amber"
            onClick={() => onNavigate('academics')}
          />
            </div>
          </details>
        </div>
      )}

      {/* 5 Dashboard Charts (lazy-loaded to keep initial bundle lean) */}
      {metrics && (
        <details className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">View school trends and charts</summary>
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
      )}
    </div>
  );
}
