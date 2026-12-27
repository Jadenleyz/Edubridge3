import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { exportTable, type ExportFormat } from '../../lib/exportReport';
import { useToast } from './Toast';

export interface ExportData {
  headers: string[];
  rows: Array<Array<unknown>>;
}

/**
 * Download control that lets the user pick the file type: [ ⬇ Label ] [PDF] [CSV]
 * `load` may be async so data can be fetched only when the user clicks.
 */
export function ExportButton({
  label,
  title,
  filename,
  load,
  className = '',
}: {
  label: string;
  title: string; // heading printed on the PDF
  filename: string; // without extension
  load: () => ExportData | Promise<ExportData>;
  className?: string;
}) {
  const { activeSchool } = useAuth();
  const { notify } = useToast();
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  const run = async (format: ExportFormat) => {
    setBusy(format);
    try {
      const { headers, rows } = await load();
      await exportTable(format, { filename, title, schoolName: activeSchool?.name, headers, rows });
      notify('success', `${format.toUpperCase()} downloaded`, `${rows.length} record${rows.length === 1 ? '' : 's'} exported.`);
    } catch (e) {
      notify('error', 'Export failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const seg =
    'min-h-[38px] px-3 text-xs font-bold uppercase text-blue-700 hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600';

  return (
    <div className={`inline-flex items-stretch overflow-hidden rounded-lg border border-slate-200 bg-white ${className}`}>
      <span className="inline-flex items-center gap-1.5 border-r border-slate-200 px-3 text-xs font-semibold text-slate-700">
        <Download className="h-3.5 w-3.5" />
        <span>{label}</span>
      </span>
      <button type="button" disabled={busy !== null} onClick={() => run('pdf')} className={`${seg} border-r border-slate-200`}>
        {busy === 'pdf' ? '…' : 'PDF'}
      </button>
      <button type="button" disabled={busy !== null} onClick={() => run('csv')} className={seg}>
        {busy === 'csv' ? '…' : 'CSV'}
      </button>
    </div>
  );
}
