import { useState } from 'react';
import { Download } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { exportTable, type ExportFormat } from '../../lib/exportReport';
import { useToast } from './Toast';

export interface ExportData {
  headers: string[];
  rows: Array<Array<unknown>>;
}

/**
 * Download control that lets the user pick the file type: [Label PDF] [Excel]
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
      notify('success', 'Downloaded', `${rows.length} ${rows.length === 1 ? 'row' : 'rows'} in the file.`);
    } catch (e) {
      notify('error', 'The file was not made', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div role="group" aria-label={`Download ${label}`} className={`inline-flex gap-2 ${className}`}>
      <button type="button" disabled={busy !== null} onClick={() => run('pdf')} className="btn-plain btn-small">
        <Download className="h-5 w-5" />
        <span>{busy === 'pdf' ? 'Wait' : `${label} PDF`}</span>
      </button>
      <button type="button" disabled={busy !== null} onClick={() => run('csv')} className="btn-plain btn-small">
        {busy === 'csv' ? 'Wait' : 'Excel'}
      </button>
    </div>
  );
}
