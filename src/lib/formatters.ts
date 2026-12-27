import type { GradeBand } from '../types/database';

export function formatNaira(amount: number | string | null | undefined, symbol = '₦'): string {
  const num = Number(amount ?? 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  return `${symbol}${new Intl.NumberFormat('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(safeNum)}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-NG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function calculateGrade(
  total: number,
  scale?: GradeBand[]
): { grade: string; remark: string } {
  const activeScale: GradeBand[] =
    scale && scale.length > 0
      ? scale
      : [
          { grade: 'A1', min: 75, max: 100, remark: 'Excellent' },
          { grade: 'B2', min: 70, max: 74.99, remark: 'Very Good' },
          { grade: 'B3', min: 65, max: 69.99, remark: 'Good' },
          { grade: 'C4', min: 60, max: 64.99, remark: 'Credit' },
          { grade: 'C5', min: 55, max: 59.99, remark: 'Credit' },
          { grade: 'C6', min: 50, max: 54.99, remark: 'Credit' },
          { grade: 'D7', min: 45, max: 49.99, remark: 'Pass' },
          { grade: 'E8', min: 40, max: 44.99, remark: 'Pass' },
          { grade: 'F9', min: 0, max: 39.99, remark: 'Fail' },
        ];
  const matched = activeScale.find((b) => total >= b.min && total <= b.max);
  return matched ? { grade: matched.grade, remark: matched.remark } : { grade: 'F9', remark: 'Fail' };
}

// Neutralize CSV formula injection (=, +, -, @, tab, CR) and quote properly
function sanitizeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  const escaped = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${escaped.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const splitRow = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  return lines.slice(1).map((line) => {
    const cells = splitRow(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] ?? '';
    });
    return obj;
  });
}

const FLUTTERWAVE_SCRIPT_SRC = 'https://checkout.flutterwave.com/v3.js';
const FLUTTERWAVE_LOAD_TIMEOUT_MS = 15000;

// Lazy-loads Flutterwave v3 Inline Checkout script on demand
export function loadFlutterwaveScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as unknown as { FlutterwaveCheckout?: unknown }).FlutterwaveCheckout) {
      resolve();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${FLUTTERWAVE_SCRIPT_SRC}"]`
    );
    if (existing?.dataset.loaded === 'true') {
      resolve();
      return;
    }

    const script = existing ?? document.createElement('script');
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };

    const onLoad = () => {
      if (settled) return;
      settled = true;
      script.dataset.loaded = 'true';
      cleanup();
      resolve();
    };

    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      script.remove();
      reject(new Error('Failed to load Flutterwave checkout script'));
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      script.remove();
      reject(new Error('Timed out while loading Flutterwave checkout script'));
    }, FLUTTERWAVE_LOAD_TIMEOUT_MS);

    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);

    if (!existing) {
      script.src = FLUTTERWAVE_SCRIPT_SRC;
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

/** Shows a score without floating-point noise (31.299999999999997 -> 31.3, 80.0 -> 80). */
export function formatScore(value: unknown): string {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '—';
  return String(Math.round(n * 100) / 100);
}

/** Consistent one-decimal percentage for averages everywhere in the app. */
export function formatAverage(value: unknown, digits = 1): string {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '—';
  return `${n.toFixed(digits)}%`;
}

export interface DueChipInfo {
  label: string;
  relative: string;
  isOverdue: boolean;
}

/** Formats a due timestamp into a readable chip plus relative status (e.g. "Due Tue 22 Dec, 11:13 AM" / "in 4 days"). */
export function formatDueChip(value: string | null | undefined, nowMs: number = Date.now()): DueChipInfo | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const weekday = d.toLocaleDateString('en-NG', { weekday: 'short' });
  const day = d.getDate();
  const month = d.toLocaleDateString('en-NG', { month: 'short' });
  const hasTime = /T\d{2}:\d{2}/.test(value) || /\s\d{2}:\d{2}/.test(value);
  const timePart = hasTime
    ? `, ${d.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()}`
    : '';
  const label = `Due ${weekday} ${day} ${month}${timePart}`;

  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDue = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDue - startOfToday) / 86_400_000);
  const isOverdue = hasTime ? d.getTime() < nowMs : dayDiff < 0;

  let relative: string;
  if (dayDiff === 0) {
    relative = isOverdue ? 'overdue today' : 'due today';
  } else if (dayDiff === 1) {
    relative = 'tomorrow';
  } else if (dayDiff > 1) {
    relative = `in ${dayDiff} days`;
  } else if (dayDiff === -1) {
    relative = '1 day overdue';
  } else {
    relative = `${Math.abs(dayDiff)} days overdue`;
  }

  return { label, relative, isOverdue };
}

/** Strips a repeated leading subject name or trailing " · {subject}" from a homework title. */
export function displayHomeworkTitle(title: string, subjectName?: string | null): string {
  const cleanTitle = (title || '').trim();
  const cleanSubj = (subjectName || '').trim();
  if (!cleanTitle || !cleanSubj) return cleanTitle;
  let result = cleanTitle;
  const lowerSubj = cleanSubj.toLowerCase();

  if (result.toLowerCase().startsWith(lowerSubj)) {
    const rest = result.slice(cleanSubj.length).replace(/^[\s:\-–—·/]+/, '').trim();
    if (rest.length > 0) result = rest;
  }

  const trailingMatch = result.match(/^(.*?)\s*·\s*([^·]+)$/);
  if (trailingMatch && trailingMatch[2].trim().toLowerCase() === lowerSubj) {
    const head = trailingMatch[1].trim();
    if (head.length > 0) result = head;
  }

  return result;
}

/** Returns grading scale bands sorted highest-first for compact report card legends. */
export function buildGradeLegend(scale?: GradeBand[]): GradeBand[] {
  const source: GradeBand[] =
    scale && scale.length > 0
      ? scale
      : [
          { grade: 'A1', min: 75, max: 100, remark: 'Excellent' },
          { grade: 'B2', min: 70, max: 74, remark: 'Very Good' },
          { grade: 'B3', min: 65, max: 69, remark: 'Good' },
          { grade: 'C4', min: 60, max: 64, remark: 'Credit' },
          { grade: 'C5', min: 55, max: 59, remark: 'Credit' },
          { grade: 'C6', min: 50, max: 54, remark: 'Credit' },
          { grade: 'D7', min: 45, max: 49, remark: 'Pass' },
          { grade: 'E8', min: 40, max: 44, remark: 'Pass' },
          { grade: 'F9', min: 0, max: 39, remark: 'Fail' },
        ];
  return [...source].sort((a, b) => b.min - a.min);
}

