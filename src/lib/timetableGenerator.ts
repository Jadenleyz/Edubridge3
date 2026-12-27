import { overlaps } from './scope';
import type { Period } from './schedule';

export interface LessonPlan {
  subject_id: string;
  teacher_id: string;
  perWeek: number;
  double: boolean;
  morning: boolean;
  heavy?: boolean;
}
export interface DraftLesson { day: number; period: number; subject_id: string; teacher_id: string }
export interface BusySlot { day_of_week: number; start_time: string; end_time: string; teacher_id?: string | null }
export interface Rules {
  periods: Period[];
  fridayCount: number;
  breaksAfter: number[];
  teacherMax: number;
  days?: number[];
}

const DEFAULT_DAYS = [1, 2, 3, 4, 5];

export function isHeavySubjectName(name: string): boolean {
  return /\b(math|maths|mathematics|english|physics|chemistry|biology|science|further math|accounting|economics)\b/i.test(
    name
  );
}

export const teacherBusy = (busy: BusySlot[], teacher: string, day: number, p: Period) =>
  Boolean(teacher) && busy.some((b) => b.teacher_id === teacher && b.day_of_week === day && overlaps(p.start, p.end, b.start_time, b.end_time));

export type UnplacedCause = 'class_full' | 'teacher_clash' | 'teacher_max_cap' | 'mixed';

export interface UnplacedDetail {
  subject_id: string;
  teacher_id: string;
  requested: number;
  placed: number;
  missing: number;
  freeClassSlots: number;
  teacherClashSlots: number;
  teacherMaxCapDays: number;
  cause: UnplacedCause;
  suggestion: string;
}

function getActiveDays(rules: Rules): number[] {
  return rules.days && rules.days.length > 0 ? rules.days : DEFAULT_DAYS;
}

function explainUnplaced(
  plan: LessonPlan[],
  lessons: DraftLesson[],
  unplaced: Record<string, number>,
  rules: Rules,
  busy: BusySlot[],
  kept: DraftLesson[]
): UnplacedDetail[] {
  const details: UnplacedDetail[] = [];
  const activeDays = getActiveDays(rules);

  for (const [subject_id, missing] of Object.entries(unplaced)) {
    if (missing <= 0) continue;
    const item = plan.find((p) => p.subject_id === subject_id);
    const teacher_id = item?.teacher_id || '';
    const requested = item?.perWeek ?? missing;
    void kept;

    let freeClassSlots = 0;
    let teacherClashSlots = 0;
    let teacherMaxCapDays = 0;

    for (const day of activeDays) {
      const today = lessons.filter((l) => l.day === day);
      const last = day === 5 ? rules.fridayCount : rules.periods.length;
      const openPeriods = rules.periods.slice(0, last).filter((p) => !today.some((l) => l.period === p.index));
      if (openPeriods.length === 0) continue;
      freeClassSlots += openPeriods.length;

      const dayLoad =
        today.filter((l) => l.teacher_id === teacher_id).length +
        busy.filter((b) => b.teacher_id === teacher_id && b.day_of_week === day).length;

      if (teacher_id && rules.teacherMax > 0 && dayLoad + 1 > rules.teacherMax) {
        teacherMaxCapDays += 1;
        continue;
      }

      for (const p of openPeriods) {
        if (teacherBusy(busy, teacher_id, day, p)) {
          teacherClashSlots += 1;
        }
      }
    }

    let cause: UnplacedCause = 'mixed';
    let suggestion =
      'Remaining open periods are blocked by a mix of teacher clashes and daily teacher limits. Try another teacher or raise the daily teacher limit.';

    if (freeClassSlots === 0) {
      cause = 'class_full';
      suggestion =
        'All periods in this class week are full. Reduce periods on another subject or add more periods per day.';
    } else if (teacherClashSlots > 0 && teacherMaxCapDays === 0) {
      cause = 'teacher_clash';
      suggestion =
        'This teacher is already teaching another class during all remaining free periods. Assign another teacher or free a slot.';
    } else if (teacherMaxCapDays > 0 && teacherClashSlots === 0) {
      cause = 'teacher_max_cap';
      suggestion = `The teacher reached the daily limit (${rules.teacherMax} lessons/day) on days with open slots. Raise the daily teacher limit or assign a second teacher.`;
    }

    details.push({
      subject_id,
      teacher_id,
      requested,
      placed: Math.max(0, requested - missing),
      missing,
      freeClassSlots,
      teacherClashSlots,
      teacherMaxCapDays,
      cause,
      suggestion,
    });
  }

  return details;
}

/** Builds a draft week for one class and keeps the best of many randomised attempts. */
export function generateTimetable(plan: LessonPlan[], rules: Rules, busy: BusySlot[], kept: DraftLesson[] = [], attempts = 150) {
  let best: { lessons: DraftLesson[]; unplaced: Record<string, number>; score: number } | null = null;
  const activeDays = getActiveDays(rules);

  for (let a = 0; a < attempts; a++) {
    const lessons = [...kept];
    const unplaced: Record<string, number> = {};
    let score = 0;
    // Double periods and heavy subjects first; random tie-break so attempts differ.
    const order = plan
      .map((x) => ({ ...x }))
      .sort(
        (x, y) =>
          Number(y.double) - Number(x.double) ||
          Number(Boolean(y.heavy)) - Number(Boolean(x.heavy)) ||
          y.perWeek - x.perWeek ||
          Math.random() - 0.5
      );
    for (const item of order) {
      let left = item.perWeek - kept.filter((k) => k.subject_id === item.subject_id).length;
      const cap = Math.max(item.double ? 2 : 1, Math.ceil(item.perWeek / activeDays.length));
      while (left > 0) {
        const size = item.double && left >= 2 ? 2 : 1;
        let pick: { day: number; start: number; cost: number } | null = null;
        for (const day of activeDays) {
          const today = lessons.filter((l) => l.day === day);
          const same = today.filter((l) => l.subject_id === item.subject_id).length;
          const load = today.filter((l) => l.teacher_id === item.teacher_id).length +
            busy.filter((b) => b.teacher_id === item.teacher_id && b.day_of_week === day).length;
          if (item.teacher_id && rules.teacherMax && load + size > rules.teacherMax) continue;
          const last = day === 5 ? rules.fridayCount : rules.periods.length;
          for (let start = 1; start + size - 1 <= last; start++) {
            const block = rules.periods.slice(start - 1, start - 1 + size);
            if (block.length < size) continue;
            if (size === 2 && rules.breaksAfter.includes(start)) continue;
            if (block.some((p) => today.some((l) => l.period === p.index) || teacherBusy(busy, item.teacher_id, day, p))) continue;
            const hitsLastPeriod = start + size - 1 === last;
            const heavyPenalty = item.heavy && last >= 3 && hitsLastPeriod ? 40 : 0;
            const cost =
              (same + size > cap ? 100 : 0) +
              same * 20 +
              today.length * 2 +
              start * (item.morning ? 6 : 0.3) +
              heavyPenalty +
              Math.random() * 3;
            if (!pick || cost < pick.cost) pick = { day, start, cost };
          }
        }
        if (!pick) {
          if (size === 2) { item.double = false; continue; }
          unplaced[item.subject_id] = (unplaced[item.subject_id] || 0) + left;
          score += 1000 * left;
          break;
        }
        for (let n = 0; n < size; n++) {
          lessons.push({ day: pick.day, period: pick.start + n, subject_id: item.subject_id, teacher_id: item.teacher_id });
        }
        score += pick.cost;
        left -= size;
      }
    }
    if (!best || score < best.score) best = { lessons, unplaced, score };
  }
  const finalLessons = best!.lessons;
  const finalUnplaced = best!.unplaced;
  return {
    lessons: finalLessons,
    unplaced: finalUnplaced,
    unplacedDetails: explainUnplaced(plan, finalLessons, finalUnplaced, rules, busy, kept),
  };
}

export interface SuggestSubject {
  id: string;
  name: string;
  is_core?: boolean;
}

export interface ClassTimetablePlan {
  classId: string;
  plan: LessonPlan[];
  kept?: DraftLesson[];
}

export interface ClassTimetableDraft {
  classId: string;
  lessons: DraftLesson[];
  unplaced: Record<string, number>;
  unplacedDetails: UnplacedDetail[];
}

const isEnglishOrMaths = (name: string) =>
  /\benglish\b/i.test(name) || /\bmath(s|ematics)?\b/i.test(name);

/** Suggests weekly periods: English & Maths 5, other core 4, the rest 2, reduced to fit capacity. */
export function suggestPeriodsPerWeek(subjects: SuggestSubject[], capacity: number): Record<string, number> {
  const counts: Record<string, number> = {};
  const tier = (s: SuggestSubject) => (isEnglishOrMaths(s.name) ? 3 : s.is_core ? 2 : 1);

  for (const s of subjects) {
    const t = tier(s);
    counts[s.id] = t === 3 ? 5 : t === 2 ? 4 : 2;
  }

  const maxCap = Math.max(0, capacity);
  let total = Object.values(counts).reduce((sum, n) => sum + n, 0);

  while (total > maxCap) {
    let reduced = false;
    for (const targetTier of [1, 2, 3]) {
      const candidates = subjects
        .filter((s) => tier(s) === targetTier && (counts[s.id] ?? 0) > 0)
        .sort((a, b) => (counts[b.id] ?? 0) - (counts[a.id] ?? 0));
      if (candidates.length > 0) {
        counts[candidates[0].id] -= 1;
        total -= 1;
        reduced = true;
        break;
      }
    }
    if (!reduced) break;
  }

  return counts;
}

/** Builds timetables for multiple classes sequentially so no teacher is double-booked across classes. */
export function generateSchoolTimetable(
  classPlans: ClassTimetablePlan[],
  rules: Rules,
  existingBusy: BusySlot[],
  attempts = 150
): ClassTimetableDraft[] {
  const busy: BusySlot[] = [...existingBusy];
  const drafts: ClassTimetableDraft[] = [];

  for (const entry of classPlans) {
    const result = generateTimetable(entry.plan, rules, busy, entry.kept ?? [], attempts);
    for (const lesson of result.lessons) {
      if (!lesson.teacher_id) continue;
      const period = rules.periods.find((p) => p.index === lesson.period);
      if (!period) continue;
      busy.push({
        day_of_week: lesson.day,
        start_time: period.start,
        end_time: period.end,
        teacher_id: lesson.teacher_id,
      });
    }
    drafts.push({
      classId: entry.classId,
      lessons: result.lessons,
      unplaced: result.unplaced,
      unplacedDetails: result.unplacedDetails,
    });
  }

  return drafts;
}

/** Moves a lesson to an empty slot or swaps it with the lesson occupying the target cell. */
export function moveOrSwapLesson(
  lessons: DraftLesson[],
  source: { day: number; period: number },
  targetDay: number,
  targetPeriod: number
): DraftLesson[] {
  if (source.day === targetDay && source.period === targetPeriod) return lessons;
  const srcIdx = lessons.findIndex((l) => l.day === source.day && l.period === source.period);
  if (srcIdx === -1) return lessons;
  const tgtIdx = lessons.findIndex((l) => l.day === targetDay && l.period === targetPeriod);

  return lessons.map((l, i) => {
    if (i === srcIdx) return { ...l, day: targetDay, period: targetPeriod };
    if (i === tgtIdx) return { ...l, day: source.day, period: source.period };
    return l;
  });
}

/** Checks whether a teacher is already booked in another class during the given day and period. */
export function hasTeacherClashAt(
  teacherId: string,
  targetDay: number,
  targetPeriod: number,
  periods: Period[],
  busy: BusySlot[]
): boolean {
  if (!teacherId) return false;
  const p = periods.find((item) => item.index === targetPeriod);
  if (!p) return false;
  return teacherBusy(busy, teacherId, targetDay, p);
}
