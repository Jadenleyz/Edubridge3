import { useEffect, useState } from 'react';
import { Award, CalendarCheck, Check, CheckCircle2, Download, NotebookPen } from 'lucide-react';
import { displayHomeworkTitle, formatAverage, formatDueChip, formatScore } from '../../lib/formatters';
import type { Assignment, AssignmentSubmission, AttendanceRecord, ReportCard, Student, StudentScore } from '../../types/database';
import { Meter, PageBand, StickyAction } from '../layout/Band';
import { isHere } from '../shared/AttendanceTools';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { Chips } from '../ui/Chips';
import { ExportButton } from '../ui/ExportButton';
import { List, ListRow } from '../ui/ListRow';
import { Avatar, EmptyState, PageHeader } from '../ui/Primitives';

const nameOf = (s: Student) => `${s.first_name} ${s.last_name}`;
const classOf = (s: Student) => (s.class ? `${s.class.name} ${s.class.arm}`.trim() : s.admission_number);

/** With "All children" chosen: one line for each child, which opens that child's page. */
export function ChooseChild({
  title,
  kids,
  side,
  onOpen,
}: {
  title: string;
  kids: Student[];
  side: (kid: Student) => string;
  onOpen: (id: string) => void;
}) {
  return (
    <div>
      <PageHeader title={title} subtitle="All children" barActions={null} />
      <List columns>
        {kids.map((kid) => (
          <ListRow
            key={kid.id}
            lead={<Avatar name={nameOf(kid)} src={kid.photo_url} />}
            title={nameOf(kid)}
            detail={classOf(kid)}
            side={side(kid)}
            onClick={() => onOpen(kid.id)}
          />
        ))}
      </List>
    </div>
  );
}

const place = (n: number) => {
  const end = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
  return `${n}${end}`;
};

export function ChildResults({
  child,
  cards,
  scores,
  openCardId,
  showRankings,
  downloadingId,
  onSeen,
  onFull,
  onDownload,
}: {
  child: Student;
  cards: ReportCard[];
  scores: StudentScore[];
  openCardId: string | null;
  showRankings: boolean;
  downloadingId: string | null;
  onSeen: (cardId: string) => void;
  onFull: (card: ReportCard, scores: StudentScore[]) => void;
  onDownload: (card: ReportCard, scores: StudentScore[]) => void;
}) {
  const [chosenId, setChosenId] = useState(openCardId);
  const card = cards.find((c) => c.id === chosenId) || cards[0];
  const cardId = card?.id;
  useEffect(() => {
    if (cardId) onSeen(cardId);
  }, [cardId, onSeen]);

  if (!card)
    return (
      <div>
        <PageHeader title={`${child.first_name}’s results`} subtitle={classOf(child)} barActions={null} />
        <EmptyState
          icon={Award}
          title="No result yet"
          description={`You will see ${child.first_name}’s scores and report card here when the school shares them.`}
          helpId="parent-results"
        />
      </div>
    );

  const rows = scores
    .filter((s) => s.examination_id === card.examination_id)
    .sort((a, b) => Number(b.total_score) - Number(a.total_score));
  const comments = [
    { text: card.class_teacher_remark, from: 'Class teacher' },
    { text: card.principal_remark, from: 'Head of school' },
  ].filter((c) => c.text?.trim());
  const download = (
    <button type="button" disabled={downloadingId === card.id} onClick={() => onDownload(card, rows)} className={btnMain}>
      <Download className="h-5 w-5" />
      {downloadingId === card.id ? 'Getting it ready...' : 'Download report card'}
    </button>
  );

  return (
    <div>
      <PageHeader
        title={`${child.first_name}’s result`}
        subtitle={[card.examination?.title, card.class ? `${card.class.name} ${card.class.arm}`.trim() : classOf(child)].filter(Boolean).join(', ')}
        barActions={null}
        actions={download}
      />
      <PageBand>
        <div className="flex items-end justify-between gap-4">
          <p>
            <span className="block font-display text-[40px] font-bold leading-none tracking-tight">{formatAverage(card.average_score)}</span>
            average
          </p>
          {showRankings && card.class_position ? (
            <p className="text-right">
              <strong className="text-2xl">{place(card.class_position)}</strong>
              {card.total_students_in_class ? ` of ${card.total_students_in_class}` : ''}
              <span className="block">in class</span>
            </p>
          ) : null}
        </div>
      </PageBand>
      {cards.length > 1 && (
        <div className="mb-6">
          <Chips
            label="Result"
            value={card.id}
            onChange={setChosenId}
            options={cards.map((c) => ({ id: c.id, label: c.examination?.title || 'Report card' }))}
          />
        </div>
      )}
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[3fr_2fr]">
        <section>
          <h2 className="text-lg font-bold">Subjects</h2>
          <ul className="divide-y divide-slate-200">
            {rows.map((s) => (
              <li key={s.id} className="grid min-h-[60px] grid-cols-[minmax(0,1fr)_84px_68px] items-center gap-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_200px_80px]">
                <span>
                  <span className="block font-bold">{s.subject?.name || 'Subject'}</span>
                  <span className="block text-sm text-slate-600 tabular-nums">
                    CA {formatScore(Number(s.ca1_score) + Number(s.ca2_score))}, exam {formatScore(s.exam_score)}
                  </span>
                </span>
                <Meter label={s.subject?.name || 'Subject'} value={Number(s.total_score)} max={100} />
                <span className="text-right tabular-nums">
                  <strong className="text-base">{formatScore(s.total_score)}</strong> <span className="text-sm text-slate-600">{s.grade}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <div className="space-y-4">
          {comments.map((c) => (
            <figure key={c.from} className="rounded-xl bg-slate-100 p-4">
              <blockquote>“{c.text}”</blockquote>
              <figcaption className="mt-1.5 text-sm text-slate-600">{c.from}</figcaption>
            </figure>
          ))}
          <button type="button" onClick={() => onFull(card, rows)} className={textLink}>
            See the full report card
          </button>
        </div>
      </div>
      <StickyAction>{download}</StickyAction>
    </div>
  );
}

const DAY: Record<AttendanceRecord['status'], { label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }> = {
  present: { label: 'In school', tone: 'good' },
  late: { label: 'Came late', tone: 'warn' },
  absent: { label: 'Absent', tone: 'bad' },
  excused: { label: 'Away with permission', tone: 'neutral' },
};

export function ChildAttendance({ child, records }: { child: Student; records: AttendanceRecord[] }) {
  const [only, setOnly] = useState<'all' | 'away'>('all');
  const [more, setMore] = useState(false);
  const here = records.filter((r) => isHere(r.status)).length;
  const count = (status: AttendanceRecord['status']) => records.filter((r) => r.status === status).length;
  const notes = [
    count('absent') ? `${count('absent')} absent` : '',
    count('late') ? `${count('late')} late` : '',
    count('excused') ? `${count('excused')} with permission` : '',
  ].filter(Boolean);
  const shown = only === 'all' ? records : records.filter((r) => r.status !== 'present');

  return (
    <div>
      <PageHeader title={`${child.first_name}’s attendance`} subtitle={classOf(child)} barActions={null} />
      {records.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="Nothing marked yet" description={`Each school day shows here after ${child.first_name}’s teacher takes attendance.`} />
      ) : (
        <>
          <PageBand>
            <p className="mb-3">
              <span className="font-display text-[36px] font-bold leading-none tracking-tight">{here}</span> of {records.length} days in school
            </p>
            <Meter onBand label="Days in school" value={here} max={records.length} />
            {notes.length > 0 && <p className="mt-2 text-sm text-white/80">{notes.join(', ')}</p>}
          </PageBand>
          {notes.length > 0 && (
            <div className="mb-3">
              <Chips
                label="Days"
                value={only}
                onChange={setOnly}
                options={[
                  { id: 'all', label: 'All days' },
                  { id: 'away', label: 'Absent or late' },
                ]}
              />
            </div>
          )}
          <List columns>
            {(more ? shown : shown.slice(0, 20)).map((r) => (
              <ListRow
                key={r.id}
                title={new Date(`${r.attendance_date.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')}
                detail={r.remarks || undefined}
                side={DAY[r.status].label}
                sideTone={DAY[r.status].tone}
              />
            ))}
          </List>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            {shown.length > 20 ? (
              <button type="button" onClick={() => setMore((v) => !v)} className={textLink}>
                {more ? 'Show fewer' : `See all ${shown.length} days`}
              </button>
            ) : (
              <span />
            )}
            <ExportButton
              label="Download"
              title={`Attendance, ${nameOf(child)}`}
              filename={`attendance-${child.admission_number}`}
              load={() => ({
                headers: ['Date', 'Status', 'Period', 'Notes'],
                rows: records.map((a) => [a.attendance_date, a.status, a.period_label || '', a.remarks || '']),
              })}
            />
          </div>
        </>
      )}
    </div>
  );
}

export function ChildHomework({
  child,
  assignments,
  submissions,
  savingId,
  onDone,
}: {
  child: Student;
  assignments: Assignment[];
  submissions: AssignmentSubmission[];
  savingId: string | null;
  onDone: (assignment: Assignment) => void;
}) {
  const [more, setMore] = useState(false);
  const isDone = (a: Assignment) => submissions.some((s) => s.assignment_id === a.id);
  const todo = assignments.filter((a) => !isDone(a));
  const done = assignments.filter(isDone).reverse();

  return (
    <div>
      <PageHeader title={`${child.first_name}’s homework`} subtitle={classOf(child)} barActions={null} />
      {assignments.length === 0 ? (
        <EmptyState icon={NotebookPen} title="No homework yet" description="Homework from teachers shows here." helpId="parent-homework" />
      ) : (
        <div className="space-y-9">
          <section>
            <h2 className="text-lg font-bold">To finish</h2>
            {todo.length === 0 && (
              <p className="mt-3 flex items-center gap-3 rounded-xl bg-emerald-50 p-4 font-bold text-emerald-700">
                <CheckCircle2 className="h-6 w-6 shrink-0" />
                All homework is done.
              </p>
            )}
            <ul className="divide-y divide-slate-200 lg:grid lg:grid-cols-2 lg:gap-x-12 lg:divide-y-0">
              {todo.map((a) => {
                const due = formatDueChip(a.due_date);
                return (
                  <li key={a.id} className="py-4 lg:border-b lg:border-slate-200">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-base font-bold">{displayHomeworkTitle(a.title, a.subject?.name)}</h3>
                      {due && (
                        <span className={`shrink-0 text-sm font-bold ${due.isOverdue ? 'text-red-700' : 'text-slate-600'}`}>
                          {due.isOverdue ? 'Late' : due.relative === 'due today' ? 'Due today' : `Due ${due.relative}`}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600">{[a.subject?.name, due?.label.replace('Due ', 'due ')].filter(Boolean).join(', ')}</p>
                    {a.instructions && <p className="mt-2 whitespace-pre-wrap">{a.instructions}</p>}
                    <button type="button" disabled={savingId === a.id} onClick={() => onDone(a)} className={`${btnPlain} mt-3 w-full sm:w-auto`}>
                      <Check className="h-5 w-5" />
                      {savingId === a.id ? 'Saving...' : `${child.first_name} has done it`}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          {done.length > 0 && (
            <section>
              <h2 className="text-lg font-bold">Done</h2>
              <List columns>
                {(more ? done : done.slice(0, 6)).map((a) => (
                  <ListRow key={a.id} icon={NotebookPen} title={displayHomeworkTitle(a.title, a.subject?.name)} detail={a.subject?.name} side="Done" sideTone="good" />
                ))}
              </List>
              {done.length > 6 && (
                <button type="button" onClick={() => setMore((v) => !v)} className={textLink}>
                  {more ? 'Show fewer' : `See all ${done.length}`}
                </button>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
