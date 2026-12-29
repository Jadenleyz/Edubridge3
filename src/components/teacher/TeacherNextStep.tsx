import { useCallback, useEffect, useState } from 'react';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { requireSupabase } from '../../lib/supabase';

/** Shows a teacher the single next thing to do in the first term. */
export function TeacherNextStep({
  schoolId,
  classIds,
  formClassIds,
  onNavigate,
}: {
  schoolId: string;
  classIds: string[];
  formClassIds: string[];
  onNavigate: (tab: string) => void;
}) {
  const [step, setStep] = useState<{ label: string; detail: string; tab: string } | null>(null);
  const key = `${classIds.join(',')}|${formClassIds.join(',')}`;

  const load = useCallback(async () => {
    const [ids, formIds] = key.split('|').map((part) => part.split(',').filter(Boolean));
    if (!ids.length) return setStep(null);
    const sb = requireSupabase();
    const count = (table: string) => sb.from(table).select('id', { count: 'exact', head: true }).eq('school_id', schoolId);
    const [attendance, homework, scores, submitted] = await Promise.all([
      count('attendance').in('class_id', ids),
      count('assignments').in('class_id', ids),
      count('student_scores'),
      sb.from('class_result_submissions').select('class_id, status').eq('school_id', schoolId).in('class_id', formIds),
    ]);
    // On a read error, show nothing rather than a wrong suggestion.
    if (attendance.error || homework.error || scores.error || submitted.error) return setStep(null);
    const sent = new Set((submitted.data || []).filter((r) => r.status === 'submitted' || r.status === 'published').map((r) => r.class_id));
    const next = !attendance.count
      ? { label: 'Take attendance', detail: 'Mark your class register.', tab: 'attendance' }
      : !homework.count
      ? { label: 'Post homework', detail: 'Give your class its first homework.', tab: 'assignments' }
      : !scores.count
      ? { label: 'Enter scores', detail: 'Save test or exam scores.', tab: 'academics' }
      : formIds.some((id) => !sent.has(id))
      ? { label: 'Submit class results', detail: 'Check them, add remarks and send to the admin.', tab: 'class-results' }
      : null;
    setStep(next);
  }, [schoolId, key]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(load);

  if (!step) return null;
  return (
    <section className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div>
        <p className="text-xs font-bold text-brand">Your next step</p>
        <h2 className="text-base font-bold text-slate-900">{step.label}</h2>
        <p className="text-xs text-slate-600">{step.detail}</p>
      </div>
      <button type="button" onClick={() => onNavigate(step.tab)} className="min-h-[44px] shrink-0 rounded-lg bg-brand px-4 text-sm font-semibold text-white">
        Start
      </button>
    </section>
  );
}
