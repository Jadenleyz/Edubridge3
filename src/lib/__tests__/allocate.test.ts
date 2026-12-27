import { describe, expect, it } from 'vitest';
import { allocatePayment } from '../../../supabase/functions/_shared/allocate.ts';

describe('allocatePayment', () => {
  it('allocates exact payment across one or more invoices', () => {
    expect(allocatePayment([{ id: 'fee-1', balance: 50000 }], 50000)).toEqual([
      { feeId: 'fee-1', amount: 50000 },
    ]);

    expect(
      allocatePayment(
        [
          { id: 'fee-1', balance: 30000 },
          { id: 'fee-2', balance: 20000 },
        ],
        50000
      )
    ).toEqual([
      { feeId: 'fee-1', amount: 30000 },
      { feeId: 'fee-2', amount: 20000 },
    ]);
  });

  it('allocates partial payment sequentially and stops when exhausted', () => {
    expect(
      allocatePayment(
        [
          { id: 'fee-1', balance: 30000 },
          { id: 'fee-2', balance: 25000 },
          { id: 'fee-3', balance: 15000 },
        ],
        40000
      )
    ).toEqual([
      { feeId: 'fee-1', amount: 30000 },
      { feeId: 'fee-2', amount: 10000 },
    ]);
  });

  it('places any overpayment onto the last invoice', () => {
    expect(
      allocatePayment(
        [
          { id: 'fee-1', balance: 10000 },
          { id: 'fee-2', balance: 20000 },
        ],
        35000
      )
    ).toEqual([
      { feeId: 'fee-1', amount: 10000 },
      { feeId: 'fee-2', amount: 25000 },
    ]);

    // When all remaining invoices have zero balance, the full remaining amount lands on the last invoice
    expect(
      allocatePayment(
        [
          { id: 'fee-1', balance: 0 },
          { id: 'fee-2', balance: 0 },
        ],
        5000
      )
    ).toEqual([{ feeId: 'fee-2', amount: 5000 }]);
  });

  it('subtracts alreadyApplied on payment retries', () => {
    expect(
      allocatePayment(
        [
          { id: 'fee-2', balance: 20000 },
          { id: 'fee-3', balance: 15000 },
        ],
        65000,
        30000
      )
    ).toEqual([
      { feeId: 'fee-2', amount: 20000 },
      { feeId: 'fee-3', amount: 15000 },
    ]);

    expect(
      allocatePayment([{ id: 'fee-2', balance: 20000 }], 50000, 50000)
    ).toEqual([]);
  });

  it('returns an empty list when remaining is zero/negative or fees list is empty', () => {
    expect(allocatePayment([], 10000)).toEqual([]);
    expect(allocatePayment([{ id: 'fee-1', balance: 10000 }], 0)).toEqual([]);
    expect(allocatePayment([{ id: 'fee-1', balance: 10000 }], -500)).toEqual([]);
    expect(allocatePayment([{ id: 'fee-1', balance: 10000 }], 10000, 12000)).toEqual([]);
  });

  it('rounds amounts cleanly to 2 decimal places without floating-point drift', () => {
    expect(
      allocatePayment(
        [
          { id: 'fee-1', balance: 0.1 },
          { id: 'fee-2', balance: 0.2 },
        ],
        0.3
      )
    ).toEqual([
      { feeId: 'fee-1', amount: 0.1 },
      { feeId: 'fee-2', amount: 0.2 },
    ]);

    expect(
      allocatePayment(
        [
          { id: 'fee-1', balance: 100.123 },
          { id: 'fee-2', balance: 200.456 },
        ],
        300.585,
        0.005
      )
    ).toEqual([
      { feeId: 'fee-1', amount: 100.12 },
      { feeId: 'fee-2', amount: 200.46 },
    ]);
  });
});
