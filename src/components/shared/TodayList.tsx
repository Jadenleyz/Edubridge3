import { useState } from 'react';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import type { AttentionItem } from '../../lib/attention';

const SHOWN_AT_FIRST = 4;
const DOT: Record<AttentionItem['level'], string> = {
  urgent: 'bg-red-600',
  soon: 'bg-amber-500',
  info: 'bg-slate-400',
};

/** The first thing on every home page: what needs doing, each one tap away. */
export function TodayList<T extends AttentionItem>({
  items,
  loading = false,
  failed = false,
  onRetry,
  onSelect,
}: {
  items: T[];
  loading?: boolean;
  /** The list could not be loaded, so an empty one must not read as "nothing to do". */
  failed?: boolean;
  onRetry?: () => void;
  onSelect: (item: T) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, SHOWN_AT_FIRST);
  const today = new Date().toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section aria-label="Today" className="mb-5 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-baseline justify-between gap-3 px-4 pt-3.5">
        <h2 className="text-lg font-bold text-slate-900">Today</h2>
        <p className="text-sm text-slate-600">{today}</p>
      </div>

      {items.length > 0 ? (
        <>
          <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
            {shown.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50"
                >
                  <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[item.level]}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900">
                      {item.level === 'urgent' && <span className="sr-only">Urgent: </span>}
                      {item.label}
                    </span>
                    <span className="mt-0.5 block text-sm text-slate-600">{item.detail}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5 text-sm font-semibold text-brand">
                    <span className="max-w-[7rem] text-right">{item.action}</span>
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {items.length > SHOWN_AT_FIRST && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="min-h-[44px] w-full border-t border-slate-100 text-sm font-semibold text-brand hover:bg-slate-50"
            >
              {showAll ? 'Show fewer' : `Show all ${items.length}`}
            </button>
          )}
        </>
      ) : loading ? (
        <p role="status" className="px-4 pb-4 pt-2 text-sm text-slate-600">
          Checking what needs doing...
        </p>
      ) : failed ? null : (
        <p className="flex items-center gap-2 px-4 pb-4 pt-2 text-sm text-slate-700">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          Nothing needs doing right now.
        </p>
      )}

      {/* Also shown under a partial list, which may be missing something important such as fees. */}
      {failed && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-2">
          <p className="text-sm text-slate-700">
            {items.length > 0 ? 'This list may be incomplete.' : 'Could not check what needs doing.'}
          </p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] shrink-0 rounded-lg px-3 text-sm font-semibold text-brand hover:bg-slate-50"
            >
              Try again
            </button>
          )}
        </div>
      )}
    </section>
  );
}
