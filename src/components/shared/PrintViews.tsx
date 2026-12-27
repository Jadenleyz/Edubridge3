import React, { useState } from 'react';
import { Download, MessageCircle, Printer } from 'lucide-react';
import { useOptionalSchool } from '../../context/AuthContext';
import { SCHOOL } from '../../lib/school';
import {
  buildGradeLegend,
  formatAverage,
  formatDate,
  formatDateTime,
  formatNaira,
  formatScore,
} from '../../lib/formatters';
import {
  buildPaymentReceiptPdf,
  buildReportCardPdf,
  downloadPdfFile,
  sharePdfOnWhatsApp,
} from '../../lib/sharePdf';
import type { GradeBand, PaymentRecord, ReportCard, School, StudentScore } from '../../types/database';
import { Modal } from '../ui/Primitives';

export interface BatchReportItem {
  card: ReportCard;
  scores: StudentScore[];
}

export function ReportSheetContent({
  school,
  reportCard,
  scores,
  showRankings = true,
  gradingScale,
}: {
  school: School | null;
  reportCard: ReportCard;
  scores: StudentScore[];
  showRankings?: boolean;
  gradingScale?: GradeBand[];
}) {
  const live = useOptionalSchool();
  const fallbackSchoolName = live?.school.name || SCHOOL.name;
  const resolvedName = school?.name || fallbackSchoolName;
  const resolvedMotto = school?.motto ?? live?.school.motto ?? '';
  const resolvedAddress = school?.address ?? live?.school.address ?? '';
  const legend = buildGradeLegend(gradingScale);

  return (
    <div className="print-sheet rounded-xl border border-slate-200 bg-white p-4 text-slate-900 sm:p-6">
      <div className="flex flex-col gap-2 border-b-2 border-brand pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-brand sm:text-xl">{resolvedName}</h2>
          {resolvedMotto && <p className="text-xs italic text-slate-500">{resolvedMotto}</p>}
          {(resolvedAddress || school?.state) && (
            <p className="mt-1 text-xs text-slate-600">
              {[resolvedAddress, school?.state].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <div className="sm:text-right">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">Academic Report Sheet</p>
          <p className="mt-0.5 text-xs text-slate-600">{reportCard.examination?.title || 'Term Examination'}</p>
          <p className="text-[11px] text-slate-500">Published: {formatDate(reportCard.published_at)}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4">
        <div>
          <span className="text-slate-500">Student Name</span>
          <p className="font-semibold text-slate-900">
            {reportCard.student?.first_name} {reportCard.student?.last_name}
          </p>
        </div>
        <div>
          <span className="text-slate-500">Admission No.</span>
          <p className="font-mono font-semibold text-slate-900">{reportCard.student?.admission_number}</p>
        </div>
        <div>
          <span className="text-slate-500">Class</span>
          <p className="font-semibold text-slate-900">
            {reportCard.class ? `${reportCard.class.name} ${reportCard.class.arm}` : '—'}
          </p>
        </div>
        <div>
          <span className="text-slate-500">Term Average</span>
          <p className="font-semibold text-brand tabular-nums">
            {formatAverage(reportCard.average_score)}
            {showRankings && reportCard.class_position
              ? ` · Pos ${reportCard.class_position}/${reportCard.total_students_in_class}`
              : ''}
          </p>
        </div>
      </div>

      {/* Mobile: compact stacked subject rows fitting 360px with Grade always visible */}
      <div className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 md:hidden print:hidden">
        {scores.map((sc) => {
          const caTotal = Number(sc.ca1_score || 0) + Number(sc.ca2_score || 0);
          return (
            <div key={sc.id} className="px-3 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-semibold text-slate-900">{sc.subject?.name || 'Subject'}</p>
                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                  <span className="font-bold text-slate-900">{formatScore(sc.total_score)}</span>
                  <span className="inline-flex min-w-[2.25rem] justify-center rounded bg-slate-100 px-1.5 py-0.5 font-bold text-brand">
                    {sc.grade || '—'}
                  </span>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
                <span>
                  CA {formatScore(caTotal)} ({formatScore(sc.ca1_score)}+{formatScore(sc.ca2_score)}) · Exam {formatScore(sc.exam_score)}
                </span>
                {sc.remark && <span className="text-slate-500">{sc.remark}</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop / Print: full table */}
      <div className="mt-5 hidden overflow-x-auto md:block print:block">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
              <th className="px-3 py-2 font-semibold">Subject</th>
              <th className="px-3 py-2 text-right font-semibold">CA 1 (20)</th>
              <th className="px-3 py-2 text-right font-semibold">CA 2 (20)</th>
              <th className="px-3 py-2 text-right font-semibold">Exam (60)</th>
              <th className="px-3 py-2 text-right font-semibold">Total (100)</th>
              <th className="px-3 py-2 font-semibold">Grade</th>
              <th className="px-3 py-2 font-semibold">Remark</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {scores.map((sc) => (
              <tr key={sc.id}>
                <td className="px-3 py-2 font-medium text-slate-900">{sc.subject?.name || 'Subject'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatScore(sc.ca1_score)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatScore(sc.ca2_score)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatScore(sc.exam_score)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatScore(sc.total_score)}</td>
                <td className="px-3 py-2 font-semibold text-brand">{sc.grade || '—'}</td>
                <td className="px-3 py-2 text-slate-600">{sc.remark || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Grading Key / Legend */}
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600">
        <span className="font-semibold text-slate-700">Grade key: </span>
        <span className="tabular-nums">
          {legend.map((b) => `${b.grade} (${b.min}–${b.max})`).join(' · ')}
        </span>
      </div>

      <div className="mt-5 grid gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-2">
        <div>
          <p className="font-semibold text-slate-700">Class Teacher&apos;s Remark</p>
          <p className="mt-1 text-slate-600">{reportCard.class_teacher_remark || 'Good academic effort this term.'}</p>
        </div>
        <div>
          <p className="font-semibold text-slate-700">Principal&apos;s Remark</p>
          <p className="mt-1 text-slate-600">{reportCard.principal_remark || 'Approved for term promotion track.'}</p>
        </div>
      </div>
    </div>
  );
}

export function ReportCardModal({
  open,
  onClose,
  school,
  reportCard,
  scores,
  showRankings = true,
  gradingScale,
}: {
  open: boolean;
  onClose: () => void;
  school: School | null;
  reportCard: ReportCard | null;
  scores: StudentScore[];
  showRankings?: boolean;
  gradingScale?: GradeBand[];
}) {
  const live = useOptionalSchool();
  if (!reportCard) return null;

  return (
    <Modal open={open} onClose={onClose} title="Official Student Report Card" size="xl" printable>
      <div className="no-print mb-4 flex justify-end">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Printer className="h-4 w-4" />
          <span>Print</span>
        </button>
      </div>

      <ReportSheetContent
        school={school}
        reportCard={reportCard}
        scores={scores}
        showRankings={showRankings}
        gradingScale={gradingScale}
      />
    </Modal>
  );
}

export function BatchReportCardsModal({
  open,
  onClose,
  school,
  items,
  showRankings = true,
  gradingScale,
  title = 'Class Report Cards Pack',
}: {
  open: boolean;
  onClose: () => void;
  school: School | null;
  items: BatchReportItem[];
  showRankings?: boolean;
  gradingScale?: GradeBand[];
  title?: string;
}) {
  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} title={title} size="xl" printable>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <p className="text-xs text-slate-600 tabular-nums">
          {items.length} report card{items.length === 1 ? '' : 's'} formatted one per page for printing or PDF export.
        </p>
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          <span>Print / Save All ({items.length})</span>
        </button>
      </div>

      <div className="space-y-6">
        {items.map((item) => (
          <div key={item.card.id} className="print-page-break">
            <ReportSheetContent
              school={school}
              reportCard={item.card}
              scores={item.scores}
              showRankings={showRankings}
              gradingScale={gradingScale}
            />
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function PaymentReceiptModal({
  open,
  onClose,
  school,
  payment,
  currencySymbol = '₦',
}: {
  open: boolean;
  onClose: () => void;
  school: School | null;
  payment: PaymentRecord | null;
  currencySymbol?: string;
}) {
  const live = useOptionalSchool();
  const [busyAction, setBusyAction] = useState<'pdf' | 'whatsapp' | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  if (!payment) return null;

  const resolvedSchoolName = school?.name || live?.school.name || SCHOOL.name;
  const resolvedSchoolAddress = school?.address ?? live?.school.address ?? '';

  const createFile = () =>
    buildPaymentReceiptPdf({
      schoolName: resolvedSchoolName,
      schoolAddress: resolvedSchoolAddress,
      payment,
      currencySymbol,
    });

  const handleDownloadPdf = async () => {
    setBusyAction('pdf');
    setShareNote(null);
    try {
      const file = await createFile();
      downloadPdfFile(file);
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareWhatsApp = async () => {
    setBusyAction('whatsapp');
    setShareNote(null);
    try {
      const file = await createFile();
      const studentName = payment.student
        ? `${payment.student.first_name} ${payment.student.last_name}`.trim()
        : 'Student';
      const outcome = await sharePdfOnWhatsApp({
        file,
        title: `Fee Receipt · ${payment.receipt_number}`,
        text: `${resolvedSchoolName} Official Fee Receipt (${payment.receipt_number}) for ${studentName}: ${formatNaira(payment.amount, currencySymbol)} verified.`,
        phone: payment.student?.guardian_phone,
      });
      if (outcome === 'fallback') {
        setShareNote('PDF receipt downloaded — attach the downloaded PDF inside WhatsApp.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Official Fee Payment Receipt" size="md" printable>
      <div className="no-print mb-4 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={handleDownloadPdf}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50 sm:flex-none"
        >
          <Download className="h-4 w-4" />
          <span>{busyAction === 'pdf' ? 'Building PDF...' : 'Open / Download PDF'}</span>
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={handleShareWhatsApp}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 sm:flex-none"
        >
          <MessageCircle className="h-4 w-4" />
          <span>{busyAction === 'whatsapp' ? 'Preparing PDF...' : 'Share on WhatsApp'}</span>
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Printer className="h-4 w-4" />
          <span>Print</span>
        </button>
      </div>

      {shareNote && (
        <p className="no-print mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {shareNote}
        </p>
      )}

      <div className="print-sheet rounded-xl border border-slate-200 bg-white p-5 text-slate-900 sm:p-6">
        <div className="border-b border-slate-200 pb-4 text-center">
          <h2 className="font-display text-lg font-bold text-brand">{resolvedSchoolName}</h2>
          <p className="text-xs text-slate-500">Official Verified School Fee Receipt</p>
          <p className="mt-2 font-mono text-xs font-semibold text-emerald-700">
            VERIFIED · {payment.receipt_number}
          </p>
        </div>

        <dl className="mt-4 space-y-2.5 text-xs">
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Student</dt>
            <dd className="text-right font-semibold text-slate-900">
              {payment.student ? `${payment.student.first_name} ${payment.student.last_name}` : payment.student_id}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Amount Paid</dt>
            <dd className="text-base font-bold text-slate-900 tabular-nums">
              {formatNaira(payment.amount, currencySymbol)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Payment Method</dt>
            <dd className="font-medium capitalize text-slate-800">{payment.payment_method.replace('_', ' ')}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Transaction Reference</dt>
            <dd className="truncate font-mono text-slate-700">{payment.reference}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Paid By</dt>
            <dd className="text-right text-slate-800">{payment.paid_by_name || 'Parent / Guardian'}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Verified Timestamp</dt>
            <dd className="text-right text-slate-700 tabular-nums">{formatDateTime(payment.verified_at || payment.paid_at)}</dd>
          </div>
        </dl>

        {payment.notes && (
          <p className="mt-4 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">Notes: {payment.notes}</p>
        )}
      </div>
    </Modal>
  );
}
