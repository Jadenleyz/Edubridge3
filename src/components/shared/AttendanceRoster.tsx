import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, MessageSquarePlus, Search, WifiOff } from 'lucide-react';
import type { Student } from '../../types/database';
import { Avatar } from '../ui/Primitives';
import {
  ATTENDANCE_CYCLE,
  ATTENDANCE_META,
  AttendanceMobileBar,
  MarkAllPresentButton,
  countMarks,
  type AttendanceCounts,
  type AttendanceStatus,
  type MobileBarAction,
} from './AttendanceTools';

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
  saveLabel?: string;
  /** Shown inside the "register saved" banner once the register is safe (e.g. Notify absent parents). */
  extraDesktopActions?: React.ReactNode;
  /** Fallback for the saved banner when no desktop actions are given. */
  extraMobileActions?: MobileBarAction[];
  statusLabel?: string;
}

type RosterFilter = 'all' | 'exceptions';

const SEGMENT_ACTIVE: Record<AttendanceStatus, string> = {
  present: 'bg-emerald-600 text-white shadow-sm',
  absent: 'bg-red-600 text-white shadow-sm',
  late: 'bg-amber-500 text-white shadow-sm',
  excused: 'bg-blue-600 text-white shadow-sm',
};

const SEGMENT_IDLE: Record<AttendanceStatus, string> = {
  present: 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800',
  absent: 'text-slate-600 hover:bg-red-50 hover:text-red-800',
  late: 'text-slate-600 hover:bg-amber-50 hover:text-amber-800',
  excused: 'text-slate-600 hover:bg-blue-50 hover:text-blue-800',
};

const BAR_COLOR: Record<AttendanceStatus, string> = {
  present: 'bg-emerald-500',
  absent: 'bg-red-500',
  late: 'bg-amber-400',
  excused: 'bg-blue-500',
};

function DistributionBar({ counts, total }: { counts: AttendanceCounts; total: number }) {
  if (total === 0) return null;
  return (
    <div
      className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100"
      role="img"
      aria-label={`${counts.present} present, ${counts.absent} absent, ${counts.late} late, ${counts.excused} excused`}
    >
      {ATTENDANCE_CYCLE.map((status) =>
        counts[status] > 0 ? (
          <div
            key={status}
            className={`${BAR_COLOR[status]} transition-[width] duration-300`}
            style={{ width: `${(counts[status] / total) * 100}%` }}
          />
        ) : null
      )}
    </div>
  );
}

function StatusSegments({
  name,
  value,
  disabled,
  onChange,
}: {
  name: string;
  value: AttendanceStatus;
  disabled?: boolean;
  onChange: (next: AttendanceStatus) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={`Attendance for ${name}`}
      className="grid w-full grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 sm:w-auto sm:min-w-[300px]"
    >
      {ATTENDANCE_CYCLE.map((status) => {
        const meta = ATTENDANCE_META[status];
        const selected = value === status;
        return (
          <button
            key={status}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={meta.label}
            disabled={disabled}
            onClick={() => {
              if (!selected) onChange(status);
            }}
            className={`min-h-[44px] rounded-lg px-1 text-xs font-bold transition active:scale-[0.97] disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
              selected ? SEGMENT_ACTIVE[status] : SEGMENT_IDLE[status]
            }`}
          >
            <span className="sm:hidden">{selected ? meta.label : meta.short}</span>
            <span className="hidden sm:inline">{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}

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
  saveLabel,
  extraDesktopActions,
  extraMobileActions = [],
  statusLabel,
}: AttendanceRosterProps) {
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RosterFilter>('all');
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const total = students.length;
  const counts = countMarks(
    marks,
    students.map((s) => s.id)
  );
  const exceptions = total - counts.present;
  // Once the register is safely saved there is nothing left to press at the bottom.
  const isSafe = submitted && !dirty;
  const needsSave = !isSafe;
  const resolvedSaveLabel = saveLabel || (submitted ? 'Update register' : 'Save attendance');
  const showSearch = total > 12;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((st) => {
      if (filter === 'exceptions' && (marks[st.id] || 'present') === 'present') return false;
      if (!q) return true;
      return `${st.first_name} ${st.last_name} ${st.admission_number}`.toLowerCase().includes(q);
    });
  }, [students, marks, filter, query]);

  const savedActions =
    extraDesktopActions ||
    (extraMobileActions.length > 0 ? (
      <>
        {extraMobileActions.map((a) => (
          <button
            key={a.label}
            type="button"
            disabled={saving}
            onClick={a.onClick}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
          >
            {a.icon}
            <span>{a.label}</span>
          </button>
        ))}
      </>
    ) : null);

  return (
    <div className="space-y-3">
      {!online && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">You are offline</p>
            <p className="text-amber-900/90">
              Keep marking. Your changes stay on this device and can be saved when your connection returns.
            </p>
          </div>
        </div>
      )}

      {isSafe && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-3 text-xs text-emerald-950"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {statusLabel || 'Register saved'}. Change any status below if you need to correct it.
          </span>
          {savedActions && <div className="flex flex-wrap items-center gap-2">{savedActions}</div>}
        </div>
      )}

      {/* Summary: what the register looks like right now */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-2xl font-bold leading-none text-slate-900 tabular-nums">
              {counts.present}
              <span className="text-sm font-medium text-slate-500"> of {total} present</span>
            </p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium tabular-nums" aria-live="polite">
              <span className="text-red-700">{counts.absent} absent</span>
              <span className="text-amber-700">{counts.late} late</span>
              <span className="text-blue-700">{counts.excused} excused</span>
              {dirty && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700">Unsaved changes</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {exceptions > 0 && !saving && (
              <MarkAllPresentButton onClick={onMarkAllPresent} disabled={saving} label="Reset all to present" />
            )}
            {needsSave && (
              <button
                type="button"
                disabled={saving}
                onClick={onSave}
                className="hidden min-h-[42px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50 lg:inline-flex"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{saving ? 'Saving...' : resolvedSaveLabel}</span>
              </button>
            )}
          </div>
        </div>
        <DistributionBar counts={counts} total={total} />
      </div>

      {/* Find a child fast, or review only the exceptions */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {showSearch && (
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a student"
              aria-label="Find a student"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            />
          </div>
        )}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-auto sm:min-w-[260px]" role="tablist" aria-label="Filter register">
          {(
            [
              { id: 'all', label: `Everyone (${total})` },
              { id: 'exceptions', label: `Not present (${exceptions})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold transition ${
                filter === f.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {!submitted && !dirty && (
        <p className="px-1 text-[11px] text-slate-500">
          Everyone starts as <strong>Present</strong>. Only tap the children who are not.
        </p>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {visible.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-slate-500">
            {filter === 'exceptions' && !query ? 'Everyone is present.' : 'No student matches your search.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((st) => {
              const status = marks[st.id] || 'present';
              const noteText = notes[st.id] || '';
              const noteOpen = openNoteId === st.id;
              const fullName = `${st.first_name} ${st.last_name}`;
              const away = status !== 'present';
              return (
                <li key={st.id} className={`px-3.5 py-3 sm:px-4 ${away ? 'bg-slate-50/60' : ''}`}>
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={fullName} src={st.photo_url} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900">{fullName}</p>
                        <p className="truncate font-mono text-[11px] text-slate-500">{st.admission_number}</p>
                      </div>
                      {away && (
                        <button
                          type="button"
                          aria-label={`Add reason for ${fullName}`}
                          aria-expanded={noteOpen}
                          onClick={() => setOpenNoteId(noteOpen ? null : st.id)}
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition sm:hidden ${
                            noteText || noteOpen
                              ? 'border-brand/40 bg-blue-50 text-brand'
                              : 'border-slate-200 bg-white text-slate-500'
                          }`}
                        >
                          <MessageSquarePlus className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <StatusSegments
                      name={fullName}
                      value={status}
                      disabled={saving}
                      onChange={(next) => {
                        onChangeMark(st.id, next);
                        if (next === 'present' && noteOpen) setOpenNoteId(null);
                      }}
                    />

                    {away && (
                      <button
                        type="button"
                        aria-label={`Add reason for ${fullName}`}
                        aria-expanded={noteOpen}
                        onClick={() => setOpenNoteId(noteOpen ? null : st.id)}
                        className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition sm:flex ${
                          noteText || noteOpen
                            ? 'border-brand/40 bg-blue-50 text-brand'
                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        <MessageSquarePlus className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {away && noteText && !noteOpen && (
                    <p className="mt-1.5 truncate pl-11 text-[11px] text-slate-600">Reason: {noteText}</p>
                  )}

                  {away && noteOpen && (
                    <div className="mt-2.5 flex items-center gap-2 sm:pl-11">
                      <input
                        type="text"
                        autoFocus
                        maxLength={200}
                        value={noteText}
                        onChange={(e) => onChangeNote(st.id, e.target.value)}
                        placeholder="Reason (e.g. sick, parent called, clinic)"
                        aria-label={`Reason for ${fullName}`}
                        className="min-h-[40px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
                      />
                      <button
                        type="button"
                        onClick={() => setOpenNoteId(null)}
                        className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                      >
                        Done
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bottom save bar exists only while there is something to save */}
      {needsSave && (
        <AttendanceMobileBar
          counts={counts}
          disabled={saving}
          actions={[
            {
              label: saving ? 'Saving...' : resolvedSaveLabel,
              onClick: onSave,
              primary: true,
            },
          ]}
        />
      )}
    </div>
  );
}
