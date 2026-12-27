import { formatDate, formatNaira } from '../../lib/formatters';
import { STATUS_META, type PlatformSchoolRow } from '../../lib/subscriptions';

export interface SchoolUsage {
  school_id: string;
  students: number;
  teachers: number;
  parents: number;
  last_active: string | null;
  paid_total: number;
}

const WEEK = 7 * 86400000;
export const isQuiet = (u?: SchoolUsage) => !u?.last_active || Date.now() - Date.parse(u.last_active) > WEEK;

export function PlatformOverview({
  schools,
  usage,
  usageError,
  pendingPayments,
  onOpenSchool,
  onOpenPayments,
}: {
  schools: PlatformSchoolRow[];
  usage: Record<string, SchoolUsage>;
  usageError: boolean;
  pendingPayments: number;
  onOpenSchool: (row: PlatformSchoolRow) => void;
  onOpenPayments: () => void;
}) {
  const all = Object.values(usage);
  const sum = (key: 'students' | 'teachers' | 'parents' | 'paid_total') => all.reduce((n, u) => n + Number(u[key]), 0);
  const show = (value: string | number) => (usageError ? '–' : value);
  const stats = [
    ['Schools', schools.length],
    ['Active this week', show(schools.filter((s) => !isQuiet(usage[s.school_id])).length)],
    ['Students', show(sum('students').toLocaleString())],
    ['Teachers', show(sum('teachers').toLocaleString())],
    ['Parents joined', show(sum('parents').toLocaleString())],
    ['Total received', show(formatNaira(sum('paid_total')))],
  ];
  const attention = schools.filter(
    (s) => ['trial_ending', 'due_soon', 'grace', 'suspended'].includes(s.status) || (!usageError && isQuiet(usage[s.school_id]))
  );

  return (
    <div className="space-y-4">
      {usageError && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Usage figures are unavailable. Run the latest SQL setup file, then refresh.
        </p>
      )}
      <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-3.5">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {pendingPayments > 0 && (
        <button type="button" onClick={onOpenPayments} className="min-h-[48px] w-full rounded-xl bg-brand px-4 text-sm font-semibold text-white">
          Review {pendingPayments} payment receipt{pendingPayments === 1 ? '' : 's'}
        </button>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold text-slate-900">Needs attention</h2>
        {attention.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">All schools look fine.</p>
        ) : (
          <ul className="mt-1 divide-y divide-slate-100">
            {attention.map((s) => {
              const last = usage[s.school_id]?.last_active;
              return (
                <li key={s.school_id}>
                  <button type="button" onClick={() => onOpenSchool(s)} className="flex min-h-[52px] w-full items-center justify-between gap-2 py-2 text-left">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">{s.school_name}</span>
                      <span className="block text-xs text-slate-500">
                        {usageError ? s.domain || s.slug : last ? `Last sign-in ${formatDate(last)}` : 'Never signed in'}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_META[s.status].badgeClass}`}>
                      {STATUS_META[s.status].label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
