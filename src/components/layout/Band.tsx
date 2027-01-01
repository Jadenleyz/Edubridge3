import React, { createContext, useCallback, useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

/** Places in the app's top bar that a page can fill. */
export interface BandSlots {
  /** The page's name, next to the back arrow on phones and at the top left on computers. */
  title: HTMLElement | null;
  /** The school-coloured area under the bar, on phones only. */
  band: HTMLElement | null;
  /** Beside the search and notification buttons, on computers only. */
  actions: HTMLElement | null;
  /** Small icon buttons at the right of the bar, on phones only. They take the place of search. */
  bar: HTMLElement | null;
  /** Gives the bar's back arrow somewhere to go other than the home page. */
  setBack: (back: (() => void) | null) => void;
}

export const BandContext = createContext<BandSlots | null>(null);

const DESKTOP = '(min-width: 1024px)';
const subscribeDesktop = (onChange: () => void) => {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** True when the side menu is showing instead of the bottom bar. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP).matches,
    () => false
  );
}

/**
 * For a page that opens inside another page, such as one student inside Students.
 * The bar's arrow and the phone's own Back button both close it. Returns the function
 * that closes it. Show only one of these at a time, in place of the page under it.
 */
export function useSubPage(key: string, onClose: () => void): () => void {
  const setBack = useContext(BandContext)?.setBack;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const close = useCallback(() => window.history.back(), []);

  useLayoutEffect(() => {
    const scrollY = window.scrollY;
    window.scrollTo(0, 0);
    if (window.history.state?.subPage !== key) window.history.pushState({ subPage: key }, '');
    const onPop = () => {
      closeRef.current();
      window.setTimeout(() => window.scrollTo(0, scrollY), 60);
    };
    window.addEventListener('popstate', onPop);
    setBack?.(close);
    return () => {
      window.removeEventListener('popstate', onPop);
      setBack?.(null);
    };
  }, [close, key, setBack]);

  return close;
}

/** Wraps such a page when it is drawn by the page under it. */
export function SubPage({ id, onClose, children }: { id: string; onClose: () => void; children: React.ReactNode }) {
  useSubPage(id, onClose);
  return <div>{children}</div>;
}

/** The screen's main button, held above the bottom bar on phones. On computers use the header. */
export function StickyAction({ children, note }: { children: React.ReactNode; note?: string }) {
  const desktop = useIsDesktop();
  const height = note ? 104 : 73;
  useLayoutEffect(() => {
    if (desktop) return;
    const root = document.documentElement;
    root.style.setProperty('--sticky-bar-offset', `${height}px`);
    return () => root.style.setProperty('--sticky-bar-offset', '0px');
  }, [desktop, height]);
  if (desktop) return null;
  return (
    <>
      <div style={{ height }} aria-hidden="true" />
      <div className="no-print fixed inset-x-0 bottom-[calc(65px+env(safe-area-inset-bottom))] z-20 border-t border-slate-200 bg-white px-5 py-3 [&>button]:w-full">
        {children}
        {note && <p className="mt-2 text-center text-sm text-slate-600">{note}</p>}
      </div>
    </>
  );
}

let surfaces = 0;
/** Turns on the app's own text sizes, fonts and colours. The public website keeps its own. */
export function useAppSurface() {
  useLayoutEffect(() => {
    surfaces += 1;
    document.body.dataset.app = '';
    return () => {
      surfaces -= 1;
      if (surfaces === 0) delete document.body.dataset.app;
    };
  }, []);
}

/**
 * The key facts of a page on the school's colour. On phones it continues the top bar
 * to the edges of the screen; on computers it is a rounded panel in the page.
 */
export function PageBand({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const slots = useContext(BandContext);
  const desktop = useIsDesktop();
  if (!desktop && slots?.band) {
    return createPortal(<div className={`px-5 pb-5 pt-1 ${className}`}>{children}</div>, slots.band);
  }
  return <div className={`mb-6 rounded-2xl bg-brand p-6 text-white ${className}`}>{children}</div>;
}

/** A plain progress bar. `onBand` is for use on the school's colour. */
export function Meter({
  value,
  max,
  label,
  onBand = false,
  tone = 'accent',
}: {
  value: number;
  max: number;
  label: string;
  onBand?: boolean;
  tone?: 'accent' | 'brand';
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className={`h-2.5 w-full overflow-hidden rounded-full ${onBand ? 'bg-white/20' : 'bg-slate-200'}`}
    >
      <div className={`h-full ${tone === 'brand' ? 'bg-brand' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** The greeting at the top of each home page. */
export function HomeGreeting({ greeting, date, actions }: { greeting: string; date: string; actions?: React.ReactNode }) {
  const slots = useContext(BandContext);
  const desktop = useIsDesktop();
  if (desktop) {
    const title = (
      <div>
        <h1 className="text-[32px] font-bold leading-tight tracking-tight">{greeting}</h1>
        <p className="mt-0.5 text-sm text-slate-600">{date}</p>
      </div>
    );
    return (
      <>
        {slots?.title ? createPortal(title, slots.title) : <div className="mb-6">{title}</div>}
        {actions && slots?.actions ? createPortal(actions, slots.actions) : actions}
      </>
    );
  }
  return (
    <PageBand className="!pb-4">
      <p className="text-sm text-white/80">{date}</p>
      <h1 className="text-[28px] font-bold leading-tight tracking-tight">{greeting}</h1>
    </PageBand>
  );
}
