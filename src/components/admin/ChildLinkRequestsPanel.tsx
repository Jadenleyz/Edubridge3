import React, { useCallback, useEffect, useState } from 'react';
import { Check, Inbox, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { GuardianLinkRequest, SchoolClass } from '../../types/database';
import { EmptyState, Modal, SkeletonRows, StatusText } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

interface Props {
  onCountChange?: (pendingCount: number) => void;
  onApproved?: () => void;
}

function getErrMsg(err: unknown): string | undefined {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return undefined;
}

export function ChildLinkRequestsPanel({ onCountChange, onApproved }: Props) {
  const { activeSchool } = useAuth();
  const { notify } = useToast();

  const [requests, setRequests] = useState<GuardianLinkRequest[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<GuardianLinkRequest | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [approveTarget, setApproveTarget] = useState<GuardianLinkRequest | null>(null);
  const [approveClassId, setApproveClassId] = useState('');
  const [approveGender, setApproveGender] = useState<'male' | 'female'>('male');

  const loadRequests = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
    try {
      const sb = requireSupabase();
      const [reqRes, clsRes] = await Promise.all([
        sb
          .from('guardian_link_requests')
          .select(
            '*, parent:parents(full_name, email, phone), student:students(first_name, last_name, admission_number, current_class_id, class:classes(name, arm)), requested_class:classes!guardian_link_requests_requested_class_id_fkey(name, arm)'
          )
          .eq('school_id', activeSchool.id)
          .order('created_at', { ascending: false }),
        sb
          .from('classes')
          .select('id, name, arm, level_order')
          .eq('school_id', activeSchool.id)
          .order('level_order', { ascending: true })
          .order('arm', { ascending: true }),
      ]);

      let list: GuardianLinkRequest[] = [];
      if (reqRes.error) {
        // Fallback if requested_class_id column is not yet added in live DB
        const fallback = await sb
          .from('guardian_link_requests')
          .select(
            '*, parent:parents(full_name, email, phone), student:students(first_name, last_name, admission_number, current_class_id, class:classes(name, arm))'
          )
          .eq('school_id', activeSchool.id)
          .order('created_at', { ascending: false });
        if (fallback.error) throw fallback.error;
        list = (fallback.data as GuardianLinkRequest[]) || [];
      } else {
        list = (reqRes.data as GuardianLinkRequest[]) || [];
      }

      setClasses((clsRes.data as SchoolClass[]) || []);
      setRequests(list);
      onCountChange?.(list.filter((r) => r.status === 'pending').length);
    } catch (err) {
      notify('error', 'Could not load child requests', getErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify, onCountChange]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleDecision = async (
    req: GuardianLinkRequest,
    decision: 'approved' | 'rejected',
    notes?: string,
    extra?: { classId?: string; gender?: 'male' | 'female' }
  ) => {
    if (!activeSchool) return;
    setBusyId(req.id);
    try {
      const sb = requireSupabase();
      const basePayload = {
        p_school_id: activeSchool.id,
        p_request_id: req.id,
        p_decision: decision,
        p_admin_notes: notes?.trim() || null,
      };
      const payload =
        extra?.classId || extra?.gender
          ? {
              ...basePayload,
              p_class_id: extra.classId || null,
              p_gender: extra.gender || null,
            }
          : basePayload;
      const { error } = await sb.rpc('decide_child_link_request', payload);
      if (error) throw error;
      notify(
        'success',
        decision === 'approved'
          ? req.is_new_student || !req.student_id
            ? 'Student registered & linked'
            : 'Child linked'
          : 'Request rejected',
        decision === 'approved'
          ? 'The parent can now view this child in their portal. Both sides were notified.'
          : 'The parent has been notified.'
      );
      setRejectTarget(null);
      setRejectNote('');
      setApproveTarget(null);
      await loadRequests();
      if (decision === 'approved') onApproved?.();
    } catch (err) {
      notify('error', 'Could not update request', getErrMsg(err));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <SkeletonRows rows={4} cols={4} />;

  if (requests.length === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title="No child requests yet"
        description="When parents sign up with an invitation link and request to add their child, requests will appear here for approval."
      />
    );
  }

  return (
    <div className="space-y-3">
      {requests.map((req) => {
        const isNewStudent = Boolean(req.is_new_student || !req.student_id);
        const studentName = req.student
          ? `${req.student.first_name} ${req.student.last_name}`.trim()
          : `${req.first_name || ''} ${req.surname}`.trim();
        const classText = req.student?.class
          ? `${req.student.class.name} ${req.student.class.arm}`.trim()
          : req.requested_class
            ? `${req.requested_class.name} ${req.requested_class.arm}`.trim()
            : '';
        const isPending = req.status === 'pending';

        return (
          <div key={req.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900">
                    {req.parent?.full_name || 'Parent'}
                  </p>
                  <StatusText
                    tone={req.status === 'approved' ? 'success' : req.status === 'rejected' ? 'danger' : 'warning'}
                    label={req.status === 'approved' ? 'Approved' : req.status === 'rejected' ? 'Rejected' : 'Pending'}
                  />
                  {isNewStudent && (
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                      New child · will register on approve
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  {req.parent?.email}
                  {req.parent?.phone ? ` · ${req.parent.phone}` : ''}
                </p>
                <p className="text-xs text-slate-800">
                  Requested child: <span className="font-semibold">{studentName}</span>{' '}
                  {!isNewStudent && req.admission_number && req.admission_number !== 'NEW' && (
                    <span className="font-mono text-slate-500">({req.admission_number})</span>
                  )}
                  {classText ? ` · ${classText}` : ''}
                  {req.requested_gender ? ` · ${req.requested_gender === 'female' ? 'Female' : 'Male'}` : ''} · As{' '}
                  <span className="font-medium">{req.relationship}</span>
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">Submitted {formatDateTime(req.created_at)}</p>
                {req.admin_notes && (
                  <p className="text-xs text-slate-600">Note: {req.admin_notes}</p>
                )}
              </div>

              {isPending && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => {
                      if (isNewStudent) {
                        setApproveTarget(req);
                        setApproveClassId(req.requested_class_id || '');
                        setApproveGender(
                          req.requested_gender === 'female' || req.requested_gender === 'male'
                            ? req.requested_gender
                            : 'male'
                        );
                      } else {
                        void handleDecision(req, 'approved');
                      }
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{isNewStudent ? 'Register & approve' : 'Approve'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => {
                      setRejectTarget(req);
                      setRejectNote('');
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}

      <Modal
        open={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        title="Register & approve child"
        subtitle={
          approveTarget
            ? `${approveTarget.first_name || ''} ${approveTarget.surname}`.trim() +
              ` · Requested by ${approveTarget.parent?.full_name || 'Parent'}`
            : undefined
        }
        size="sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (approveTarget) {
              void handleDecision(approveTarget, 'approved', undefined, {
                classId: approveClassId || undefined,
                gender: approveGender,
              });
            }
          }}
          className="space-y-4"
        >
          <p className="text-xs text-slate-600">
            This student is not in your records yet. Confirm their class and gender to register them and link them to
            the parent right away.
          </p>
          <div>
            <label htmlFor="approve-class" className="block text-xs font-medium text-slate-700">
              Assign class
            </label>
            <select
              id="approve-class"
              required
              value={approveClassId}
              onChange={(e) => setApproveClassId(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
            >
              <option value="">Choose a class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.name} ${c.arm || ''}`.trim()}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="approve-gender" className="block text-xs font-medium text-slate-700">
              Gender
            </label>
            <select
              id="approve-gender"
              value={approveGender}
              onChange={(e) => setApproveGender(e.target.value as 'male' | 'female')}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
            >
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setApproveTarget(null)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(busyId)}
              className="min-h-[40px] rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busyId ? 'Registering...' : 'Register & approve'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject child link request"
        subtitle={rejectTarget?.parent?.full_name || undefined}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (rejectTarget) void handleDecision(rejectTarget, 'rejected', rejectNote);
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="reject-note" className="block text-xs font-medium text-slate-700">
              Reason (optional, sent to the parent)
            </label>
            <textarea
              id="reject-note"
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="e.g. Please confirm your child’s class with the school office."
              className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(busyId)}
              className="min-h-[40px] rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {busyId ? 'Saving...' : 'Reject request'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
