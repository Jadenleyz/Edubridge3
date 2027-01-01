import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { setSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';

export interface NextStep {
  id: string;
  label: string;
  detail: string;
  tab: string;
}

const DAY = 86400000;

/** One card: the thing an admin is most likely to have forgotten. */
export function AdminReminders({ routine, onNavigate }: { routine: NextStep[]; onNavigate: (tab: string) => void }) {
  const { activeSchool } = useAuth();
  const schoolId = activeSchool?.id;
  const [reminders, setReminders] = useState<NextStep[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!schoolId) return;
    const sb = requireSupabase();
    const now = Date.now();
    const iso = (offset: number) => new Date(now + offset * DAY).toISOString();
    const head = (table: string) => sb.from(table).select('id', { count: 'exact', head: true }).eq('school_id', schoolId);
    const [events, news, term, links] = await Promise.all([
      head('school_events').gte('start_at', iso(0)).lte('start_at', iso(30)),
      head('announcements').gte('published_at', iso(-14)),
      sb.from('terms').select('end_date').eq('school_id', schoolId).eq('is_current', true).maybeSingle(),
      head('guardian_link_requests').eq('status', 'pending'),
    ]);
    const list: NextStep[] = [];
    if (links.count) list.push({ id: 'approvals', label: 'Accept parents', detail: `${links.count} ${links.count === 1 ? 'parent is' : 'parents are'} waiting for your answer.`, tab: 'parents' });
    const end = term.data?.end_date ? Date.parse(term.data.end_date) : null;
    if (end !== null && end - now < 21 * DAY)
      list.push({ id: 'term', label: 'Prepare next term', detail: end < now ? 'This term has ended. Set the new term dates.' : 'This term ends soon. Set next term dates.', tab: 'academics' });
    if (!events.error && !events.count)
      list.push({ id: 'events', label: 'Add upcoming events', detail: 'Nothing on the calendar for the next 30 days. Add exams, holidays or PTA meetings.', tab: 'calendar' });
    if (!news.error && !news.count)
      list.push({ id: 'news', label: 'Send parents a notice', detail: 'You have not sent one in the last two weeks.', tab: 'communication' });
    setReminders(list);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(load);

  const step = [...reminders, ...routine].find((s) => !skipped.includes(s.id));
  if (!step) return null;
  return (
    <section className="mb-7 rounded-xl bg-slate-100 p-4" aria-label="Your next step">
      <p className="text-sm text-slate-600">Next step</p>
      <h2 className="text-lg font-bold">{step.label}</h2>
      <p className="text-sm text-slate-600">{step.detail}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => {
            // Open the Parents page directly on its child requests list.
            if (step.id === 'approvals') setSearchHandoff({ tab: 'parents', query: '', view: 'requests' });
            onNavigate(step.tab);
          }} className="btn-main">
          Open
        </button>
        <button type="button" onClick={() => setSkipped((s) => [...s, step.id])} className="min-h-[48px] px-3 text-sm text-slate-600 underline underline-offset-4">
          Not now
        </button>
      </div>
    </section>
  );
}
