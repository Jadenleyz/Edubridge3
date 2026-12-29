import React from 'react';
import { ArrowRight, BookOpen, CalendarDays, Camera, FileText, GraduationCap, Home, MapPin } from 'lucide-react';
import type { DerivedSchoolMeta, PublicSchoolIdentity } from '../../lib/school';
import { schoolInitials } from '../../lib/school';
import type { SitePageId } from '../../lib/siteConfig';

/*
 * Layout uses container queries (@2xl, @5xl) instead of screen sizes, so the preview on the
 * admin Website page looks exactly like the real site at the same width.
 */

/** 'apply' and 'track' are the admissions form and the application checker. */
export type SitePage = 'home' | SitePageId | 'apply' | 'track';

export interface SiteView {
  school: PublicSchoolIdentity;
  meta: DerivedSchoolMeta;
  pages: SitePageId[];
  go: (page: SitePage) => void;
  onOpenPortal: () => void;
}

export const PAGE_ICONS: Record<'home' | SitePageId, React.ComponentType<{ className?: string }>> = {
  home: Home,
  about: BookOpen,
  classes: GraduationCap,
  admissions: FileText,
  life: Camera,
  news: CalendarDays,
  contact: MapPin,
};

export const wrap = 'mx-auto w-full max-w-6xl px-5 @2xl:px-8';
const btn =
  'inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-6 text-base font-bold transition active:scale-[0.98]';
export const accentBtn = `${btn} bg-accent text-on-accent hover:bg-accent-hover`;
export const brandBtn = `${btn} bg-brand text-white hover:bg-brand-hover`;
export const ghostBtn = `${btn} border-2 border-brand/20 bg-white text-brand hover:border-brand/50`;
export const ghostOnBrandBtn = `${btn} border-2 border-white/35 text-white hover:bg-white/10`;
export const h2Cls = 'font-display text-[1.75rem] font-extrabold leading-[1.12] tracking-[-0.02em] text-brand @2xl:text-[2.5rem]';
export const h3Cls = 'font-display text-xl font-bold leading-snug tracking-[-0.01em] text-brand';
export const textCls = 'text-base leading-relaxed text-slate-700';

/** The school's logo, or its initials on a solid badge when there is no logo. */
export function Crest({ school, className, onDark = false }: { school: PublicSchoolIdentity; className: string; onDark?: boolean }) {
  if (school.logoUrl) {
    return (
      <img
        src={school.logoUrl}
        alt=""
        referrerPolicy="no-referrer"
        className={`${className} shrink-0 object-contain ${onDark ? 'rounded-xl bg-white p-1.5' : ''}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${className} @container-size flex shrink-0 items-center justify-center rounded-xl ${onDark ? 'bg-accent text-on-accent' : 'bg-brand text-white'}`}
    >
      <span className="font-display text-[42cqw] font-extrabold leading-none tracking-tight">{schoolInitials(school.name)}</span>
    </span>
  );
}

/** Keeps the line breaks a school typed into a longer text box. */
export function Paragraphs({ value, className }: { value: string; className?: string }) {
  return (
    <div className={className}>
      {value
        .split(/\n{2,}/)
        .filter((p) => p.trim())
        .map((p, i) => (
          <p key={i} className={`whitespace-pre-line ${i > 0 ? 'mt-4' : ''}`}>
            {p}
          </p>
        ))}
    </div>
  );
}

export function SitePhoto({ src, alt, className, eager = false }: { src: string; alt: string; className: string; eager?: boolean }) {
  return <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} referrerPolicy="no-referrer" className={`${className} bg-slate-200 object-cover`} />;
}

/** A section title with an optional way through to the full page. */
export function BlockHeading({ title, more, onMore }: { title: string; more?: string; onMore?: () => void }) {
  return (
    <div className="flex items-end justify-between gap-5">
      <h2 className={h2Cls}>{title}</h2>
      {more && onMore && (
        <button type="button" onClick={onMore} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-base font-bold text-brand hover:underline">
          {more}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const pageTitleCls =
  'max-w-3xl font-display text-[clamp(2.1rem,9cqw,3.75rem)] font-extrabold leading-[1.06] tracking-[-0.025em] text-white outline-none';

/** The coloured top of every page except home. */
export function PageTop({ title, text, photo, children }: { title: string; text?: string; photo?: string; children?: React.ReactNode }) {
  if (photo) {
    // The photo hangs over the edge of the band, as on the home page.
    return (
      <div className="relative bg-linear-to-b from-brand from-[calc(100%-5rem)] to-white to-[calc(100%-5rem)] text-white">
        <div className={`${wrap} grid gap-8 pt-9 @3xl:grid-cols-12 @3xl:items-end @3xl:gap-12 @3xl:pt-16`}>
          <div className="@3xl:col-span-7 @3xl:self-start @3xl:pb-32">
            <h1 tabIndex={-1} className={pageTitleCls}>
              {title}
            </h1>
            {text && <p className="mt-4 max-w-2xl whitespace-pre-line text-lg leading-relaxed text-white/85">{text}</p>}
            {children}
          </div>
          <div className="relative pb-3 pl-3 @3xl:col-span-5">
            <span aria-hidden="true" className="absolute bottom-0 left-0 h-2/3 w-1/2 rounded-2xl bg-accent" />
            <SitePhoto src={photo} alt="" className="relative aspect-[3/2] w-full rounded-2xl @3xl:aspect-[4/3]" eager />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="bg-brand text-white">
      <div className={`${wrap} pb-9 pt-9 @3xl:pb-16 @3xl:pt-16`}>
        <h1 tabIndex={-1} className={pageTitleCls}>
          {title}
        </h1>
        {text && <p className="mt-4 max-w-2xl whitespace-pre-line text-lg leading-relaxed text-white/85">{text}</p>}
        {children}
      </div>
    </div>
  );
}

/** Ends a page with one clear thing to do next, so no page is a dead end. */
export function NextStep({ title, text, action, onAction }: { title: string; text: string; action: string; onAction: () => void }) {
  return (
    <section className={`${wrap} py-12 @3xl:py-20`}>
      <div className="flex flex-col gap-6 rounded-2xl bg-accent-tint p-6 @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:p-10">
        <div>
          <h2 className="font-display text-2xl font-extrabold leading-tight tracking-[-0.02em] text-brand @3xl:text-3xl">{title}</h2>
          <p className={`mt-2 max-w-xl ${textCls}`}>{text}</p>
        </div>
        <button type="button" onClick={onAction} className={`${brandBtn} shrink-0`}>
          {action}
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

export function parseSiteDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  return {
    day: String(d),
    month: date.toLocaleDateString('en-GB', { month: 'short' }),
    full: date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

export function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function DateTile({ iso }: { iso: string }) {
  const date = parseSiteDate(iso);
  if (!date) return null;
  return (
    <time dateTime={iso} className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl bg-brand text-white">
      <span className="font-display text-2xl font-extrabold leading-none tabular-nums">{date.day}</span>
      <span className="mt-1 text-sm font-semibold leading-none text-white/85">{date.month}</span>
    </time>
  );
}
