import { describe, expect, it } from 'vitest';
import { getTourSteps, PAGE_TIPS, ROLE_TOURS, type TourRole } from '../tours';

const ROLES: TourRole[] = ['admin', 'teacher', 'parent'];

describe('guided tour steps', () => {
  it('stays short for every role', () => {
    for (const role of ROLES) {
      expect(getTourSteps(role, { isFormTeacher: true }).length).toBeLessThanOrEqual(4);
    }
  });

  it('shows Class Results only to form teachers', () => {
    expect(getTourSteps('teacher').map((s) => s.id)).toEqual(['attendance', 'homework', 'scores']);
    expect(getTourSteps('teacher', { isFormTeacher: true }).map((s) => s.id)).toContain('class-results');
  });

  it('leaves out steps that do not apply', () => {
    expect(getTourSteps('parent', { hiddenStepIds: ['child-switcher'] }).map((s) => s.id)).toEqual([
      'results',
      'fees',
      'messages',
    ]);
  });

  it('never repeats a tour page as a first-visit tip', () => {
    for (const role of ROLES) {
      const tourTabs = ROLE_TOURS[role].map((s) => s.tab);
      expect(Object.keys(PAGE_TIPS[role]).filter((tab) => tourTabs.includes(tab))).toEqual([]);
    }
  });
});
