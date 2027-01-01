import type { AttentionItem } from './attention';
import type {
  Assignment,
  AssignmentSubmission,
  AttendanceRecord,
  PaymentProof,
  ReportCard,
  Student,
  StudentFee,
} from '../types/database';

const DAY = 86_400_000;
const NEW_RESULT_DAYS = 14;
const HOMEWORK_DAYS_AHEAD = 3;
const HOMEWORK_DAYS_LATE = 7;

/** Today's date where the person is, as YYYY-MM-DD. */
export function localIsoDate(now: Date = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Whole days from today until a date. Negative when it has passed. */
function daysUntil(value: string, now: Date): number | null {
  const due = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(due.getTime())) return null;
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((start(due) - start(now)) / DAY);
}

const dueText = (days: number) =>
  days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due in ${days} days`;

export interface ParentTodayItem extends AttentionItem {
  /** The child this is about, when it is about one child. */
  childId?: string;
  reportCardId?: string;
}

export interface ParentTodayInput {
  now: Date;
  children: Student[];
  fees: StudentFee[];
  proofs: PaymentProof[];
  reportCards: ReportCard[];
  attendance: AttendanceRecord[];
  assignments: Assignment[];
  submissions: AssignmentSubmission[];
  unreadMessages: number;
  openedResultIds: ReadonlySet<string>;
  formatMoney: (amount: number) => string;
}

export const balanceOf = (f: StudentFee) => Math.max(0, Number(f.amount_due) - Number(f.amount_paid));

/** Unpaid invoices, split by whether the school is already checking a payment for them. */
export function splitUnpaidFees(fees: StudentFee[], proofs: PaymentProof[]) {
  const unpaid = fees.filter((f) => f.status !== 'waived' && balanceOf(f) > 0);
  const checking = new Set(proofs.filter((p) => p.status === 'pending').map((p) => p.student_fee_id));
  return {
    payable: unpaid.filter((f) => !checking.has(f.id)),
    checking: unpaid.filter((f) => checking.has(f.id)),
  };
}

/** What a parent should look at today, most urgent first. */
export function buildParentToday(i: ParentTodayInput): ParentTodayItem[] {
  const items: ParentTodayItem[] = [];
  const several = i.children.length > 1;
  const today = localIsoDate(i.now);

  for (const child of i.children) {
    const record = i.attendance.find((a) => a.student_id === child.id && a.attendance_date.slice(0, 10) === today);
    if (record?.status === 'absent')
      items.push({
        key: `absent:${child.id}:${today}`,
        level: 'urgent',
        label: `${child.first_name} was marked absent today`,
        detail: 'If this is wrong, message the school.',
        action: 'See attendance',
        tab: 'attendance',
        childId: child.id,
      });
  }

  const { payable, checking } = splitUnpaidFees(i.fees, i.proofs);
  if (payable.length) {
    const total = payable.reduce((sum, f) => sum + balanceOf(f), 0);
    const dueDays = payable
      .map((f) => (f.due_date ? daysUntil(f.due_date, i.now) : null))
      .filter((d): d is number => d !== null);
    const soonest = dueDays.length ? Math.min(...dueDays) : null;
    items.push({
      key: 'fees',
      level: soonest !== null && soonest < 0 ? 'urgent' : 'soon',
      label: `School fees to pay: ${i.formatMoney(total)}`,
      detail: soonest === null ? 'Not paid yet' : dueText(soonest),
      action: 'Pay',
      tab: 'fees',
    });
  }

  for (const card of i.reportCards) {
    if (!card.published_at || i.openedResultIds.has(card.id)) continue;
    if (i.now.getTime() - Date.parse(card.published_at) > NEW_RESULT_DAYS * DAY) continue;
    const child = i.children.find((c) => c.id === card.student_id);
    if (!child) continue;
    items.push({
      key: `result:${card.id}`,
      level: 'soon',
      label: `${child.first_name}'s result is ready`,
      detail: card.examination?.title || 'Report card',
      action: 'Open',
      tab: 'academics',
      childId: child.id,
      reportCardId: card.id,
    });
  }

  for (const child of i.children) {
    const done = new Set(i.submissions.filter((s) => s.student_id === child.id).map((s) => s.assignment_id));
    const due = i.assignments
      .filter((a) => a.class_id === child.current_class_id && !done.has(a.id))
      .map((a) => ({ assignment: a, days: daysUntil(a.due_date, i.now) }))
      .filter(
        (x): x is { assignment: Assignment; days: number } =>
          x.days !== null && x.days <= HOMEWORK_DAYS_AHEAD && x.days >= -HOMEWORK_DAYS_LATE
      )
      .sort((a, b) => a.days - b.days);
    if (!due.length) continue;
    items.push({
      key: `homework:${child.id}`,
      level: 'soon',
      label: several
        ? `${child.first_name} has ${due.length} homework to finish`
        : `${due.length} homework to finish`,
      detail: due[0].assignment.subject?.name
        ? `${due[0].assignment.subject.name}, ${dueText(due[0].days).replace(/^Due/, 'due')}`
        : dueText(due[0].days),
      action: 'See homework',
      tab: 'assignments',
      childId: child.id,
    });
  }

  if (i.unreadMessages > 0)
    items.push({
      key: 'messages',
      level: 'soon',
      label: `${i.unreadMessages} new message${i.unreadMessages === 1 ? '' : 's'}`,
      detail: 'From the school',
      action: 'Read',
      tab: 'communication',
    });

  if (checking.length)
    items.push({
      key: 'proof',
      level: 'info',
      label: 'The school is checking your payment',
      detail: i.formatMoney(checking.reduce((sum, f) => sum + balanceOf(f), 0)),
      action: 'See fees',
      tab: 'fees',
    });

  const rank = { urgent: 0, soon: 1, info: 2 };
  return items.sort((a, b) => rank[a.level] - rank[b.level]);
}
