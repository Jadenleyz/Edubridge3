import { btnMain, btnPlain } from '../ui/buttons';
import { CreditCard } from 'lucide-react';
import { formatAverage, formatNaira } from '../../lib/formatters';
import type {
  Assignment,
  AssignmentSubmission,
  AttendanceRecord,
  PaymentProof,
  PaymentRecord,
  ReportCard,
  Student,
  StudentFee,
  StudentScore,
} from '../../types/database';
import { Avatar } from '../ui/Primitives';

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
  const pct = recent.length > 0 ? Math.round(((present + late) / recent.length) * 100) : null;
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
  onOpenChild: (id: string) => void;
  onOpenChildTab?: (id: string, tab: string) => void;
  onGoTab: (tab: string) => void;
  onPayAll: () => void;
}) {
  const { kids, data, symbol } = props;
  const openChildAt = (kidId: string, tab: string) => {
    if (props.onOpenChildTab) props.onOpenChildTab(kidId, tab);
    else {
      props.onOpenChild(kidId);
      props.onGoTab(tab);
    }
  };
  const outstanding = data.fees.reduce((sum, f) => sum + balanceOf(f), 0);

  return (
    <div>
      {outstanding > 0 && props.onlinePaymentsEnabled && (
        <button type="button" onClick={props.onPayAll} className={`${btnMain} mb-8 w-full lg:w-auto`}>
          <CreditCard className="h-5 w-5" />
          Pay all fees, {formatNaira(outstanding, symbol)}
        </button>
      )}

      <h2 className="text-xl font-bold">Your children</h2>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        {kids.map((kid) => {
          const att = attendanceStats(data.attendance.filter((a) => a.student_id === kid.id));
          const card = latestCard(data.reportCards, kid.id);
          const owed = data.fees.filter((f) => f.student_id === kid.id).reduce((s, f) => s + balanceOf(f), 0);
          return (
            <section key={kid.id} className="rounded-2xl bg-slate-100 p-4">
              <div className="flex items-center gap-3">
                <Avatar name={`${kid.first_name} ${kid.last_name}`} src={kid.photo_url} size="sm" />
                <div className="min-w-0">
                  <h3 className="truncate text-base font-bold text-slate-900">
                    {kid.first_name} {kid.last_name}
                  </h3>
                  <p className="text-sm text-slate-600">{className(kid)}</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <button
                  type="button"
                  onClick={() => openChildAt(kid.id, 'attendance')}
                  className="min-h-[56px] rounded-xl bg-white p-2 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="block text-sm text-slate-600">Attendance</span>
                  <span className="mt-0.5 block text-base font-bold text-slate-900 tabular-nums">
                    {att.pct === null ? 'None' : `${att.pct}%`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openChildAt(kid.id, 'academics')}
                  className="min-h-[56px] rounded-xl bg-white p-2 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="block text-sm text-slate-600">Average</span>
                  <span className="mt-0.5 block text-base font-bold text-slate-900 tabular-nums">
                    {card ? formatAverage(card.average_score) : 'None'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openChildAt(kid.id, 'fees')}
                  className="min-h-[56px] rounded-xl bg-white p-2 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <span className="block text-sm text-slate-600">Fees owed</span>
                  <span className={`mt-0.5 block text-base font-bold tabular-nums ${owed > 0 ? 'text-slate-900' : 'text-emerald-700'}`}>
                    {formatNaira(owed, symbol)}
                  </span>
                </button>
              </div>
              {card?.class_position ? (
                <p className="mt-2 text-sm text-slate-600 tabular-nums">
                  {card.examination?.title ? `${card.examination.title}: ` : ''}number {card.class_position} of {card.total_students_in_class} in class
                </p>
              ) : null}

              <button
                type="button"
                onClick={() => props.onOpenChild(kid.id)}
                className={`${btnPlain} mt-3 w-full`}
              >
                See {kid.first_name}
              </button>
            </section>
          );
        })}
      </div>
    </div>
  );
}
