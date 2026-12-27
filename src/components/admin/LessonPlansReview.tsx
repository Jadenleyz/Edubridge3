import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookText,
  CheckCircle2,
  Download,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import type { LessonNote, LessonPlanStatus, SchoolClass } from '../../types/database';
import { EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

const STATUS_BADGE: Record<LessonPlanStatus, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  submitted: { label: 'Submitted', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  approved: { label: 'Approved', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

export function LessonPlansReview() {
  const { activeSchool, user } = useAuth();
  const { notify } = useToast();

  const [plans, setPlans] = useState<LessonNote[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'submitted' | 'approved'>('submitted');
  const [classFilter, setClassFilter] = useState('all');

  const [selected, setSelected] = useState<LessonNote | null>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
    try {
      const sb = requireSupabase();
      const [plansRes, clsRes] = await Promise.all([
        sb
          .from('lesson_notes')
          .select('*, class:classes(id, name, arm), subject:subjects(id, name), teacher:teachers(id, first_name, last_name)')
          .eq('school_id', activeSchool.id)
          .in('status', ['submitted', 'approved'])
          .order('week_number', { ascending: false })
          .order('updated_at', { ascending: false }),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
      ]);
      if (plansRes.error) {
        // Retry without ordering on updated_at if older schema
        const fallback = await sb
          .from('lesson_notes')
          .select('*, class:classes(id, name, arm), subject:subjects(id, name), teacher:teachers(id, first_name, last_name)')
          .eq('school_id', activeSchool.id)
          .in('status', ['submitted', 'approved'])
          .order('week_number', { ascending: false });
        if (fallback.error) throw fallback.error;
        setPlans(((fallback.data as LessonNote[]) || []).filter((p) => p.status === 'submitted' || p.status === 'approved'));
      } else {
        setPlans(((plansRes.data as LessonNote[]) || []).filter((p) => p.status === 'submitted' || p.status === 'approved'));
      }
      setClasses((clsRes.data as SchoolClass[]) || []);
    } catch (err) {
      notify('error', 'Failed to load lesson plans', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    const out = { submitted: 0, approved: 0 };
    for (const p of plans) {
      if (p.status === 'submitted') out.submitted += 1;
      else if (p.status === 'approved') out.approved += 1;
    }
    return out;
  }, [plans]);

  const filtered = useMemo(() => {
    return plans.filter((p) => {
      if (p.status !== 'submitted' && p.status !== 'approved') return false;
      if (p.status !== statusFilter) return false;
      if (classFilter !== 'all' && p.class_id !== classFilter) return false;
      return true;
    });
  }, [classFilter, plans, statusFilter]);

  const handleReviewAction = async (nextStatus: LessonPlanStatus) => {
    if (!selected || !user) return;
    setSaving(true);
    try {
      const { error } = await requireSupabase()
        .from('lesson_notes')
        .update({
          status: nextStatus,
          reviewer_comment: comment.trim() || null,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', selected.id);
      if (error) throw error;
      notify(
        'success',
        nextStatus === 'approved' ? 'Lesson plan approved' : 'Sent back for revision',
        selected.topic
      );
      setSelected(null);
      await loadData();
    } catch (err) {
      notify('error', 'Could not update lesson plan', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadMaterial = async (path: string) => {
    const { data, error } = await requireSupabase().storage.from('lesson-materials').createSignedUrl(path, 120);
    if (error || !data?.signedUrl) {
      notify('error', 'Could not open file', error?.message);
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div>
      <PageHeader
        title="Lesson Plans"
        subtitle="Review submitted teacher lesson plans, add feedback, and approve plans before parents can view them."
        actions={
          <button
            type="button"
            onClick={() => loadData()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap gap-1.5">
          {(['submitted', 'approved'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition ${
                statusFilter === key
                  ? 'border-brand bg-brand text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {STATUS_BADGE[key].label} ({counts[key]})
            </button>
          ))}
        </div>
        <select
          aria-label="Filter by class"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="ml-auto min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
        >
          <option value="all">All classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.arm}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={BookText}
          title="No lesson plans found"
          description="When teachers create and submit weekly lesson plans, they will appear here for review."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((plan) => {
            const statusKey: LessonPlanStatus = plan.status || 'draft';
            const badge = STATUS_BADGE[statusKey];
            return (
              <div key={plan.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-brand">
                      Week {plan.week_number} · {plan.class ? `${plan.class.name} ${plan.class.arm}` : ''} ·{' '}
                      {plan.subject?.name}
                    </p>
                    <h3 className="mt-1 text-base font-bold text-slate-900">{plan.topic}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      By {plan.teacher ? `${plan.teacher.first_name} ${plan.teacher.last_name}` : 'Teacher'}
                      {plan.duration_minutes ? ` · ${plan.duration_minutes} mins` : ''}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                    {badge.label}
                  </span>
                </div>

                {plan.ai_generated && !plan.ai_reviewed && (
                  <div className="mt-2 inline-flex w-fit items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                    <Sparkles className="h-3 w-3" />
                    <span>AI draft · not yet edited by teacher</span>
                  </div>
                )}

                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">{plan.content}</p>

                {plan.reviewer_comment && (
                  <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] text-slate-700">
                    <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>{plan.reviewer_comment}</span>
                  </p>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="text-[11px] text-slate-400">
                    {plan.scheduled_for ? `Scheduled ${plan.scheduled_for}` : 'No date set'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(plan);
                      setComment(plan.reviewer_comment || '');
                    }}
                    className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    Review Plan
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.topic || 'Lesson Plan Review'}
        subtitle={
          selected
            ? `Week ${selected.week_number} · ${selected.class ? `${selected.class.name} ${selected.class.arm}` : ''} · ${selected.subject?.name || ''} · ${selected.teacher ? `${selected.teacher.first_name} ${selected.teacher.last_name}` : ''}`
            : undefined
        }
        size="lg"
      >
        {selected && (
          <div className="space-y-4 text-xs">
            {selected.ai_generated && !selected.ai_reviewed && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>AI generated draft that has not yet been edited by the teacher.</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-semibold text-slate-800">Learning Objectives</p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-700">
                  {selected.objectives || '—'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-semibold text-slate-800">Teaching Resources</p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-700">
                  {selected.resources || '—'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <p className="font-semibold text-slate-800">Content & Activities</p>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-700">{selected.content}</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <p className="font-semibold text-slate-800">Assessment / Classwork</p>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-700">
                {selected.assessment || '—'}
              </p>
            </div>

            {selected.material_url && (
              <button
                type="button"
                onClick={() => handleDownloadMaterial(selected.material_url!)}
                className="inline-flex items-center gap-1.5 font-semibold text-brand hover:underline"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Attached Material</span>
              </button>
            )}

            {selected.reviewed_at && (
              <p className="text-[11px] text-slate-500">
                Last reviewed {formatDateTime(selected.reviewed_at)}
              </p>
            )}

            <label className="block">
              <span className="font-semibold text-slate-800">Reviewer comment (shown to teacher)</span>
              <textarea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add praise, feedback, or requested changes..."
                className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-xs"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 font-semibold text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleReviewAction('draft')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Request changes</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleReviewAction('approved')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving...' : 'Approve Plan'}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
