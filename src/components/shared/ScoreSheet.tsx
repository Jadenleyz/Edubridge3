import React, { useMemo, useState } from 'react';
import { calculateGrade } from '../../lib/formatters';
import { cellTotal, formatScoreInput, isScoreComplete, type ScoreDraftCell } from '../../lib/scoreDrafts';
import type { GradeBand, Student } from '../../types/database';
import { useIsDesktop } from '../layout/Band';

export type ScoreField = 'ca1' | 'ca2' | 'exam';
const FIELDS: Array<{ id: ScoreField; label: string; max: number }> = [
  { id: 'ca1', label: 'CA1', max: 20 },
  { id: 'ca2', label: 'CA2', max: 20 },
  { id: 'exam', label: 'Exam', max: 60 },
];
const EMPTY: ScoreDraftCell = { ca1: null, ca2: null, exam: null, locked: false };

/** One student per block on phones, one per line on a computer. Enter moves to the next box. */
export function ScoreSheet({
  students,
  drafts,
  tooHigh,
  gradingScale,
  onChange,
}: {
  students: Student[];
  drafts: Record<string, ScoreDraftCell>;
  /** What was typed in boxes that are over the limit, by `studentId:field`. */
  tooHigh: Record<string, string>;
  gradingScale?: GradeBand[];
  onChange: (studentId: string, field: ScoreField, raw: string, max: number) => void;
}) {
  const desktop = useIsDesktop();
  // The exact text in the box being typed in, so "7." is not cut short on the way to 7.5.
  const [typing, setTyping] = useState<{ key: string; raw: string } | null>(null);

  const move = (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    let next: [number, number] | null = null;
    if (e.key === 'Enter') next = desktop ? [row + 1, col] : col < 2 ? [row, col + 1] : [row + 1, 0];
    else if (e.key === 'ArrowDown') next = [row + 1, col];
    else if (e.key === 'ArrowUp') next = [row - 1, col];
    if (!next) return;
    e.preventDefault();
    const box = document.querySelector<HTMLInputElement>(`[data-score="${next[0]}-${next[1]}"]`);
    if (!box) {
      if (e.key === 'Enter') e.currentTarget.blur();
      return;
    }
    box.focus();
    box.select();
  };

  const rows = useMemo(
    () =>
      students.map((student) => {
        const cell = drafts[student.id] || EMPTY;
        const total = cellTotal(cell);
        const wrong = FIELDS.some((f) => tooHigh[`${student.id}:${f.id}`] !== undefined);
        const complete = isScoreComplete(cell) && !wrong;
        return { student, cell, total, wrong, complete, grade: total === null ? null : calculateGrade(total, gradingScale).grade };
      }),
    [drafts, gradingScale, students, tooHigh]
  );

  return (
    <div>
      <div className="hidden grid-cols-[minmax(0,1fr)_repeat(3,112px)_150px] gap-3 border-b-2 border-brand pb-2.5 text-sm font-bold lg:grid">
        <span>Student</span>
        {FIELDS.map((f) => (
          <span key={f.id} className="whitespace-nowrap text-center">
            {f.label}, out of {f.max}
          </span>
        ))}
        <span className="text-right">Total</span>
      </div>
      <ul className="divide-y divide-slate-200 lg:mb-4">
        {rows.map(({ student, cell, total, wrong, complete, grade }, row) => {
          const name = `${student.first_name} ${student.last_name}`;
          return (
            <li
              key={student.id}
              className="grid grid-cols-3 items-center gap-x-2.5 gap-y-1.5 py-3.5 lg:grid-cols-[minmax(0,1fr)_repeat(3,112px)_150px] lg:gap-3 lg:py-2"
            >
              <p className="col-span-2 truncate text-base font-bold lg:col-span-1">{name}</p>
              <p
                className={`text-right text-sm font-bold lg:order-last lg:text-[15px] ${
                  wrong ? 'text-red-700' : complete ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {wrong ? 'Too high' : complete ? `${total}, grade ${grade}` : total === null ? 'Not started' : 'Not finished'}
              </p>
              {FIELDS.map((f, col) => {
                const key = `${student.id}:${f.id}`;
                const typed = tooHigh[key];
                return (
                  <label key={f.id} className="block min-w-0">
                    <span className="mb-1 block whitespace-nowrap text-[13px] text-slate-600 lg:sr-only">
                      {f.label}, out of {f.max}
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      enterKeyHint={row === rows.length - 1 && col === 2 ? 'done' : 'next'}
                      disabled={cell.locked}
                      aria-label={`${name}, ${f.label}, out of ${f.max}`}
                      aria-invalid={typed !== undefined}
                      data-score={`${row}-${col}`}
                      value={typing?.key === key ? typing.raw : typed ?? formatScoreInput(cell[f.id])}
                      onBlur={() => setTyping(null)}
                      onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => move(e, row, col)}
                      onChange={(e) => {
                        const raw = e.target.value.replace(',', '.').replace(/[^\d.]/g, '');
                        setTyping({ key, raw });
                        onChange(student.id, f.id, raw, f.max);
                      }}
                      className={`h-12 w-full rounded-xl border bg-white px-2 text-center text-lg font-bold tabular-nums disabled:border-slate-200 disabled:bg-slate-100 disabled:opacity-100 ${
                        typed !== undefined ? 'border-2 border-red-700 text-red-700' : 'border-slate-400'
                      }`}
                    />
                  </label>
                );
              })}
              {wrong && (
                <p role="alert" className="col-span-3 text-sm font-semibold text-red-700 lg:order-last lg:col-span-5">
                  {FIELDS.filter((f) => tooHigh[`${student.id}:${f.id}`] !== undefined)
                    .map((f) => `${f.label} cannot be more than ${f.max}.`)
                    .join(' ')}{' '}
                  Check it.
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
