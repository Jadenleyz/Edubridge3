import type { FixedSlot, TimetableConfig } from '../types/database';
import { requireSupabase } from './supabase';

export type { FixedSlot, TimetableConfig };

export interface Break {
  after: number;
  minutes: number;
}

export interface Schedule {
  start: string;
  length: number;
  count: number;
  fridayCount: number;
  breaks: Break[];
  days: number[];
  fixedSlots: FixedSlot[];
}

export interface Period {
  index: number;
  label: string;
  start: string;
  end: string;
}

export const ALL_WEEK_DAYS = [
  { day: 1, label: 'Monday', short: 'Mon' },
  { day: 2, label: 'Tuesday', short: 'Tue' },
  { day: 3, label: 'Wednesday', short: 'Wed' },
  { day: 4, label: 'Thursday', short: 'Thu' },
  { day: 5, label: 'Friday', short: 'Fri' },
] as const;

export const DEFAULT_FIXED_SLOTS: FixedSlot[] = [
  { id: 'devotion', name: 'Devotion', start: '07:45', end: '08:00', days: [1, 2, 3, 4, 5] },
  { id: 'short-break', name: 'Short Break', start: '10:15', end: '10:35', days: [1, 2, 3, 4, 5] },
  { id: 'lunch-break', name: 'Lunch Break', start: '12:50', end: '13:20', days: [1, 2, 3, 4, 5] },
];

export const DEFAULT_SCHEDULE: Schedule = {
  start: '08:00',
  length: 45,
  count: 8,
  fridayCount: 8,
  breaks: [
    { after: 3, minutes: 20 },
    { after: 6, minutes: 30 },
  ],
  days: [1, 2, 3, 4, 5],
  fixedSlots: DEFAULT_FIXED_SLOTS,
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const addMinutes = (t: string, m: number) => toTime(toMin(t) + m);
export const timeToMinutes = toMin;

export function buildPeriods(s: Schedule): Period[] {
  let clock = toMin(s.start);
  return Array.from({ length: s.count }, (_, i) => {
    const period = {
      index: i + 1,
      label: `Period ${i + 1}`,
      start: toTime(clock),
      end: toTime(clock + s.length),
    };
    clock += s.length + s.breaks.filter((b) => b.after === i + 1).reduce((n, b) => n + b.minutes, 0);
    return period;
  });
}

/** Saved lesson times win, so every user sees the published day structure. */
export function periodsFor(
  schedule: Schedule,
  slots: Array<{ period_index: number; start_time: string; end_time: string }>
): Period[] {
  const base = buildPeriods(schedule);
  if (!slots.length) return base;
  const max = Math.max(...slots.map((s) => s.period_index));
  const all = buildPeriods({ ...schedule, count: Math.max(max, 1) });
  return all.map((p) => {
    const hit = slots.find((s) => s.period_index === p.index);
    return hit ? { ...p, start: hit.start_time.slice(0, 5), end: hit.end_time.slice(0, 5) } : p;
  });
}

export function normalizeScheduleConfig(raw?: TimetableConfig | null): Schedule {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SCHEDULE, fixedSlots: DEFAULT_FIXED_SLOTS.map((f) => ({ ...f, days: [...f.days] })) };
  const days =
    Array.isArray(raw.days) && raw.days.length > 0
      ? Array.from(new Set(raw.days.map(Number).filter((d) => d >= 1 && d <= 5))).sort()
      : [...DEFAULT_SCHEDULE.days];
  const breaks =
    Array.isArray(raw.breaks) && raw.breaks.length >= 0
      ? raw.breaks.map((b) => ({
          after: Math.max(1, Math.min(11, Number(b.after) || 1)),
          minutes: Math.max(1, Math.min(90, Number(b.minutes) || 15)),
        }))
      : DEFAULT_SCHEDULE.breaks;
  const fixedSlots = Array.isArray(raw.fixedSlots)
    ? raw.fixedSlots
        .filter((f) => f && typeof f.name === 'string' && f.start && f.end)
        .map((f, idx) => ({
          id: f.id || `fixed-${idx + 1}`,
          name: f.name.trim(),
          start: f.start.slice(0, 5),
          end: f.end.slice(0, 5),
          days:
            Array.isArray(f.days) && f.days.length > 0
              ? Array.from(new Set(f.days.map(Number).filter((d) => d >= 1 && d <= 5))).sort()
              : [1, 2, 3, 4, 5],
        }))
    : DEFAULT_FIXED_SLOTS.map((f) => ({ ...f, days: [...f.days] }));

  return {
    start: typeof raw.start === 'string' && raw.start ? raw.start.slice(0, 5) : DEFAULT_SCHEDULE.start,
    length: Math.max(1, Math.min(120, Number(raw.length) || DEFAULT_SCHEDULE.length)),
    count: Math.max(1, Math.min(12, Number(raw.count) || DEFAULT_SCHEDULE.count)),
    fridayCount: Math.max(
      1,
      Math.min(
        Math.max(1, Math.min(12, Number(raw.count) || DEFAULT_SCHEDULE.count)),
        Number(raw.fridayCount) || Number(raw.count) || DEFAULT_SCHEDULE.fridayCount
      )
    ),
    breaks,
    days: days.length > 0 ? days : [1, 2, 3, 4, 5],
    fixedSlots,
  };
}

export function toTimetableConfig(s: Schedule): TimetableConfig {
  return {
    days: s.days,
    start: s.start,
    length: s.length,
    count: s.count,
    fridayCount: s.fridayCount,
    breaks: s.breaks,
    fixedSlots: s.fixedSlots,
  };
}

const key = (id: string) => `edubridge:schedule:${id}`;

export function loadSchedule(id: string): Schedule {
  try {
    const raw = JSON.parse(localStorage.getItem(key(id)) || '{}') as TimetableConfig;
    return normalizeScheduleConfig(raw);
  } catch {
    return normalizeScheduleConfig(null);
  }
}

export function saveSchedule(id: string, s: Schedule) {
  try {
    localStorage.setItem(key(id), JSON.stringify(toTimetableConfig(s)));
  } catch {
    /* storage unavailable */
  }
}

export function loadSchoolSchedule(schoolId: string, settingsConfig?: TimetableConfig | null): Schedule {
  if (settingsConfig && Object.keys(settingsConfig).length > 0) {
    return normalizeScheduleConfig(settingsConfig);
  }
  return loadSchedule(schoolId);
}

export async function saveSchoolSchedule(schoolId: string, s: Schedule): Promise<void> {
  const cfg = toTimetableConfig(s);
  saveSchedule(schoolId, s);
  const sb = requireSupabase();
  const { error } = await sb
    .from('school_settings')
    .update({ timetable_config: cfg })
    .eq('school_id', schoolId);
  if (error) throw error;
}
