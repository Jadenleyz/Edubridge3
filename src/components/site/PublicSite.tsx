import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Menu, MessageCircle, X } from 'lucide-react';
import { whatsappHref, type DerivedSchoolMeta, type PublicSchoolIdentity } from '../../lib/school';
import { pageLabel, siteTypefaceStyle, visiblePages, type SitePageId } from '../../lib/siteConfig';
import { HomePage } from './HomePage';
import { AboutPage, AdmissionsInfoPage, ClassesPage, ContactPage, LifePage, NewsPage } from './InnerPages';
import { Crest, PAGE_ICONS, wrap, type SitePage, type SiteView } from './siteParts';

export type { SitePage } from './siteParts';

interface PublicSiteProps {
  school: PublicSchoolIdentity;
  meta: DerivedSchoolMeta;
  page: SitePage;
  onNavigate: (page: SitePage) => void;
  onOpenPortal: () => void;
  /** The admissions form, or the application checker. Left out in the admin preview. */
  renderForm?: (tab: 'apply' | 'track') => React.ReactNode;
}

const PAGES: Record<SitePageId, React.ComponentType<{ view: SiteView }>> = {
  about: AboutPage,
  classes: ClassesPage,
  admissions: AdmissionsInfoPage,
  life: LifePage,
  news: NewsPage,
  contact: ContactPage,
};

/** On phones the bar holds Home, Admissions, two more pages and the menu. These two are chosen in this order. */
const BAR_CHOICES: SitePageId[] = ['classes', 'news', 'life', 'about', 'contact'];

export function PublicSite({ school, meta, page, onNavigate, onOpenPortal, renderForm }: PublicSiteProps) {
  const site = school.site;
  const rootRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const pages = visiblePages(site);

  const isForm = page === 'apply' || page === 'track';
  // An old link to a page the school has hidden or emptied lands on the home page.
  const current: SitePage = page === 'home' || isForm || pages.includes(page) ? page : 'home';
  const activePage = isForm ? 'admissions' : current;

  const movedRef = useRef(false);
  const go = (next: SitePage) => {
    movedRef.current = next !== current;
    setMenuOpen(false);
    onNavigate(next);
  };

  // A new page starts at its top, with the title focused so screen readers announce it.
  // The browser's Back button does not come through go(), so it keeps the place the visitor was at.
  useEffect(() => {
    if (!movedRef.current) return;
    movedRef.current = false;
    const root = rootRef.current;
    let box = root?.parentElement;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    (box || window).scrollTo({ top: 0, behavior: 'instant' });
    root?.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [current]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const view: SiteView = { school, meta, pages, go, onOpenPortal };
  const Page = current !== 'home' && !isForm ? PAGES[current as SitePageId] : null;

  const showAdmissionsTab = pages.includes('admissions');
  const extras = BAR_CHOICES.filter((id) => pages.includes(id)).slice(0, showAdmissionsTab ? 2 : 3);
  const barPages: Array<'home' | SitePageId> = showAdmissionsTab
    ? ['home', ...extras.slice(0, 1), 'admissions', ...extras.slice(1)]
    : ['home', ...extras];
  const barItem = (active: boolean) =>
    `relative flex min-h-[62px] w-full flex-col items-center justify-center gap-1 px-0.5 text-[13px] tracking-[-0.01em] leading-none ${active ? 'font-bold text-brand' : 'font-medium text-slate-600'}`;

  return (
    <div ref={rootRef} className="@container relative flex min-h-dvh flex-col bg-white text-slate-800" style={siteTypefaceStyle(site)}>
      {site.notice.show && site.notice.text.trim() && (
        <div className="bg-accent text-on-accent">
          <p className={`${wrap} py-2.5 text-center text-base font-semibold`}>
            {site.notice.text}{' '}
            {site.notice.link !== 'none' && pages.includes(site.notice.link) && (
              <button type="button" onClick={() => go(site.notice.link as SitePageId)} className="font-bold underline underline-offset-4">
                {pageLabel(site, site.notice.link)}
              </button>
            )}
          </p>
        </div>
      )}

      <header className="sticky top-0 z-20 border-b border-brand/10 bg-white">
        <div className={`${wrap} flex min-h-[68px] items-center justify-between gap-4`}>
          <button type="button" onClick={() => go('home')} className="flex min-w-0 items-center gap-3 text-left" aria-label={`${school.name}, home page`}>
            <Crest school={school} className="h-11 w-11" />
            <span className="line-clamp-2 font-display text-[17px] font-extrabold leading-tight tracking-[-0.01em] text-brand">{school.name}</span>
          </button>
          <nav className="hidden items-center gap-1 @5xl:flex" aria-label="Main">
            {pages.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => go(id)}
                aria-current={activePage === id ? 'page' : undefined}
                className={`min-h-[44px] whitespace-nowrap rounded-lg px-3.5 text-base font-semibold transition-colors ${activePage === id ? 'bg-blue-50 text-brand' : 'text-slate-700 hover:text-brand'}`}
              >
                {pageLabel(site, id)}
              </button>
            ))}
          </nav>
          <button type="button" onClick={onOpenPortal} className="min-h-[44px] shrink-0 rounded-xl bg-brand px-5 text-base font-bold text-white hover:bg-brand-hover">
            Login
          </button>
        </div>
      </header>

      <main key={isForm ? 'form' : current} className="site-page-in flex-1">
        {current === 'home' && <HomePage view={view} />}
        {Page && <Page view={view} />}
        {isForm && renderForm?.(page)}
      </main>

      <footer className="bg-brand text-white">
        <div className={`${wrap} grid gap-7 py-10 @3xl:grid-cols-12 @3xl:py-14`}>
          <div className="@3xl:col-span-5">
            <p className="font-display text-xl font-extrabold leading-tight">{school.name}</p>
            {school.motto && <p className="mt-2 text-base text-white/80">{school.motto}</p>}
            {school.address && <p className="mt-2 text-base text-white/80">{school.address}</p>}
          </div>
          <ul className="grid grid-cols-2 gap-x-6 text-base @3xl:col-span-7 @3xl:grid-cols-3">
            {pages.map((id) => (
              <li key={id}>
                <button type="button" onClick={() => go(id)} className="min-h-[44px] text-left text-white/90 hover:underline">
                  {pageLabel(site, id)}
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => go('track')} className="min-h-[44px] text-left text-white/90 hover:underline">
                Check my application
              </button>
            </li>
          </ul>
          <p className="border-t border-white/20 pt-5 text-sm text-white/75 @3xl:col-span-12">
            © {new Date().getFullYear()} {school.name}
          </p>
        </div>
      </footer>

      {/* Stays at the bottom of the screen; on phones it is the way between pages. */}
      <div className="pointer-events-none sticky bottom-0 z-20">
        {site.whatsappButton && school.whatsapp && !isForm && !menuOpen && (
          <a
            href={whatsappHref(school.whatsapp)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Chat with the school on WhatsApp"
            className="pointer-events-auto absolute bottom-full right-4 mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-[#128C4B] text-white shadow-lg @5xl:bottom-6 @5xl:right-6 @5xl:mb-0"
          >
            <MessageCircle className="h-7 w-7" aria-hidden="true" />
          </a>
        )}
        {menuOpen && (
          <div className="pointer-events-auto absolute inset-x-0 bottom-full max-h-[75dvh] overflow-y-auto rounded-t-2xl bg-white px-5 pb-4 pt-5 shadow-[0_-12px_40px_rgba(0,0,0,0.25)] @5xl:hidden">
            <nav aria-label="All pages">
              {(['home', ...pages] as const).map((id) => {
                const Icon = PAGE_ICONS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => go(id)}
                    aria-current={activePage === id ? 'page' : undefined}
                    className={`flex min-h-[54px] w-full items-center gap-4 rounded-xl px-3 text-left text-lg font-bold ${activePage === id ? 'bg-blue-50 text-brand' : 'text-slate-800'}`}
                  >
                    <Icon className="h-6 w-6 text-brand" aria-hidden="true" />
                    {id === 'home' ? 'Home' : pageLabel(site, id)}
                  </button>
                );
              })}
            </nav>
            <button type="button" onClick={onOpenPortal} className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brand text-base font-bold text-white">
              Parent and staff login
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
        {/* Left out beside the form, where a stray tap would lose what was typed. */}
        <nav aria-label="Pages" hidden={isForm} className="pointer-events-auto border-t border-brand/10 bg-white pb-[env(safe-area-inset-bottom)] @5xl:hidden">
          <ul className="flex">
            {barPages.map((id) => {
              const Icon = PAGE_ICONS[id];
              const active = activePage === id && !menuOpen;
              return (
                <li key={id} className="min-w-0 flex-auto">
                  <button type="button" onClick={() => go(id)} aria-current={active ? 'page' : undefined} className={barItem(active)}>
                    {active && <span aria-hidden="true" className="absolute inset-x-5 top-0 h-1 rounded-b-full bg-accent" />}
                    <Icon className="h-6 w-6" aria-hidden="true" />
                    <span className="max-w-full truncate">{id === 'home' ? 'Home' : pageLabel(site, id)}</span>
                  </button>
                </li>
              );
            })}
            <li className="min-w-0 flex-auto">
              <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen} className={barItem(menuOpen)}>
                {menuOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
                <span>{menuOpen ? 'Close' : 'Menu'}</span>
              </button>
            </li>
          </ul>
        </nav>
      </div>
    </div>
  );
}
