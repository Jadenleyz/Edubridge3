import { describe, expect, it } from 'vitest';
import { cleanAmount, dueWords, groupByStudent, leftToPay, withCommas } from '../fees';
import type { StudentFee } from '../../types/database';

const fee = (over: Partial<StudentFee>): StudentFee =>
  ({ id: 'f', student_id: 's1', amount_due: 100, amount_paid: 0, status: 'unpaid', due_date: null, ...over }) as StudentFee;

describe('typed amounts', () => {
  it('keeps digits only and adds commas', () => {
    expect(cleanAmount('₦1,250,000')).toBe('1250000');
    expect(cleanAmount('007')).toBe('7');
    expect(cleanAmount('20.505')).toBe('20.50');
    expect(cleanAmount('abc')).toBe('');
    expect(withCommas('1250000')).toBe('1,250,000');
    expect(withCommas('1250.5')).toBe('1,250.5');
  });
});

describe('dueWords', () => {
  it('says how late or how soon', () => {
    expect(dueWords('2027-01-04', '2027-01-12')).toEqual({ text: '8 days late', late: true });
    expect(dueWords('2027-01-12', '2027-01-12')?.text).toBe('Due today');
    expect(dueWords('2027-01-15', '2027-01-12')?.text).toBe('Due Friday');
    expect(dueWords('2027-02-15', '2027-01-12')?.text).toBe('Due 15 Feb');
    expect(dueWords(null, '2027-01-12')).toBeNull();
  });
});

describe('groupByStudent', () => {
  it('adds up a student’s fees, leaves out waived ones and puts the largest balance first', () => {
    const rows = groupByStudent([
      fee({ amount_due: 100, amount_paid: 40, due_date: '2027-02-01' }),
      fee({ amount_due: 50, due_date: '2027-01-10' }),
      fee({ amount_due: 500, status: 'waived' }),
      fee({ student_id: 's2', amount_due: 300 }),
    ]);
    expect(rows.map((r) => [r.studentId, r.due, r.paid, r.left, r.nextDue])).toEqual([
      ['s2', 300, 0, 300, null],
      ['s1', 150, 40, 110, '2027-01-10'],
    ]);
    expect(leftToPay(fee({ status: 'waived' }))).toBe(0);
  });
});
