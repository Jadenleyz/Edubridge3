import { describe, expect, it } from 'vitest';
import { buildParentToday, splitUnpaidFees, type ParentTodayInput } from '../today';

const now = new Date(2026, 9, 14, 9, 0);
const child = (id: string, name: string) => ({ id, first_name: name, last_name: 'T', current_class_id: 'c1' });
const fee = (over: object = {}) => ({ id: 'f1', student_id: 'ada', amount_due: 500, amount_paid: 100, status: 'partial', due_date: null, ...over });

function build(over: object = {}) {
  return buildParentToday({
    now,
    children: [child('ada', 'Ada')],
    fees: [],
    proofs: [],
    reportCards: [],
    attendance: [],
    assignments: [],
    submissions: [],
    unreadMessages: 0,
    openedResultIds: new Set(),
    formatMoney: (n: number) => `N${n}`,
    ...over,
  } as unknown as ParentTodayInput);
}

describe('buildParentToday', () => {
  it('is empty when nothing needs doing', () => {
    expect(build()).toEqual([]);
  });

  it('puts an absence and late fees first', () => {
    const items = build({
      attendance: [{ student_id: 'ada', attendance_date: '2026-10-14', status: 'absent' }],
      fees: [fee({ due_date: '2026-10-10' })],
      unreadMessages: 1,
    });
    expect(items.map((i) => i.key)).toEqual(['absent:ada:2026-10-14', 'fees', 'messages']);
    expect(items[1]).toMatchObject({ level: 'urgent', label: 'School fees to pay: N400', detail: '4 days late' });
  });

  it('ignores earlier absences', () => {
    expect(build({ attendance: [{ student_id: 'ada', attendance_date: '2026-10-13', status: 'absent' }] })).toEqual([]);
  });

  it('does not ask for payment again while a proof is being checked', () => {
    const proofs = [{ student_fee_id: 'f1', status: 'pending' }];
    expect(build({ fees: [fee()], proofs }).map((i) => i.key)).toEqual(['proof']);
  });

  it('leaves out paid and waived invoices', () => {
    const fees = [fee({ amount_paid: 500, status: 'paid' }), fee({ id: 'f2', status: 'waived' })];
    expect(splitUnpaidFees(fees as never, [])).toEqual({ payable: [], checking: [] });
  });

  it('shows a new result until it is opened or two weeks old', () => {
    const card = { id: 'r1', student_id: 'ada', published_at: new Date(2026, 9, 12).toISOString() };
    expect(build({ reportCards: [card] })[0]).toMatchObject({ reportCardId: 'r1', childId: 'ada' });
    expect(build({ reportCards: [card], openedResultIds: new Set(['r1']) })).toEqual([]);
    expect(build({ reportCards: [{ ...card, published_at: new Date(2026, 8, 1).toISOString() }] })).toEqual([]);
  });

  it('lists only unfinished homework that is due soon, for each child', () => {
    const hw = (id: string, due_date: string) => ({ id, class_id: 'c1', due_date, subject: { name: 'Maths' } });
    const items = build({
      children: [child('ada', 'Ada'), child('obi', 'Obi')],
      assignments: [hw('h1', '2026-10-15'), hw('h2', '2026-11-20'), hw('h3', '2026-09-01')],
      submissions: [{ student_id: 'obi', assignment_id: 'h1' }],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ childId: 'ada', label: 'Ada has 1 homework to finish', detail: 'Maths · Due tomorrow' });
  });
});
