import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookText, Check, Download } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fetchAllRows } from '../../lib/fetchAll';
import { requireSupabase } from '../../lib/supabase';
import type { LessonNote, LessonPlanStatus, SchoolClass } from '../../types/database';
import { PageBand, StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { btnMain, btnPlain } from '../ui/buttons';
import { Chips } from '../ui/Chips';
import { List, ListRow } from '../ui/ListRow';
import { EmptyState, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

const PLAN = '*, class:classes(id, name, arm), subject:subjects(id, name), teacher:teachers(id, first_name, last_name)';
const PAGE = 60;
const dayMonth = (value: string) => new Date(value).toLocaleDateString('en-NG', { day: 'numeric', month: 'long' });
const classOf = (plan: LessonNote) => (plan.class ? `${plan.class.name} ${plan.class.arm}`.trim() : '');
const teacherOf = (plan: LessonNote) => (plan.teacher ? `${plan.teacher.first_name} ${plan.teacher.last_name}` : 'Teacher');

export function LessonPlansReview() {
  const { activeSchool, user } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();

  const [plans, setPlans] = useState<LessonNote[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<'submitted' | 'approved'>('submitted');
  const [classFilter, setClassFilter] = useState('');
  const [shown, setShown] = useState(PAGE);

  const [selected, setSelected] = useState<LessonNote | null>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeSchool) return;
    try {
      const sb = requireSupabase();
      const [rows, clsRes] = await Promise.all([
        fetchAllRows<LessonNote>(() =>
          sb
            .from('lesson_notes')
            .select(PLAN)
            .eq('school_id', activeSchool.id)
            .in('status', ['submitted', 'approved'])
            .order('week_number', { ascending: false })
            .order('id')
        ),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
      ]);
      setPlans(rows);
      setClasses((clsRes.data as SchoolClass[]) || []);
    } catch (err) {
      notify('error', 'Could not load lesson plans', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const waiting = plans.filter((p) => p.status === 'submitted').length;
  const filtered = useMemo(
    () => plans.filter((p) => p.status === status && (!classFilter || p.class_id === classFilter)),
    [classFilter, plans, status]
  );

  const review = async (next: LessonPlanStatus) => {
    if (!selected || !user) return;
    if (next === 'draft' && !comment.trim()) {
      notify('error', 'Say what to change', 'Write a short note so the teacher knows what to do.');
      return;
    }
    setSaving(true);
    try {
      const { error } = await requireSupabase()
        .from('lesson_notes')
        .update({
          status: next,
          reviewer_comment: comment.trim() || null,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', selected.id);
      if (error) throw new Error(error.message);
      notify('success', next === 'approved' ? 'Lesson plan approved' : 'Sent back to the teacher', selected.topic);
      setSelected(null);
      await loadData();
    } catch (err) {
      notify('error', 'Could not save this', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const openMaterial = async (path: string) => {
    const { data, error } = await requireSupabase().storage.from('lesson-materials').createSignedUrl(path, 120);
    if (error || !data?.signedUrl) {
      notify('error', 'Could not open the file', error?.message);
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  if (selected) {
    const approve = selected.status !== 'approved' && (
      <button type="button" disabled={saving} onClick={() => void review('approved')} className={btnMain}>
        <Check className="h-5 w-5" />
        {saving ? 'Saving' : 'Approve'}
      </button>
    );
    return (
      <SubPage id="lesson-plan" onClose={() => setSelected(null)}>
        <PageHeader
          title={selected.topic}
          subtitle={[classOf(selected), selected.subject?.name, `week ${selected.week_number}`].filter(Boolean).join(', ')}
          actions={approve || undefined}
          barActions={null}
        />
        <div className="max-w-3xl space-y-6">
          <div className="rounded-xl bg-slate-100 p-4">
            <p className="font-bold">{teacherOf(selected)}</p>
            <p className="text-sm text-slate-600">
              {[
                selected.scheduled_for ? `For ${dayMonth(selected.scheduled_for)}` : 'No date set',
                selected.duration_minutes ? `${selected.duration_minutes} minutes` : '',
                selected.status === 'approved' ? 'approved' : '',
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
            {selected.ai_generated && !selected.ai_reviewed && (
              <p className="mt-2 text-sm font-bold text-amber-800">Written by AI. The teacher has not changed it yet.</p>
            )}
          </div>
          {[
            ['What students will learn', selected.objectives],
            ['The lesson', selected.content],
            ['What is needed', selected.resources],
            ['Classwork', selected.assessment],
          ]
            .filter(([, text]) => text?.trim())
            .map(([title, text]) => (
              <section key={title}>
                <h2 className="text-lg font-bold">{title}</h2>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{text}</p>
              </section>
            ))}
          {selected.material_url && (
            <button type="button" onClick={() => void openMaterial(selected.material_url!)} className={btnPlain}>
              <Download className="h-5 w-5" />
              Open the teacher&apos;s file
            </button>
          )}
          <div className="border-t border-slate-200 pt-5">
            <label className="label" htmlFor="plan-note">Note to the teacher</label>
            <textarea
              id="plan-note"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Good plan. Add one more example."
              className="field mt-1.5 w-full"
            />
            <button type="button" disabled={saving} onClick={() => void review('draft')} className={`${btnPlain} mt-3`}>
              Send back for changes
            </button>
          </div>
        </div>
        {approve && <StickyAction>{approve}</StickyAction>}
      </SubPage>
    );
  }

  const chips = (onBand: boolean) => (
    <Chips
      label="Show"
      value={status}
      options={[
        { id: 'submitted', label: waiting ? `To check, ${waiting}` : 'To check' },
        { id: 'approved', label: 'Approved' },
      ]}
      onChange={(next) => {
        setStatus(next);
        setShown(PAGE);
      }}
      onBand={onBand}
    />
  );

  return (
    <div>
      <PageHeader title="Lesson plans" barActions={null} />
      {desktop ? <div className="mb-5">{chips(false)}</div> : <PageBand>{chips(true)}</PageBand>}
      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : plans.length === 0 ? (
        <EmptyState
          icon={BookText}
          title="No lesson plans yet"
          description="When a teacher sends a lesson plan, you can read and approve it here."
        />
      ) : (
        <>
          <select
            aria-label="Class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="field mb-3 w-full sm:!w-64"
          >
            <option value="">Every class</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} {c.arm}
              </option>
            ))}
          </select>
          {filtered.length === 0 ? (
            <p className="py-4 text-slate-600">
              {status === 'submitted' ? 'Nothing to check. You are up to date.' : 'No approved plans here yet.'}
            </p>
          ) : (
            <List columns>
              {filtered.slice(0, shown).map((plan) => (
                <ListRow
                  key={plan.id}
                  icon={BookText}
                  highlight={plan.status === 'submitted'}
                  title={plan.topic}
                  detail={[classOf(plan), plan.subject?.name, teacherOf(plan)].filter(Boolean).join(', ')}
                  side={`Week ${plan.week_number}`}
                  onClick={() => {
                    setSelected(plan);
                    setComment(plan.reviewer_comment || '');
                  }}
                />
              ))}
            </List>
          )}
          {filtered.length > shown && (
            <button type="button" onClick={() => setShown((n) => n + PAGE)} className={`${btnPlain} mt-5`}>
              Show more
            </button>
          )}
        </>
      )}
    </div>
  );
}
