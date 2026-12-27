import { describe, expect, it } from 'vitest';
import type { Period } from '../schedule';
import {
  generateSchoolTimetable,
  generateTimetable,
  hasTeacherClashAt,
  moveOrSwapLesson,
  suggestPeriodsPerWeek,
} from '../timetableGenerator';
import { analysePlan, describePlanForAi } from '../timetablePlanner';

const PERIODS: Period[] = [
  { index: 1, label: 'P1', start: '08:00', end: '08:40' },
  { index: 2, label: 'P2', start: '08:40', end: '09:20' },
];

describe('generateTimetable unplaced explanations', () => {
  it('identifies teacher_max_cap when teacher hits daily limit on days with open slots', () => {
    const result = generateTimetable(
      [{ subject_id: 'math', teacher_id: 't1', perWeek: 6, double: false, morning: false }],
      { periods: PERIODS, fridayCount: 2, breaksAfter: [], teacherMax: 1 },
      [],
      [],
      10
    );

    expect(result.lessons).toHaveLength(5);
    expect(result.unplaced.math).toBe(1);
    expect(result.unplacedDetails).toHaveLength(1);
    expect(result.unplacedDetails[0].cause).toBe('teacher_max_cap');
    expect(result.unplacedDetails[0].suggestion).toContain('daily limit');
  });

  it('identifies teacher_clash when teacher is booked in another class during remaining open slots', () => {
    const busy = [1, 2, 3, 4, 5].flatMap((day) =>
      PERIODS.map((p) => ({
        day_of_week: day,
        start_time: p.start,
        end_time: p.end,
        teacher_id: 't1',
      }))
    );

    const result = generateTimetable(
      [{ subject_id: 'eng', teacher_id: 't1', perWeek: 2, double: false, morning: false }],
      { periods: PERIODS, fridayCount: 2, breaksAfter: [], teacherMax: 6 },
      busy,
      [],
      10
    );

    expect(result.lessons).toHaveLength(0);
    expect(result.unplaced.eng).toBe(2);
    expect(result.unplacedDetails[0].cause).toBe('teacher_clash');
    expect(result.unplacedDetails[0].teacherClashSlots).toBe(10);
  });

  it('identifies class_full when every slot in the class week is already occupied', () => {
    const result = generateTimetable(
      [
        { subject_id: 'math', teacher_id: 't1', perWeek: 10, double: false, morning: false },
        { subject_id: 'art', teacher_id: 't2', perWeek: 1, double: false, morning: false },
      ],
      { periods: PERIODS, fridayCount: 2, breaksAfter: [], teacherMax: 0 },
      [],
      [],
      10
    );

    expect(result.lessons).toHaveLength(10);
    expect(result.unplacedDetails[0].cause).toBe('class_full');
    expect(result.unplacedDetails[0].freeClassSlots).toBe(0);
  });
});

describe('suggestPeriodsPerWeek', () => {
  it('assigns 5 to English/Maths, 4 to other core subjects, and 2 to the rest', () => {
    const result = suggestPeriodsPerWeek(
      [
        { id: 'eng', name: 'English Language', is_core: true },
        { id: 'math', name: 'Mathematics', is_core: true },
        { id: 'sci', name: 'Basic Science', is_core: true },
        { id: 'art', name: 'Fine Art', is_core: false },
      ],
      30
    );

    expect(result).toEqual({ eng: 5, math: 5, sci: 4, art: 2 });
  });

  it('reduces lower-priority subjects first when total exceeds weekly capacity', () => {
    const result = suggestPeriodsPerWeek(
      [
        { id: 'eng', name: 'English', is_core: true },
        { id: 'math', name: 'Maths', is_core: true },
        { id: 'sci', name: 'Integrated Science', is_core: true },
        { id: 'art', name: 'Art', is_core: false },
      ],
      13
    );

    const total = Object.values(result).reduce((sum, n) => sum + n, 0);
    expect(total).toBe(13);
    expect(result.eng).toBe(5);
    expect(result.math).toBe(5);
    expect(result.sci).toBe(3);
    expect(result.art).toBe(0);
  });
});

describe('generateSchoolTimetable', () => {
  it('prevents double-booking the same teacher across multiple classes', () => {
    const drafts = generateSchoolTimetable(
      [
        { classId: 'c1', plan: [{ subject_id: 'math', teacher_id: 't1', perWeek: 5, double: false, morning: false }] },
        { classId: 'c2', plan: [{ subject_id: 'math', teacher_id: 't1', perWeek: 5, double: false, morning: false }] },
      ],
      { periods: PERIODS, fridayCount: 2, breaksAfter: [], teacherMax: 4 },
      [],
      20
    );

    const c1Slots = new Set(drafts[0].lessons.map((l) => `${l.day}-${l.period}`));
    const c2Slots = new Set(drafts[1].lessons.map((l) => `${l.day}-${l.period}`));

    expect(drafts[0].lessons).toHaveLength(5);
    expect(drafts[1].lessons).toHaveLength(5);
    for (const key of c1Slots) {
      expect(c2Slots.has(key)).toBe(false);
    }
  });
});

describe('moveOrSwapLesson and hasTeacherClashAt', () => {
  it('moves a lesson to an empty cell and swaps when target is occupied', () => {
    const initial = [
      { day: 1, period: 1, subject_id: 'math', teacher_id: 't1' },
      { day: 1, period: 2, subject_id: 'eng', teacher_id: 't2' },
    ];

    const moved = moveOrSwapLesson(initial, { day: 1, period: 1 }, 2, 1);
    expect(moved.find((l) => l.subject_id === 'math')).toMatchObject({ day: 2, period: 1 });
    expect(moved.find((l) => l.subject_id === 'eng')).toMatchObject({ day: 1, period: 2 });

    const swapped = moveOrSwapLesson(initial, { day: 1, period: 1 }, 1, 2);
    expect(swapped.find((l) => l.subject_id === 'math')).toMatchObject({ day: 1, period: 2 });
    expect(swapped.find((l) => l.subject_id === 'eng')).toMatchObject({ day: 1, period: 1 });
  });

  it('detects teacher clashes against busy slots', () => {
    const busy = [{ day_of_week: 2, start_time: '08:00', end_time: '08:40', teacher_id: 't1' }];
    expect(hasTeacherClashAt('t1', 2, 1, PERIODS, busy)).toBe(true);
    expect(hasTeacherClashAt('t1', 2, 2, PERIODS, busy)).toBe(false);
    expect(hasTeacherClashAt('t2', 2, 1, PERIODS, busy)).toBe(false);
  });
});

describe('configurable days and heavy subjects', () => {
  it('only places lessons on the configured school days', () => {
    const result = generateTimetable(
      [{ subject_id: 'math', teacher_id: 't1', perWeek: 4, double: false, morning: false }],
      { periods: PERIODS, fridayCount: 2, breaksAfter: [], teacherMax: 6, days: [1, 3] },
      [],
      [],
      20
    );
    expect(result.lessons).toHaveLength(4);
    expect(result.lessons.every((l) => l.day === 1 || l.day === 3)).toBe(true);
  });

  it('keeps heavy subjects out of the last period when earlier slots are free', () => {
    const fourPeriods: Period[] = [
      { index: 1, label: 'P1', start: '08:00', end: '08:40' },
      { index: 2, label: 'P2', start: '08:40', end: '09:20' },
      { index: 3, label: 'P3', start: '09:20', end: '10:00' },
      { index: 4, label: 'P4', start: '10:00', end: '10:40' },
    ];
    const result = generateTimetable(
      [{ subject_id: 'physics', teacher_id: 't1', perWeek: 3, double: false, morning: false, heavy: true }],
      { periods: fourPeriods, fridayCount: 4, breaksAfter: [], teacherMax: 6, days: [1, 2, 3, 4, 5] },
      [],
      [],
      40
    );
    expect(result.lessons).toHaveLength(3);
    expect(result.lessons.every((l) => l.period < 4)).toBe(true);
  });
});


describe('configurable days and heavy subjects', () => {
  it('only places lessons on the configured school days', () => {
    const result = generateTimetable(
      [{ subject_id: 'math', teacher_id: 't1', perWeek: 4, double: false, morning: false }],
      { periods: PERIODS, fridayCount: 2, breaksAfter: [], teacherMax: 6, days: [1, 3] },
      [],
      [],
      20
    );
    expect(result.lessons).toHaveLength(4);
    expect(result.lessons.every((l) => l.day === 1 || l.day === 3)).toBe(true);
  });

  it('keeps heavy subjects out of the last period when earlier slots are free', () => {
    const fourPeriods: Period[] = [
      { index: 1, label: 'P1', start: '08:00', end: '08:40' },
      { index: 2, label: 'P2', start: '08:40', end: '09:20' },
      { index: 3, label: 'P3', start: '09:20', end: '10:00' },
      { index: 4, label: 'P4', start: '10:00', end: '10:40' },
    ];
    const result = generateTimetable(
      [{ subject_id: 'physics', teacher_id: 't1', perWeek: 3, double: false, morning: false, heavy: true }],
      { periods: fourPeriods, fridayCount: 4, breaksAfter: [], teacherMax: 6, days: [1, 2, 3, 4, 5] },
      [],
      [],
      40
    );
    expect(result.lessons).toHaveLength(3);
    expect(result.lessons.every((l) => l.period < 4)).toBe(true);
  });
});

describe('analysePlan grouped warnings', () => {
  it('groups multiple overloaded teachers into a single blocker with details and suggested daily max', () => {
    const teachers: Record<string, string> = {
      t1: 'Peter Dikio',
      t2: 'Yetunde Lawal',
      t3: 'Grace Etete',
    };
    const input = {
      classes: [
        { id: 'c1', label: 'JSS 1A' },
        { id: 'c2', label: 'JSS 1B' },
      ],
      plansByClass: {
        c1: {
          m: { perWeek: 20, teacher_id: 't1', double: true },
          e: { perWeek: 18, teacher_id: 't2', double: true },
          s: { perWeek: 16, teacher_id: 't3', double: true },
        },
        c2: {
          m: { perWeek: 20, teacher_id: 't1', double: true },
          e: { perWeek: 18, teacher_id: 't2', double: true },
          s: { perWeek: 16, teacher_id: 't3', double: true },
        },
      },
      subjectName: (id: string) => ({ m: 'Maths', e: 'English', s: 'Science' }[id] || id),
      teacherName: (id: string) => teachers[id] || 'No teacher',
      activeDays: 5,
      weekCapacity: 60,
      teacherMax: 6,
    };

    const result = analysePlan(input);
    const overFindings = result.findings.filter((f) => f.severity === 'blocker' && f.id === 'teachers-over');
    expect(overFindings).toHaveLength(1);
    expect(overFindings[0].message).toContain('3 teachers exceed');
    expect(overFindings[0].details).toEqual([
      'Peter Dikio: 40/30 lessons',
      'Yetunde Lawal: 36/30 lessons',
      'Grace Etete: 32/30 lessons',
    ]);
    expect(overFindings[0].suggestedTeacherMax).toBe(8);

    const summary = describePlanForAi(input, result);
    expect(summary).toContain('Peter Dikio: 40/30 lessons');
  });

  it('groups repeated subjects, single-lesson doubles, and unassigned subjects into one finding each', () => {
    const result = analysePlan({
      classes: [
        { id: 'c1', label: 'P1' },
        { id: 'c2', label: 'P2' },
      ],
      plansByClass: {
        c1: {
          art: { perWeek: 1, teacher_id: '', double: true },
          math: { perWeek: 6, teacher_id: '', double: false },
        },
        c2: {
          art: { perWeek: 1, teacher_id: '', double: true },
          math: { perWeek: 6, teacher_id: '', double: false },
        },
      },
      subjectName: (id: string) => ({ art: 'Art', math: 'Maths' }[id] || id),
      teacherName: () => 'No teacher',
      activeDays: 5,
      weekCapacity: 40,
      teacherMax: 6,
    });

    expect(result.findings.filter((f) => f.id === 'no-teacher')).toHaveLength(1);
    expect(result.findings.find((f) => f.id === 'no-teacher')?.details).toHaveLength(4);
    expect(result.findings.filter((f) => f.id === 'double-single')).toHaveLength(1);
    expect(result.findings.find((f) => f.id === 'double-single')?.fixes).toHaveLength(2);
    expect(result.findings.filter((f) => f.id === 'repeat-subjects')).toHaveLength(1);
    expect(result.findings.find((f) => f.id === 'repeat-subjects')?.fixes).toHaveLength(2);
    expect(result.teacherLoads).toHaveLength(0);
  });
});

