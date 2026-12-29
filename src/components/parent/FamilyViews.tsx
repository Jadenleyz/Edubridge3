import { useMemo, useState } from 'react';
import { Award, CalendarCheck, CreditCard, Download, FileText, MessageCircle, Receipt } from 'lucide-react';
import {
  buildGradeLegend,
  formatAverage,
  formatDate,
  formatDateTime,
  formatNaira,
  formatScore,
} from '../../lib/formatters';
import type {
  Assignment,
  AssignmentSubmission,
  AttendanceRecord,
  GradeBand,
  PaymentProof,
  PaymentRecord,
  ReportCard,
  Student,
  StudentFee,
  StudentScore,
} from '../../types/database';
import { Avatar, EmptyState, PageHeader, ResponsiveTable, StatCard, StatusText } from '../ui/Primitives';

export interface FamilyData {
  attendance: AttendanceRecord[];
  reportCards: ReportCard[];
  scores: StudentScore[];
  fees: StudentFee[];
  payments: PaymentRecord[];
  proofs?: PaymentProof[];
  assignments?: Assignment[];
  submissions?: AssignmentSubmission[];
}

const className = (c: Student) => (c.class ? `${c.class.name} ${c.class.arm}` : c.admission_number);
const balanceOf = (f: StudentFee) => Math.max(0, Number(f.amount_due) - Number(f.amount_paid));

function attendanceStats(rows: AttendanceRecord[]) {
  const recent = [...rows].sort((a, b) => b.attendance_date.localeCompare(a.attendance_date)).slice(0, 60);
  const present = recent.filter((r) => r.status === 'present').length;
  const late = recent.filter((r) => r.status === 'late').length;
  const absent = recent.filter((r) => r.status === 'absent').length;
  const excused = recent.filter((r) => r.status === 'excused').length;
  const pct = recent.length > 0 ? Math.round(((present + late + excused) / recent.length) * 100) : null;
  return { recent, present, late, absent, excused, pct };
}

function latestCard(cards: ReportCard[], studentId: string): ReportCard | undefined {
  return cards.find((c) => c.student_id === studentId);
}

/* ---------------------------------------------------------------- Overview */

export function FamilyOverview(props: {
  kids: Student[];
  data: FamilyData;
  symbol: string;
  onlinePaymentsEnabled: boolean;
  unreadMessagesCount?: number;
  onOpenChild: (id: string) => void;
  onOpenChildTab?: (id: string, tab: string) => void;
  onGoTab: (tab: string) => void;
  onOpenReport?: (card: ReportCard, scores: StudentScore[]) => void;
  onPayAll: () => void;
}) {
  const { kids, data, symbol, unreadMessagesCount = 0 } = props;
  const openChildAt = (kidId: string, tab: string) => {
    if (props.onOpenChildTab) props.onOpenChildTab(kidId, tab);
    else {
      props.onOpenChild(kidId);
      props.onGoTab(tab);
    }
  };
  const outstanding = data.fees.reduce((sum, f) => sum + balanceOf(f), 0);
  const newestCard = data.reportCards[0];
  const newestKid = newestCard ? kids.find((k) => k.id === newestCard.student_id) : undefined;

  return (
    <div>
      <PageHeader title="All Children" subtitle={`${kids.length} children linked to your account, side by side.`} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <StatCard
          label="Children"
          value={kids.length}
          meta="Tap to view profiles"
          icon={Award}
          tone="blue"
          onClick={() => props.onGoTab('children')}
        />
        <StatCard
          label="Total Outstanding Fees"
          value={formatNaira(outstanding, symbol)}
          meta={outstanding > 0 ? 'Tap to view fee invoices' : 'View verified receipts'}
          icon={CreditCard}
          tone={outstanding > 0 ? 'red' : 'emerald'}
          onClick={() => props.onGoTab('fees')}
        />
        <div className="col-span-2 flex items-center lg:col-span-1">
          {outstanding > 0 ? (
            props.onlinePaymentsEnabled ? (
              <button
                type="button"
                onClick={props.onPayAll}
                className="min-h-[52px] w-full rounded-xl bg-brand px-4 text-sm font-bold text-white"
              >
                Pay all fees: {formatNaira(outstanding, symbol)}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => props.onGoTab('fees')}
                className="min-h-[52px] w-full rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                View fee breakdown &amp; bank details
              </button>
            )
          ) : (
            <p className="w-full rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-xs font-semibold text-emerald-800">
              All fees are up to date
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Newest Published Result
            </p>
            {newestCard ? (
              <>
                <p className="mt-1 text-sm font-bold text-slate-900">
                  {newestKid ? `${newestKid.first_name} · ` : ''}
                  {newestCard.examination?.title || 'Term Report Card'}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  Average {formatAverage(newestCard.average_score)}
                </p>
              </>
            ) : (
              <p className="mt-1 text-xs text-slate-500">No published report card yet.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (newestCard && props.onOpenReport) {
                props.onOpenReport(
                  newestCard,
                  data.scores.filter(
                    (s) =>
                      s.student_id === newestCard.student_id &&
                      s.examination_id === newestCard.examination_id
                  )
                );
              } else {
                props.onGoTab('academics');
              }
            }}
            className="min-h-[38px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {newestCard ? 'Open Report Card' : 'View Academics'}
          </button>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Unread Messages
            </p>
            <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
              {unreadMessagesCount > 0
                ? `${unreadMessagesCount} unread message${unreadMessagesCount === 1 ? '' : 's'}`
                : 'All messages read'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Messages from teachers and bursar
            </p>
          </div>
          <button
            type="button"
            onClick={() => props.onGoTab('communication')}
            className="min-h-[38px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Open Messages
          </button>
        </section>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        {kids.map((kid) => {
          const att = attendanceStats(data.attendance.filter((a) => a.student_id === kid.id));
          const card = latestCard(data.reportCards, kid.id);
          const owed = data.fees.filter((f) => f.student_id === kid.id).reduce((s, f) => s + balanceOf(f), 0);
          return (
            <section key={kid.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-3">
                <Avatar name={`${kid.first_name} ${kid.last_name}`} src={kid.photo_url} size="sm" />
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-slate-900">
                    {kid.first_name} {kid.last_name}
                  </h3>
                  <p className="text-xs text-slate-500">{className(kid)}</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <button
                  type="button"
                  onClick={() => openChildAt(kid.id, 'attendance')}
                  className="min-h-[56px] rounded-lg bg-slate-50 p-2 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="block text-[11px] text-slate-500">Attendance</span>
                  <span className="mt-0.5 block text-sm font-bold text-slate-900 tabular-nums">
                    {att.pct === null ? '—' : `${att.pct}%`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openChildAt(kid.id, 'academics')}
                  className="min-h-[56px] rounded-lg bg-slate-50 p-2 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="block text-[11px] text-slate-500">Average</span>
                  <span className="mt-0.5 block text-sm font-bold text-slate-900 tabular-nums">
                    {card ? formatAverage(card.average_score) : '—'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openChildAt(kid.id, 'fees')}
                  className="min-h-[56px] rounded-lg bg-slate-50 p-2 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="block text-[11px] text-slate-500">Fees owed</span>
                  <span className={`mt-0.5 block text-sm font-bold tabular-nums ${owed > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                    {formatNaira(owed, symbol)}
                  </span>
                </button>
              </div>
              {card?.class_position ? (
                <p className="mt-2 text-xs text-slate-500 tabular-nums">
                  Class position: {card.class_position}/{card.total_students_in_class}
                  {card.examination?.title ? ` · ${card.examination.title}` : ''}
                </p>
              ) : null}

              <button
                type="button"
                onClick={() => props.onOpenChild(kid.id)}
                className="mt-3 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:w-auto"
              >
                Open {kid.first_name}&apos;s dashboard
              </button>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Academics */

export function FamilyAcademics(props: {
  kids: Student[];
  data: FamilyData;
  showRankings: boolean;
  gradingScale?: GradeBand[];
  onOpenReport: (card: ReportCard, scores: StudentScore[]) => void;
  onDownloadReport?: (card: ReportCard, scores: StudentScore[]) => void;
}) {
  const { kids, data } = props;
  const legend = buildGradeLegend(props.gradingScale);
  const scoresFor = (kidId: string, examId: string) =>
    data.scores.filter((s) => s.student_id === kidId && s.examination_id === examId);

  const summary = kids.map((kid) => {
    const card = latestCard(data.reportCards, kid.id);
    const sc = card ? scoresFor(kid.id, card.examination_id).filter((s) => s.subject) : [];
    const sorted = [...sc].sort((a, b) => Number(b.total_score) - Number(a.total_score));
    return { kid, card, best: sorted[0], weakest: sorted.length > 1 ? sorted[sorted.length - 1] : undefined };
  });

  return (
    <div>
      <PageHeader title="Academic Performance: All Children" subtitle="Latest published results for every child, with full report cards below." />

      {data.reportCards.length === 0 ? (
        <EmptyState icon={FileText} title="No published report cards yet" description="Published terminal results for your children will appear here." />
      ) : (
        <>
          <ResponsiveTable<(typeof summary)[number]>
            rows={summary}
            rowKey={(r) => r.kid.id}
            columns={[
              {
                key: 'child',
                header: 'Child',
                mobileRole: 'primary',
                render: (r) => <span className="font-semibold text-slate-900">{r.kid.first_name}</span>,
              },
              {
                key: 'class',
                header: 'Class',
                mobileRole: 'secondary',
                render: (r) => <span className="text-slate-600">{className(r.kid)}</span>,
              },
              {
                key: 'avg',
                header: 'Average',
                align: 'right',
                mobileRole: 'meta',
                render: (r) => (
                  <span className="font-bold text-slate-900 tabular-nums">
                    {r.card ? formatAverage(r.card.average_score) : '—'}
                  </span>
                ),
              },
              ...(props.showRankings
                ? [
                    {
                      key: 'pos',
                      header: 'Position',
                      align: 'right' as const,
                      mobileRole: 'detail' as const,
                      render: (r: (typeof summary)[number]) => (
                        <span className="tabular-nums">
                          {r.card?.class_position ? `${r.card.class_position}/${r.card.total_students_in_class}` : '—'}
                        </span>
                      ),
                    },
                  ]
                : []),
              {
                key: 'best',
                header: 'Strongest',
                mobileRole: 'detail',
                render: (r) => (
                  <span className="text-slate-700">
                    {r.best ? `${r.best.subject?.name} (${formatScore(r.best.total_score)})` : '—'}
                  </span>
                ),
              },
              {
                key: 'weakest',
                header: 'Needs attention',
                mobileRole: 'detail',
                render: (r) => (
                  <span className="text-slate-700">
                    {r.weakest ? `${r.weakest.subject?.name} (${formatScore(r.weakest.total_score)})` : '—'}
                  </span>
                ),
              },
            ]}
          />

          <div className="mt-6 space-y-6">
            {kids.map((kid) => {
              const cards = data.reportCards.filter((c) => c.student_id === kid.id);
              const [latest, ...earlier] = cards;
              const latestScores = latest ? scoresFor(kid.id, latest.examination_id) : [];
              return (
                <section key={kid.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="flex items-center gap-3">
                    <Avatar name={`${kid.first_name} ${kid.last_name}`} src={kid.photo_url} size="sm" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {kid.first_name} {kid.last_name}
                      </h3>
                      <p className="text-xs text-slate-500">{className(kid)}</p>
                    </div>
                  </div>

                  {!latest ? (
                    <p className="mt-3 text-xs text-slate-500">No published report card yet.</p>
                  ) : (
                    <>
                      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-slate-600 tabular-nums">
                          {latest.examination?.title || 'Term Report Card'} · Average {formatAverage(latest.average_score)}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => props.onOpenReport(latest, latestScores)}
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:flex-none"
                          >
                            <FileText className="h-4 w-4" /> View report card
                          </button>
                          {props.onDownloadReport && (
                            <button
                              type="button"
                              onClick={() => props.onDownloadReport?.(latest, latestScores)}
                              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover sm:flex-none"
                            >
                              <Download className="h-4 w-4" /> Download PDF
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Mobile: compact rows fitting 360px with Grade always visible */}
                      <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 md:hidden">
                        {latestScores.map((sc) => (
                          <div key={sc.id} className="px-3 py-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="min-w-0 truncate font-semibold text-slate-900">{sc.subject?.name}</span>
                              <div className="flex shrink-0 items-center gap-2 tabular-nums">
                                <span className="font-bold text-slate-900">{formatScore(sc.total_score)}</span>
                                <span className="inline-flex min-w-[2.25rem] justify-center rounded bg-slate-100 px-1.5 py-0.5 font-bold text-brand">
                                  {sc.grade || '—'}
                                </span>
                              </div>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                              CA {formatScore(Number(sc.ca1_score) + Number(sc.ca2_score))} · Exam {formatScore(sc.exam_score)}
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* Desktop table */}
                      <div className="mt-3 hidden overflow-x-auto md:block">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-3 py-2">Subject</th>
                              <th className="px-3 py-2 text-right">CA</th>
                              <th className="px-3 py-2 text-right">Exam</th>
                              <th className="px-3 py-2 text-right">Total</th>
                              <th className="px-3 py-2">Grade</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {latestScores.map((sc) => (
                              <tr key={sc.id}>
                                <td className="px-3 py-2 font-medium text-slate-900">{sc.subject?.name}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{formatScore(Number(sc.ca1_score) + Number(sc.ca2_score))}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{formatScore(sc.exam_score)}</td>
                                <td className="px-3 py-2 text-right font-bold tabular-nums">{formatScore(sc.total_score)}</td>
                                <td className="px-3 py-2 font-semibold text-brand">{sc.grade}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 tabular-nums">
                        <span className="font-semibold text-slate-700">Grade key: </span>
                        {legend.map((b) => `${b.grade} (${b.min}–${b.max})`).join(' · ')}
                      </p>

                      {earlier.length > 0 && (
                        <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-xs">
                          {earlier.map((c) => (
                            <div key={c.id} className="flex items-center justify-between gap-2 py-2">
                              <span className="text-slate-600 tabular-nums">
                                {c.examination?.title || 'Report card'} · {formatAverage(c.average_score)}
                              </span>
                              <button
                                type="button"
                                onClick={() => props.onOpenReport(c, scoresFor(kid.id, c.examination_id))}
                                className="min-h-[36px] px-2 font-semibold text-brand"
                              >
                                Open
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- Attendance */

export function FamilyAttendance({ kids, data }: { kids: Student[]; data: FamilyData }) {
  return (
    <div>
      <PageHeader title="Attendance: All Children" subtitle="Last 60 recorded school days for each child." />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {kids.map((kid) => {
          const att = attendanceStats(data.attendance.filter((a) => a.student_id === kid.id));
          const absences = att.recent.filter((r) => r.status === 'absent').slice(0, 5);
          return (
            <section key={kid.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Avatar name={`${kid.first_name} ${kid.last_name}`} src={kid.photo_url} size="sm" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{kid.first_name} {kid.last_name}</h3>
                    <p className="text-xs text-slate-500">{className(kid)}</p>
                  </div>
                </div>
                <p className="text-lg font-bold text-slate-900 tabular-nums">{att.pct === null ? '—' : `${att.pct}%`}</p>
              </div>
              {att.recent.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">No attendance recorded yet.</p>
              ) : (
                <>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full bg-emerald-500" style={{ width: `${att.pct ?? 0}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    Present {att.present} · Late {att.late} · Absent {att.absent}
                    {att.excused > 0 ? ` · Excused ${att.excused}` : ''}
                  </p>
                  {absences.length > 0 && (
                    <p className="mt-2 text-xs text-slate-500">
                      Recent absences: {absences.map((a) => formatDate(a.attendance_date)).join(', ')}
                    </p>
                  )}
                </>
              )}
            </section>
          );
        })}
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-500">
        <CalendarCheck className="h-3.5 w-3.5" /> Choose a single child above to see their full day-by-day history.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------- Fees */

export function FamilyFees(props: {
  kids: Student[];
  data: FamilyData;
  symbol: string;
  onlinePaymentsEnabled: boolean;
  bankLine?: string;
  onPay: (fees: StudentFee[]) => void;
  onBankTransfer?: (fee: StudentFee) => void;
  onReceipt: (p: PaymentRecord) => void;
  onShareReceipt?: (p: PaymentRecord) => void;
}) {
  const { kids, data, symbol, onlinePaymentsEnabled } = props;
  const proofs = data.proofs || [];
  const owing = useMemo(() => data.fees.filter((f) => balanceOf(f) > 0), [data.fees]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const isPicked = (id: string) => picked[id] !== false; // everything owed is selected by default
  const selected = owing.filter((f) => isPicked(f.id));
  const selectedTotal = selected.reduce((s, f) => s + balanceOf(f), 0);
  const totalOutstanding = owing.reduce((s, f) => s + balanceOf(f), 0);
  const selectAllOwing = () => setPicked(Object.fromEntries(owing.map((fee) => [fee.id, true])));
  const clearSelection = () => setPicked(Object.fromEntries(owing.map((fee) => [fee.id, false])));

  return (
    <div className="space-y-6">
      <PageHeader
        title="School Fees: All Children"
        subtitle={
          onlinePaymentsEnabled
            ? 'Pay for all your children in one payment, or untick anything you want to pay later.'
            : 'View termly fee balances, school bank transfer details, and verified payment receipts.'
        }
      />

      {data.fees.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total outstanding for your children</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{formatNaira(totalOutstanding, symbol)}</p>
          <p className="mt-1 text-[11px] text-slate-500">{owing.length} unpaid or part-paid invoice{owing.length === 1 ? '' : 's'}</p>
        </section>
      )}

      {props.bankLine && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-slate-800">
          <p className="font-semibold text-slate-900">School Bank Transfer Account</p>
          <p className="mt-1 font-mono">{props.bankLine}</p>
        </div>
      )}

      {data.fees.length === 0 ? (
        <EmptyState icon={CreditCard} title="No fee invoices assigned" description="Termly fee invoices for your children will appear here." />
      ) : (
        <div className="space-y-4">
          {kids.map((kid) => {
            const rows = data.fees.filter((f) => f.student_id === kid.id);
            if (rows.length === 0) return null;
            const owed = rows.reduce((s, f) => s + balanceOf(f), 0);
            return (
              <section key={kid.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={`${kid.first_name} ${kid.last_name}`} src={kid.photo_url} size="sm" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{kid.first_name} {kid.last_name}</h3>
                      <p className="text-xs text-slate-500">{className(kid)}</p>
                    </div>
                  </div>
                  <p className={`text-sm font-bold tabular-nums ${owed > 0 ? 'text-red-600' : 'text-emerald-600'}`}>{formatNaira(owed, symbol)}</p>
                </div>
                <div className="divide-y divide-slate-100">
                  {rows.map((f) => {
                    const bal = balanceOf(f);
                    const latestProof = proofs.find((pr) => pr.student_fee_id === f.id);
                    const hasPendingProof = latestProof?.status === 'pending';
                    const wasRejected = latestProof?.status === 'rejected' && bal > 0;
                    const selectable = onlinePaymentsEnabled && bal > 0;
                    const RowTag = selectable ? 'label' : 'div';
                    return (
                      <div key={f.id} className="py-3 text-xs">
                        <RowTag className={`flex flex-wrap items-center gap-3 ${selectable ? 'cursor-pointer' : ''}`}>
                          {onlinePaymentsEnabled && (
                            bal > 0 ? (
                              <input
                                type="checkbox"
                                checked={isPicked(f.id)}
                                onChange={(e) => setPicked((p) => ({ ...p, [f.id]: e.target.checked }))}
                                className="h-5 w-5 shrink-0"
                              />
                            ) : (
                              <span className="h-5 w-5 shrink-0" />
                            )
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold text-slate-900">{f.fee_category?.name} · {f.term?.name}</span>
                            <span className="block text-slate-500 tabular-nums">
                              Due {formatNaira(f.amount_due, symbol)} · Paid {formatNaira(f.amount_paid, symbol)}
                            </span>
                          </span>
                          <span className="flex flex-wrap items-center gap-2 text-right">
                            <span>
                              <span className="block font-bold text-slate-900 tabular-nums">{formatNaira(bal, symbol)}</span>
                              <StatusText
                                tone={
                                  hasPendingProof
                                    ? 'warning'
                                    : f.status === 'paid'
                                    ? 'success'
                                    : f.status === 'partial'
                                    ? 'warning'
                                    : 'danger'
                                }
                                label={hasPendingProof ? 'Awaiting confirmation' : f.status}
                              />
                            </span>
                            {bal > 0 && !hasPendingProof && props.onBankTransfer && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  props.onBankTransfer?.(f);
                                }}
                                className="min-h-[36px] whitespace-nowrap rounded-lg border border-brand/30 bg-blue-50 px-2.5 text-[11px] font-semibold text-brand hover:bg-blue-100"
                              >
                                Pay by Bank Transfer
                              </button>
                            )}
                          </span>
                        </RowTag>
                        {wasRejected && latestProof.rejection_reason && (
                          <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800">
                            Last proof rejected: {latestProof.rejection_reason}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {onlinePaymentsEnabled && owing.length > 0 && (
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-10 rounded-xl border border-slate-200 bg-white p-3 shadow-lg lg:bottom-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-600">{selected.length} of {owing.length} invoices selected</p>
            <div className="flex items-center gap-3">
              <button type="button" onClick={selectAllOwing} className="min-h-[32px] text-[11px] font-semibold text-brand">Select all</button>
              <button type="button" onClick={clearSelection} className="min-h-[32px] text-[11px] font-semibold text-slate-500">Clear</button>
            </div>
          </div>
          <button
            type="button"
            disabled={selected.length === 0}
            onClick={() => props.onPay(selected)}
            className="min-h-[48px] w-full rounded-lg bg-brand px-4 text-sm font-bold text-white hover:bg-brand-hover disabled:opacity-50"
          >
            {selected.length === 0 ? 'Select an invoice to pay' : `Pay ${formatNaira(selectedTotal, symbol)} for ${new Set(selected.map((f) => f.student_id)).size} child${new Set(selected.map((f) => f.student_id)).size === 1 ? '' : 'ren'}`}
          </button>
        </div>
      )}

      {data.payments.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Verified Payment Receipts</h2>
          <div className="divide-y divide-slate-100">
            {data.payments.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                <div>
                  <p className="font-mono font-semibold text-slate-900">{p.receipt_number}</p>
                  <p className="text-slate-500">
                    {p.student ? `${p.student.first_name} ${p.student.last_name} · ` : ''}
                    {formatNaira(p.amount, symbol)} · {p.payment_method.replace('_', ' ')} · {formatDateTime(p.paid_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {props.onShareReceipt && (
                    <button
                      type="button"
                      onClick={() => props.onShareReceipt?.(p)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => props.onReceipt(p)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 font-semibold text-slate-700"
                  >
                    <Receipt className="h-3.5 w-3.5" /> Download Receipt
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
