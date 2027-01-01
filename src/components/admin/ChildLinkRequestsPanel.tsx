import React, { useCallback, useEffect, useState } from 'react';
import { Check, Inbox, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { GuardianLinkRequest, SchoolClass } from '../../types/database';
import { List, ListRow } from '../ui/ListRow';
import { EmptyState, Modal, SkeletonRows } from '../ui/Primitives';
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
      notify('error', 'The requests did not load', getErrMsg(err));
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
            ? 'Child added to the school'
            : 'Child added'
          : 'Request turned down',
        decision === 'approved'
          ? 'The parent can see this child now.'
          : 'The parent has been told.'
      );
      setRejectTarget(null);
      setRejectNote('');
      setApproveTarget(null);
      await loadRequests();
      if (decision === 'approved') onApproved?.();
    } catch (err) {
      notify('error', 'Nothing was changed', getErrMsg(err));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <SkeletonRows rows={4} cols={4} />;

  if (requests.length === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title="No one is waiting"
        description="When a parent asks to add a child, it shows here for you to accept."
      />
    );
  }

  const waiting = requests.filter((r) => r.status === 'pending');
  const done = requests.filter((r) => r.status !== 'pending');
  const describe = (req: GuardianLinkRequest) => {
    const isNew = Boolean(req.is_new_student || !req.student_id);
    const cls = req.student?.class || req.requested_class;
    return {
      isNew,
      child: req.student
        ? `${req.student.first_name} ${req.student.last_name}`.trim()
        : `${req.first_name || ''} ${req.surname}`.trim(),
      facts: [
        cls ? `${cls.name} ${cls.arm}`.trim() : '',
        !isNew && req.admission_number && req.admission_number !== 'NEW' ? req.admission_number : '',
        req.requested_gender ? (req.requested_gender === 'female' ? 'girl' : 'boy') : '',
      ]
        .filter(Boolean)
        .join(', '),
    };
  };

  return (
    <div>
      <h2 className="text-xl font-bold">Waiting for you</h2>
      {waiting.length === 0 ? (
        <p className="mt-3 rounded-xl bg-slate-100 p-4 text-slate-700">No one is waiting.</p>
      ) : (
        <ul className="divide-y divide-slate-200 lg:grid lg:grid-cols-2 lg:gap-x-12 lg:divide-y-0">
          {waiting.map((req) => {
            const { isNew, child, facts } = describe(req);
            return (
              <li key={req.id} className="py-4 lg:border-b lg:border-slate-200">
                <p className="text-lg font-bold">{child}</p>
                {facts && <p className="text-sm text-slate-600">{facts}</p>}
                <p className="mt-2">
                  Asked by <strong>{req.parent?.full_name || 'a parent'}</strong>, {req.relationship.toLowerCase()}
                </p>
                <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">
                  {[req.parent?.phone, req.parent?.email, formatDateTime(req.created_at)].filter(Boolean).join(', ')}
                </p>
                {isNew && <p className="mt-2 text-sm font-bold text-amber-700">Not in your student list yet</p>}
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => {
                      if (isNew) {
                        setApproveTarget(req);
                        setApproveClassId(req.requested_class_id || '');
                        setApproveGender(
                          req.requested_gender === 'female' || req.requested_gender === 'male' ? req.requested_gender : 'male'
                        );
                      } else {
                        void handleDecision(req, 'approved');
                      }
                    }}
                    className={req === waiting[0] ? 'btn-main' : 'btn-plain'}
                  >
                    <Check className="h-5 w-5" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => {
                      setRejectTarget(req);
                      setRejectNote('');
                    }}
                    className="btn-plain btn-red"
                  >
                    <X className="h-5 w-5" />
                    <span>Say no</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {done.length > 0 && (
        <>
          <h2 className="mt-8 text-xl font-bold">Answered</h2>
          <List columns>
            {done.map((req) => {
              const { child, facts } = describe(req);
              return (
                <ListRow
                  key={req.id}
                  title={child}
                  detail={[facts, `asked by ${req.parent?.full_name || 'a parent'}`, req.admin_notes].filter(Boolean).join(', ')}
                  side={req.status === 'approved' ? 'Accepted' : 'Not accepted'}
                  sideTone={req.status === 'approved' ? 'good' : 'bad'}
                />
              );
            })}
          </List>
        </>
      )}

      <Modal
        open={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        title="Accept this child"
        subtitle={
          approveTarget
            ? `${approveTarget.first_name || ''} ${approveTarget.surname}`.trim() +
              `, asked by ${approveTarget.parent?.full_name || 'a parent'}`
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
          <p className="text-slate-700">
            This child is not in your student list yet. Accepting adds the child and shows them to the parent.
          </p>
          <div>
            <label htmlFor="approve-class" className="label">
              Class
            </label>
            <select
              id="approve-class"
              required
              value={approveClassId}
              onChange={(e) => setApproveClassId(e.target.value)}
              className="field mt-1.5 w-full"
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
            <label htmlFor="approve-gender" className="label">
              Boy or girl
            </label>
            <select
              id="approve-gender"
              value={approveGender}
              onChange={(e) => setApproveGender(e.target.value as 'male' | 'female')}
              className="field mt-1.5 w-full"
            >
              <option value="male">Boy</option>
              <option value="female">Girl</option>
            </select>
          </div>
          <button type="submit" disabled={Boolean(busyId)} className="btn-main w-full">
            {busyId ? 'Saving' : 'Accept and add child'}
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Say no to this request"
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
            <label htmlFor="reject-note" className="label">
              Why? The parent will see this.
            </label>
            <textarea
              id="reject-note"
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="Please come to the school office to confirm."
              className="field mt-1.5 w-full"
            />
          </div>
          <button type="submit" disabled={Boolean(busyId)} className="btn-danger w-full">
            {busyId ? 'Saving' : 'Say no'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
