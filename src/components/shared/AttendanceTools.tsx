import React, { useEffect } from 'react';
import { CheckCheck, CheckCircle2 } from 'lucide-react';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export const ATTENDANCE_CYCLE: AttendanceStatus[] = ['present', 'absent', 'late', 'excused'];

export function cycleAttendanceStatus(current: AttendanceStatus): AttendanceStatus {
  const idx = ATTENDANCE_CYCLE.indexOf(current);
  return ATTENDANCE_CYCLE[(idx + 1) % ATTENDANCE_CYCLE.length];
}

export const ATTENDANCE_META: Record<
  AttendanceStatus,
  { label: string; short: string; badgeClass: string; pillClass: string; dotClass: string }
> = {
  present: {
    label: 'Present',
    short: 'P',
    badgeClass: 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700',
    pillClass: 'bg-emerald-50 text-emerald-700',
    dotClass: 'bg-emerald-500',
  },
  absent: {
    label: 'Absent',
    short: 'A',
    badgeClass: 'bg-red-600 text-white border-red-600 hover:bg-red-700',
    pillClass: 'bg-red-50 text-red-700',
    dotClass: 'bg-red-500',
  },
  late: {
    label: 'Late',
    short: 'L',
    badgeClass: 'bg-amber-500 text-white border-amber-500 hover:bg-amber-600',
    pillClass: 'bg-amber-50 text-amber-800',
    dotClass: 'bg-amber-500',
  },
  excused: {
    label: 'Excused',
    short: 'E',
    badgeClass: 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700',
    pillClass: 'bg-blue-50 text-blue-700',
    dotClass: 'bg-blue-500',
  },
};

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

/** Asks for confirmation before an action that would discard unsaved marks. */
export function confirmDiscard(dirty: boolean) {
  return !dirty || window.confirm('You have unsaved attendance marks. Discard them and continue?');
}

export function AttendanceSummary({
  counts,
  dirty,
}: {
  counts: AttendanceCounts;
  dirty?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold tabular-nums" aria-live="polite">
      <span className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-emerald-700">{counts.present} Present</span>
      <span className="rounded-lg bg-red-50 px-2.5 py-1.5 text-red-700">{counts.absent} Absent</span>
      <span className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-amber-800">{counts.late} Late</span>
      <span className="rounded-lg bg-blue-50 px-2.5 py-1.5 text-blue-700">{counts.excused} Excused</span>
      {dirty && <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-700">Unsaved changes</span>}
    </div>
  );
}

export function MarkAllPresentButton({
  onClick,
  disabled,
  label = 'Mark all present',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
    >
      <CheckCheck className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </button>
  );
}

export interface MobileBarAction {
  label: string;
  onClick: () => void;
  primary?: boolean;
  icon?: React.ReactNode;
}

/**
 * Sticky save bar pinned above the mobile bottom navigation so teachers never have to
 * scroll back to the top of a long register to save it.
 */
export function AttendanceMobileBar({
  counts,
  actions,
  disabled,
  statusLabel,
}: {
  counts: AttendanceCounts;
  actions: MobileBarAction[];
  disabled?: boolean;
  statusLabel?: string;
}) {
  useStickyBarOffset(true, 92);

  return (
    <>
      <div className="h-28 lg:hidden" aria-hidden="true" />
      <div className="no-print fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-3 py-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-xl flex-col gap-2">
          <p className="text-center text-[11px] font-semibold leading-tight text-slate-700 tabular-nums">
            <span className="text-emerald-700">{counts.present} P</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-red-700">{counts.absent} A</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-amber-700">{counts.late} L</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-blue-700">{counts.excused} E</span>
          </p>
          <div className="flex items-center gap-2">
            {actions.length === 0 && statusLabel && (
              <span className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {statusLabel}
              </span>
            )}
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                disabled={disabled}
                onClick={a.onClick}
                className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-50 ${
                  a.primary
                    ? 'bg-brand text-white hover:bg-brand-hover'
                    : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {a.icon}
                <span className="truncate">{a.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
