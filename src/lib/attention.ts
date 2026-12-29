export interface AttentionItem {
  key: string;
  level: 'urgent' | 'soon' | 'info';
  label: string;
  detail: string;
  action: string;
  tab: string;
}

export interface MissingScoreExam {
  id: string;
  title: string;
  missingStudents: number;
}

export interface AttentionInput {
  now: Date;
  classes: Array<{ id: string; name: string; arm: string }>;
  markedToday: Set<string>;
  attendance: Array<{ student_id?: string; status: string; is_submitted?: boolean; attendance_date: string }>;
  timetabled: Set<string> | null;
  pendingApprovals: number;
  pendingAdmissions: number;
  unpaidInvoices: number;
  outstanding: string;
  unpublishedExams: number;
  missingScoreExams?: MissingScoreExam[];
  pendingChildLinks?: number;
  submittedResultClasses?: number;
  pendingPaymentProofs?: number;
}

const list = (names: string[]) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : '');
const s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Only real problems, explained and ordered by urgency. */
export function buildAttention(i: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  const add = (key: string, level: AttentionItem['level'], label: string, detail: string, action: string, tab: string) =>
    items.push({ key, level, label, detail, action, tab });
  const schoolDay = i.now.getDay() >= 1 && i.now.getDay() <= 5;
  const unmarked = i.classes.filter((c) => !i.markedToday.has(c.id));
  if (schoolDay && i.now.getHours() >= 8 && unmarked.length)
    add(
      'attendance',
      i.now.getHours() >= 10 ? 'urgent' : 'soon',
      `${s(unmarked.length, 'register')} not taken today`,
      list(unmarked.map((c) => `${c.name} ${c.arm}`)),
      'Check registers',
      'attendance'
    );

  const absences = new Map<string, number>();
  i.attendance.forEach(
    (a) => a.status === 'absent' && a.student_id && absences.set(a.student_id, (absences.get(a.student_id) || 0) + 1)
  );
  const frequent = [...absences.values()].filter((n) => n >= 3).length;
  if (frequent)
    add(
      'absent',
      'urgent',
      `${s(frequent, 'pupil')} absent 3+ times in two weeks`,
      'Follow up with parents.',
      'Review attendance',
      'attendance'
    );

  if (i.pendingApprovals)
    add(
      'approvals',
      'urgent',
      `${s(i.pendingApprovals, 'account')} waiting for approval`,
      'These people cannot sign in yet.',
      'Review accounts',
      'approvals'
    );
  if (i.pendingChildLinks)
    add(
      'child-links',
      'urgent',
      `${s(i.pendingChildLinks, 'child link request')} waiting`,
      'Parents are waiting to link their children.',
      'Review requests',
      'parents'
    );
  if (i.pendingPaymentProofs)
    add(
      'payment-proofs',
      'urgent',
      `${s(i.pendingPaymentProofs, 'payment')} to check`,
      'Parents have sent proof of a bank transfer.',
      'Check payments',
      'fees'
    );
  if (i.pendingAdmissions)
    add(
      'admissions',
      'soon',
      `${s(i.pendingAdmissions, 'admission query')}`.replace('querys', 'queries'),
      'Reply while families are still interested.',
      'Review queries',
      'admissions'
    );
  if (i.unpaidInvoices)
    add(
      'fees',
      'soon',
      `${s(i.unpaidInvoices, 'fee invoice')} unpaid`,
      `${i.outstanding} outstanding.`,
      'Follow up',
      'fees'
    );

  const missingScores = (i.missingScoreExams || []).filter((e) => e.missingStudents > 0);
  if (missingScores.length > 0) {
    const first = missingScores[0];
    add(
      'missing-scores',
      'soon',
      `${s(missingScores.length, 'exam')} missing student scores`,
      `${first.title} (${s(first.missingStudents, 'student')} with no scores yet)${
        missingScores.length > 1 ? ` +${missingScores.length - 1} more` : ''
      }`,
      'Enter scores',
      'academics'
    );
  }

  const bare = i.timetabled ? i.classes.filter((c) => !i.timetabled!.has(c.id)) : [];
  if (bare.length)
    add(
      'timetable',
      'soon',
      `${s(bare.length, 'class')} without a timetable`.replace('classs', 'classes'),
      list(bare.map((c) => `${c.name} ${c.arm}`)),
      'Auto-build',
      'timetable'
    );
  if (i.submittedResultClasses)
    add(
      'submitted-results',
      'soon',
      `${s(i.submittedResultClasses, 'class')} submitted results, ready to publish`.replace('classs', 'classes'),
      'Form teachers have finished reviewing these classes.',
      'Review & publish',
      'academics'
    );
  if (i.unpublishedExams)
    add(
      'results',
      'info',
      `${s(i.unpublishedExams, 'exam')} with unpublished results`,
      'Publish when scores are complete.',
      'Open results',
      'academics'
    );

  const rank = { urgent: 0, soon: 1, info: 2 };
  return items.sort((a, b) => rank[a.level] - rank[b.level]);
}

export interface AttentionRule {
  mode: 'snoozed' | 'dismissed';
  until?: number;
}

export function attentionRulesKey(schoolId: string, userId: string): string {
  return `edubridge:attention:${schoolId}:${userId}`;
}

export function loadAttentionRules(schoolId: string, userId: string): Record<string, AttentionRule> {
  if (typeof window === 'undefined' || !schoolId || !userId) return {};
  try {
    const raw = localStorage.getItem(attentionRulesKey(schoolId, userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, AttentionRule>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveAttentionRules(schoolId: string, userId: string, rules: Record<string, AttentionRule>): void {
  if (typeof window === 'undefined' || !schoolId || !userId) return;
  try {
    localStorage.setItem(attentionRulesKey(schoolId, userId), JSON.stringify(rules));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function snoozeAttentionRule(
  rules: Record<string, AttentionRule>,
  key: string,
  days: 1 | 7,
  nowMs = Date.now()
): Record<string, AttentionRule> {
  return {
    ...rules,
    [key]: { mode: 'snoozed', until: nowMs + days * 86_400_000 },
  };
}

export function dismissAttentionRule(
  rules: Record<string, AttentionRule>,
  key: string
): Record<string, AttentionRule> {
  return {
    ...rules,
    [key]: { mode: 'dismissed' },
  };
}

export function filterActiveAttention(
  items: AttentionItem[],
  rules: Record<string, AttentionRule>,
  nowMs = Date.now()
): { visible: AttentionItem[]; hiddenCount: number } {
  const visible: AttentionItem[] = [];
  let hiddenCount = 0;
  for (const item of items) {
    const rule = rules[item.key];
    if (!rule) {
      visible.push(item);
      continue;
    }
    if (rule.mode === 'dismissed') {
      hiddenCount += 1;
      continue;
    }
    if (rule.mode === 'snoozed' && typeof rule.until === 'number' && rule.until > nowMs) {
      hiddenCount += 1;
      continue;
    }
    visible.push(item);
  }
  return { visible, hiddenCount };
}
