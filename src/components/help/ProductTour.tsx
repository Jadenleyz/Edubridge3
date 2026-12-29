import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { useToast } from '../ui/Toast';
import { getTourSteps, TOUR_KEYS, type TourRole, type TourStep } from '../../lib/tours';

const NO_HIDDEN_STEPS: readonly string[] = [];
/** Space the card needs below a highlighted control before it moves above it. */
const CARD_ROOM = 260;

function findVisibleTarget(target: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`));
  return (
    nodes.find((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }) || null
  );
}

/** Finds the step's control. On phones, pages outside the bottom bar are reached through "More". */
function resolveTarget(target: string): { el: HTMLElement; viaMore: boolean } | null {
  const direct = findVisibleTarget(target);
  if (direct) return { el: direct, viaMore: false };
  if (!target.startsWith('nav-')) return null;
  const more = findVisibleTarget('mobile-more');
  return more ? { el: more, viaMore: true } : null;
}

/**
 * Short spotlight tour of the pages each role needs first.
 * Completing or declining it is saved in public.user_tours (with a localStorage copy).
 * "Continue later" is saved on this device only, and is offered again on the next visit.
 */
export function ProductTour({
  role,
  isFormTeacher = false,
  hiddenStepIds = NO_HIDDEN_STEPS,
  autoStart = true,
  onNavigate,
}: {
  role: TourRole;
  isFormTeacher?: boolean;
  /** Steps that do not apply to this person, e.g. choosing between children with only one child. */
  hiddenStepIds?: readonly string[];
  autoStart?: boolean;
  onNavigate: (tab: string) => void;
}) {
  const { user, activeSchool } = useAuth();
  const { notify } = useToast();
  const userId = user?.id;
  const schoolId = activeSchool?.id;
  const tourKey = TOUR_KEYS[role];
  const fallbackKey = `edubridge:tour:${schoolId || 'default'}:${userId || 'anon'}:${tourKey}`;
  const pausedKey = `${fallbackKey}:paused`;

  const [open, setOpen] = useState(false);
  const [allDone, setAllDone] = useState(false);
  const [resumeOffer, setResumeOffer] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [activeSteps, setActiveSteps] = useState<TourStep[]>([]);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [viaMore, setViaMore] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const touchStartX = useRef<number | null>(null);
  /** The tour this page load has already started or offered, so a data refresh cannot restart it. */
  const handledKeyRef = useRef<string | null>(null);

  const hiddenKey = hiddenStepIds.join(',');
  const candidateSteps = useMemo(
    () => getTourSteps(role, { isFormTeacher, hiddenStepIds: hiddenKey.split(',') }),
    [hiddenKey, isFormTeacher, role]
  );

  const readPaused = useCallback((): string | null => {
    try {
      return localStorage.getItem(pausedKey);
    } catch {
      return null;
    }
  }, [pausedKey]);

  const persistStatus = useCallback(
    async (status: 'completed' | 'skipped') => {
      try {
        localStorage.setItem(fallbackKey, status);
        localStorage.removeItem(pausedKey);
      } catch {
        // ignore storage error
      }
      if (!userId || !schoolId) return;
      try {
        await requireSupabase()
          .from('user_tours')
          .upsert(
            { user_id: userId, school_id: schoolId, tour_key: tourKey, status },
            { onConflict: 'user_id,school_id,tour_key' }
          );
      } catch {
        // Keep local fallback if table not migrated yet
      }
    },
    [fallbackKey, pausedKey, schoolId, tourKey, userId]
  );

  const startTour = useCallback(
    (fromStepId?: string | null) => {
      if (candidateSteps.length === 0) return;
      handledKeyRef.current = fallbackKey;
      const from = fromStepId ? candidateSteps.findIndex((step) => step.id === fromStepId) : 0;
      setActiveSteps(candidateSteps);
      setStepIndex(Math.max(0, from));
      setAllDone(false);
      setResumeOffer(null);
      setOpen(true);
    },
    [candidateSteps, fallbackKey]
  );

  // Started from the Help Center or a welcome card. Carries on from a paused step.
  useEffect(() => {
    const onReplay = () => startTour(readPaused());
    window.addEventListener('edubridge:replay-tour', onReplay);
    return () => window.removeEventListener('edubridge:replay-tour', onReplay);
  }, [readPaused, startTour]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    if (mq) {
      setPrefersReducedMotion(mq.matches);
      mq.addEventListener?.('change', onChange);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      mq?.removeEventListener?.('change', onChange);
    };
  }, []);

  // Auto-start once per user, school, and role
  useEffect(() => {
    if (!autoStart || !userId || !schoolId || handledKeyRef.current === fallbackKey) return;
    let cancelled = false;
    let timer: number | undefined;
    (async () => {
      try {
        const local = localStorage.getItem(fallbackKey);
        if (local === 'completed' || local === 'skipped') return;
      } catch {
        // continue checking DB
      }

      try {
        const { data, error } = await requireSupabase()
          .from('user_tours')
          .select('status')
          .eq('user_id', userId)
          .eq('school_id', schoolId)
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
      if (cancelled) return;

      const paused = readPaused();
      timer = window.setTimeout(() => {
        // The person may have started it themselves in the meantime.
        if (handledKeyRef.current === fallbackKey) return;
        if (paused && candidateSteps.some((step) => step.id === paused)) {
          handledKeyRef.current = fallbackKey;
          setResumeOffer(paused);
        } else {
          startTour();
        }
      }, 450);
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoStart, candidateSteps, fallbackKey, readPaused, schoolId, startTour, tourKey, userId]);

  const currentStep = activeSteps[stepIndex] as TourStep | undefined;

  // Keep the spotlight on the current target
  useLayoutEffect(() => {
    if (!open || allDone || !currentStep) {
      setTargetRect(null);
      return;
    }

    const measure = () => {
      const found = resolveTarget(currentStep.target);
      setViaMore(Boolean(found?.viaMore));
      setTargetRect(found ? found.el.getBoundingClientRect() : null);
    };
    const reveal = () => {
      const el = resolveTarget(currentStep.target)?.el;
      if (el) {
        // A page section is brought to the top, clear of the header and of the card below it.
        const isSection = !currentStep.target.startsWith('nav-');
        el.style.scrollMarginTop = isSection ? '76px' : '';
        el.scrollIntoView({ block: isSection ? 'start' : 'nearest', inline: 'nearest' });
      }
      measure();
    };

    reveal();
    const timer = window.setTimeout(reveal, 180);
    const late = window.setTimeout(reveal, 700); // lazy-loaded pages
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(late);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [allDone, currentStep, open]);

  // Show the page being talked about as each step begins.
  const stepTab = open && !allDone ? currentStep?.tab : undefined;
  useEffect(() => {
    if (stepTab) onNavigate(stepTab);
  }, [stepTab, onNavigate]);

  const pauseTour = useCallback(() => {
    setOpen(false);
    if (allDone || !currentStep) return;
    try {
      localStorage.setItem(pausedKey, currentStep.id);
    } catch {
      // Without storage the tour simply starts again next time.
    }
    notify('info', 'Tour saved for later', 'Carry on next time you open the portal, or tap ? at the top.');
  }, [allDone, currentStep, notify, pausedKey]);

  const declineTour = () => {
    setOpen(false);
    setResumeOffer(null);
    void persistStatus('skipped');
  };

  const goNext = useCallback(() => {
    if (stepIndex >= activeSteps.length - 1) {
      setAllDone(true);
      void persistStatus('completed');
    } else {
      setStepIndex(stepIndex + 1);
    }
  }, [activeSteps.length, persistStatus, stepIndex]);

  const goBack = useCallback(() => setStepIndex((i) => Math.max(0, i - 1)), []);

  // Keyboard: Esc pauses, arrow keys move between steps
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pauseTour();
        return;
      }
      if (allDone) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [allDone, goBack, goNext, open, pauseTour]);

  if (!open && resumeOffer) {
    return (
      <div
        role="status"
        className="no-print fixed inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-40 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white py-2 pl-4 pr-2 shadow-xl sm:left-auto sm:right-6 sm:w-[380px] lg:bottom-6"
      >
        <p className="min-w-0 flex-1 text-sm font-semibold text-slate-900">Finish the quick tour?</p>
        <button
          type="button"
          onClick={declineTour}
          className="min-h-[44px] rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100"
        >
          No thanks
        </button>
        <button
          type="button"
          onClick={() => startTour(resumeOffer)}
          className="min-h-[44px] rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
        >
          Continue
        </button>
      </div>
    );
  }

  if (!open || !currentStep) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= activeSteps.length - 1;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const cardStyle: React.CSSProperties = (() => {
    if (isMobile) {
      // Sit above a control near the bottom of the screen, so the card never hides it.
      if (targetRect && vh - targetRect.bottom < CARD_ROOM && targetRect.top > CARD_ROOM) {
        return { left: 12, right: 12, bottom: vh - targetRect.top + 18, maxHeight: targetRect.top - 30 };
      }
      return { left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom))', maxHeight: '48dvh' };
    }

    const margin = 14;
    const width = Math.min(368, vw - margin * 2);
    if (!targetRect) return { top: '50%', left: '50%', width, transform: 'translate(-50%, -50%)' };

    let left = targetRect.right + margin;
    let top = targetRect.top;
    // Go below when there is no room on the right
    if (left + width > vw - margin) {
      left = Math.max(margin, Math.min(targetRect.left, vw - width - margin));
      top = targetRect.bottom + margin;
    }
    // Low on the screen: line the card's bottom edge up, above the control if it would cover it
    if (top + CARD_ROOM > vh - margin) {
      const beside = left >= targetRect.right;
      const bottom = beside ? margin : vh - targetRect.top + margin;
      return { left, width, bottom: Math.max(margin, bottom) };
    }
    return { top, left, width };
  })();

  const spotlightStyle = targetRect
    ? {
        top: Math.max(4, targetRect.top - 6),
        left: Math.max(4, targetRect.left - 6),
        width: Math.min(targetRect.width + 12, vw - 8),
        height: targetRect.height + 12,
        boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.35)',
      }
    : undefined;

  return (
    <div
      className="no-print fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label={allDone ? 'Tour finished' : currentStep.title}
    >
      {/* The dimmed page ignores taps, so a stray touch cannot end the tour. */}
      {spotlightStyle ? (
        <div
          className={`tour-spotlight pointer-events-none fixed rounded-xl ring-2 ring-white/90 ${
            prefersReducedMotion ? '' : 'transition-all duration-200'
          }`}
          style={spotlightStyle}
          aria-hidden="true"
        />
      ) : (
        <div className="fixed inset-0 bg-slate-900/30" aria-hidden="true" />
      )}

      {spotlightStyle && (
        <>
          <span
            aria-hidden="true"
            className="tour-pulse-ring pointer-events-none fixed rounded-xl border-2 border-white"
            style={{ ...spotlightStyle, boxShadow: undefined }}
          />
          <button
            type="button"
            onClick={goNext}
            aria-label={`${currentStep.pageName}: continue the tour`}
            className="fixed cursor-pointer rounded-xl bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            style={{ ...spotlightStyle, boxShadow: undefined }}
          />
        </>
      )}

      <div
        style={cardStyle}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const startX = touchStartX.current;
          touchStartX.current = null;
          if (startX === null || allDone) return;
          const dx = (e.changedTouches[0]?.clientX ?? startX) - startX;
          if (dx < -60) goNext();
          else if (dx > 60) goBack();
        }}
        className="tour-card fixed z-[71] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-5"
      >
        <div key={allDone ? 'done' : currentStep.id} className="tour-step-in">
          {allDone ? (
            <div className="py-1 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
              <h3 className="mt-2 text-lg font-bold text-slate-900">You are ready to go</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-700">
                Need help? Tap <strong>?</strong> at the top for guides, or to see this tour again.
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigate('overview');
                }}
                className="mt-4 min-h-[44px] w-full rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
              >
                Start
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-brand tabular-nums">
                    {stepIndex + 1} of {activeSteps.length}
                  </p>
                  <h3 className="mt-0.5 text-lg font-bold text-slate-900">{currentStep.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={pauseTour}
                  aria-label="Close and continue later"
                  className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <p className="mt-1 text-sm leading-relaxed text-slate-700">{currentStep.body}</p>
              {viaMore && targetRect && (
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  To find it later, tap More, then {currentStep.pageName}.
                </p>
              )}

              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={pauseTour}
                  className="-ml-2 min-h-[44px] rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  Continue later
                </button>
                <div className="flex items-center gap-2">
                  {!isFirst && (
                    <button
                      type="button"
                      onClick={goBack}
                      aria-label="Back"
                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={goNext}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
                  >
                    <span>{isLast ? 'Finish' : 'Next'}</span>
                    {!isLast && <ArrowRight className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
