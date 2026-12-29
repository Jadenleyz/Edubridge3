import { describe, expect, it } from 'vitest';
import {
  buildClassesWithArms,
  buildParentWhatsAppInvite,
  computeSetupProgress,
  deriveShortName,
  suggestAcademicSession,
  type SetupCounts,
} from '../onboarding';

const EMPTY_COUNTS: SetupCounts = {
  hasLogo: false,
  hasContacts: false,
  classes: 0,
  hasTermDates: false,
  teachers: 0,
  teacherAssignments: 0,
  students: 0,
  feeCategories: 0,
  assignedFees: 0,
  timetableSlots: 0,
  hasPaymentAccount: false,
  activeInviteToken: null,
  parentLogins: 0,
  linkRequestsTotal: 0,
  pendingLinkRequests: 0,
  welcomeAnnouncements: 0,
  studentsWithoutClass: 0,
  classesWithoutFormTeacher: 0,
  classesWithoutSubjectTeachers: 0,
};

describe('deriveShortName', () => {
  it('returns short names unchanged', () => {
    expect(deriveShortName('Grace Academy')).toBe('Grace Academy');
  });

  it('shortens long school names sensibly without cutting words mid-way', () => {
    expect(deriveShortName('Crescent Heights International College')).toBe('Crescent');
    expect(deriveShortName('St. Peter Nursery and Primary School')).toBe('St. Peter');
  });

  it('handles empty or whitespace input', () => {
    expect(deriveShortName('   ')).toBe('');
  });
});

describe('suggestAcademicSession', () => {
  it('suggests First Term in Sep–Dec', () => {
    expect(suggestAcademicSession(new Date('2026-09-10'))).toEqual({
      sessionName: '2026/2027',
      termOrder: 1,
    });
    expect(suggestAcademicSession(new Date('2026-12-18'))).toEqual({
      sessionName: '2026/2027',
      termOrder: 1,
    });
  });

  it('suggests Second Term in Jan–Apr', () => {
    expect(suggestAcademicSession(new Date('2027-02-04'))).toEqual({
      sessionName: '2026/2027',
      termOrder: 2,
    });
  });

  it('suggests Third Term in May–Aug', () => {
    expect(suggestAcademicSession(new Date('2027-06-15'))).toEqual({
      sessionName: '2026/2027',
      termOrder: 3,
    });
  });
});

describe('buildClassesWithArms', () => {
  it('creates arm A by default for each selected class', () => {
    const rows = buildClassesWithArms(['primary', 'jss'], 0);
    expect(rows).toHaveLength(9);
    expect(rows.every((r) => r.arm === 'A')).toBe(true);
    expect(rows[0].name).toBe('Primary 1');
    expect(rows[rows.length - 1].name).toBe('JSS 3');
  });

  it('creates extra arms cleanly and caps at 6 arms (A-F)', () => {
    const twoArms = buildClassesWithArms(['nursery'], 1);
    expect(twoArms).toHaveLength(6);
    expect(twoArms.filter((r) => r.name === 'Nursery 1').map((r) => r.arm)).toEqual(['A', 'B']);

    const capped = buildClassesWithArms(['nursery'], 10);
    expect(capped).toHaveLength(18);
  });
});

describe('buildParentWhatsAppInvite', () => {
  it('encodes school name, portal benefits, and invite URL into a short wa.me link', () => {
    const url = buildParentWhatsAppInvite({
      schoolName: 'Crescent Heights',
      portalUrl: 'https://crescent.edu.ng/portal',
    });
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    const decoded = decodeURIComponent(url.replace('https://wa.me/?text=', ''));
    expect(decoded).toContain('Crescent Heights');
    expect(decoded).toContain('https://crescent.edu.ng/portal');
    expect(decoded).toContain('results and report cards');
    expect(decoded).toContain('Pay school fees');
    expect(decoded.length).toBeLessThan(450);
  });
});

describe('computeSetupProgress', () => {
  it('keeps setup to four core steps and surfaces the first 2 undone items', () => {
    const result = computeSetupProgress(EMPTY_COUNTS, {});
    expect(result.steps.map((s) => s.id)).toEqual(['classes', 'teachers', 'invite-parents', 'fees']);
    expect(result.stages.map((s) => s.stage)).toEqual([1, 2, 3]);
    expect(result.doneCount).toBe(0);
    expect(result.nextTwo.map((s) => s.id)).toEqual(['classes', 'teachers']);
    expect(result.allComplete).toBe(false);
    expect(result.healthIssues.some((i) => i.id === 'missing-term-dates')).toBe(true);
  });

  it('is complete once the four core steps are done, without the optional extras', () => {
    const result = computeSetupProgress(
      {
        ...EMPTY_COUNTS,
        classes: 6,
        teachers: 4,
        teacherAssignments: 6,
        feeCategories: 2,
        assignedFees: 40,
        activeInviteToken: 'tok-123',
      },
      {}
    );
    expect(result.allComplete).toBe(true);
    expect(result.percent).toBe(100);
    expect(result.estimatedMinutesLeft).toBe(0);
  });

  it('counts a step the admin confirmed by hand as done', () => {
    const result = computeSetupProgress(EMPTY_COUNTS, { confirmed_steps: ['teachers'] });
    expect(result.steps.find((s) => s.id === 'teachers')?.status).toBe('done');
    expect(result.allComplete).toBe(false);
    expect(result.percent).toBe(25);
  });

  it('flags setup health problems with clear explanations', () => {
    const result = computeSetupProgress(
      {
        ...EMPTY_COUNTS,
        classes: 3,
        students: 12,
        studentsWithoutClass: 2,
        classesWithoutFormTeacher: 1,
        classesWithoutSubjectTeachers: 2,
        assignedFees: 0,
        hasTermDates: false,
      },
      {}
    );
    const ids = result.healthIssues.map((i) => i.id);
    expect(ids).toContain('students-no-class');
    expect(ids).toContain('classes-no-form-teacher');
    expect(ids).toContain('classes-no-subject-teachers');
    expect(ids).toContain('no-fees-assigned');
    expect(ids).toContain('missing-term-dates');
    expect(
      result.healthIssues.find((i) => i.id === 'classes-no-subject-teachers')?.explanation
    ).toContain("Scores can't be entered");
  });
});

