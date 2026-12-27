import { parentInviteWhatsAppHref } from './inviteMessage';
import { normalizeLevels, type LevelKey, type StandardClassSpec } from './school';

const LEVEL_CLASSES: Record<LevelKey, string[]> = {
  nursery: ['Nursery 1', 'Nursery 2', 'Nursery 3'],
  primary: ['Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6'],
  jss: ['JSS 1', 'JSS 2', 'JSS 3'],
  sss: ['SSS 1', 'SSS 2', 'SSS 3'],
};

const LEVEL_START_ORDER: Record<LevelKey, number> = {
  nursery: 1,
  primary: 10,
  jss: 20,
  sss: 30,
};

const ARM_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const NOISE_WORDS = new Set(['of', 'the', 'and', 'for', 'in', 'at']);

/**
 * Derives a compact school short name (<= 14 chars) suitable for mobile headers and app icons.
 */
export function deriveShortName(fullName: string): string {
  const clean = fullName.trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (clean.length <= 14) return clean;

  const words = clean.split(' ').filter((w) => w && !NOISE_WORDS.has(w.toLowerCase()));
  if (words.length >= 2) {
    const firstTwo = `${words[0]} ${words[1]}`;
    if (firstTwo.length <= 14) return firstTwo;
    const first = words[0];
    if (first.length <= 14) return first;
  }

  // Fallback acronym if words are long
  const acronym = words
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 5)
    .map((w) => w[0].toUpperCase())
    .join('');
  return acronym.length >= 2 ? acronym : clean.slice(0, 14).trim();
}

/**
 * Suggests the Nigerian academic session and current term from today's date:
 * - Sep–Dec: YYYY/(YYYY+1), Term 1
 * - Jan–Apr: (YYYY-1)/YYYY, Term 2
 * - May–Aug: (YYYY-1)/YYYY, Term 3
 */
export function suggestAcademicSession(now: Date = new Date()): {
  sessionName: string;
  termOrder: 1 | 2 | 3;
} {
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1–12
  if (month >= 9) {
    return { sessionName: `${year}/${year + 1}`, termOrder: 1 };
  }
  if (month >= 5) {
    return { sessionName: `${year - 1}/${year}`, termOrder: 3 };
  }
  return { sessionName: `${year - 1}/${year}`, termOrder: 2 };
}

/**
 * Generates standard Nigerian classes for selected school levels with arms starting from A.
 * `extraArms = 0` creates arm `A`; `extraArms = 1` creates arms `A`, `B`; capped at 6 arms (`A`–`F`).
 */
export function buildClassesWithArms(levels: LevelKey[], extraArms = 0): StandardClassSpec[] {
  const ordered = normalizeLevels(levels);
  const armCount = Math.max(1, Math.min(ARM_LETTERS.length, 1 + Math.max(0, Math.floor(extraArms))));
  const arms = ARM_LETTERS.slice(0, armCount);
  const rows: StandardClassSpec[] = [];

  for (const level of ordered) {
    const baseOrder = LEVEL_START_ORDER[level];
    LEVEL_CLASSES[level].forEach((name, idx) => {
      for (const arm of arms) {
        rows.push({
          name,
          level_category: level,
          level_order: baseOrder + idx,
          arm,
        });
      }
    });
  }
  return rows;
}

export function buildParentWhatsAppInvite(params: {
  schoolName: string;
  portalUrl: string;
}): string {
  return parentInviteWhatsAppHref(params.schoolName, params.portalUrl);
}

export interface SetupProgressState {
  confirmed_steps?: string[];
  skipped_steps?: string[];
  dismissed_at?: string | null;
  completed_at?: string | null;
}

export interface SetupCounts {
  hasLogo: boolean;
  hasContacts: boolean;
  classes: number;
  hasTermDates: boolean;
  caWeight?: number | null;
  examWeight?: number | null;
  teachers: number;
  teacherAssignments: number;
  classSubjects?: number;
  feeRules?: number;
  students: number;
  feeCategories: number;
  assignedFees: number;
  timetableSlots: number;
  hasPaymentAccount: boolean;
  activeInviteToken: string | null;
  parentLogins: number;
  linkRequestsTotal: number;
  pendingLinkRequests: number;
  welcomeAnnouncements: number;
  // Health breakdown
  studentsWithoutClass: number;
  classesWithoutFormTeacher: number;
  classesWithoutSubjectTeachers: number;
}

export type SetupStepStatus = 'done' | 'todo' | 'skipped';

export type SetupStepId =
  | 'logo-contacts'
  | 'classes'
  | 'term-dates'
  | 'grading'
  | 'teachers'
  | 'students'
  | 'fees'
  | 'timetable'
  | 'payment-account'
  | 'invite-parents'
  | 'child-links'
  | 'welcome-announcement';

export interface SetupStep {
  id: SetupStepId;
  stage: 1 | 2 | 3 | 4;
  title: string;
  why: string;
  minutes: number;
  optional?: boolean;
  status: SetupStepStatus;
  autoDone: boolean;
  confirmed: boolean;
  canConfirm?: boolean;
  tab: string;
  cta: string;
  handoffView?: string;
}

export interface SetupStage {
  stage: 1 | 2 | 3 | 4;
  title: string;
  description: string;
  done: number;
  total: number;
  steps: SetupStep[];
}

export interface SetupHealthIssue {
  id: string;
  label: string;
  explanation: string;
  tab: string;
  cta: string;
  count?: number;
}

export interface SetupProgressResult {
  stages: SetupStage[];
  steps: SetupStep[];
  nextTwo: SetupStep[];
  doneCount: number;
  totalCount: number;
  requiredDoneCount: number;
  requiredTotalCount: number;
  percent: number;
  allComplete: boolean;
  healthIssues: SetupHealthIssue[];
  estimatedMinutesLeft: number;
}

/**
 * Pure function that computes the 4-stage Setup guide, completion percentages,
 * next 2 undone steps, and plain-language setup health warnings.
 */
export function computeSetupProgress(
  counts: SetupCounts,
  state?: SetupProgressState | null
): SetupProgressResult {
  const confirmed = new Set(state?.confirmed_steps || []);
  const skipped = new Set(state?.skipped_steps || []);

  const makeStep = (def: {
    id: SetupStepId;
    stage: 1 | 2 | 3 | 4;
    title: string;
    why: string;
    minutes: number;
    optional?: boolean;
    autoDone: boolean;
    canConfirm?: boolean;
    tab: string;
    cta: string;
    handoffView?: string;
  }): SetupStep => {
    const isConfirmed = confirmed.has(def.id);
    const done = def.autoDone || isConfirmed;
    const isSkipped = !done && Boolean(def.optional) && skipped.has(def.id);
    return {
      ...def,
      confirmed: isConfirmed,
      status: done ? 'done' : isSkipped ? 'skipped' : 'todo',
    };
  };

  const steps: SetupStep[] = [
    // Stage 1: Get ready
    makeStep({
      id: 'logo-contacts',
      stage: 1,
      title: 'School logo and contacts',
      why: 'Shows on receipts, report cards, your website, and parent messages.',
      minutes: 2,
      autoDone: counts.hasLogo && counts.hasContacts,
      tab: 'settings',
      cta: 'Add logo & phone',
    }),
    makeStep({
      id: 'classes',
      stage: 1,
      title: 'Classes and subjects',
      why: 'Pick the subjects for all classes at once, then adjust any class.',
      minutes: 2,
      autoDone: counts.classes > 0 && ((counts.classSubjects ?? 0) > 0 || counts.teacherAssignments > 0),
      tab: 'classes',
      cta: 'Add subjects',
    }),
    makeStep({
      id: 'term-dates',
      stage: 1,
      title: 'Confirm term dates',
      why: 'Attendance registers, fees, and report cards track the active term.',
      minutes: 1,
      autoDone: counts.hasTermDates,
      tab: 'academics',
      cta: 'Set term dates',
    }),
    makeStep({
      id: 'grading',
      stage: 1,
      title: 'Review grading',
      why: 'Checks your score split (default CA 40 / Exam 60) and grade scale.',
      minutes: 1,
      autoDone: false,
      canConfirm: true,
      tab: 'settings',
      cta: 'Review scale',
    }),

    // Stage 2: Your people
    makeStep({
      id: 'teachers',
      stage: 2,
      title: 'Add teachers',
      why: 'Teachers need logins, classes, subjects, and a form teacher assigned.',
      minutes: 5,
      autoDone: counts.teachers > 0 && counts.teacherAssignments > 0,
      tab: 'teachers',
      cta: counts.teachers === 0 ? 'Add teachers' : 'Assign classes',
    }),
    makeStep({
      id: 'invite-parents',
      stage: 2,
      title: 'Invite parents on WhatsApp',
      why: 'Share one reusable link so parents can join without typing logins.',
      minutes: 2,
      autoDone: Boolean(counts.activeInviteToken) || counts.parentLogins > 0,
      tab: 'parents',
      cta: 'Create invite link',
      handoffView: 'invites',
    }),
    // Stage 3: Money and timetable
    makeStep({
      id: 'fees',
      stage: 3,
      title: 'Set up and assign fees',
      why: 'Create fee items (like tuition), then assign them by section.',
      minutes: 3,
      autoDone: (counts.feeRules ?? 0) > 0 || (counts.feeCategories > 0 && counts.assignedFees > 0),
      tab: 'fees',
      cta: counts.feeCategories === 0 ? 'Add fee items' : 'Assign fees',
    }),
    makeStep({
      id: 'timetable',
      stage: 3,
      title: 'Build your timetable',
      why: 'Use the auto-builder so teachers and parents see weekly lessons.',
      minutes: 3,
      autoDone: counts.timetableSlots > 0,
      tab: 'timetable',
      cta: 'Build timetable',
    }),
    makeStep({
      id: 'payment-account',
      stage: 3,
      title: 'Add payment account',
      why: 'Shows your bank details or online payment option on parent fee pages.',
      minutes: 2,
      optional: true,
      autoDone: counts.hasPaymentAccount,
      tab: 'settings',
      cta: 'Add bank details',
    }),

    // Stage 4: Go live with parents
    makeStep({
      id: 'child-links',
      stage: 4,
      title: 'Approve child-link requests',
      why: 'Confirms each parent is linked to the right child before showing results.',
      minutes: 2,
      optional: true,
      autoDone: counts.linkRequestsTotal > 0 && counts.pendingLinkRequests === 0,
      tab: 'parents',
      cta: 'Review requests',
      handoffView: 'requests',
    }),
    makeStep({
      id: 'welcome-announcement',
      stage: 4,
      title: 'Send a welcome announcement',
      why: 'Greets parents and staff with a ready-to-send message on day one.',
      minutes: 1,
      optional: true,
      autoDone: counts.welcomeAnnouncements > 0,
      tab: 'communication',
      cta: 'Send welcome',
    }),
  ];

  // Setup is kept to four steps; everything else can be done later from the menu.
  const coreIds: SetupStepId[] = ['classes', 'teachers', 'invite-parents', 'fees'];
  steps.splice(0, steps.length, ...steps.filter((s) => coreIds.includes(s.id)));

  const stageMeta: Array<{ stage: 1 | 2 | 3 | 4; title: string; description: string }> = [
    { stage: 1, title: 'Classes', description: 'Classes and their subjects.' },
    { stage: 2, title: 'Your people', description: 'Add teachers and invite parents.' },
    { stage: 3, title: 'Fees', description: 'What parents pay.' },
    { stage: 4, title: 'Go live with parents', description: 'Approvals and welcome note.' },
  ];

  const stages: SetupStage[] = stageMeta.filter((meta) => steps.some((st) => st.stage === meta.stage)).map((meta) => {
    const stageSteps = steps.filter((s) => s.stage === meta.stage);
    const done = stageSteps.filter((s) => s.status !== 'todo').length;
    return {
      ...meta,
      steps: stageSteps,
      done,
      total: stageSteps.length,
    };
  });

  const requiredSteps = steps.filter((s) => !s.optional);
  const requiredDoneCount = requiredSteps.filter((s) => s.status === 'done').length;
  const doneCount = steps.filter((s) => s.status === 'done').length;
  const settledCount = steps.filter((s) => s.status !== 'todo').length;
  const totalCount = steps.length;
  const percent = totalCount > 0 ? Math.round((settledCount / totalCount) * 100) : 0;
  const todoSteps = steps.filter((s) => s.status === 'todo');
  const nextTwo = todoSteps.slice(0, 2);
  const allComplete = todoSteps.length === 0;
  const estimatedMinutesLeft = todoSteps.reduce((acc, s) => acc + s.minutes, 0);

  const healthIssues: SetupHealthIssue[] = [];
  if (counts.students > 0 && counts.studentsWithoutClass > 0) {
    healthIssues.push({
      id: 'students-no-class',
      label: `${counts.studentsWithoutClass} student${counts.studentsWithoutClass === 1 ? '' : 's'} with no class`,
      explanation: 'Assign them to a class so they appear in attendance and score sheets.',
      tab: 'students',
      cta: 'Fix classes',
      count: counts.studentsWithoutClass,
    });
  }
  if (counts.classes > 0 && counts.classesWithoutFormTeacher > 0) {
    healthIssues.push({
      id: 'classes-no-form-teacher',
      label: `${counts.classesWithoutFormTeacher} class${counts.classesWithoutFormTeacher === 1 ? '' : 'es'} with no form teacher`,
      explanation: 'Parents can only message their child’s form teacher, and form teachers submit class results.',
      tab: 'classes',
      cta: 'Assign form teachers',
      count: counts.classesWithoutFormTeacher,
    });
  }
  if (counts.classes > 0 && counts.classesWithoutSubjectTeachers > 0) {
    healthIssues.push({
      id: 'classes-no-subject-teachers',
      label: `${counts.classesWithoutSubjectTeachers} class${counts.classesWithoutSubjectTeachers === 1 ? '' : 'es'} with no subject teachers`,
      explanation: "Scores can't be entered until a teacher is assigned to a subject in that class.",
      tab: 'teachers',
      cta: 'Assign subjects',
      count: counts.classesWithoutSubjectTeachers,
    });
  }
  if (counts.students > 0 && counts.assignedFees === 0) {
    healthIssues.push({
      id: 'no-fees-assigned',
      label: 'No fees assigned yet',
      explanation: 'Add fee items and assign them by section so parents can see what is due.',
      tab: 'fees',
      cta: 'Assign fees',
    });
  }
  if (!counts.hasTermDates) {
    healthIssues.push({
      id: 'missing-term-dates',
      label: 'Term dates missing',
      explanation: 'Add start and end dates for the current term so reminders and report cards stay accurate.',
      tab: 'academics',
      cta: 'Set dates',
    });
  }

  return {
    stages,
    steps,
    nextTwo,
    doneCount,
    totalCount,
    requiredDoneCount,
    requiredTotalCount: requiredSteps.length,
    percent,
    allComplete,
    healthIssues,
    estimatedMinutesLeft,
  };
}

