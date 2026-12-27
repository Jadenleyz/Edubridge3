import { downloadCsv } from './formatters';

export type ExportFormat = 'csv' | 'pdf';

export interface TableExport {
  filename: string; // without extension
  title: string;
  subtitle?: string;
  schoolName?: string;
  headers: string[];
  rows: Array<Array<unknown>>;
}

const cell = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Builds and downloads a table as a real PDF file (no print dialog). */
export async function downloadTablePdf(t: TableExport): Promise<void> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = autoTableMod.default;
  const landscape = t.headers.length > 6;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const generated = new Date().toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 37, 71);
  doc.text(t.schoolName || 'School Report', 40, 42);
  doc.setFontSize(12);
  doc.text(t.title, 40, 62);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const sub = [t.subtitle, `Generated ${generated}`, `${t.rows.length} record${t.rows.length === 1 ? '' : 's'}`]
    .filter(Boolean)
    .join('  ·  ');
  doc.text(sub, 40, 78);

  autoTable(doc, {
    startY: 92,
    head: [t.headers],
    body: t.rows.length ? t.rows.map((r) => r.map(cell)) : [[{ content: 'No records found.', colSpan: t.headers.length }]],
    styles: { fontSize: 8, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 37, 71], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [244, 247, 251] },
    margin: { left: 40, right: 40, bottom: 36 },
    didDrawPage: () => {
      const h = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(`Page ${doc.getNumberOfPages()}`, pageW - 40, h - 18, { align: 'right' });
    },
  });

  doc.save(`${t.filename}.pdf`);
}

export async function exportTable(format: ExportFormat, t: TableExport): Promise<void> {
  if (format === 'pdf') return downloadTablePdf(t);
  downloadCsv(`${t.filename}.csv`, t.headers, t.rows);
}
