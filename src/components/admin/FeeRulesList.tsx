import { useCallback, useEffect, useState } from 'react';
import { formatNaira } from '../../lib/formatters';
import { requireSupabase } from '../../lib/supabase';
import { useToast } from '../ui/Toast';

const AUDIENCE: Record<string, string> = {
  all: 'every class',
  nursery: 'early years',
  primary: 'primary classes',
  secondary: 'secondary classes',
  jss: 'junior secondary',
  sss: 'senior secondary',
  class: 'one class',
};

interface Rule {
  id: string;
  audience: string;
  amount_due: number;
  fee_category: { name: string } | null;
}

/** Fees that new children receive automatically this term, with a way to stop each one. */
export function FeeRulesList({ schoolId, termId }: { schoolId: string; termId: string }) {
  const { notify } = useToast();
  const [rules, setRules] = useState<Rule[]>([]);
  const load = useCallback(async () => {
    const { data } = await requireSupabase()
      .from('fee_rules')
      .select('id, audience, amount_due, fee_category:fee_categories(name)')
      .eq('school_id', schoolId)
      .eq('term_id', termId)
      .eq('active', true);
    setRules((data as unknown as Rule[]) || []);
  }, [schoolId, termId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!rules.length) return null;
  return (
    <section>
      <h3 className="font-bold">New children get these bills</h3>
      <ul className="mt-1 divide-y divide-slate-200 border-y border-slate-200">
        {rules.map((r) => (
          <li key={r.id} className="flex min-h-[56px] items-center justify-between gap-3">
            <span>
              <span className="block">{r.fee_category?.name || 'School fee'}</span>
              <span className="block text-sm text-slate-600">
                {formatNaira(r.amount_due)}, {AUDIENCE[r.audience] || r.audience}
              </span>
            </span>
            <button
              type="button"
              className="min-h-[44px] px-2 font-bold text-red-700 underline underline-offset-4"
              onClick={async () => {
                const { error } = await requireSupabase().from('fee_rules').update({ active: false }).eq('id', r.id);
                if (error) notify('error', 'Not stopped', error.message);
                await load();
              }}
            >
              Stop
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
