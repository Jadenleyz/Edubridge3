export type SubscriptionPlanStatus = 'trial' | 'paid';

export type SubscriptionStatus =
  | 'trial'
  | 'trial_ending'
  | 'active'
  | 'due_soon'
  | 'grace'
  | 'suspended';

export type SubscriptionOverride = 'active' | 'suspended' | null;
export type SubscriptionPaymentMethod = 'bank_transfer' | 'cash' | 'flutterwave';

export interface SchoolSubscriptionRecord {
  school_id: string;
  plan_name: string;
  plan_status: SubscriptionPlanStatus;
  amount_ngn: number;
  trial_started_at: string | null;
  trial_ends_at: string | null;
  expires_at: string | null;
  grace_days: number;
  manual_override: SubscriptionOverride;
  manual_note: string | null;
  last_payment_at: string | null;
  updated_at?: string | null;
}

export interface MySchoolSubscription {
  school_id: string;
  status: SubscriptionStatus;
  has_access: boolean;
  can_write: boolean;
  plan_name?: string;
  plan_status?: SubscriptionPlanStatus;
  amount_ngn?: number;
  trial_started_at?: string | null;
  trial_ends_at?: string | null;
  expires_at?: string | null;
  grace_days?: number;
  manual_override?: SubscriptionOverride;
  last_payment_at?: string | null;
  days_left?: number | null;
  has_subscription_row?: boolean;
  support_whatsapp?: string;
  bank_details?: string;
  renewal_message?: string;
  default_amount_ngn?: number;
}

export interface PlatformSchoolRow {
  school_id: string;
  school_name: string;
  slug: string;
  domain: string | null;
  onboarding_completed: boolean;
  created_at: string;
  plan_name: string;
  plan_status: SubscriptionPlanStatus;
  amount_ngn: number;
  trial_started_at: string | null;
  trial_ends_at: string | null;
  expires_at: string | null;
  grace_days: number;
  manual_override: SubscriptionOverride;
  manual_note: string | null;
  last_payment_at: string | null;
  status: SubscriptionStatus;
  days_left: number | null;
}

export interface PlatformSettings {
  id: boolean;
  trial_days: number;
  default_amount_ngn?: number;
  support_whatsapp: string;
  bank_details: string;
  renewal_message: string;
  updated_at?: string;
}

export interface SubscriptionAuditRow {
  id: string;
  school_id: string;
  action: string;
  note: string | null;
  actor: string | null;
  actor_email: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface SubscriptionPaymentRow {
  id: string;
  school_id: string;
  amount_ngn: number;
  paid_on: string;
  method: SubscriptionPaymentMethod;
  reference: string;
  months: number;
  extended_until: string;
  notes: string | null;
  created_at: string;
}

export type SubscriptionProofStatus = 'pending' | 'approved' | 'rejected';

export interface SubscriptionProofRow {
  id: string;
  school_id: string;
  submitted_by: string;
  amount_ngn: number;
  months: number;
  bank_reference: string | null;
  transfer_date: string;
  note: string | null;
  proof_path: string;
  status: SubscriptionProofStatus;
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const SUB_CACHE_PREFIX = 'edubridge:sub-status:';
const SUB_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes brief cache

function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  const targetMonth = next.getUTCMonth() + months;
  next.setUTCMonth(targetMonth);
  return next;
}

/**
 * Pure mirror of the SQL `subscription_status(school_id)` function.
 * Used for tests and instant UI labeling (the database RLS remains the sole enforcement gate).
 */
export function computeSubscriptionStatus(
  sub: Pick<
    SchoolSubscriptionRecord,
    'plan_status' | 'trial_ends_at' | 'expires_at' | 'grace_days' | 'manual_override'
  > | null,
  now: Date = new Date()
): SubscriptionStatus {
  if (!sub) return 'trial';

  // Manual override always wins.
  if (sub.manual_override === 'suspended') return 'suspended';
  if (sub.manual_override === 'active') return 'active';

  const graceMs = Math.max(0, sub.grace_days ?? 7) * DAY_MS;

  if (sub.plan_status === 'trial') {
    const endMs = sub.trial_ends_at ? new Date(sub.trial_ends_at).getTime() : now.getTime() + 30 * DAY_MS;
    const nowMs = now.getTime();
    if (nowMs <= endMs) {
      return endMs - nowMs <= 7 * DAY_MS ? 'trial_ending' : 'trial';
    }
    return nowMs <= endMs + graceMs ? 'grace' : 'suspended';
  }

  if (!sub.expires_at) return 'active';
  const endMs = new Date(sub.expires_at).getTime();
  const nowMs = now.getTime();
  if (nowMs <= endMs) {
    return endMs - nowMs <= 7 * DAY_MS ? 'due_soon' : 'active';
  }
  return nowMs <= endMs + graceMs ? 'grace' : 'suspended';
}

export function schoolHasAccessStatus(status: SubscriptionStatus): boolean {
  return status !== 'suspended';
}

export function schoolCanWriteStatus(status: SubscriptionStatus): boolean {
  return status === 'trial' || status === 'trial_ending' || status === 'active' || status === 'due_soon';
}

export function computeDaysLeft(
  sub: Pick<SchoolSubscriptionRecord, 'plan_status' | 'trial_ends_at' | 'expires_at'> | null,
  now: Date = new Date()
): number | null {
  if (!sub) return null;
  const endStr = sub.plan_status === 'trial' ? sub.trial_ends_at : sub.expires_at;
  if (!endStr) return null;
  return Math.ceil((new Date(endStr).getTime() - now.getTime()) / DAY_MS);
}

/**
 * Pure mirror of the onboarding trigger: creates a trial row only when none exists yet.
 * Re-running the setup wizard never restarts the trial.
 */
export function startTrialIfMissing(
  existing: SchoolSubscriptionRecord | null,
  schoolId: string,
  trialDays = 30,
  now: Date = new Date()
): { record: SchoolSubscriptionRecord; created: boolean } {
  if (existing) {
    return { record: existing, created: false };
  }
  const safeDays = Math.max(1, Math.floor(trialDays));
  const ends = new Date(now.getTime() + safeDays * DAY_MS);
  return {
    created: true,
    record: {
      school_id: schoolId,
      plan_name: 'Standard',
      plan_status: 'trial',
      amount_ngn: 0,
      trial_started_at: now.toISOString(),
      trial_ends_at: ends.toISOString(),
      expires_at: null,
      grace_days: 7,
      manual_override: null,
      manual_note: null,
      last_payment_at: null,
      updated_at: now.toISOString(),
    },
  };
}

/**
 * Pure mirror of `record_subscription_payment_atomic`.
 * Paying early preserves remaining trial (or paid) days and clears any suspension.
 */
export function applySubscriptionPayment(
  existing: SchoolSubscriptionRecord,
  params: {
    amountNgn: number;
    months: number;
    reference: string;
    existingReferences?: Set<string>;
    now?: Date;
  }
): { record: SchoolSubscriptionRecord; duplicate: boolean } {
  if (params.existingReferences?.has(params.reference.trim())) {
    return { record: existing, duplicate: true };
  }
  const now = params.now ?? new Date();
  const baseDate =
    existing.plan_status === 'trial'
      ? existing.trial_ends_at && new Date(existing.trial_ends_at).getTime() > now.getTime()
        ? new Date(existing.trial_ends_at)
        : now
      : existing.expires_at && new Date(existing.expires_at).getTime() > now.getTime()
      ? new Date(existing.expires_at)
      : now;

  const newExpiry = addMonths(baseDate, Math.max(1, Math.floor(params.months)));
  return {
    duplicate: false,
    record: {
      ...existing,
      plan_status: 'paid',
      amount_ngn: params.amountNgn,
      expires_at: newExpiry.toISOString(),
      manual_override: null,
      manual_note: null,
      last_payment_at: now.toISOString(),
      updated_at: now.toISOString(),
    },
  };
}

export function applyTrialExtension(
  existing: SchoolSubscriptionRecord,
  days: number,
  note: string,
  now: Date = new Date()
): SchoolSubscriptionRecord {
  const cleanNote = note.trim();
  if (!cleanNote) throw new Error('A note is required when extending a trial.');
  const baseMs = existing.trial_ends_at
    ? Math.max(new Date(existing.trial_ends_at).getTime(), now.getTime())
    : now.getTime();
  return {
    ...existing,
    plan_status: 'trial',
    trial_started_at: existing.trial_started_at || now.toISOString(),
    trial_ends_at: new Date(baseMs + Math.max(1, Math.floor(days)) * DAY_MS).toISOString(),
    manual_override: existing.manual_override === 'suspended' ? null : existing.manual_override,
    manual_note: cleanNote,
    updated_at: now.toISOString(),
  };
}

export function applyManualOverride(
  existing: SchoolSubscriptionRecord,
  override: 'active' | 'suspended',
  note: string,
  now: Date = new Date()
): SchoolSubscriptionRecord {
  const cleanNote = note.trim();
  if (!cleanNote) throw new Error('A note is required for this change.');
  return {
    ...existing,
    manual_override: override,
    manual_note: cleanNote,
    updated_at: now.toISOString(),
  };
}

export const STATUS_META: Record<
  SubscriptionStatus,
  { label: string; badgeClass: string; order: number }
> = {
  suspended: { label: 'Suspended', badgeClass: 'bg-red-50 text-red-700 border-red-200', order: 0 },
  grace: { label: 'Grace (Read-only)', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200', order: 1 },
  trial_ending: { label: 'Trial ending', badgeClass: 'bg-orange-50 text-orange-800 border-orange-200', order: 2 },
  due_soon: { label: 'Due soon', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200', order: 3 },
  trial: { label: 'Trial', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200', order: 4 },
  active: { label: 'Active', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200', order: 5 },
};

export function formatSubscriptionSummary(row: Pick<PlatformSchoolRow, 'plan_status' | 'days_left' | 'expires_at' | 'trial_ends_at'>): string {
  if (row.plan_status === 'trial') {
    if (row.days_left === null) return 'Trial · setup pending';
    if (row.days_left < 0) return `Trial · ended ${Math.abs(row.days_left)}d ago`;
    if (row.days_left === 0) return 'Trial · ends today';
    return `Trial · ${row.days_left} day${row.days_left === 1 ? '' : 's'} left`;
  }
  if (!row.expires_at) return 'Paid · active';
  const formatted = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(row.expires_at));
  return `Paid until ${formatted}`;
}

export function buildRenewalWhatsAppLink(params: {
  phone?: string | null;
  schoolName: string;
  message?: string | null;
}): string | null {
  const digits = (params.phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const base =
    params.message?.trim() ||
    'Hello! We would like to renew our Edubridge school subscription.';
  const text = `${base}\n\nSchool: ${params.schoolName}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Friendly translation for RLS write-blocks during grace period (never show raw DB errors). */
export function friendlyWriteError(err: unknown, canWrite = true): string {
  if (!canWrite) return 'Read-only until renewed.';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/row-level security|policy|permission denied|42501/i.test(msg)) {
    return 'Read-only until renewed.';
  }
  return msg || 'Could not save changes. Please try again.';
}

export function readCachedSubscription(schoolId: string): MySchoolSubscription | null {
  try {
    const raw = sessionStorage.getItem(SUB_CACHE_PREFIX + schoolId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; data: MySchoolSubscription };
    if (!parsed || Date.now() - parsed.at > SUB_CACHE_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCachedSubscription(schoolId: string, data: MySchoolSubscription): void {
  try {
    sessionStorage.setItem(SUB_CACHE_PREFIX + schoolId, JSON.stringify({ at: Date.now(), data }));
  } catch {
    // Ignore sessionStorage failures
  }
}

export function clearCachedSubscription(schoolId?: string): void {
  try {
    if (schoolId) {
      sessionStorage.removeItem(SUB_CACHE_PREFIX + schoolId);
      return;
    }
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(SUB_CACHE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // Ignore
  }
}

export interface PlatformAdminRow {
  id: string;
  user_id: string | null;
  email: string;
  created_at: string;
}

export const GENERIC_OWNER_BOOTSTRAP_MESSAGE =
  'If this email is the platform owner, a link has been sent.';

export function normalizePlatformEmail(raw: string | null | undefined): string {
  return (raw ?? '').trim().toLowerCase();
}

export function platformOwnerEmailsMatch(
  candidate: string | null | undefined,
  configuredOwnerEmail: string | null | undefined
): boolean {
  const a = normalizePlatformEmail(candidate);
  const b = normalizePlatformEmail(configuredOwnerEmail);
  return Boolean(a) && Boolean(b) && a === b;
}

/**
 * Pure mirror of the `bootstrap-platform-owner` matching and idempotency logic.
 * Used in unit tests to guarantee wrong email, mixed-case email, and repeated calls behave safely.
 */
export function planPlatformOwnerBootstrap(
  state: {
    configuredOwnerEmail: string;
    existingAuthEmails: Set<string>;
    existingAdminEmails: Set<string>;
  },
  requestedEmail: string
): {
  matched: boolean;
  userCreated: boolean;
  adminInserted: boolean;
  shouldSendLink: boolean;
  message: string;
} {
  const normalizedRequest = normalizePlatformEmail(requestedEmail);
  const normalizedOwner = normalizePlatformEmail(state.configuredOwnerEmail);

  if (!platformOwnerEmailsMatch(normalizedRequest, normalizedOwner)) {
    return {
      matched: false,
      userCreated: false,
      adminInserted: false,
      shouldSendLink: false,
      message: GENERIC_OWNER_BOOTSTRAP_MESSAGE,
    };
  }

  const normalizedAuthSet = new Set(Array.from(state.existingAuthEmails, normalizePlatformEmail));
  const normalizedAdminSet = new Set(Array.from(state.existingAdminEmails, normalizePlatformEmail));

  const userCreated = !normalizedAuthSet.has(normalizedOwner);
  const adminInserted = !normalizedAdminSet.has(normalizedOwner);

  if (userCreated) state.existingAuthEmails.add(normalizedOwner);
  if (adminInserted) state.existingAdminEmails.add(normalizedOwner);

  return {
    matched: true,
    userCreated,
    adminInserted,
    shouldSendLink: true,
    message: GENERIC_OWNER_BOOTSTRAP_MESSAGE,
  };
}

/**
 * Pure mirror of `prevent_platform_admin_lockout` trigger.
 * Prevents removing the last remaining platform admin or removing yourself.
 */
export function canRemovePlatformAdmin(
  admins: Array<Pick<PlatformAdminRow, 'id' | 'email' | 'user_id'>>,
  targetId: string,
  caller?: { userId?: string | null; email?: string | null }
): { allowed: boolean; reason?: string } {
  const target = admins.find((a) => a.id === targetId);
  if (!target) {
    return { allowed: false, reason: 'Platform admin not found.' };
  }
  const callerEmail = normalizePlatformEmail(caller?.email);
  const targetEmail = normalizePlatformEmail(target.email);
  if (
    (caller?.userId && target.user_id && caller.userId === target.user_id) ||
    (callerEmail && callerEmail === targetEmail)
  ) {
    return { allowed: false, reason: 'You cannot remove your own platform admin access.' };
  }
  if (admins.length <= 1) {
    return { allowed: false, reason: 'At least one platform admin must remain.' };
  }
  return { allowed: true };
}

