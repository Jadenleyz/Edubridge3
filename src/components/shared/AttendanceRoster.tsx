import React, { useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, WifiOff } from 'lucide-react';
import type { Student } from '../../types/database';
import { Meter, PageBand, StickyAction, useIsDesktop } from '../layout/Band';
import { Avatar, SearchInput } from '../ui/Primitives';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { countMarks, type AttendanceStatus } from './AttendanceTools';

interface AttendanceRosterProps {
  students: Student[];
  marks: Record<string, AttendanceStatus>;
  notes: Record<string, string>;
  dirty: boolean;
  submitted: boolean;
  saving: boolean;
  onChangeMark: (studentId: string, next: AttendanceStatus) => void;
  onChangeNote: (studentId: string, note: string) => void;
  onMarkAllPresent: () => void;
  onSave: () => void;
  /** Shown once the attendance is saved, such as "Tell absent parents". */
  savedAction?: { label: string; onClick: () => void } | null;
  savedText?: string;
}

const LABELS: Record<AttendanceStatus, string> = { present: 'Here', absent: 'Absent', late: 'Late', excused: 'Excused' };
const LOOKS: Record<AttendanceStatus, string> = {
  present: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
  absent: 'bg-red-700 text-white',
  late: 'bg-amber-700 text-white',
  excused: 'bg-slate-600 text-white',
};
const AWAY: AttendanceStatus[] = ['absent', 'late', 'excused'];

/** One class for one day. Everyone starts as here, so only the others need a tap. */
export function AttendanceRoster({
  students,
  marks,
  notes,
  dirty,
  submitted,
  saving,
  onChangeMark,
  onChangeNote,
  onMarkAllPresent,
  onSave,
  savedAction,
  savedText = 'Attendance saved',
}: AttendanceRosterProps) {
  const desktop = useIsDesktop();
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyAway, setOnlyAway] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const total = students.length;
  const counts = countMarks(
    marks,
    students.map((s) => s.id)
  );
  const here = counts.present + counts.late;
  const notPresent = total - counts.present;
  const saved = submitted && !dirty;

  const visible = useMemo(() => {
    const words = query.trim().toLowerCase();
    return students.filter((st) => {
      if (onlyAway && (marks[st.id] || 'present') === 'present') return false;
      return !words || `${st.first_name} ${st.last_name} ${st.admission_number}`.toLowerCase().includes(words);
    });
  }, [students, marks, onlyAway, query]);

  const saveButton = (
    <button type="button" disabled={saving} onClick={onSave} className={btnMain}>
      <Check className="h-5 w-5" />
      {saving ? 'Saving...' : submitted ? 'Save changes' : 'Save attendance'}
    </button>
  );

  return (
    <div>
      <PageBand>
        <div className="flex items-end justify-between gap-4">
          <p aria-live="polite">
            <span className="font-display text-[30px] font-bold leading-none">{here}</span> of {total} here
          </p>
          <div className="text-right text-sm text-white/80">
            {[
              counts.absent && `${counts.absent} absent`,
              counts.late && `${counts.late} late`,
              counts.excused && `${counts.excused} excused`,
            ]
              .filter(Boolean)
              .join(', ')}
          </div>
        </div>
        <div className="mt-2.5">
          <Meter onBand label="Students here" value={here} max={total} />
        </div>
      </PageBand>

      {!online && (
        <div className="mb-4 flex items-start gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />
          <p>
            <strong>No internet.</strong> You can go on marking. It stays on this phone until you can save.
          </p>
        </div>
      )}

      {saved ? (
        <div role="status" className="mb-4 rounded-2xl bg-emerald-50 p-4 text-emerald-900">
          <p className="flex items-center gap-2 text-base font-bold">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
            {savedText}
          </p>
          <p className="mt-0.5 text-sm">Tap a student to correct a mistake.</p>
          {savedAction && (
            <button type="button" disabled={saving} onClick={savedAction.onClick} className={`${btnPlain} mt-3 w-full sm:w-auto`}>
              {savedAction.label}
            </button>
          )}
        </div>
      ) : (
        <p className="mb-3 text-sm text-slate-600">
          {submitted ? 'You have changes that are not saved yet.' : 'Everyone starts as here. Tap only the students who are not.'}
        </p>
      )}

      {total > 12 && (
        <div className="mb-1">
          <SearchInput wide value={query} onChange={setQuery} placeholder="Find a student" />
        </div>
      )}
      {(notPresent > 0 || onlyAway) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <button type="button" aria-pressed={onlyAway} onClick={() => setOnlyAway((v) => !v)} className={textLink}>
            {onlyAway ? 'Show everyone' : `Show only the ${notPresent} marked`}
          </button>
          {notPresent > 0 && (
            <button type="button" disabled={saving} onClick={onMarkAllPresent} className={textLink}>
              Mark all as here
            </button>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-600">{query ? 'No student matches your search.' : 'Everyone is here.'}</p>
      ) : (
        <ul className="divide-y divide-slate-200 lg:columns-2 lg:gap-12 lg:divide-y-0">
          {visible.map((st) => {
            const status = marks[st.id] || 'present';
            const away = status !== 'present';
            const name = `${st.first_name} ${st.last_name}`;
            const note = notes[st.id] || '';
            return (
              <li key={st.id} className="break-inside-avoid py-2.5 lg:border-b lg:border-slate-200">
                <div className="flex items-center gap-3">
                  <Avatar name={name} src={st.photo_url} />
                  <p className="min-w-0 flex-1 text-base font-bold">{name}</p>
                  <button
                    type="button"
                    disabled={saving}
                    aria-label={`${name}: ${LABELS[status]}. Tap to mark ${away ? 'here' : 'absent'}.`}
                    onClick={() => {
                      onChangeMark(st.id, away ? 'present' : 'absent');
                      if (noteFor === st.id) setNoteFor(null);
                    }}
                    className={`min-h-[44px] w-[96px] shrink-0 rounded-xl text-sm font-bold disabled:opacity-60 ${LOOKS[status]}`}
                  >
                    {LABELS[status]}
                  </button>
                </div>
                {away && (
                  <div className="mt-2.5 sm:pl-14">
                    <div role="radiogroup" aria-label={`Why ${name} is not marked here`} className="grid grid-cols-3 gap-2">
                      {AWAY.map((next) => (
                        <button
                          key={next}
                          type="button"
                          role="radio"
                          aria-checked={status === next}
                          disabled={saving}
                          onClick={() => status !== next && onChangeMark(st.id, next)}
                          className={`min-h-[46px] rounded-xl bg-white text-sm font-bold ${
                            status === next ? 'border-2 border-brand text-brand' : 'border border-slate-400 hover:bg-slate-50'
                          }`}
                        >
                          {LABELS[next]}
                        </button>
                      ))}
                    </div>
                    {noteFor === st.id ? (
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          autoFocus
                          maxLength={200}
                          value={note}
                          onChange={(e) => onChangeNote(st.id, e.target.value)}
                          placeholder="Such as: sick, parent called"
                          aria-label={`Reason for ${name}`}
                          className="field min-w-0 flex-1"
                        />
                        <button type="button" onClick={() => setNoteFor(null)} className={btnPlain}>
                          Done
                        </button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setNoteFor(st.id)} className={textLink}>
                        {note ? `Reason: ${note}` : 'Add a reason'}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!saved && (desktop ? <div className="sticky bottom-0 mt-6 flex justify-end border-t border-slate-200 bg-white py-4">{saveButton}</div> : <StickyAction>{saveButton}</StickyAction>)}
    </div>
  );
}
