import { formatAverage, formatDate, formatDateTime, formatNaira, formatScore } from './formatters';
import type { PaymentRecord, ReportCard, StudentScore } from '../types/database';

function sanitizeFilePart(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'document';
}

/** jsPDF's built-in Helvetica lacks the Unicode Naira glyph (₦). Render clean ASCII currency codes in PDFs. */
export function pdfCurrencyPrefix(symbol = '₦'): string {
  return symbol === '₦' ? 'NGN ' : `${symbol} `;
}

export function formatPdfMoney(amount: number | string | null | undefined, symbol = '₦'): string {
  return formatNaira(amount, pdfCurrencyPrefix(symbol));
}

export function normalizeWhatsAppPhone(phone?: string | null): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (digits.startsWith('234')) return digits;
  if (digits.startsWith('0')) return `234${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppUrl(text: string, phone?: string | null): string {
  const intl = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(text);
  return intl ? `https://wa.me/${intl}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function downloadPdfFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openExternalLink(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function sharePdfOnWhatsApp({
  file,
  title,
  text,
  phone,
}: {
  file: File;
  title: string;
  text: string;
  phone?: string | null;
}): Promise<'shared' | 'fallback' | 'cancelled'> {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title, text });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to download + WhatsApp link fallback
    }
  }

  downloadPdfFile(file);
  openExternalLink(buildWhatsAppUrl(text, phone));
  return 'fallback';
}

export async function buildPaymentReceiptPdf({
  schoolName,
  schoolMotto,
  schoolAddress,
  feeItemLabel,
  payment,
  currencySymbol = '₦',
}: {
  schoolName: string;
  schoolMotto?: string | null;
  schoolAddress?: string | null;
  feeItemLabel?: string | null;
  payment: PaymentRecord;
  currencySymbol?: string;
}): Promise<File> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  // Brand top bar
  doc.setFillColor(15, 37, 71);
  doc.rect(0, 0, pageW, 10, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 37, 71);
  doc.text(schoolName || 'School Receipt', pageW / 2, 50, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  let headerY = 66;
  if (schoolMotto) {
    doc.text(schoolMotto, pageW / 2, headerY, { align: 'center' });
    headerY += 14;
  }
  if (schoolAddress) {
    doc.text(schoolAddress, pageW / 2, headerY, { align: 'center' });
    headerY += 14;
  }
  doc.text('Official Verified School Fee Receipt', pageW / 2, headerY, { align: 'center' });
  headerY += 22;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(4, 120, 87);
  doc.text(`VERIFIED  ·  ${payment.receipt_number}`, pageW / 2, headerY, { align: 'center' });

  const startY = headerY + 18;
  doc.setDrawColor(226, 232, 240);
  doc.line(48, startY, pageW - 48, startY);

  const studentLabel = payment.student
    ? `${payment.student.first_name} ${payment.student.last_name}${
        payment.student.admission_number ? ` (${payment.student.admission_number})` : ''
      }`
    : payment.student_id;

  const methodLabel =
    payment.payment_method === 'bank_transfer'
      ? 'Bank Transfer'
      : payment.payment_method === 'pos'
      ? 'POS'
      : payment.payment_method.replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase());

  const rows: Array<[string, string]> = [
    ['Receipt Number', payment.receipt_number || '—'],
    ['Student', studentLabel],
    ...(feeItemLabel ? [['Fee Item(s)', feeItemLabel] as [string, string]] : []),
    ['Amount Paid', formatPdfMoney(payment.amount, currencySymbol)],
    ['Payment Method', methodLabel],
    ['Transaction Reference', payment.reference || '—'],
    ['Paid By', payment.paid_by_name || 'Parent / Guardian'],
    ['Date / Verified', formatDateTime(payment.verified_at || payment.paid_at)],
  ];

  let y = startY + 26;
  rows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(label, 52, y);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(String(val), pageW - 52, y, { align: 'right' });

    y += 14;
    doc.setDrawColor(241, 245, 249);
    doc.line(48, y, pageW - 48, y);
    y += 20;
  });

  if (payment.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${payment.notes}`, 52, y + 6, { maxWidth: pageW - 104 });
  }

  const blob = doc.output('blob');
  const filename = `receipt-${sanitizeFilePart(payment.receipt_number || payment.id)}.pdf`;
  return new File([blob], filename, { type: 'application/pdf' });
}

export async function buildReportCardPdf({
  schoolName,
  schoolMotto,
  schoolAddress,
  schoolState,
  reportCard,
  scores,
  showRankings = true,
}: {
  schoolName: string;
  schoolMotto?: string | null;
  schoolAddress?: string | null;
  schoolState?: string | null;
  reportCard: ReportCard;
  scores: StudentScore[];
  showRankings?: boolean;
}): Promise<File> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = autoTableMod.default;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 37, 71);
  doc.text(schoolName || 'Academic Report Sheet', 40, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  let headerY = 58;
  if (schoolMotto) {
    doc.text(schoolMotto, 40, headerY);
    headerY += 13;
  }
  const addressLine = [schoolAddress, schoolState].filter(Boolean).join(' · ');
  if (addressLine) {
    doc.text(addressLine, 40, headerY);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 37, 71);
  doc.text('ACADEMIC REPORT SHEET', pageW - 40, 44, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(reportCard.examination?.title || 'Term Examination', pageW - 40, 58, { align: 'right' });
  doc.text(`Published: ${formatDate(reportCard.published_at)}`, pageW - 40, 71, { align: 'right' });

  doc.setDrawColor(15, 37, 71);
  doc.setLineWidth(1.2);
  doc.line(40, 88, pageW - 40, 88);

  const studentName = `${reportCard.student?.first_name || ''} ${reportCard.student?.last_name || ''}`.trim() || 'Student';
  const className = reportCard.class ? `${reportCard.class.name} ${reportCard.class.arm}`.trim() : '—';
  const avgLabel =
    formatAverage(reportCard.average_score) +
    (showRankings && reportCard.class_position
      ? `  (Pos ${reportCard.class_position}/${reportCard.total_students_in_class})`
      : '');

  doc.setFillColor(248, 250, 252);
  doc.roundedRect(40, 100, pageW - 80, 46, 4, 4, 'F');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Student Name', 52, 116);
  doc.text('Admission No.', 215, 116);
  doc.text('Class', 330, 116);
  doc.text('Term Average', 425, 116);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(studentName, 52, 133);
  doc.text(reportCard.student?.admission_number || '—', 215, 133);
  doc.text(className, 330, 133);
  doc.text(avgLabel, 425, 133);

  autoTable(doc, {
    startY: 160,
    head: [['Subject', 'CA 1 (20)', 'CA 2 (20)', 'Exam (60)', 'Total (100)', 'Grade', 'Remark']],
    body:
      scores.length > 0
        ? scores.map((sc) => [
            sc.subject?.name || 'Subject',
            formatScore(sc.ca1_score),
            formatScore(sc.ca2_score),
            formatScore(sc.exam_score),
            formatScore(sc.total_score),
            sc.grade || '—',
            sc.remark || '—',
          ])
        : [[{ content: 'No subject scores recorded.', colSpan: 7 }]],
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: [15, 37, 71], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
    margin: { left: 40, right: 40, bottom: 80 },
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 420) + 24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text("Class Teacher's Remark", 40, finalY);
  doc.text("Principal's Remark", pageW / 2 + 12, finalY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(reportCard.class_teacher_remark || 'Good academic effort this term.', 40, finalY + 15, {
    maxWidth: pageW / 2 - 56,
  });
  doc.text(reportCard.principal_remark || 'Approved for term promotion track.', pageW / 2 + 12, finalY + 15, {
    maxWidth: pageW / 2 - 56,
  });

  const blob = doc.output('blob');
  const filename = `report-card-${sanitizeFilePart(studentName)}-${sanitizeFilePart(
    reportCard.examination?.title || 'term'
  )}.pdf`;
  return new File([blob], filename, { type: 'application/pdf' });
}
