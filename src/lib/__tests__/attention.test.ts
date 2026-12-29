import { describe, expect, it } from 'vitest';
import {
  buildAttention,
  dismissAttentionRule,
  filterActiveAttention,
  snoozeAttentionRule,
} from '../attention';

describe('buildAttention', () => {
  it('includes missing-scores item and orders urgent items before soon and info items', () => {
    const items = buildAttention({
      now: new Date('2026-10-12T11:00:00'),
      classes: [{ id: 'c1', name: 'JSS 1', arm: 'A' }],
      markedToday: new Set(['c1']),
      attendance: [],
      timetabled: new Set(['c1']),
      pendingApprovals: 2,
      pendingChildLinks: 3,
      pendingAdmissions: 0,
      unpaidInvoices: 0,
      outstanding: '₦0',
      unpublishedExams: 1,
      missingScoreExams: [{ id: 'ex1', title: 'Mid-Term Test', missingStudents: 14 }],
    });

    expect(items.map((i) => i.key)).toEqual(['approvals', 'child-links', 'missing-scores', 'results']);
    expect(items[1].label).toBe('3 child link requests waiting');
    expect(items[1].tab).toBe('parents');
    expect(items[2].detail).toContain('Mid-Term Test');
    expect(items[2].detail).toContain('14 students');
  });

  it('adds submitted-results reminder linking to academics for singular and plural counts', () => {
    const base = {
      now: new Date('2026-10-12T11:00:00'),
      classes: [{ id: 'c1', name: 'JSS 1', arm: 'A' }],
      markedToday: new Set(['c1']),
      attendance: [],
      timetabled: new Set(['c1']),
      pendingApprovals: 0,
      pendingAdmissions: 0,
      unpaidInvoices: 0,
      outstanding: '₦0',
      unpublishedExams: 0,
    };

    const single = buildAttention({ ...base, submittedResultClasses: 1 });
    expect(single).toHaveLength(1);
    expect(single[0].key).toBe('submitted-results');
    expect(single[0].label).toBe('1 class submitted results, ready to publish');
    expect(single[0].tab).toBe('academics');

    const plural = buildAttention({ ...base, submittedResultClasses: 3 });
    expect(plural[0].label).toBe('3 classes submitted results, ready to publish');
    expect(plural[0].tab).toBe('academics');
  });
});

describe('payment proofs', () => {
  it('asks the admin to check waiting payment proofs', () => {
    const items = buildAttention({
      now: new Date('2026-10-12T11:00:00'),
      classes: [],
      markedToday: new Set(),
      attendance: [],
      timetabled: null,
      pendingApprovals: 0,
      pendingAdmissions: 0,
      unpaidInvoices: 0,
      outstanding: '₦0',
      unpublishedExams: 0,
      pendingPaymentProofs: 2,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: 'payment-proofs', label: '2 payments to check', tab: 'fees' });
  });
});

describe('attention snooze and dismiss rules', () => {
  const sampleItems = [
    { key: 'fees', level: 'soon' as const, label: 'Fees', detail: 'd', action: 'a', tab: 'fees' },
    { key: 'results', level: 'info' as const, label: 'Results', detail: 'd', action: 'a', tab: 'academics' },
  ];

  it('hides snoozed items until their expiry and restores them afterward', () => {
    const start = 1_700_000_000_000;
    const rules = snoozeAttentionRule({}, 'fees', 1, start);

    const duringSnooze = filterActiveAttention(sampleItems, rules, start + 3_600_000);
    expect(duringSnooze.visible.map((i) => i.key)).toEqual(['results']);
    expect(duringSnooze.hiddenCount).toBe(1);

    const afterSnooze = filterActiveAttention(sampleItems, rules, start + 86_400_001);
    expect(afterSnooze.visible.map((i) => i.key)).toEqual(['fees', 'results']);
    expect(afterSnooze.hiddenCount).toBe(0);
  });

  it('keeps dismissed items hidden', () => {
    const rules = dismissAttentionRule({}, 'results');
    const filtered = filterActiveAttention(sampleItems, rules, Date.now());
    expect(filtered.visible.map((i) => i.key)).toEqual(['fees']);
    expect(filtered.hiddenCount).toBe(1);
  });
});
