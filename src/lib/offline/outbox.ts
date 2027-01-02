/**
 * Attendance and scores saved without internet. They wait on this device and are sent when the
 * connection returns. Before sending, each row is compared with the database, so something another
 * person saved in the meantime is never overwritten without asking.
 */
import { requireSupabase } from '../supabase';
import { LIVE_HEADER, isOfflineError } from './offlineFetch';
import { refreshSheet } from './sheets';

export type SheetKind = 'attendance' | 'scores';

export interface SheetRow {
  school_id: string;
  student_id: string;
  class_id: string;
  [column: string]: unknown;
}

/** When each row was last changed as far as this device knew. Null: it knew there was no row. */
export type Base = Record<string, string | null>;

export interface Clash {
  studentId: string;
  mine: string;
  theirs: string;
  /** Already handed in, so a teacher can no longer change it. */
  final: boolean;
}

export interface WaitingSheet {
  id: string;
  kind: SheetKind;
  userId: string;
  /** What the person sees, such as "Attendance, JSS 1 A, 5 Jan". */
  label: string;
  names: Record<string, string>;
  rows: SheetRow[];
  /** A student who is not listed: this device did not know whether there was a row. */
  base: Base;
  /** What was last tried for each student, in case it arrived but the answer did not. */
  tried: Record<string, string>;
  savedAt: number;
  rev: string;
  force?: boolean;
  clashes?: Clash[];
  /** Why the database said no. */
  refused?: string;
}

export interface ServerRow {
  student_id: string;
  updated_at: string;
  is_submitted?: boolean | null;
  [column: string]: unknown;
}

const KEY = 'edubridge:outbox';

const TABLES = {
  attendance: {
    table: 'attendance',
    conflict: 'student_id,attendance_date',
    match: ['school_id', 'attendance_date'],
    compare: ['status', 'remarks'],
  },
  scores: {
    table: 'student_scores',
    conflict: 'examination_id,student_id,subject_id',
    match: ['school_id', 'examination_id', 'subject_id'],
    compare: ['ca1_score', 'ca2_score', 'exam_score'],
  },
} as const;

export const attendanceId = (classId: string, date: string) => `attendance:${classId}:${date}`;
export const scoresId = (examId: string, classId: string, subjectId: string) => `scores:${examId}:${classId}:${subjectId}`;

// ---- Kept list ----

let cache: { raw: string | null; list: WaitingSheet[] } = { raw: null, list: [] };
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

function all(): WaitingSheet[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return cache.list;
  }
  if (raw !== cache.raw) {
    try {
      const list = JSON.parse(raw || '[]') as WaitingSheet[];
      cache = { raw, list: Array.isArray(list) ? list : [] };
    } catch {
      cache = { raw, list: [] };
    }
  }
  return cache.list;
}

/** False when the device has no room, so nothing may be called saved. */
function store(list: WaitingSheet[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    return false;
  }
  changed();
  return true;
}

export const waitingSheets = all;

export function subscribeOutbox(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

const mine = (entry: WaitingSheet, userId: string) => entry.userId === userId;
export const waitingFor = (userId: string | undefined, id: string) =>
  userId ? all().find((e) => e.id === id && mine(e, userId)) || null : null;

const newRev = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const rowValue = (kind: SheetKind, row: Record<string, unknown>): string =>
  TABLES[kind].compare
    .map((c) => (kind === 'scores' ? String(Number(row[c] ?? 0)) : String(row[c] ?? '').trim()))
    .join('|');

export type NewSheet = Pick<WaitingSheet, 'id' | 'kind' | 'userId' | 'label' | 'names' | 'rows' | 'base'> & {
  /** These rows were already tried straight away and the connection dropped. */
  alreadyTried?: boolean;
};

/** Keeps a sheet until it can be sent. Saving the same sheet again replaces the one that is waiting. */
export function keepSheet({ alreadyTried, ...sheet }: NewSheet): boolean {
  const list = all();
  const before = list.find((e) => e.id === sheet.id && e.userId === sheet.userId);
  const rest = list.filter((e) => e !== before);
  if (sheet.rows.length === 0) return store(rest);
  const tried = { ...before?.tried };
  if (alreadyTried) sheet.rows.forEach((r) => (tried[r.student_id] = rowValue(sheet.kind, r)));
  const kept = store([
    ...rest,
    {
      ...sheet,
      // What the device knew when the first change was made still counts.
      base: { ...sheet.base, ...before?.base },
      tried,
      savedAt: Date.now(),
      rev: newRev(),
    },
  ]);
  // Ask the browser not to clear this site's data when space runs low.
  if (kept) void navigator.storage?.persist?.().catch(() => undefined);
  return kept;
}

const sameEntry = (a: WaitingSheet, b: WaitingSheet) => a.id === b.id && a.userId === b.userId;
const replaceEntry = (entry: WaitingSheet, next: WaitingSheet | null) =>
  store(all().flatMap((e) => (sameEntry(e, entry) ? (next ? [next] : []) : [e])));

export const dropSheet = (entry: WaitingSheet) => replaceEntry(entry, null);

/** The person looked at both and wants theirs to count. */
export const preferMine = (entry: WaitingSheet) =>
  replaceEntry(entry, { ...entry, force: true, clashes: undefined, refused: undefined, rev: newRev() });

// ---- Sending ----

const STATUS: Record<string, string> = { present: 'Here', absent: 'Absent', late: 'Late', excused: 'Excused' };
function words(kind: SheetKind, row: Record<string, unknown>): string {
  if (kind === 'scores') return `CA1 ${Number(row.ca1_score ?? 0)}, CA2 ${Number(row.ca2_score ?? 0)}, Exam ${Number(row.exam_score ?? 0)}`;
  const status = STATUS[String(row.status)] || String(row.status);
  return row.remarks ? `${status} (${row.remarks})` : status;
}

/** Decides what may be sent, by comparing what is waiting with what the database has now. */
export function planSend(entry: WaitingSheet, server: ServerRow[]): { send: SheetRow[]; clashes: Clash[] } {
  const byStudent = new Map(server.map((r) => [r.student_id, r]));
  const send: SheetRow[] = [];
  const clashes: Clash[] = [];
  for (const row of entry.rows) {
    const there = byStudent.get(row.student_id);
    if (!there) {
      send.push(row);
      continue;
    }
    const theirs = rowValue(entry.kind, there);
    if (theirs === rowValue(entry.kind, row)) continue;
    const untouched = entry.base[row.student_id] === there.updated_at || entry.tried[row.student_id] === theirs;
    // Scores that were handed in since are final, even if this device saw the same numbers before.
    const handedIn = entry.kind === 'scores' && there.is_submitted === true && row.is_submitted === false;
    if (entry.force || (untouched && !handedIn)) send.push(row);
    else clashes.push({ studentId: row.student_id, mine: words(entry.kind, row), theirs: words(entry.kind, there), final: there.is_submitted === true });
  }
  return { send, clashes };
}

export interface SendResult {
  sent: WaitingSheet[];
  needLook: number;
}

interface DbError {
  code?: string;
  message: string;
}

/** Worth trying again later: no internet, an expired sign-in or a busy database. */
const temporary = (error: DbError, status: number) =>
  isOfflineError(error) || status === 401 || status === 408 || status === 429 || status >= 500 || /^PGRST3/.test(error.code || '');

function why(kind: SheetKind, error: DbError): string {
  if (error.code === '42501') {
    return kind === 'scores'
      ? 'These scores were already handed in, or saving is paused for the school. Ask the school office.'
      : 'This attendance was already saved, or saving is paused for the school. Ask the school office to correct it.';
  }
  if (error.code === '23503') return 'The student, class or exam is no longer in the school’s list.';
  return error.message;
}

/** `look`: the person has to decide something. `later`: try again another time. `again`: it was changed meanwhile. */
type Outcome = 'sent' | 'look' | 'later' | 'again';

async function sendOne(entry: WaitingSheet): Promise<Outcome> {
  const sb = requireSupabase();
  const spec = TABLES[entry.kind];
  const first = entry.rows[0] as Record<string, unknown>;
  const ids = entry.rows.map((r) => r.student_id);

  const server: ServerRow[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    let query = sb.from(spec.table).select('*').in('student_id', ids.slice(i, i + 100));
    for (const column of spec.match) query = query.eq(column, first[column] as string);
    const { data, error, status } = await query.setHeader(LIVE_HEADER, '1');
    if (error) return temporary(error, status) ? 'later' : finish(entry, entry.rows, [], why(entry.kind, error));
    server.push(...((data as ServerRow[]) || []));
  }

  const { send, clashes } = planSend(entry, server);
  const clashing = new Set(clashes.map((c) => c.studentId));
  const left = entry.rows.filter((r) => clashing.has(r.student_id));
  if (send.length === 0) return finish(entry, left, clashes);

  const tried = { ...entry.tried };
  send.forEach((r) => (tried[r.student_id] = rowValue(entry.kind, r)));
  const current = all().find((e) => sameEntry(e, entry));
  if (!current || current.rev !== entry.rev) return 'again';
  replaceEntry(entry, { ...entry, tried });

  const put = (rows: SheetRow[]) =>
    sb.from(spec.table).upsert(rows, { onConflict: spec.conflict }).select('student_id, updated_at');
  const saved: Array<{ student_id: string; updated_at: string }> = [];
  const { data, error, status } = await put(send);
  if (!error) {
    saved.push(...((data as typeof saved) || []));
    return finish({ ...entry, tried }, left, clashes, undefined, saved);
  }
  if (temporary(error, status)) return 'later';

  // One bad row stops them all, so find out which ones the database accepts.
  let reason = why(entry.kind, error);
  const refused: SheetRow[] = [];
  for (const row of send.length > 1 ? send : []) {
    const one = await put([row]);
    if (one.error) {
      if (temporary(one.error, one.status)) return 'later';
      reason = why(entry.kind, one.error);
      refused.push(row);
    } else saved.push(...((one.data as typeof saved) || []));
  }
  return finish({ ...entry, tried }, [...left, ...(send.length > 1 ? refused : send)], clashes, reason, saved);
}

function finish(
  entry: WaitingSheet,
  left: SheetRow[],
  clashes: Clash[],
  refused?: string,
  saved: Array<{ student_id: string; updated_at: string }> = []
): Outcome {
  // The copy kept for reading offline is from before this was sent.
  if (saved.length > 0) void refreshSheet(entry.rows[0]);
  const current = all().find((e) => sameEntry(e, entry));
  if (!current) return 'sent';
  const base = { ...current.base, ...Object.fromEntries(saved.map((r) => [r.student_id, r.updated_at])) };
  if (current.rev !== entry.rev) {
    // Changed again while this was being sent: the newer version goes next.
    replaceEntry(current, { ...current, base });
    return 'again';
  }
  if (left.length === 0) {
    replaceEntry(current, null);
    return 'sent';
  }
  replaceEntry(current, {
    ...entry,
    rows: left,
    base,
    force: undefined,
    clashes: clashes.length ? clashes : undefined,
    refused: refused && left.length > clashes.length ? refused : undefined,
  });
  return 'look';
}

export const needsLook = (entry: WaitingSheet) => Boolean(entry.clashes?.length || entry.refused);

let sending: Promise<SendResult> | null = null;

/** Sends everything that is waiting for this person. Safe to call at any time. */
export function sendWaiting(userId: string): Promise<SendResult> {
  sending ??= (async () => {
    const work = async (): Promise<SendResult> => {
      const result: SendResult = { sent: [], needLook: 0 };
      const { data } = await requireSupabase().auth.getSession();
      if (data.session?.user.id !== userId) return result;
      for (const entry of all().filter((e) => mine(e, userId) && !needsLook(e))) {
        let outcome = await sendOne(entry);
        for (let tries = 0; outcome === 'again' && tries < 3; tries += 1) {
          const newer = all().find((e) => sameEntry(e, entry));
          outcome = newer ? await sendOne(newer) : 'sent';
        }
        if (outcome === 'sent') result.sent.push(entry);
        else if (outcome === 'look') result.needLook += 1;
      }
      return result;
    };
    // Two open tabs must not send the same sheet at once.
    return navigator.locks ? navigator.locks.request('edubridge-outbox', work) : work();
  })().finally(() => {
    sending = null;
  }) as Promise<SendResult>;
  return sending;
}
