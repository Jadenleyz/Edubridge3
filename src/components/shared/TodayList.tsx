import { useState } from 'react';
import {
  Award,
  CalendarX,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Link2,
  MessageCircle,
  NotebookPen,
  PencilLine,
  ReceiptText,
  ShieldCheck,
  UserPlus,
  UserX,
  Wallet,
} from 'lucide-react';
import type { AttentionItem } from '../../lib/attention';
import { textLink } from '../ui/buttons';

const SHOWN_AT_FIRST = 4;

/** Picks a picture from the start of the item's key, e.g. `homework:<child>`. */
const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  attendance: CalendarX,
  'teacher-att': CalendarX,
  absent: UserX,
  approvals: ShieldCheck,
  'child-links': Link2,
  'payment-proofs': ReceiptText,
  proof: ReceiptText,
  admissions: UserPlus,
  fees: Wallet,
  'missing-scores': PencilLine,
  'teacher-score': PencilLine,
  timetable: Clock,
  'submitted-results': Award,
  results: Award,
  result: Award,
  homework: NotebookPen,
  messages: MessageCircle,
};

/** The first thing on every home page: what needs doing, each one tap away. */
export function TodayList<T extends AttentionItem>({
  items,
  title = 'To do now',
  loading = false,
  failed = false,
  onRetry,
  onSelect,
}: {
  items: T[];
  title?: string;
  loading?: boolean;
  /** The list could not be loaded, so an empty one must not read as "nothing to do". */
  failed?: boolean;
  onRetry?: () => void;
  onSelect: (item: T) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, SHOWN_AT_FIRST);

  return (
    <section aria-label={title} className="mb-8">
      <h2 className="text-xl font-bold">{title}</h2>

      {items.length > 0 ? (
        <>
          <ul className="mt-1 divide-y divide-slate-200">
            {shown.map((item, index) => {
              const Icon = ICONS[item.key.split(':')[0]] || ClipboardList;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    className="group flex min-h-[72px] w-full items-center gap-3.5 py-3 text-left"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        index === 0 && item.level === 'urgent' ? 'bg-accent text-on-accent' : 'bg-slate-100 text-brand'
                      }`}
                    >
                      <Icon className="h-[22px] w-[22px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-bold leading-snug">
                        {item.level === 'urgent' && <span className="sr-only">Urgent: </span>}
                        {item.label}
                      </span>
                      <span className="mt-0.5 block text-sm text-slate-600">{item.detail}</span>
                    </span>
                    <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-600 lg:hidden" />
                    <span className="hidden min-h-[44px] shrink-0 items-center rounded-xl border-2 border-brand px-4 text-sm font-bold text-brand group-hover:bg-slate-50 lg:inline-flex">
                      {item.action}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {items.length > SHOWN_AT_FIRST && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className={textLink}>
              {showAll ? 'Show fewer' : `Show all ${items.length}`}
            </button>
          )}
        </>
      ) : loading ? (
        <p role="status" className="pt-2 text-sm text-slate-600">
          Checking what needs doing...
        </p>
      ) : failed ? null : (
        <p className="mt-2.5 flex items-center gap-2.5 rounded-xl bg-emerald-50 px-4 py-3.5 text-sm font-semibold text-emerald-800">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
          Nothing needs doing right now.
        </p>
      )}

      {/* Also shown under a partial list, which may be missing something important such as fees. */}
      {failed && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-100 px-4 py-2 mt-2">
          <p className="text-sm text-slate-700">
            {items.length > 0 ? 'This list may be incomplete.' : 'Could not check what needs doing.'}
          </p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] shrink-0 rounded-lg px-3 text-sm font-bold text-brand"
            >
              Try again
            </button>
          )}
        </div>
      )}
    </section>
  );
}
