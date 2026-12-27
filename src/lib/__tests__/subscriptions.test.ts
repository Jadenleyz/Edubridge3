import { describe, expect, it } from 'vitest';
import {
  GENERIC_OWNER_BOOTSTRAP_MESSAGE,
  applyManualOverride,
  applySubscriptionPayment,
  applyTrialExtension,
  buildRenewalWhatsAppLink,
  canRemovePlatformAdmin,
  computeDaysLeft,
  computeSubscriptionStatus,
  formatSubscriptionSummary,
  friendlyWriteError,
  planPlatformOwnerBootstrap,
  platformOwnerEmailsMatch,
  schoolCanWriteStatus,
  schoolHasAccessStatus,
  startTrialIfMissing,
} from '../subscriptions';

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE = new Date('2026-09-01T09:00:00.000Z');
const plusDays = (d: number) => new Date(BASE.getTime() + d * DAY_MS);

describe('subscription lifecycle transitions', () => {
  it('treats a school with no subscription row yet as trial with full access', () => {
    const status = computeSubscriptionStatus(null, BASE);
    expect(status).toBe('trial');
    expect(schoolHasAccessStatus(status)).toBe(true);
    expect(schoolCanWriteStatus(status)).toBe(true);
  });

  it('starts a 30-day free trial on first-run wizard completion', () => {
    const { record, created } = startTrialIfMissing(null, 'school-1', 30, BASE);
    expect(created).toBe(true);
    expect(record.plan_status).toBe('trial');
    expect(record.trial_started_at).toBe(BASE.toISOString());
    expect(computeDaysLeft(record, BASE)).toBe(30);
    expect(computeSubscriptionStatus(record, BASE)).toBe('trial');
  });

  it('does NOT restart the trial when the setup wizard is re-run', () => {
    const first = startTrialIfMissing(null, 'school-1', 30, BASE).record;
    const day12 = plusDays(12);
    const second = startTrialIfMissing(first, 'school-1', 30, day12);
    expect(second.created).toBe(false);
    expect(second.record.trial_started_at).toBe(first.trial_started_at);
    expect(second.record.trial_ends_at).toBe(first.trial_ends_at);
    expect(computeDaysLeft(second.record, day12)).toBe(18);
  });

  it('transitions to trial_ending when 7 days or fewer remain', () => {
    const trial = startTrialIfMissing(null, 'school-1', 30, BASE).record;
    expect(computeSubscriptionStatus(trial, plusDays(22))).toBe('trial');
    expect(computeSubscriptionStatus(trial, plusDays(23))).toBe('trial_ending');
    expect(computeSubscriptionStatus(trial, plusDays(30))).toBe('trial_ending');
    expect(schoolCanWriteStatus('trial_ending')).toBe(true);
  });

  it('transitions from trial -> grace (read-only) -> suspended after grace_days', () => {
    const trial = startTrialIfMissing(null, 'school-1', 30, BASE).record;

    const graceStatus = computeSubscriptionStatus(trial, plusDays(31));
    expect(graceStatus).toBe('grace');
    expect(schoolHasAccessStatus(graceStatus)).toBe(true);
    expect(schoolCanWriteStatus(graceStatus)).toBe(false);

    const lastGraceDay = computeSubscriptionStatus(trial, plusDays(37));
    expect(lastGraceDay).toBe('grace');

    const suspendedStatus = computeSubscriptionStatus(trial, plusDays(38));
    expect(suspendedStatus).toBe('suspended');
    expect(schoolHasAccessStatus(suspendedStatus)).toBe(false);
    expect(schoolCanWriteStatus(suspendedStatus)).toBe(false);
  });

  it('preserves remaining trial days when paying early on day 5', () => {
    const trial = startTrialIfMissing(null, 'school-1', 30, BASE).record;
    const day5 = plusDays(5);

    const { record: paid, duplicate } = applySubscriptionPayment(trial, {
      amountNgn: 150000,
      months: 3,
      reference: 'PAY-DAY5-001',
      now: day5,
    });

    expect(duplicate).toBe(false);
    expect(paid.plan_status).toBe('paid');
    expect(paid.manual_override).toBeNull();
    // Base is trial_ends_at (day 30), NOT day 5 — so 25 remaining trial days are preserved.
    const trialEnd = new Date(trial.trial_ends_at!);
    const expectedMinExpiry = trialEnd.getTime() + 85 * DAY_MS;
    expect(new Date(paid.expires_at!).getTime()).toBeGreaterThan(expectedMinExpiry);
    expect(computeSubscriptionStatus(paid, day5)).toBe('active');
  });

  it('ignores duplicate payment references (idempotent against double-submit)', () => {
    const trial = startTrialIfMissing(null, 'school-1', 30, BASE).record;
    const first = applySubscriptionPayment(trial, {
      amountNgn: 150000,
      months: 1,
      reference: 'REF-UNIQ-99',
      existingReferences: new Set(),
      now: plusDays(5),
    });
    const second = applySubscriptionPayment(first.record, {
      amountNgn: 150000,
      months: 1,
      reference: 'REF-UNIQ-99',
      existingReferences: new Set(['REF-UNIQ-99']),
      now: plusDays(5),
    });
    expect(second.duplicate).toBe(true);
    expect(second.record.expires_at).toBe(first.record.expires_at);
  });

  it('extends a trial and requires a note', () => {
    const trial = startTrialIfMissing(null, 'school-1', 30, BASE).record;
    expect(() => applyTrialExtension(trial, 14, '   ', plusDays(28))).toThrow();

    const extended = applyTrialExtension(trial, 14, 'Principal requested extra onboarding time', plusDays(28));
    expect(computeSubscriptionStatus(extended, plusDays(28))).toBe('trial');
    expect(computeDaysLeft(extended, plusDays(28))).toBe(16);
  });

  it('lets manual suspend win during an active trial, and reactivate restores access', () => {
    const trial = startTrialIfMissing(null, 'school-1', 30, BASE).record;
    expect(computeSubscriptionStatus(trial, plusDays(4))).toBe('trial');

    const suspended = applyManualOverride(trial, 'suspended', 'Abuse report', plusDays(4));
    expect(computeSubscriptionStatus(suspended, plusDays(4))).toBe('suspended');
    expect(schoolHasAccessStatus('suspended')).toBe(false);

    const reactivated = applyManualOverride(suspended, 'active', 'Issue resolved', plusDays(6));
    expect(computeSubscriptionStatus(reactivated, plusDays(6))).toBe('active');
    expect(schoolHasAccessStatus('active')).toBe(true);
    expect(schoolCanWriteStatus('active')).toBe(true);
  });

  it('handles paid due_soon -> grace -> suspended and payment clears suspension', () => {
    const trial = startTrialIfMissing(null, 'school-1', 30, BASE).record;
    const paid = applySubscriptionPayment(trial, {
      amountNgn: 100000,
      months: 1,
      reference: 'PAY-ONCE',
      now: plusDays(30),
    }).record;
    const expiry = new Date(paid.expires_at!);

    expect(computeSubscriptionStatus(paid, new Date(expiry.getTime() - 10 * DAY_MS))).toBe('active');
    expect(computeSubscriptionStatus(paid, new Date(expiry.getTime() - 5 * DAY_MS))).toBe('due_soon');
    expect(computeSubscriptionStatus(paid, new Date(expiry.getTime() + 2 * DAY_MS))).toBe('grace');
    expect(computeSubscriptionStatus(paid, new Date(expiry.getTime() + 9 * DAY_MS))).toBe('suspended');

    const renewed = applySubscriptionPayment(paid, {
      amountNgn: 100000,
      months: 1,
      reference: 'PAY-RENEW',
      now: new Date(expiry.getTime() + 9 * DAY_MS),
    }).record;
    expect(computeSubscriptionStatus(renewed, new Date(expiry.getTime() + 10 * DAY_MS))).toBe('active');
  });

  it('formats labels, WhatsApp renewal links, and friendly read-only errors', () => {
    expect(
      formatSubscriptionSummary({
        plan_status: 'trial',
        days_left: 12,
        trial_ends_at: plusDays(12).toISOString(),
        expires_at: null,
      })
    ).toBe('Trial · 12 days left');

    expect(
      formatSubscriptionSummary({
        plan_status: 'paid',
        days_left: 40,
        trial_ends_at: null,
        expires_at: '2027-01-18T00:00:00.000Z',
      })
    ).toBe('Paid until 18 Jan 2027');

    const wa = buildRenewalWhatsAppLink({
      phone: '+234 803 111 2222',
      schoolName: 'Crescent Heights',
    });
    expect(wa).toContain('https://wa.me/2348031112222?text=');
    expect(decodeURIComponent(wa!)).toContain('Crescent Heights');

    expect(friendlyWriteError(new Error('new row violates row-level security policy'))).toBe(
      'Read-only until renewed.'
    );
    expect(friendlyWriteError(new Error('Something else'), false)).toBe('Read-only until renewed.');
  });
});

describe('platform owner bootstrap and admin management', () => {
  it('returns the same generic message and takes no action for a wrong email', () => {
    const state = {
      configuredOwnerEmail: 'owner@example.com',
      existingAuthEmails: new Set<string>(),
      existingAdminEmails: new Set<string>(),
    };

    const result = planPlatformOwnerBootstrap(state, 'intruder@example.com');
    expect(result.matched).toBe(false);
    expect(result.userCreated).toBe(false);
    expect(result.adminInserted).toBe(false);
    expect(result.shouldSendLink).toBe(false);
    expect(result.message).toBe(GENERIC_OWNER_BOOTSTRAP_MESSAGE);
    expect(state.existingAuthEmails.size).toBe(0);
    expect(state.existingAdminEmails.size).toBe(0);
  });

  it('creates user and admin once and re-sends link idempotently when called twice', () => {
    const state = {
      configuredOwnerEmail: 'owner@example.com',
      existingAuthEmails: new Set<string>(),
      existingAdminEmails: new Set<string>(),
    };

    const first = planPlatformOwnerBootstrap(state, 'owner@example.com');
    expect(first.matched).toBe(true);
    expect(first.userCreated).toBe(true);
    expect(first.adminInserted).toBe(true);
    expect(first.shouldSendLink).toBe(true);
    expect(first.message).toBe(GENERIC_OWNER_BOOTSTRAP_MESSAGE);

    const second = planPlatformOwnerBootstrap(state, 'owner@example.com');
    expect(second.matched).toBe(true);
    expect(second.userCreated).toBe(false);
    expect(second.adminInserted).toBe(false);
    expect(second.shouldSendLink).toBe(true);
    expect(second.message).toBe(GENERIC_OWNER_BOOTSTRAP_MESSAGE);
    expect(state.existingAuthEmails.size).toBe(1);
    expect(state.existingAdminEmails.size).toBe(1);
  });

  it('matches mixed-case and whitespace-padded owner emails case-insensitively', () => {
    expect(platformOwnerEmailsMatch('  Owner@Example.COM ', 'owner@example.com')).toBe(true);
    expect(platformOwnerEmailsMatch('', 'owner@example.com')).toBe(false);

    const state = {
      configuredOwnerEmail: 'Owner@Example.COM',
      existingAuthEmails: new Set<string>(),
      existingAdminEmails: new Set<string>(),
    };

    const result = planPlatformOwnerBootstrap(state, '  oWnEr@eXaMpLe.CoM ');
    expect(result.matched).toBe(true);
    expect(result.userCreated).toBe(true);
    expect(result.adminInserted).toBe(true);
    expect(state.existingAuthEmails.has('owner@example.com')).toBe(true);
    expect(state.existingAdminEmails.has('owner@example.com')).toBe(true);
  });

  it('blocks removing the last remaining platform admin or removing yourself', () => {
    const solo = [{ id: 'a1', user_id: 'u1', email: 'owner@example.com' }];
    // Caller is someone else (or service check): still cannot remove last admin
    expect(canRemovePlatformAdmin(solo, 'a1', { userId: 'u2', email: 'other@example.com' })).toEqual({
      allowed: false,
      reason: 'At least one platform admin must remain.',
    });
    // Caller is self
    expect(canRemovePlatformAdmin(solo, 'a1', { userId: 'u1', email: 'owner@example.com' })).toEqual({
      allowed: false,
      reason: 'You cannot remove your own platform admin access.',
    });

    const pair = [
      { id: 'a1', user_id: 'u1', email: 'owner@example.com' },
      { id: 'a2', user_id: 'u2', email: 'co-owner@example.com' },
    ];
    // Cannot remove self even when another admin exists
    expect(canRemovePlatformAdmin(pair, 'a1', { userId: 'u1', email: 'owner@example.com' }).allowed).toBe(
      false
    );
    // Can remove another admin when at least one will remain
    expect(canRemovePlatformAdmin(pair, 'a2', { userId: 'u1', email: 'owner@example.com' }).allowed).toBe(
      true
    );
  });
});

