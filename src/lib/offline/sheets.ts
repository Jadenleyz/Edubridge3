import type { AttendanceRecord, StudentScore } from '../../types/database';
import { requireSupabase } from '../supabase';
import { isOffline, netState } from './net';
import { SAVED_COPY } from './offlineFetch';
import type { Base } from './outbox';

export interface LoadedSheet<T> {
  rows: T[];
  base: Base;
  /** False when this device does not know what the database has. */
  known: boolean;
  /** True when the rows came straight from the database. */
  live: boolean;
}

const attendanceQuery = (schoolId: string, classId: string, date: string) =>
  requireSupabase()
    .from('attendance')
    .select('*')
    .eq('school_id', schoolId)
    .eq('class_id', classId)
    .eq('attendance_date', date);

const scoresQuery = (schoolId: string, examId: string, classId: string, subjectId: string) =>
  requireSupabase()
    .from('student_scores')
    .select('*')
    .eq('school_id', schoolId)
    .eq('examination_id', examId)
    .eq('class_id', classId)
    .eq('subject_id', subjectId);

function toSheet<T extends { student_id: string; updated_at?: string | null }>(
  res: { data: unknown; error: unknown; statusText: string },
  studentIds: string[]
): LoadedSheet<T> {
  const rows = (res.data as T[]) || [];
  const known = !res.error;
  const base: Base = {};
  if (known) {
    studentIds.forEach((id) => (base[id] = null));
    rows.forEach((r) => (base[r.student_id] = r.updated_at ?? null));
  }
  return { rows, base, known, live: known && res.statusText !== SAVED_COPY };
}

export const loadAttendanceSheet = async (schoolId: string, classId: string, date: string, studentIds: string[]) =>
  toSheet<AttendanceRecord>(await attendanceQuery(schoolId, classId, date), studentIds);

export const loadScoreRows = async (schoolId: string, examId: string, classId: string, subjectId: string, studentIds: string[]) =>
  toSheet<StudentScore>(await scoresQuery(schoolId, examId, classId, subjectId), studentIds);

/** Asks for the sheet a row belongs to again, which also renews the copy on this device. */
export function refreshSheet(row: { school_id: string; class_id: string; [column: string]: unknown }): Promise<unknown> {
  const query = row.attendance_date
    ? attendanceQuery(row.school_id, row.class_id, String(row.attendance_date))
    : scoresQuery(row.school_id, String(row.examination_id), row.class_id, String(row.subject_id));
  return Promise.resolve(query).catch(() => undefined);
}

/** Save straight to the database only when it is reachable and the page showed what it has now. */
export const canSaveDirectly = (sheet: { live: boolean } | null) => !isOffline() && !netState().slow && Boolean(sheet?.live);

const WARM_EVERY_MS = 4 * 3600_000;
const MAX_SCORE_SHEETS = 12;

/**
 * Brings a teacher's sheets and week onto the device while there is internet, so they open
 * tomorrow morning without it. One at a time, and at most every few hours.
 */
export async function keepTeacherPages(input: {
  schoolId: string;
  teacherId: string;
  date: string;
  classIds: string[];
  scoreSheets: Array<{ examId: string; classId: string; subjectId: string }>;
}): Promise<void> {
  const key = `edubridge:kept-pages:${input.schoolId}:${input.teacherId}`;
  try {
    if (Date.now() - Number(localStorage.getItem(key) || 0) < WARM_EVERY_MS) return;
  } catch {
    return;
  }
  const jobs: Array<() => PromiseLike<{ error: unknown }>> = [
    ...[1, 2, 3, 4, 5].map((day) => () => lessonsQuery(input.schoolId, input.teacherId, day)),
    ...input.classIds.map((id) => () => attendanceQuery(input.schoolId, id, input.date)),
    ...input.scoreSheets
      .slice(0, MAX_SCORE_SHEETS)
      .map((s) => () => scoresQuery(input.schoolId, s.examId, s.classId, s.subjectId)),
  ];
  for (const job of jobs) {
    if (isOffline()) return;
    const { error } = await job();
    if (error) return;
  }
  try {
    localStorage.setItem(key, String(Date.now()));
  } catch {
    // It only means the pages are fetched again next time.
  }
}

/** A teacher's own lessons on one weekday. */
export const lessonsQuery = (schoolId: string, teacherId: string, day: number) =>
  requireSupabase()
    .from('timetable_slots')
    .select('*, class:classes(id, name, arm), subject:subjects(id, name, code)')
    .eq('school_id', schoolId)
    .eq('teacher_id', teacherId)
    .eq('day_of_week', day)
    .order('period_index');
