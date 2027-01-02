import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  /** Answers for the next upserts, oldest first. */
  errors: [] as Array<{ code?: string; message: string } | null>,
  upserts: [] as Array<Array<Record<string, unknown>>>,
  onUpsert: null as (() => void) | null,
}));

vi.mock('../supabase', () => ({
  requireSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: 'teacher' } } } }) },
    from: () => {
      const read = { data: db.rows, error: null, status: 200 };
      const chain: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) => Promise.resolve(read).then(ok),
      };
      for (const m of ['select', 'in', 'eq', 'setHeader']) chain[m] = () => chain;
      chain.upsert = (rows: Array<Record<string, unknown>>) => ({
        select: async () => {
          db.upserts.push(rows);
          db.onUpsert?.();
          const error = db.errors.shift() || null;
          if (error) return { data: null, error, status: 400 };
          return { data: rows.map((r) => ({ student_id: r.student_id, updated_at: 'after' })), error: null, status: 200 };
        },
      });
      return chain;
    },
  }),
}));

// Node 20, which the checks run on, has no navigator.
vi.stubGlobal('navigator', { onLine: true });
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
});

import { keepSheet, planSend, preferMine, sendWaiting, waitingFor, type NewSheet, type WaitingSheet } from '../offline/outbox';
import { storeKey } from '../offline/offlineFetch';

const mark = (student_id: string, status: string) => ({
  school_id: 's',
  class_id: 'c',
  attendance_date: '2027-01-04',
  student_id,
  status,
  remarks: null,
  is_submitted: true,
});
const sheet = (rows: ReturnType<typeof mark>[], base: NewSheet['base'] = {}): NewSheet => ({
  id: 'attendance:c:2027-01-04',
  kind: 'attendance',
  userId: 'teacher',
  label: 'Attendance',
  names: {},
  rows,
  base,
});
const waiting = () => waitingFor('teacher', 'attendance:c:2027-01-04');

beforeEach(() => {
  kept.clear();
  db.rows = [];
  db.errors = [];
  db.upserts = [];
  db.onUpsert = null;
});

describe('sending what was saved without internet', () => {
  it('sends new rows and leaves nothing waiting', async () => {
    keepSheet(sheet([mark('a', 'present'), mark('b', 'absent')]));
    const result = await sendWaiting('teacher');
    expect(result.sent).toHaveLength(1);
    expect(db.upserts[0]).toHaveLength(2);
    expect(waiting()).toBeNull();
  });

  it('never replaces what someone else saved meanwhile, and still sends the rest', async () => {
    db.rows = [{ ...mark('a', 'absent'), updated_at: 'office' }];
    keepSheet(sheet([mark('a', 'present'), mark('b', 'late')], { a: null, b: null }));
    await sendWaiting('teacher');
    expect(db.upserts.flat().map((r) => r.student_id)).toEqual(['b']);
    expect(waiting()?.clashes).toEqual([{ studentId: 'a', mine: 'Here', theirs: 'Absent', final: true }]);

    await sendWaiting('teacher');
    expect(db.upserts).toHaveLength(1);
    preferMine(waiting()!);
    await sendWaiting('teacher');
    expect(db.upserts[1].map((r) => r.student_id)).toEqual(['a']);
    expect(waiting()).toBeNull();
  });

  it('asks when this device did not know what the school had', async () => {
    db.rows = [{ ...mark('a', 'absent'), updated_at: 'x' }];
    keepSheet(sheet([mark('a', 'present')]));
    await sendWaiting('teacher');
    expect(db.upserts).toHaveLength(0);
    expect(waiting()?.clashes).toHaveLength(1);
  });

  it('sends a correction to a row that has not changed since it was opened', async () => {
    db.rows = [{ ...mark('a', 'absent'), updated_at: 'x' }];
    keepSheet(sheet([mark('a', 'present')], { a: 'x' }));
    await sendWaiting('teacher');
    expect(db.upserts[0]).toHaveLength(1);
  });

  it('keeps everything when the connection drops, and knows its own rows later', async () => {
    db.errors = [{ code: 'OFFLINE', message: 'The internet dropped.' }];
    keepSheet(sheet([mark('a', 'absent')], { a: null }));
    await sendWaiting('teacher');
    expect(waiting()?.rows).toHaveLength(1);
    // It had arrived after all, and the teacher then changed their mind.
    db.rows = [{ ...mark('a', 'absent'), updated_at: 'mine' }];
    keepSheet(sheet([mark('a', 'late')], { a: null }));
    await sendWaiting('teacher');
    expect(db.upserts.at(-1)?.[0].status).toBe('late');
    expect(waiting()).toBeNull();
  });

  it('sends the good rows when the database refuses one', async () => {
    const no = { code: '42501', message: 'row-level security' };
    db.errors = [no, null, no];
    keepSheet(sheet([mark('a', 'present'), mark('b', 'absent')]));
    await sendWaiting('teacher');
    expect(waiting()?.rows.map((r) => r.student_id)).toEqual(['b']);
    expect(waiting()?.refused).toMatch(/school office/);
  });

  it('does not lose a change made while it is being sent', async () => {
    keepSheet(sheet([mark('a', 'present')], { a: null }));
    db.onUpsert = () => {
      db.onUpsert = null;
      db.rows = [{ ...mark('a', 'present'), updated_at: 'after' }];
      keepSheet(sheet([mark('a', 'absent')], { a: null }));
    };
    await sendWaiting('teacher');
    expect(db.upserts.map((u) => u[0].status)).toEqual(['present', 'absent']);
    expect(waiting()).toBeNull();
  });

  it('leaves another person’s work on a shared device alone', async () => {
    keepSheet({ ...sheet([mark('a', 'present')]), userId: 'someone-else' });
    await sendWaiting('teacher');
    expect(db.upserts).toHaveLength(0);
    expect(waitingFor('someone-else', 'attendance:c:2027-01-04')).not.toBeNull();
  });
});

describe('scores', () => {
  it('does not touch scores that were handed in since', () => {
    const row = { school_id: 's', class_id: 'c', student_id: 'a', ca1_score: 12, ca2_score: 0, exam_score: 0, is_submitted: false };
    const entry = { kind: 'scores', rows: [row], base: { a: 'x' }, tried: {} } as unknown as WaitingSheet;
    const there = { ...row, ca1_score: '10.00', updated_at: 'x', is_submitted: true };
    expect(planSend(entry, [there]).clashes).toHaveLength(1);
    expect(planSend(entry, [{ ...there, is_submitted: false }]).send).toHaveLength(1);
    expect(planSend(entry, [{ ...there, ca1_score: '12.00' }])).toEqual({ send: [], clashes: [] });
  });
});

describe('what is kept on the device', () => {
  const signedIn = new Headers({ authorization: `Bearer x.${btoa(JSON.stringify({ sub: 'u1' }))}.y` });
  const url = 'https://p.supabase.co/rest/v1/';
  it('keeps reads apart for each person and never keeps private tables or writes', () => {
    expect(storeKey('GET', `${url}students?select=*`, signedIn, undefined)).toMatch(/^u1 GET/);
    expect(storeKey('GET', `${url}students?select=*`, new Headers(), undefined)).toBeNull();
    expect(storeKey('GET', `${url}school_payment_settings?select=*`, signedIn, undefined)).toBeNull();
    expect(storeKey('POST', `${url}students`, signedIn, '{}')).toBeNull();
    expect(storeKey('POST', `${url}rpc/get_my_school_subscription`, signedIn, '{}')).not.toBeNull();
  });
});
