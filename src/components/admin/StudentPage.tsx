import React, { useEffect, useState } from 'react';
import { Award, CalendarCheck, ChevronDown, FileText, MessageCircle, MoreVertical, Pencil, Phone, RotateCcw, Trash2, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { leftToPay } from '../../lib/fees';
import { formatDate, formatNaira } from '../../lib/formatters';
import { normalizeWhatsAppPhone } from '../../lib/sharePdf';
import { requireSupabase } from '../../lib/supabase';
import type { Student } from '../../types/database';
import { Meter, PageBand, useIsDesktop, useSubPage } from '../layout/Band';
import { ActionMenu, ActionMenuItem, Avatar, ErrorState, PageHeader } from '../ui/Primitives';
import { barIcon, btnMain, btnPlain, textLink } from '../ui/buttons';

interface StudentFacts {
  fees: Array<{ id: string; amount_due: number; amount_paid: number; status: 'unpaid' | 'partial' | 'paid' | 'waived'; name: string }>;
  attendance: { marked: number; here: number; late: number; absences: string[] };
  result: {
    title: string;
    average: number;
    position: number | null;
    outOf: number | null;
    subjects: Array<{ name: string; total: number; grade: string | null }>;
  } | null;
  relationship: string | null;
}

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null;

/** Everything about one student on one page. */
export function StudentPage({
  student,
  onClose,
  onRecordPayment,
  onViewFees,
  onEdit,
  onDelete,
  onRestore,
}: {
  student: Student;
  onClose: () => void;
  onRecordPayment: () => void;
  onViewFees?: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRestore: () => void;
}) {
  const { activeSchool, currentTerm, settings } = useAuth();
  const desktop = useIsDesktop();
  const symbol = settings?.currency_symbol || '₦';
  useSubPage('student', onClose);

  const [facts, setFacts] = useState<StudentFacts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);

  const schoolId = activeSchool?.id;
  const termId = currentTerm?.id;
  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    setError(null);
    const load = async () => {
      const sb = requireSupabase();
      let attendanceQuery = sb
        .from('attendance')
        .select('attendance_date, status')
        .eq('student_id', student.id)
        .order('attendance_date', { ascending: false });
      if (termId) attendanceQuery = attendanceQuery.eq('term_id', termId);
      const [feeRes, attRes, cardRes, linkRes] = await Promise.all([
        sb
          .from('student_fees')
          .select('id, amount_due, amount_paid, status, fee_category:fee_categories(name), term:terms(name)')
          .eq('school_id', schoolId)
          .eq('student_id', student.id)
          .order('created_at', { ascending: false }),
        attendanceQuery,
        sb
          .from('report_cards')
          .select('examination_id, average_score, class_position, total_students_in_class, examination:examinations(title)')
          .eq('student_id', student.id)
          .eq('is_published', true)
          .order('published_at', { ascending: false })
          .limit(1),
        sb.from('student_guardians').select('relationship').eq('student_id', student.id).limit(1),
      ]);
      const failed = feeRes.error || attRes.error || cardRes.error;
      if (failed) throw new Error(failed.message);

      const card = cardRes.data?.[0];
      let result: StudentFacts['result'] = null;
      if (card) {
        const { data: scores } = await sb
          .from('student_scores')
          .select('total_score, grade, subject:subjects(name)')
          .eq('student_id', student.id)
          .eq('examination_id', card.examination_id);
        result = {
          title: one(card.examination as { title: string } | { title: string }[] | null)?.title || 'Last result',
          average: Number(card.average_score),
          position: card.class_position,
          outOf: card.total_students_in_class,
          subjects: (scores || [])
            .map((s) => ({
              name: one(s.subject as { name: string } | { name: string }[] | null)?.name || 'Subject',
              total: Number(s.total_score),
              grade: s.grade as string | null,
            }))
            .sort((a, b) => b.total - a.total),
        };
      }
      const marks = attRes.data || [];
      if (!active) return;
      setFacts({
        fees: (feeRes.data || []).map((f) => ({
          id: f.id,
          amount_due: Number(f.amount_due),
          amount_paid: Number(f.amount_paid),
          status: f.status,
          name: [
            one(f.fee_category as { name: string } | { name: string }[] | null)?.name || 'School fee',
            one(f.term as { name: string } | { name: string }[] | null)?.name,
          ]
            .filter(Boolean)
            .join(', '),
        })),
        attendance: {
          marked: marks.length,
          here: marks.filter((m) => m.status === 'present' || m.status === 'late').length,
          late: marks.filter((m) => m.status === 'late').length,
          absences: marks.filter((m) => m.status === 'absent').map((m) => m.attendance_date),
        },
        result,
        relationship: linkRes.data?.[0]?.relationship || null,
      });
    };
    load().catch((err) => active && setError(err instanceof Error ? err.message : 'Check your connection and try again.'));
    return () => {
      active = false;
    };
  }, [attempt, schoolId, student.id, termId]);

  const name = `${student.first_name} ${student.last_name}`;
  const className = student.class ? `${student.class.name} ${student.class.arm}` : 'No class yet';
  const billed = (facts?.fees || []).filter((f) => f.status !== 'waived');
  const due = billed.reduce((n, f) => n + f.amount_due, 0);
  const paid = billed.reduce((n, f) => n + f.amount_paid, 0);
  const left = billed.reduce((n, f) => n + leftToPay(f), 0);
  const whatsapp = normalizeWhatsAppPhone(student.guardian_phone);

  const menu = (trigger: string, label: React.ReactNode) => (
    <ActionMenu title={name} ariaLabel="More actions" triggerClassName={trigger} label={label}>
      {(close) => (
        <>
          {student.status === 'archived' && (
            <ActionMenuItem icon={RotateCcw} onClick={() => { close(); onRestore(); }}>
              Bring back to active students
            </ActionMenuItem>
          )}
          <ActionMenuItem icon={Trash2} onClick={() => { close(); onDelete(); }}>
            Delete student
          </ActionMenuItem>
        </>
      )}
    </ActionMenu>
  );

  const attendance = facts?.attendance;
  const result = facts?.result;
  const rows = [
    {
      id: 'attendance',
      icon: CalendarCheck,
      title: 'Attendance',
      detail: !facts
        ? 'Loading...'
        : attendance!.marked
        ? `Here ${attendance!.here} of ${attendance!.marked} days`
        : 'Not marked yet this term',
      body: attendance && attendance.marked > 0 && (
        <div className="space-y-2 text-sm">
          <p>
            {attendance.late > 0 ? `Came late ${attendance.late} time${attendance.late === 1 ? '' : 's'}. ` : ''}
            {attendance.absences.length === 0 ? 'No day absent this term.' : `Absent on:`}
          </p>
          {attendance.absences.length > 0 && <p className="font-bold">{attendance.absences.map((d) => formatDate(d)).join(', ')}</p>}
        </div>
      ),
    },
    {
      id: 'results',
      icon: Award,
      title: 'Results',
      detail: !facts ? 'Loading...' : result ? `${result.title}, average ${Math.round(result.average)}%` : 'No published result yet',
      body: result && (
        <div className="text-sm">
          {result.position && (
            <p className="mb-2">
              Position {result.position}
              {result.outOf ? ` of ${result.outOf}` : ''} in class
            </p>
          )}
          <ul className="divide-y divide-slate-300/70">
            {result.subjects.map((s) => (
              <li key={s.name} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1">{s.name}</span>
                <span className="font-bold tabular-nums">{s.total}</span>
                <span className="w-7 text-slate-600">{s.grade}</span>
              </li>
            ))}
          </ul>
        </div>
      ),
    },
    {
      id: 'details',
      icon: FileText,
      title: 'Details',
      detail: 'Birthday, address, parent’s email',
      body: (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          {(
            [
              ['Birthday', student.date_of_birth ? formatDate(student.date_of_birth) : '', ''],
              ['Gender', student.gender, 'capitalize'],
              ['Joined', student.admission_date ? formatDate(student.admission_date) : '', ''],
              ['Status', student.status, 'capitalize'],
              ['Parent’s email', student.guardian_email || '', 'col-span-2 break-words'],
              ['Address', student.address || '', 'col-span-2'],
            ] as const
          ).map(([label, value, cls]) => (
            <div key={label} className={cls}>
              <dt className="normal-case text-slate-600">{label}</dt>
              <dd className="font-bold">{value || 'Not given'}</dd>
            </div>
          ))}
        </dl>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Student"
        barActions={
          <>
            <button type="button" onClick={onEdit} aria-label="Edit student" className={barIcon}>
              <Pencil className="h-5 w-5" />
            </button>
            {menu(barIcon, <MoreVertical className="h-5 w-5" />)}
          </>
        }
        actions={
          <>
            {menu(btnPlain, 'More')}
            <button type="button" onClick={onEdit} className={btnPlain}>
              <Pencil className="h-5 w-5" />
              Edit
            </button>
          </>
        }
      />
      <PageBand>
        <div className="flex items-center gap-4">
          <Avatar name={name} src={student.photo_url} size="lg" tone="accent" />
          <div className="min-w-0">
            <p className="font-display text-2xl font-bold leading-tight tracking-tight">{name}</p>
            <p className="text-sm text-white/80">
              {className}, number {student.admission_number}
              {student.status !== 'active' && <span className="capitalize">, {student.status}</span>}
            </p>
          </div>
        </div>
      </PageBand>

      {error && (
        <div className="mb-5">
          <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-12">
        <div>
          <section aria-label="Fees">
            <p className="text-sm text-slate-600">{facts && due === 0 ? 'Fees' : 'Fees left to pay'}</p>
            <div className="mt-0.5 flex flex-wrap items-end justify-between gap-x-4">
              <p className="font-display text-[30px] font-bold leading-tight tracking-tight">
                {!facts ? '...' : due === 0 ? 'None set yet' : formatNaira(left, symbol)}
              </p>
              {due > 0 && (
                <p className="pb-1 text-sm text-slate-600">
                  {formatNaira(paid, symbol)} of {formatNaira(due, symbol)} paid
                </p>
              )}
            </div>
            {due > 0 && (
              <div className="mt-2">
                <Meter label="Fees paid" value={paid} max={due} />
              </div>
            )}
            {(!facts || left > 0) && (
              <button type="button" onClick={onRecordPayment} disabled={!facts} className={`${btnMain} mt-4 w-full`}>
                <Wallet className="h-5 w-5" />
                Record a payment
              </button>
            )}
            {billed.length > 0 && (billed.length > 1 || onViewFees) && (
              <details className="mt-1">
                <summary className={`${textLink} cursor-pointer list-none`}>See each fee</summary>
                <ul className="divide-y divide-slate-200 text-sm">
                  {billed.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span>{f.name}</span>
                      <span className={`font-bold ${leftToPay(f) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {leftToPay(f) > 0 ? `Owes ${formatNaira(leftToPay(f), symbol)}` : 'Paid'}
                      </span>
                    </li>
                  ))}
                </ul>
                {onViewFees && (
                  <button type="button" onClick={onViewFees} className={textLink}>
                    Open in Fees
                  </button>
                )}
              </details>
            )}
          </section>

          <section aria-label="Parent" className="mt-6 rounded-2xl bg-slate-100 p-4">
            <p className="text-base font-bold">{student.guardian_name || 'No parent name yet'}</p>
            <p className="text-sm text-slate-600">
              {[facts?.relationship, student.guardian_phone || 'no phone number'].filter(Boolean).join(', ')}
            </p>
            {student.guardian_phone ? (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <a href={`tel:${student.guardian_phone.replace(/\s+/g, '')}`} className={btnPlain}>
                  <Phone className="h-5 w-5" />
                  Call
                </a>
                <a href={`https://wa.me/${whatsapp ?? ''}`} target="_blank" rel="noopener noreferrer" className={btnPlain}>
                  <MessageCircle className="h-5 w-5" />
                  WhatsApp
                </a>
              </div>
            ) : (
              <button type="button" onClick={onEdit} className={`${btnPlain} mt-3 w-full`}>
                Add a phone number
              </button>
            )}
          </section>
        </div>

        <ul className="divide-y divide-slate-200">
          {rows.map(({ id, icon: Icon, title, detail, body }) => {
            const isOpen = open === id || (desktop && id === 'details' && open === null);
            return (
              <li key={id}>
                <button
                  type="button"
                  disabled={!body}
                  aria-expanded={body ? isOpen : undefined}
                  onClick={() => setOpen(isOpen ? '' : id)}
                  className="flex min-h-[72px] w-full items-center gap-3.5 py-3 text-left enabled:hover:bg-slate-50"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-brand">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold">{title}</span>
                    <span className="block text-sm text-slate-600">{detail}</span>
                  </span>
                  {body && <ChevronDown className={`h-5 w-5 shrink-0 text-slate-500 ${isOpen ? 'rotate-180' : ''}`} />}
                </button>
                {isOpen && body && <div className="mb-4 rounded-2xl bg-slate-100 p-4">{body}</div>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
