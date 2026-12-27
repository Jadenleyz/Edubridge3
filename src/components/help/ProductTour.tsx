import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, MousePointerClick, PartyPopper, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { ROLE_TOURS, TOUR_KEYS, type TourRole, type TourStep } from '../../lib/tours';

function isVisibleTarget(target: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`));
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return null;
}

/**
 * In-house lightweight spotlight + detailed multi-step guided tour.
 * Keeps every applicable step even on phones where sidebar nav items are collapsed into More/Menu.
 * Persists completion/skip in public.user_tours (falls back to localStorage).
 */
export function ProductTour({
  role,
  isFormTeacher = false,
  autoStart = true,
  onNavigate,
  onFinished,
}: {
  role: TourRole;
  isFormTeacher?: boolean;
  autoStart?: boolean;
  onNavigate?: (tab: string) => void;
  onFinished?: () => void;
}) {
  const { user, activeSchool } = useAuth();
  const tourKey = TOUR_KEYS[role];
  const fallbackKey = `edubridge:tour:${activeSchool?.id || 'default'}:${user?.id || 'anon'}:${tourKey}`;

  const [open, setOpen] = useState(false);
  const [allDone, setAllDone] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [activeSteps, setActiveSteps] = useState<TourStep[]>([]);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const allCandidateSteps = useMemo(
    () =>
      ROLE_TOURS[role].filter((step) => {
        if (step.onlyIfFormTeacher && !isFormTeacher) return false;
        return true;
      }),
    [isFormTeacher, role]
  );

  const persistStatus = useCallback(
    async (status: 'completed' | 'skipped') => {
      try {
        localStorage.setItem(fallbackKey, status);
      } catch {
        // ignore storage error
      }
      if (!user || !activeSchool) return;
      try {
        const sb = requireSupabase();
        await sb.from('user_tours').upsert(
          {
            user_id: user.id,
            school_id: activeSchool.id,
            tour_key: tourKey,
            status,
          },
          { onConflict: 'user_id,school_id,tour_key' }
        );
      } catch {
        // Keep local fallback if table not migrated yet
      }
    },
    [activeSchool, fallbackKey, tourKey, user]
  );

  const startTour = useCallback(() => {
    // Always run every applicable step for the role (never collapse to 1 step when sidebar is hidden).
    setActiveSteps(allCandidateSteps);
    setStepIndex(0);
    setAllDone(false);
    setOpen(true);
  }, [allCandidateSteps]);

  // Listen for Help Center "Replay tour" events
  useEffect(() => {
    const onReplay = () => startTour();
    window.addEventListener('edubridge:replay-tour', onReplay);
    return () => window.removeEventListener('edubridge:replay-tour', onReplay);
  }, [startTour]);

  // Check prefers-reduced-motion and viewport size
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq) {
      setPrefersReducedMotion(mq.matches);
      const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
      mq.addEventListener?.('change', onChange);
      return () => {
        window.removeEventListener('resize', onResize);
        mq.removeEventListener?.('change', onChange);
      };
    }
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Auto-start once per user, school, and role
  useEffect(() => {
    if (!autoStart || !user || !activeSchool) return;
    let cancelled = false;
    (async () => {
      try {
        const local = localStorage.getItem(fallbackKey);
        if (local === 'completed' || local === 'skipped') return;
      } catch {
        // continue checking DB
      }

      try {
        const sb = requireSupabase();
        const { data, error } = await sb
          .from('user_tours')
          .select('status')
          .eq('user_id', user.id)
          .eq('school_id', activeSchool.id)
          .eq('tour_key', tourKey)
          .maybeSingle();

        if (cancelled) return;
        if (!error && data && (data.status === 'completed' || data.status === 'skipped')) {
          try {
            localStorage.setItem(fallbackKey, data.status);
          } catch {
            // ignore
          }
          return;
        }
      } catch {
        // Table may not exist yet — fall back to starting once locally
      }

      if (!cancelled) {
        window.setTimeout(() => {
          if (!cancelled) startTour();
        }, 450);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSchool, autoStart, fallbackKey, startTour, tourKey, user]);

  const currentStep = activeSteps[stepIndex];

  // Keep spotlight aligned with current target (gracefully null if element is hidden on this screen size)
  useLayoutEffect(() => {
    if (!open || !currentStep) {
      setTargetRect(null);
      return;
    }

    const measure = () => {
      // On phones the menu item is hidden, so point at the button that opens the menu.
      const el =
        isVisibleTarget(currentStep.target) ||
        (currentStep.target.startsWith('nav-') ? isVisibleTarget('mobile-menu') || isVisibleTarget('mobile-more') : null);
      if (!el) {
        setTargetRect(null);
        return;
      }
      el.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
      setTargetRect(el.getBoundingClientRect());
    };

    measure();
    const timer = window.setTimeout(measure, 180);
    const late = window.setTimeout(measure, 700); // lazy-loaded pages
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(late);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [currentStep, open, prefersReducedMotion]);

  // Show the page being talked about as each step begins.
  const stepTab = open && !allDone ? activeSteps[stepIndex]?.tab : undefined;
  useEffect(() => {
    if (stepTab) onNavigate?.(stepTab);
  }, [stepTab, onNavigate]);

  // Keyboard: Esc skips, arrow keys move between steps
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        if (!allDone) void persistStatus('skipped');
        onFinished?.();
        return;
      }
      if (allDone) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setStepIndex((i) => Math.min(activeSteps.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [activeSteps.length, allDone, onFinished, open, persistStatus]);

  if (!open || !currentStep) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= activeSteps.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / activeSteps.length) * 100);

  const handleFinish = async (status: 'completed' | 'skipped') => {
    setOpen(false);
    await persistStatus(status);
    onFinished?.();
  };

  const handleOpenTab = () => {
    if (currentStep.tab && onNavigate) {
      onNavigate(currentStep.tab);
    }
  };

  const goNext = () => {
    if (isLast) {
      setAllDone(true);
      void persistStatus('completed');
    } else {
      setStepIndex((i) => Math.min(activeSteps.length - 1, i + 1));
    }
  };

  // Tapping the highlighted control does what it would normally do, then moves on.
  const handleTargetTap = () => {
    handleOpenTab();
    goNext();
  };

  // Compute desktop tooltip placement clamped safely in viewport (or centered card if no visible target)
  const desktopCardStyle = (() => {
    if (isMobile || typeof window === 'undefined') return undefined;
    const cardW = 368;
    const cardH = currentStep.highlights?.length ? 290 : 210;
    const margin = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (!targetRect) {
      return {
        top: Math.max(margin, Math.round((vh - cardH) / 2)),
        left: Math.max(margin, Math.round((vw - cardW) / 2)),
        width: Math.min(cardW, vw - margin * 2),
      };
    }

    let left = targetRect.right + margin;
    let top = targetRect.top;

    // Place below if not enough room on right (e.g. top-right header buttons)
    if (left + cardW > vw - margin) {
      left = Math.max(margin, Math.min(targetRect.left, vw - cardW - margin));
      top = targetRect.bottom + margin;
    }
    // Place above if overflowing bottom (e.g. lower sidebar items)
    if (top + cardH > vh - margin) {
      top = Math.max(margin, targetRect.top - cardH - margin);
    }
    top = Math.max(margin, Math.min(top, vh - cardH - margin));
    return { top, left, width: Math.min(cardW, vw - margin * 2) };
  })();

  const spotlightStyle = targetRect
    ? {
        top: Math.max(4, targetRect.top - 6),
        left: Math.max(4, targetRect.left - 6),
        width: targetRect.width + 12,
        height: targetRect.height + 12,
        boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.35)',
      }
    : undefined;

  return (
    <div className="no-print fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label={currentStep.title}>
      {/* Spotlight cutout or plain dim overlay */}
      {spotlightStyle ? (
        <div
          className={`pointer-events-none fixed rounded-xl ring-2 ring-white/90 ${
            prefersReducedMotion ? '' : 'transition-all duration-200'
          }`}
          style={spotlightStyle}
          aria-hidden="true"
        />
      ) : (
        <div className="fixed inset-0 bg-slate-900/30" aria-hidden="true" />
      )}

      {/* Click-outside backdrop */}
      <button
        type="button"
        aria-label="Close tour"
        onClick={() => void handleFinish(allDone ? 'completed' : 'skipped')}
        className="fixed inset-0 cursor-default bg-transparent"
      />

      {/* The highlighted control itself is tappable and moves the tour forward */}
      {spotlightStyle && !allDone && (
        <>
          <span
            aria-hidden="true"
            className="tour-pulse-ring pointer-events-none fixed z-[71] rounded-xl border-2 border-white"
            style={{ top: spotlightStyle.top, left: spotlightStyle.left, width: spotlightStyle.width, height: spotlightStyle.height }}
          />
          <button
            type="button"
            onClick={handleTargetTap}
            aria-label={`${currentStep.actionLabel || 'Open this'} and continue the tour`}
            className="fixed z-[71] cursor-pointer rounded-xl bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            style={{ top: spotlightStyle.top, left: spotlightStyle.left, width: spotlightStyle.width, height: spotlightStyle.height }}
          />
        </>
      )}

      {/* Tooltip card — docked bottom card on phones, anchored or centered popover on desktop */}
      <div
        key={allDone ? 'done' : currentStep.id}
        style={desktopCardStyle}
        onTouchStart={(e) => setTouchStartX(e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          if (touchStartX === null || allDone) return;
          const dx = (e.changedTouches[0]?.clientX ?? touchStartX) - touchStartX;
          setTouchStartX(null);
          if (dx < -60) goNext();
          else if (dx > 60) setStepIndex((i) => Math.max(0, i - 1));
        }}
        className={`tour-step-in ${
          isMobile || !desktopCardStyle
            ? 'fixed bottom-0 left-0 right-0 z-[71] max-h-[48dvh] overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl'
            : 'fixed z-[71] max-h-[85dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl'
        }`}
      >
        {allDone ? (
          <div className="py-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <PartyPopper className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-base font-bold text-slate-900">You are ready to go</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              That was the whole tour. You can replay it any time from the Help Center.
            </p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onFinished?.();
              }}
              className="mt-4 min-h-[44px] w-full rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
            >
              Start using the portal
            </button>
          </div>
        ) : (
        <>
        {/* Progress bar */}
        <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          <div
            className={`h-full rounded-full bg-brand ${prefersReducedMotion ? '' : 'transition-all duration-300'}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-brand tabular-nums">
              Step {stepIndex + 1} of {activeSteps.length}
            </p>
            <h3 className="mt-0.5 text-base font-bold text-slate-900">{currentStep.title.replace(/^\d+\.\s*/, '')}</h3>
          </div>
          <button
            type="button"
            onClick={() => void handleFinish('skipped')}
            aria-label="Skip tour"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-sm leading-relaxed text-slate-700">{currentStep.body}</p>

        {currentStep.highlights && currentStep.highlights.length > 0 && (
          <ul className="mt-3 space-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
            {currentStep.highlights.map((line, i) => (
              <li key={i} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="leading-snug">{line}</span>
              </li>
            ))}
          </ul>
        )}

        {isMobile && currentStep.target.startsWith('nav-') && (
          <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            To find this page later: tap ☰ at the top, then {(currentStep.actionLabel || '').replace(/^(Open|Go to) /, '')}.
          </p>
        )}

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleFinish('skipped')}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Skip
            </button>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => void handleFinish('skipped')}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Don&apos;t show again
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              onClick={goNext}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              <span>{isLast ? 'Finish' : 'Next'}</span>
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  );
}
