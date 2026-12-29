import { useEffect, useRef, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import type { HelpRole } from '../../lib/helpContent';
import { PAGE_TIPS } from '../../lib/tours';

const tipKey = (scope: string, role: HelpRole, tab: string) => `edubridge:page-tip:${scope}:${role}:${tab}`;

function wasSeen(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    // Without storage the tip would come back on every visit, so leave it out.
    return true;
  }
}

function markSeen(key: string) {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
}

/** Shows a page's tip on the first visit. It goes away on "Got it" or when the person leaves the page. */
export function PageTip({ scope, role, tab }: { scope: string; role: HelpRole; tab: string }) {
  const tip = PAGE_TIPS[role][tab];
  const key = tipKey(scope, role, tab);
  const [visibleKey, setVisibleKey] = useState<string | null>(null);
  const shownKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (shownKeyRef.current && shownKeyRef.current !== key) markSeen(shownKeyRef.current);
    const show = Boolean(tip) && !wasSeen(key);
    shownKeyRef.current = show ? key : null;
    setVisibleKey(show ? key : null);
  }, [key, tip]);

  if (!tip || visibleKey !== key) return null;
  return (
    <div role="note" className="mb-4 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 py-2 pl-3.5 pr-2">
      <Lightbulb className="h-5 w-5 shrink-0 text-blue-700" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm text-slate-800">{tip}</p>
      <button
        type="button"
        onClick={() => {
          markSeen(key);
          setVisibleKey(null);
        }}
        className="min-h-[44px] shrink-0 rounded-lg px-3 text-sm font-semibold text-blue-700 hover:bg-blue-100"
      >
        Got it
      </button>
    </div>
  );
}
