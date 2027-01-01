import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Mic, Square, Undo2 } from 'lucide-react';
import type { ScoreDraftCell } from '../../lib/scoreDrafts';
import {
  VOICE_NOTICE,
  listenOnce,
  markVoiceNoticeSeen,
  scoresFromSpeech,
  voiceErrorMessage,
  voiceNoticeSeen,
  voiceSupported,
  type Listening,
} from '../../lib/voiceInput';
import { Modal } from '../ui/Primitives';

type ScoreField = 'ca1' | 'ca2' | 'exam';

const FIELDS: Array<{ field: ScoreField; label: string; max: number }> = [
  { field: 'ca1', label: 'CA1', max: 20 },
  { field: 'ca2', label: 'CA2', max: 20 },
  { field: 'exam', label: 'Exam', max: 60 },
];

type Column = ScoreField | 'all';

const COLUMNS: Array<{ id: Column; label: string }> = [
  ...FIELDS.map((f) => ({ id: f.field, label: f.label })),
  { id: 'all', label: 'All three' },
];

interface VoiceScoreEntryProps {
  students: Array<{ id: string; first_name: string; last_name: string }>;
  drafts: Record<string, ScoreDraftCell>;
  onScore: (studentId: string, field: ScoreField, raw: string, max: number) => void;
}

/**
 * Goes down the class one student at a time while the teacher reads out marks. The app names
 * the student, so a misheard name can never put a mark on the wrong child.
 */
export function VoiceScoreEntry({ students, drafts, onScore }: VoiceScoreEntryProps) {
  const [open, setOpen] = useState(false);
  if (!voiceSupported() && !open) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-plain mb-3 w-full sm:w-auto"
      >
        <Mic className="h-5 w-5" />
        <span>Read out scores</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Read out scores" size="sm">
        <VoiceScoreSession students={students} drafts={drafts} onScore={onScore} onClose={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function VoiceScoreSession({ students, drafts, onScore, onClose }: VoiceScoreEntryProps & { onClose: () => void }) {
  const editable = useMemo(() => students.filter((s) => !drafts[s.id]?.locked), [drafts, students]);
  const fieldsFor = (column: Column) => FIELDS.filter((f) => column === 'all' || f.field === column);
  const isMissing = useCallback(
    (id: string, column: Column) => fieldsFor(column).some((f) => (drafts[id]?.[f.field] ?? null) === null),
    [drafts]
  );
  const firstMissing = (column: Column) => editable.find((s) => isMissing(s.id, column))?.id ?? null;

  const [column, setColumn] = useState<Column>(
    () => FIELDS.find((f) => editable.some((s) => isMissing(s.id, f.field)))?.field ?? 'ca1'
  );
  const [currentId, setCurrentId] = useState<string | null>(() => firstMissing(column));
  const [visited, setVisited] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState('');
  const [message, setMessage] = useState('');
  const [noticeSeen, setNoticeSeen] = useState(voiceNoticeSeen);
  const session = useRef<Listening | null>(null);

  const fields = fieldsFor(column);
  const current = editable.find((s) => s.id === currentId) || null;
  const previousId = visited[visited.length - 1];
  const previous = editable.find((s) => s.id === previousId) || null;
  const missingCount = editable.filter((s) => isMissing(s.id, column)).length;

  const stopListening = () => {
    session.current?.cancel();
    session.current = null;
    setListening(false);
    setHearing('');
  };

  useEffect(() => () => session.current?.cancel(), []);

  const nextAfter = (id: string) => {
    const from = editable.findIndex((s) => s.id === id);
    return editable.slice(from + 1).find((s) => isMissing(s.id, column))?.id ?? null;
  };

  const listenFor = (id: string) => {
    setCurrentId(id);
    setHearing('');
    setListening(true);
    session.current = listenOnce({
      onHearing: setHearing,
      onDone: (guesses) => {
        session.current = null;
        setListening(false);
        setHearing('');
        handlers.current.heard(id, guesses);
      },
      onError: (code) => {
        session.current = null;
        setListening(false);
        setMessage(voiceErrorMessage(code));
      },
    });
  };

  const goTo = (id: string | null, keepListening: boolean) => {
    if (id && keepListening) listenFor(id);
    else setCurrentId(id);
  };

  const heard = (id: string, guesses: string[]) => {
    const command = guesses[0].trim().toLowerCase().replace(/[.!]$/, '');
    if (command === 'skip' || command === 'next') {
      setMessage('');
      goTo(nextAfter(id), true);
      return;
    }
    const maxes = fields.map((f) => f.max);
    const scores = guesses.map((g) => scoresFromSpeech(g, maxes)).find(Boolean);
    if (!scores) {
      setMessage(
        `Heard “${guesses[0]}”. ${
          column === 'all'
            ? 'Say CA1, CA2, then exam, with a short pause between them.'
            : `Say one score from 0 to ${maxes[0]}.`
        }`
      );
      return;
    }
    setMessage('');
    fields.forEach((f, i) => onScore(id, f.field, String(scores[i]), f.max));
    setVisited((v) => [...v, id]);
    goTo(nextAfter(id), true);
  };

  // Speech arrives after later renders, so always use the newest drafts and column.
  const handlers = useRef({ heard });
  handlers.current = { heard };

  if (!noticeSeen) {
    return (
      <div className="space-y-4 text-base text-slate-700">
        <p>The app shows each student in turn. Read out the score, and it moves to the next one.</p>
        <p className="text-sm text-slate-600">{VOICE_NOTICE}</p>
        <button
          type="button"
          onClick={() => {
            markVoiceNoticeSeen();
            setNoticeSeen(true);
          }}
          className="btn-main w-full"
        >
          Continue
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Which score">
        {COLUMNS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={column === c.id}
            onClick={() => {
              stopListening();
              setColumn(c.id);
              setVisited([]);
              setMessage('');
              setCurrentId(firstMissing(c.id));
            }}
            className={`min-h-[44px] rounded-xl border px-1 text-sm font-bold ${
              column === c.id ? 'border-brand bg-brand text-white' : 'border-slate-400 bg-white text-slate-900'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {previous && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 py-1 pl-4 pr-1 text-sm text-emerald-900">
          <p className="min-w-0">
            {previous.first_name} {previous.last_name}:{' '}
            <strong className="tabular-nums">
              {fields
                .map((f) => `${column === 'all' ? `${f.label} ` : ''}${drafts[previous.id]?.[f.field] ?? 'none'}`)
                .join(', ')}
            </strong>
          </p>
          <button
            type="button"
            onClick={() => {
              stopListening();
              setMessage('');
              setVisited((v) => v.slice(0, -1));
              setCurrentId(previous.id);
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-3 font-bold hover:bg-emerald-100"
          >
            <Undo2 className="h-4 w-4" />
            <span>Redo</span>
          </button>
        </div>
      )}

      {current ? (
        <>
          <div className="text-center">
            <p className="text-2xl font-bold text-slate-900">
              {current.first_name} {current.last_name}
            </p>
            <p className="mt-1 text-sm text-slate-600 tabular-nums">
              {fields.map((f) => `${f.label} (${f.max}): ${drafts[current.id]?.[f.field] ?? 'none'}`).join(', ')}
            </p>
          </div>
          <button
            type="button"
            aria-pressed={listening}
            onClick={() => {
              if (listening) {
                stopListening();
                return;
              }
              setMessage('');
              listenFor(current.id);
            }}
            className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full text-white ${
              listening ? 'animate-pulse bg-red-600' : 'bg-brand hover:bg-brand-hover'
            }`}
            aria-label={listening ? 'Stop listening' : 'Start listening'}
          >
            {listening ? <Square className="h-7 w-7" /> : <Mic className="h-8 w-8" />}
          </button>
          <p aria-live="polite" className="min-h-[2.5rem] text-center text-base text-slate-700">
            {listening
              ? hearing || 'Listening. Read out the score, or say “skip”.'
              : message || 'Tap the microphone to start.'}
          </p>
        </>
      ) : (
        <div className="py-4 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
          <p className="mt-2 text-lg font-bold text-slate-900">
            {editable.length === 0
              ? 'These scores are already handed in'
              : missingCount > 0
              ? `${missingCount} student${missingCount === 1 ? '' : 's'} skipped`
              : 'Every student has this score'}
          </p>
          {missingCount > 0 && (
            <button
              type="button"
              onClick={() => setCurrentId(firstMissing(column))}
              className="btn-plain mt-3"
            >
              Go back to them
            </button>
          )}
        </div>
      )}

      <div className="flex gap-2">
        {current && (
          <button
            type="button"
            onClick={() => {
              const wasListening = listening;
              stopListening();
              setMessage('');
              goTo(nextAfter(current.id), wasListening);
            }}
            className="btn-plain flex-1"
          >
            Skip student
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="btn-plain flex-1"
        >
          Check the sheet
        </button>
      </div>
      <p className="text-center text-sm text-slate-600">Save the scores on the sheet when you finish.</p>
    </div>
  );
}
