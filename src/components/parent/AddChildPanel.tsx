import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, Copy, GraduationCap, HelpCircle, Pencil, Send, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { GuardianLinkRequest, SchoolClass } from '../../types/database';
import { Modal, openHelpArticle, StatusText } from '../ui/Primitives';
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
      message: 'Child link requests are not set up on this portal yet. Please ask the School Office to update the database setup.',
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

  return { code, message: 'Could not send your request. Please try again or contact the School Office.' };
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
        issues.push('Use Mother, Father, Guardian, or Other');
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
          `${sent} child request${sent === 1 ? '' : 's'} sent`,
          failed > 0
            ? `${failed} could not be sent — check the list below.`
            : 'The School Office has been notified for approval.'
        );
        onSubmitted?.();
      } else {
        notify('error', 'No requests could be sent', 'Check the details and try again.');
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
      title={bulkResults ? 'Child link requests sent' : 'Add several children'}
      subtitle={
        bulkResults
          ? 'The School Office will review each request. Your children appear once approved.'
          : `Type one child per line: First name, Surname, Relationship (optional, up to ${MAX_BULK_CHILDREN} children).`
      }
    >
      {!bulkResults ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <span>Relationship used when left blank on a line:</span>
            <select
              value={defaultRelationship}
              onChange={(e) => setDefaultRelationship(e.target.value)}
              aria-label="Default relationship"
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800"
            >
              {VALID_RELATIONSHIPS.map((rel) => (
                <option key={rel} value={rel}>
                  {rel}
                </option>
              ))}
            </select>
          </div>

          <textarea
            rows={6}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={`Chidi, Okafor, Mother\nAda, Okafor`}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
          />

          {rawLines.length > MAX_BULK_CHILDREN && (
            <p className="text-xs font-medium text-amber-700">
              Only the first {MAX_BULK_CHILDREN} lines will be sent in this batch ({rawLines.length} entered).
            </p>
          )}

          {parsedLines.length > 0 && (
            <div className="max-h-52 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">First name</th>
                    <th className="px-3 py-2">Surname</th>
                    <th className="px-3 py-2">Relationship</th>
                    <th className="px-3 py-2">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsedLines.map((row) => (
                    <tr key={row.index} className={row.valid ? '' : 'bg-red-50/60'}>
                      <td className="px-3 py-2 font-medium text-slate-900">{row.firstName || '—'}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{row.surname || '—'}</td>
                      <td className="px-3 py-2 text-slate-600">{row.relationship || '—'}</td>
                      <td className="px-3 py-2">
                        {row.valid ? (
                          <span className="font-semibold text-emerald-700">Ready</span>
                        ) : (
                          <span className="text-red-700">{row.issues.join(', ')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={bulkBusy || validCount === 0}
              onClick={() => void handleBulkSubmit()}
              className="min-h-[42px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {bulkBusy
                ? 'Sending requests...'
                : `Send ${validCount} request${validCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              {bulkResults.filter((r) => r.status === 'sent').length} sent ·{' '}
              {bulkResults.filter((r) => r.status === 'failed').length} failed
            </span>
            <button
              type="button"
              onClick={async () => {
                const text = bulkResults
                  .map(
                    (r) =>
                      `${r.firstName} ${r.surname} · ${r.relationship} — ${
                        r.status === 'sent' ? 'Waiting for approval' : `Failed: ${r.error || 'Error'}`
                      }`
                  )
                  .join('\n');
                try {
                  await navigator.clipboard.writeText(text);
                  notify('success', 'Summary copied');
                } catch {
                  notify('error', 'Could not copy');
                }
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy all</span>
            </button>
          </div>

          <div className="max-h-72 space-y-2 overflow-auto">
            {bulkResults.map((r) => (
              <div
                key={`${r.firstName}-${r.surname}`}
                className={`rounded-xl border p-3 text-xs ${
                  r.status === 'failed' ? 'border-red-200 bg-red-50/60' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {r.firstName} {r.surname}
                    </p>
                    <p className="mt-0.5 text-slate-600">{r.relationship}</p>
                  </div>
                  <StatusText
                    tone={r.status === 'sent' ? 'warning' : 'danger'}
                    label={r.status === 'sent' ? 'Waiting for approval' : 'Failed'}
                  />
                </div>
                {r.status === 'failed' && r.error && (
                  <p className="mt-1 text-red-700">{r.error}</p>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setBulkResults(null);
                setBulkText('');
              }}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Add more
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              Done
            </button>
          </div>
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
        notify('success', 'Request updated', 'Your submitted child details have been updated.');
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
          'Request sent',
          'The school office has been notified. If your child is not yet registered, they can register and link them in one step.'
        );
      }
      clearForm();
      await loadMyRequests();
    } catch (err) {
      const { message } = getRpcErrorMessage(err);
      if (/more than one student/i.test(message)) setNeedsClass(true);
      setSubmitError(message);
      notify('error', editingRequestId ? 'Could not update request' : 'Could not add child', message);
    } finally {
      setSubmitting(false);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const requestName = (r: GuardianLinkRequest) =>
    `${r.first_name || ''} ${r.surname}`.trim();

  return (
    <div className="mx-auto max-w-xl space-y-5">
      {onboarding && (
        <div className="rounded-2xl border border-blue-100 bg-blue-50/70 px-5 py-4">
          <p className="text-sm font-bold text-slate-900">One last step: add your child</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Your account is ready. Tell us your child&apos;s name so the School Office can link them to you. Your
            portal opens as soon as they approve.
          </p>
        </div>
      )}

      {pendingRequests.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <Clock className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-amber-950">Waiting for school approval</h2>
              <p className="mt-1 text-xs leading-relaxed text-amber-900/90">
                Your request for <strong>{pendingRequests.map(requestName).join(', ')}</strong> has been sent to the
                School Office. Once they confirm it, your child&apos;s results, attendance, homework, and fees will
                appear here automatically.
              </p>
              <p className="mt-2 text-xs text-amber-800">
                If it has been more than a school day, send a quick message or WhatsApp to the School Office.
              </p>
            </div>
          </div>
        </div>
      )}

      <div ref={formTopRef} className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-brand">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editingRequestId
                  ? 'Update child request'
                  : pendingRequests.length > 0
                    ? 'Add another child'
                    : 'Add your child'}
              </h2>
              <p className="text-xs text-slate-600">
                {editingRequestId
                  ? 'Edit your submitted details below and save your update.'
                  : 'Enter your child’s details — even if they are not registered yet. The School Office will approve and link them.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openHelpArticle('parent-add-child')}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand hover:bg-blue-50"
          >
            <HelpCircle className="h-4 w-4" />
            <span className="hidden sm:inline">How this works</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="child-first" className="block text-xs font-medium text-slate-700">
                Child&apos;s first name
              </label>
              <input
                id="child-first"
                type="text"
                required
                autoComplete="off"
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value);
                  setSubmitError(null);
                }}
                placeholder="e.g. Chidi"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="child-surname" className="block text-xs font-medium text-slate-700">
                Child&apos;s surname
              </label>
              <input
                id="child-surname"
                type="text"
                required
                autoComplete="off"
                value={surname}
                onChange={(e) => {
                  setSurname(e.target.value);
                  setSubmitError(null);
                }}
                placeholder="e.g. Okafor"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="child-class" className="block text-xs font-medium text-slate-700">
                Class {needsClass ? '' : '(optional)'}
              </label>
              <select
                id="child-class"
                required={needsClass}
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSubmitError(null);
                }}
                className={`mt-1 min-h-[44px] w-full rounded-lg border bg-white px-3 text-sm ${
                  needsClass ? 'border-amber-400 ring-2 ring-amber-100' : 'border-slate-200'
                }`}
              >
                <option value="">{needsClass ? 'Choose your child’s class' : 'Not sure / skip'}</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${c.name} ${c.arm || ''}`.trim()}
                  </option>
                ))}
              </select>
              {needsClass && (
                <p className="mt-1 text-[11px] text-amber-800">
                  More than one student has this name. Pick the class to tell them apart.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="child-gender" className="block text-xs font-medium text-slate-700">
                Gender (optional)
              </label>
              <select
                id="child-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as '' | 'male' | 'female')}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Not specified</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>

            <div>
              <label htmlFor="child-rel" className="block text-xs font-medium text-slate-700">
                Your relationship
              </label>
              <select
                id="child-rel"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                {VALID_RELATIONSHIPS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
            >
              {submitError}
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              <span>
                {submitting
                  ? editingRequestId
                    ? 'Updating...'
                    : 'Sending request...'
                  : editingRequestId
                    ? 'Update request'
                    : 'Send request'}
              </span>
            </button>
            {editingRequestId ? (
              <button
                type="button"
                onClick={clearForm}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel edit
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setBulkOpen(true)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Users className="h-4 w-4" />
                <span>Add several children</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {requests.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Clock className="h-4 w-4 text-slate-500" />
            <span>Your requests</span>
          </div>
          <ul className="mt-3 divide-y divide-slate-100">
            {requests.map((r) => (
              <li key={r.id} className="py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-slate-900">{requestName(r)}</p>
                    {(r.is_new_student || !r.student_id) && (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                        New child
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText
                      tone={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'warning'}
                      label={r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Rejected' : 'Waiting for approval'}
                    />
                    {r.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => startEditRequest(r)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-0.5 text-slate-500 tabular-nums">
                  {r.relationship}
                  {r.requested_gender ? ` · ${r.requested_gender === 'female' ? 'Female' : 'Male'}` : ''} · Sent {formatDateTime(r.created_at)}
                </p>
                {r.admin_notes && <p className="mt-1 text-slate-600">Note: {r.admin_notes}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <BulkAddChildrenModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onSubmitted={() => void loadMyRequests()}
      />
    </div>
  );
}
