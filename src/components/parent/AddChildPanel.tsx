import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { GuardianLinkRequest, SchoolClass } from '../../types/database';
import { textLink } from '../ui/buttons';
import { Chips } from '../ui/Chips';
import { Modal } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

interface Props {
  onLinked?: () => void;
  /** First-time setup right after sign-up: a child must be added before the portal opens. */
  onboarding?: boolean;
}

const VALID_RELATIONSHIPS = ['Mother', 'Father', 'Guardian', 'Other'] as const;
const MAX_BULK_CHILDREN = 20;

interface ParsedChildLine {
  index: number;
  firstName: string;
  surname: string;
  relationship: string;
  valid: boolean;
  issues: string[];
}

interface BulkChildResult {
  firstName: string;
  surname: string;
  relationship: string;
  status: 'sent' | 'failed';
  error?: string;
}

function normalizeRelationship(raw: string, fallback: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return fallback;
  const match = VALID_RELATIONSHIPS.find((r) => r.toLowerCase() === trimmed);
  return match || trimmed;
}

function getRpcErrorMessage(err: unknown): { message: string; code?: string } {
  const obj = err && typeof err === 'object' ? (err as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown }) : null;
  const code = typeof obj?.code === 'string' ? obj.code : undefined;
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof obj?.message === 'string'
        ? obj.message
        : '';

  if (code === 'PGRST202' || code === '42883' || code === '42P01' || /schema cache|could not find the function/i.test(rawMessage)) {
    return {
      code,
      message: 'Adding a child is not ready on this app yet. Please tell the school office.',
    };
  }

  if (rawMessage.trim()) {
    return { code, message: rawMessage.trim() };
  }

  if (typeof obj?.details === 'string' && obj.details.trim()) {
    return { code, message: obj.details.trim() };
  }

  if (typeof obj?.hint === 'string' && obj.hint.trim()) {
    return { code, message: obj.hint.trim() };
  }

  return { code, message: 'Check your network and try again, or call the school office.' };
}

async function sendChildLinkRequest(
  sb: ReturnType<typeof requireSupabase>,
  params: {
    schoolId: string;
    firstName: string;
    surname: string;
    relationship: string;
    classId?: string;
    gender?: 'male' | 'female';
  }
) {
  const basePayload = {
    p_school_id: params.schoolId,
    p_first_name: params.firstName.trim(),
    p_surname: params.surname.trim(),
    p_relationship: params.relationship,
  };

  // Omit optional null params so this works with 4-arg, 5-arg, and 6-arg RPC signatures.
  const payload = {
    ...basePayload,
    ...(params.classId ? { p_class_id: params.classId } : {}),
    ...(params.gender ? { p_gender: params.gender } : {}),
  };
  let { error } = await sb.rpc('request_child_link', payload);

  // Backward compatibility if the live DB has an older 5-arg or 4-arg function.
  if (error && params.gender && (error.code === 'PGRST202' || error.code === '42883')) {
    const withoutGender = {
      ...basePayload,
      ...(params.classId ? { p_class_id: params.classId } : {}),
    };
    error = (await sb.rpc('request_child_link', withoutGender)).error;
  }
  if (error && params.classId && (error.code === 'PGRST202' || error.code === '42883')) {
    error = (await sb.rpc('request_child_link', basePayload)).error;
  }

  if (error) {
    const { message } = getRpcErrorMessage(error);
    const wrapped = new Error(message);
    (wrapped as Error & { code?: string }).code = error.code;
    throw wrapped;
  }
}

async function updateChildLinkRequest(
  sb: ReturnType<typeof requireSupabase>,
  params: {
    schoolId: string;
    requestId: string;
    firstName: string;
    surname: string;
    relationship: string;
    classId?: string;
    gender?: 'male' | 'female';
  }
) {
  const { error } = await sb.rpc('update_child_link_request', {
    p_school_id: params.schoolId,
    p_request_id: params.requestId,
    p_first_name: params.firstName.trim(),
    p_surname: params.surname.trim(),
    p_relationship: params.relationship,
    p_class_id: params.classId || null,
    p_gender: params.gender || null,
  });
  if (error) {
    const { message } = getRpcErrorMessage(error);
    const wrapped = new Error(message);
    (wrapped as Error & { code?: string }).code = error.code;
    throw wrapped;
  }
}

/**
 * Bulk modal matching "Add several teachers" — paste up to 20 children,
 * validate live, send link requests via request_child_link, and review results.
 */
export function BulkAddChildrenModal({
  open,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  onSubmitted?: () => void;
}) {
  const { activeSchool } = useAuth();
  const { notify } = useToast();

  const [bulkText, setBulkText] = useState('');
  const [defaultRelationship, setDefaultRelationship] = useState<string>('Mother');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResults, setBulkResults] = useState<BulkChildResult[] | null>(null);

  useEffect(() => {
    if (!open) {
      setBulkText('');
      setBulkResults(null);
      setBulkBusy(false);
    }
  }, [open]);

  const rawLines = useMemo(
    () =>
      bulkText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [bulkText]
  );

  const parsedLines = useMemo<ParsedChildLine[]>(() => {
    const seen = new Set<string>();
    return rawLines.slice(0, MAX_BULK_CHILDREN).map((line, idx) => {
      const parts = line.split(/[,\t]+/).map((p) => p.trim());
      const firstName = parts[0] || '';
      const surname = parts[1] || '';
      const relRaw = parts[2] || '';
      const relationship = normalizeRelationship(relRaw, defaultRelationship);
      const issues: string[] = [];

      if (!firstName) issues.push('Missing first name');
      if (!surname) issues.push('Missing surname');
      if (firstName && surname) {
        const key = `${firstName} ${surname}`.toLowerCase();
        if (seen.has(key)) issues.push('Listed twice');
        seen.add(key);
      }
      if (
        relRaw &&
        !VALID_RELATIONSHIPS.some((r) => r.toLowerCase() === relRaw.trim().toLowerCase())
      ) {
        issues.push('Use Mother, Father, Guardian or Other');
      }

      return {
        index: idx,
        firstName,
        surname,
        relationship,
        valid: issues.length === 0,
        issues,
      };
    });
  }, [defaultRelationship, rawLines]);

  const validCount = parsedLines.filter((l) => l.valid).length;

  const handleBulkSubmit = async () => {
    if (!activeSchool) return;
    const valid = parsedLines.filter((l) => l.valid);
    if (valid.length === 0) return;
    setBulkBusy(true);
    try {
      const sb = requireSupabase();
      const results: BulkChildResult[] = [];
      for (const row of valid) {
        try {
          await sendChildLinkRequest(sb, {
            schoolId: activeSchool.id,
            firstName: row.firstName,
            surname: row.surname,
            relationship: row.relationship,
          });
          results.push({
            firstName: row.firstName,
            surname: row.surname,
            relationship: row.relationship,
            status: 'sent',
          });
        } catch (err) {
          results.push({
            firstName: row.firstName,
            surname: row.surname,
            relationship: row.relationship,
            status: 'failed',
            error: getRpcErrorMessage(err).message,
          });
        }
      }

      setBulkResults(results);
      const sent = results.filter((r) => r.status === 'sent').length;
      const failed = results.length - sent;
      if (sent > 0) {
        notify(
          'success',
          `Sent ${sent} ${sent === 1 ? 'child' : 'children'} to the school`,
          failed > 0
            ? `${failed} did not go. Check the list.`
            : 'The school office will check them.'
        );
        onSubmitted?.();
      } else {
        notify('error', 'Nothing was sent', 'Check the names and try again.');
      }
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={bulkResults ? 'Sent to the school' : 'Add several children'}
    >
      {!bulkResults ? (
        <div className="space-y-5">
          <label className="block">
            <span className="label">One child on each line: first name, surname</span>
            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`Chidi, Okafor\nAda, Okafor`}
              className="field mt-1.5 w-full"
            />
          </label>
          <label className="block">
            <span className="label">You are their</span>
            <select value={defaultRelationship} onChange={(e) => setDefaultRelationship(e.target.value)} className="field mt-1.5">
              {VALID_RELATIONSHIPS.map((rel) => (
                <option key={rel} value={rel}>
                  {rel === 'Other' ? 'Other relative' : rel}
                </option>
              ))}
            </select>
          </label>

          {rawLines.length > MAX_BULK_CHILDREN && (
            <p className="text-sm font-bold text-amber-700">Only the first {MAX_BULK_CHILDREN} children will be sent.</p>
          )}
          {parsedLines.length > 0 && (
            <ul className="divide-y divide-slate-200 border-y border-slate-200">
              {parsedLines.map((row) => (
                <li key={row.index} className="flex min-h-[48px] items-center justify-between gap-3 py-2">
                  <span className="font-bold">{`${row.firstName} ${row.surname}`.trim() || 'No name'}</span>
                  <span className={`text-right text-sm font-bold ${row.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                    {row.valid ? row.relationship : row.issues.join(', ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <button type="button" disabled={bulkBusy || validCount === 0} onClick={() => void handleBulkSubmit()} className="btn-main w-full">
            {bulkBusy ? 'Sending...' : validCount === 0 ? 'Send to the school' : `Send ${validCount} ${validCount === 1 ? 'child' : 'children'} to the school`}
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <p className="text-slate-600">The school office will check each name. Your children show here once they agree.</p>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {bulkResults.map((r) => (
              <li key={`${r.firstName}-${r.surname}`} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-bold">
                    {r.firstName} {r.surname}
                  </span>
                  <span className={`text-sm font-bold ${r.status === 'sent' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {r.status === 'sent' ? 'Sent' : 'Not sent'}
                  </span>
                </div>
                {r.status === 'failed' && r.error && <p className="text-sm text-slate-600">{r.error}</p>}
              </li>
            ))}
          </ul>
          <button type="button" onClick={onClose} className="btn-main w-full">
            Done
          </button>
        </div>
      )}
    </Modal>
  );
}

export function AddChildPanel({ onLinked, onboarding = false }: Props) {
  const { activeSchool, user } = useAuth();
  const { notify } = useToast();

  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [classId, setClassId] = useState('');
  const [gender, setGender] = useState<'' | 'male' | 'female'>('');
  const [relationship, setRelationship] = useState('Mother');
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState<GuardianLinkRequest[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [needsClass, setNeedsClass] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const formTopRef = React.useRef<HTMLDivElement>(null);
  const onLinkedRef = React.useRef(onLinked);
  const lastApprovedCountRef = React.useRef(0);

  useEffect(() => {
    onLinkedRef.current = onLinked;
  }, [onLinked]);

  const loadMyRequests = useCallback(async () => {
    if (!activeSchool || !user) return;
    try {
      const sb = requireSupabase();
      const { data } = await sb
        .from('guardian_link_requests')
        .select('*')
        .eq('school_id', activeSchool.id)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      const list = (data as GuardianLinkRequest[]) || [];
      setRequests(list);
      const approvedCount = list.filter((r) => r.status === 'approved').length;
      if (approvedCount > lastApprovedCountRef.current) {
        lastApprovedCountRef.current = approvedCount;
        onLinkedRef.current?.();
      }
    } catch {
      // Quietly ignore if migration is not yet applied
    }
  }, [activeSchool, user]);

  const loadClasses = useCallback(async () => {
    if (!activeSchool) return;
    try {
      const sb = requireSupabase();
      const { data } = await sb
        .from('classes')
        .select('id, name, arm, level_order')
        .eq('school_id', activeSchool.id)
        .order('level_order', { ascending: true })
        .order('arm', { ascending: true });
      setClasses((data as SchoolClass[]) || []);
    } catch {
      setClasses([]);
    }
  }, [activeSchool]);

  useEffect(() => {
    void loadMyRequests();
    void loadClasses();
  }, [loadMyRequests, loadClasses]);

  const clearForm = () => {
    setFirstName('');
    setSurname('');
    setClassId('');
    setGender('');
    setRelationship('Mother');
    setEditingRequestId(null);
    setNeedsClass(false);
    setSubmitError(null);
  };

  const startEditRequest = (req: GuardianLinkRequest) => {
    setEditingRequestId(req.id);
    setFirstName(req.first_name || '');
    setSurname(req.surname || '');
    setClassId(req.requested_class_id || '');
    setGender(req.requested_gender === 'male' || req.requested_gender === 'female' ? req.requested_gender : '');
    setRelationship(req.relationship || 'Mother');
    setNeedsClass(false);
    setSubmitError(null);
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const sb = requireSupabase();
      if (editingRequestId) {
        await updateChildLinkRequest(sb, {
          schoolId: activeSchool.id,
          requestId: editingRequestId,
          firstName,
          surname,
          relationship,
          classId: classId || undefined,
          gender: gender || undefined,
        });
        notify('success', 'Saved');
      } else {
        await sendChildLinkRequest(sb, {
          schoolId: activeSchool.id,
          firstName,
          surname,
          relationship,
          classId: classId || undefined,
          gender: gender || undefined,
        });
        notify(
          'success',
          'Sent to the school',
          'The school office will check it.'
        );
      }
      clearForm();
      await loadMyRequests();
    } catch (err) {
      const { message } = getRpcErrorMessage(err);
      if (/more than one student/i.test(message)) setNeedsClass(true);
      setSubmitError(message);
      notify('error', editingRequestId ? 'Not saved' : 'Not sent', message);
    } finally {
      setSubmitting(false);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const requestName = (r: GuardianLinkRequest) => `${r.first_name || ''} ${r.surname}`.trim();

  return (
    <div className="mx-auto max-w-xl space-y-7">
      {onboarding && pendingRequests.length === 0 && (
        <div className="rounded-xl bg-slate-100 p-4">
          <p className="font-bold">One last step</p>
          <p className="text-sm text-slate-600">Tell us your child&apos;s name. The app opens as soon as the school agrees.</p>
        </div>
      )}

      {pendingRequests.length > 0 && (
        <div className="rounded-xl bg-amber-50 p-4 text-amber-950">
          <p className="font-bold">Waiting for the school</p>
          <p className="mt-0.5 text-sm">
            The school office has your request for {pendingRequests.map(requestName).join(', ')}. If they have not answered after a school day, call
            or message them.
          </p>
        </div>
      )}

      <div ref={formTopRef} className="scroll-mt-20">
        <h2 className="text-xl font-bold tracking-tight">
          {editingRequestId ? 'Change what you sent' : pendingRequests.length > 0 ? 'Add another child' : 'Add your child'}
        </h2>
        {!editingRequestId && <p className="text-sm text-slate-600">Type the name the school knows. New children are welcome too.</p>}

        <form onSubmit={handleSubmit} className="mt-4 space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block">
              <span className="label">First name</span>
              <input
                type="text"
                required
                autoComplete="off"
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value);
                  setSubmitError(null);
                }}
                className="field mt-1.5"
              />
            </label>
            <label className="block">
              <span className="label">Surname</span>
              <input
                type="text"
                required
                autoComplete="off"
                value={surname}
                onChange={(e) => {
                  setSurname(e.target.value);
                  setSubmitError(null);
                }}
                className="field mt-1.5"
              />
            </label>
            <label className="block">
              <span className="label">Class</span>
              <select
                required={needsClass}
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSubmitError(null);
                }}
                className="field mt-1.5"
              >
                <option value="">{needsClass ? 'Choose the class' : 'I am not sure'}</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${c.name} ${c.arm || ''}`.trim()}
                  </option>
                ))}
              </select>
              {needsClass && <span className="mt-1 block text-sm font-bold text-amber-700">Two students have this name. Choose the class.</span>}
            </label>
            <label className="block">
              <span className="label">You are their</span>
              <select value={relationship} onChange={(e) => setRelationship(e.target.value)} className="field mt-1.5">
                {VALID_RELATIONSHIPS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel === 'Other' ? 'Other relative' : rel}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Chips<'' | 'male' | 'female'>
            label="Boy or girl"
            value={gender}
            onChange={(g) => setGender(g === gender ? '' : g)}
            options={[
              { id: 'male', label: 'Boy' },
              { id: 'female', label: 'Girl' },
            ]}
          />

          {submitError && (
            <p role="alert" className="rounded-xl bg-red-50 p-4 font-bold text-red-800">
              {submitError}
            </p>
          )}

          <div className="flex flex-col gap-3">
            <button type="submit" disabled={submitting} className="btn-main">
              {submitting ? 'Sending...' : editingRequestId ? 'Save changes' : 'Send to the school'}
            </button>
            <button type="button" onClick={editingRequestId ? clearForm : () => setBulkOpen(true)} className="btn-plain">
              {editingRequestId ? 'Leave it as it was' : 'Add several children at once'}
            </button>
          </div>
        </form>
      </div>

      {requests.length > 0 && (
        <section>
          <h2 className="text-xl font-bold tracking-tight">What you have sent</h2>
          <ul className="mt-1 divide-y divide-slate-200 border-b border-slate-200">
            {requests.map((r) => (
              <li key={r.id} className="flex min-h-[68px] items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-bold">{requestName(r)}</p>
                  <p className="text-sm text-slate-600">Sent {formatDate(r.created_at)}</p>
                  {r.admin_notes && <p className="text-sm text-slate-600">The school says: {r.admin_notes}</p>}
                </div>
                {r.status === 'pending' ? (
                  <button type="button" onClick={() => startEditRequest(r)} className={textLink}>
                    Change
                  </button>
                ) : (
                  <span className={`shrink-0 text-sm font-bold ${r.status === 'approved' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {r.status === 'approved' ? 'Added' : 'Not accepted'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <BulkAddChildrenModal open={bulkOpen} onClose={() => setBulkOpen(false)} onSubmitted={() => void loadMyRequests()} />
    </div>
  );
}
