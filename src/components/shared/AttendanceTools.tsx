import { useEffect } from 'react';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceCounts {
  present: number;
  absent: number;
  late: number;
  excused: number;
}

export function countMarks(marks: Record<string, AttendanceStatus>, ids: string[]): AttendanceCounts {
  const counts: AttendanceCounts = { present: 0, absent: 0, late: 0, excused: 0 };
  ids.forEach((id) => {
    const status = marks[id] || 'present';
    counts[status] += 1;
  });
  return counts;
}

/** Returns true if YYYY-MM-DD falls on Monday–Friday (and within optional term start/end). */
export function isValidSchoolDay(
  isoDate: string,
  termBounds?: { start?: string | null; end?: string | null }
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  if (termBounds?.start && isoDate < termBounds.start.slice(0, 10)) return false;
  if (termBounds?.end && isoDate > termBounds.end.slice(0, 10)) return false;
  return true;
}

/** Moves a weekend date back to the preceding Friday (or keeps weekdays as-is). */
export function nearestSchoolDay(isoDate?: string): string {
  const base = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? isoDate : new Date().toISOString().slice(0, 10);
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) {
    dt.setUTCDate(dt.getUTCDate() - 1);
  }
  return dt.toISOString().slice(0, 10);
}

/**
 * Coordinates fixed mobile bottom bars with floating toasts by updating
 * `--sticky-bar-offset` on `:root` while a sticky action bar is mounted.
 */
export function useStickyBarOffset(active: boolean, px = 76) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    root.style.setProperty('--sticky-bar-offset', `${px}px`);
    return () => {
      root.style.setProperty('--sticky-bar-offset', '0px');
    };
  }, [active, px]);
}

/** Warns before the tab is closed or refreshed while a register has unsaved marks. */
export function useUnsavedChangesWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}

/** Keeps the words "late" and "here" the same everywhere: a late student is in school. */
export const isHere = (status: string) => status === 'present' || status === 'late';

/** Asks for confirmation before an action that would discard unsaved marks. */
export function confirmDiscard(dirty: boolean) {
  return !dirty || window.confirm('You have unsaved attendance marks. Discard them and continue?');
}
