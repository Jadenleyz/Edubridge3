import { describe, expect, it } from 'vitest';
import { buildBankTransferReference, sortInvoicesDefault } from '../fees';

describe('sortInvoicesDefault', () => {
  it('orders unpaid first, then partial, then paid, then waived', () => {
    const items = [
      { id: 'w', status: 'waived' as const, due_date: '2026-01-01', created_at: '2026-05-01T00:00:00Z' },
      { id: 'p', status: 'paid' as const, due_date: '2026-01-01', created_at: '2026-05-01T00:00:00Z' },
      { id: 'pt', status: 'partial' as const, due_date: '2026-02-01', created_at: '2026-05-01T00:00:00Z' },
      { id: 'u', status: 'unpaid' as const, due_date: '2026-03-01', created_at: '2026-05-01T00:00:00Z' },
    ];
    expect(sortInvoicesDefault(items).map((x) => x.id)).toEqual(['u', 'pt', 'p', 'w']);
  });

  it('sorts oldest due_date first within the same status, then newest created_at first', () => {
    const items = [
      { id: 'nodate-old', status: 'unpaid' as const, due_date: null, created_at: '2026-04-01T00:00:00Z' },
      { id: 'nodate-new', status: 'unpaid' as const, due_date: null, created_at: '2026-05-01T00:00:00Z' },
      { id: 'later', status: 'unpaid' as const, due_date: '2026-06-15', created_at: '2026-05-10T00:00:00Z' },
      { id: 'earlier-old', status: 'unpaid' as const, due_date: '2026-05-01', created_at: '2026-04-01T00:00:00Z' },
      { id: 'earlier-new', status: 'unpaid' as const, due_date: '2026-05-01', created_at: '2026-04-20T00:00:00Z' },
    ];
    expect(sortInvoicesDefault(items).map((x) => x.id)).toEqual([
      'earlier-new',
      'earlier-old',
      'later',
      'nodate-new',
      'nodate-old',
    ]);
  });
});

describe('buildBankTransferReference', () => {
  it('builds a deterministic reference using admission number suffix and invoice id prefix', () => {
    const ref = buildBankTransferReference({
      id: 'abcdef12-3456-7890-abcd-ef1234567890',
      student: { admission_number: 'ADM/26/001' } as never,
    });
    expect(ref).toBe('EDB-M26001-ABCDEF');
    expect(ref.startsWith('EDB-')).toBe(true);
    expect(ref.endsWith('ABCDEF')).toBe(true);
  });
});
