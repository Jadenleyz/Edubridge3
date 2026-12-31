import { useCallback, useEffect, useState } from 'react';
import { requireSupabase } from '../../lib/supabase';

interface Rule {
  id: string;
  audience: string;
  amount_due: number;
  fee_category: { name: string } | null;
}

/** Fees that new children receive automatically this term, with a way to stop each one. */
export function FeeRulesList({ schoolId, termId }: { schoolId: string; termId: string }) {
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
    <div className="rounded-lg border border-slate-200 p-3">
      <p className="text-xs font-semibold text-slate-700">Added automatically for new children</p>
      {rules.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-2 text-xs text-slate-700">
          <span>
            {r.fee_category?.name} · {r.audience === 'nursery' ? 'early years' : r.audience} · {Number(r.amount_due).toLocaleString()}
          </span>
          <button
            type="button"
            className="min-h-[36px] font-semibold text-red-700"
            onClick={async () => {
              await requireSupabase().from('fee_rules').update({ active: false }).eq('id', r.id);
              await load();
            }}
          >
            Stop
          </button>
        </div>
      ))}
    </div>
  );
}
