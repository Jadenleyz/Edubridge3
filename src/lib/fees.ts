import type { StudentFee } from '../types/database';

const STATUS_RANK: Record<StudentFee['status'], number> = {
  unpaid: 0,
  partial: 1,
  paid: 2,
  waived: 3,
};

/**
 * Default invoice ordering:
 * 1. unpaid -> partial -> paid -> waived
 * 2. due_date ascending (oldest due first; invoices with no due date sort after dated ones)
 * 3. created_at descending (newest created first)
 */
export function sortInvoicesDefault<T extends Pick<StudentFee, 'status' | 'due_date' | 'created_at'>>(
  list: T[]
): T[] {
  return [...list].sort((a, b) => {
    const rankDiff = (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99);
    if (rankDiff !== 0) return rankDiff;

    const aDue = a.due_date ? a.due_date.slice(0, 10) : '';
    const bDue = b.due_date ? b.due_date.slice(0, 10) : '';
    if (aDue && bDue && aDue !== bDue) return aDue.localeCompare(bDue);
    if (aDue && !bDue) return -1;
    if (!aDue && bDue) return 1;

    const aCreated = a.created_at || '';
    const bCreated = b.created_at || '';
    return bCreated.localeCompare(aCreated);
  });
}

export function buildBankTransferReference(fee: Pick<StudentFee, 'id' | 'student'>): string {
  const adm = (fee.student?.admission_number || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(-6);
  const shortId = fee.id.replace(/-/g, '').slice(0, 6).toUpperCase();
  return adm ? `EDB-${adm}-${shortId}` : `EDB-${shortId}`;
}

export const ALLOWED_PROOF_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_PROOF_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validatePaymentProofFile(file: File): string | null {
  if (!ALLOWED_PROOF_MIME_TYPES.includes(file.type as (typeof ALLOWED_PROOF_MIME_TYPES)[number])) {
    return 'Upload a JPG, PNG, WebP image, or PDF file.';
  }
  if (file.size <= 0) return 'Selected file appears to be empty.';
  if (file.size > MAX_PROOF_FILE_BYTES) return 'File is too large. Maximum size is 10 MB.';
  return null;
}

/** Keeps only the digits of a typed amount, with at most one decimal point and two decimals. */
export function cleanAmount(typed: string): string {
  const [whole = '', ...rest] = typed.replace(/[^\d.]/g, '').split('.');
  const naira = whole.replace(/^0+(?=\d)/, '');
  return rest.length ? `${naira || '0'}.${rest.join('').slice(0, 2)}` : naira;
}

/** "50000" reads as "50,000" while it is being typed. */
export function withCommas(amount: string): string {
  const [whole, decimals] = amount.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimals === undefined ? grouped : `${grouped}.${decimals}`;
}

/** What is left on one fee. A waived fee has nothing left. */
export function leftToPay(f: Pick<StudentFee, 'amount_due' | 'amount_paid' | 'status'>): number {
  return f.status === 'waived' ? 0 : Math.max(0, Number(f.amount_due) - Number(f.amount_paid));
}

/** When a fee is due, in a few words, and whether that day has passed. */
export function dueWords(dueDate: string | null | undefined, today: string): { text: string; late: boolean } | null {
  if (!dueDate) return null;
  const due = dueDate.slice(0, 10);
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  if (Number.isNaN(days)) return null;
  if (days < 0) return { text: `${-days} day${days === -1 ? '' : 's'} late`, late: true };
  if (days === 0) return { text: 'Due today', late: false };
  if (days === 1) return { text: 'Due tomorrow', late: false };
  const date = new Date(`${due}T00:00:00Z`);
  const text =
    days < 7
      ? date.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
      : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return { text: `Due ${text}`, late: false };
}

export interface StudentAccount {
  studentId: string;
  fees: StudentFee[];
  due: number;
  paid: number;
  left: number;
  /** The earliest due date among the fees that are not finished. */
  nextDue: string | null;
}

/** One line per student, the largest amount left first. */
export function groupByStudent(fees: StudentFee[]): StudentAccount[] {
  const accounts = new Map<string, StudentAccount>();
  for (const f of fees) {
    const acc = accounts.get(f.student_id) || { studentId: f.student_id, fees: [], due: 0, paid: 0, left: 0, nextDue: null };
    acc.fees.push(f);
    if (f.status !== 'waived') {
      acc.due += Number(f.amount_due);
      acc.paid += Number(f.amount_paid);
    }
    const left = leftToPay(f);
    acc.left += left;
    if (left > 0 && f.due_date && (!acc.nextDue || f.due_date < acc.nextDue)) acc.nextDue = f.due_date;
    accounts.set(f.student_id, acc);
  }
  return [...accounts.values()].sort((a, b) => b.left - a.left);
}
