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
