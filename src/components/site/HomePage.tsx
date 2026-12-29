import React, { useEffect, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { blockHasContent, pageLabel, splitNews, type HomeBlockId, type SitePageId } from '../../lib/siteConfig';
import {
  BlockHeading,
  Crest,
  DateTile,
  NextStep,
  PAGE_ICONS,
  Paragraphs,
  SitePhoto,
  accentBtn,
  ghostOnBrandBtn,
  h2Cls,
  h3Cls,
  localToday,
  textCls,
  wrap,
  type SiteView,
} from './siteParts';

const SHORTCUT_TEXT: Record<SitePageId, string> = {
  about: 'What we stand for',
  classes: 'Find the right one',
  admissions: 'How to join',
  life: 'Photos and stories',
  news: 'Dates and events',
  contact: 'Call or visit us',
};

function Hero({ view }: { view: SiteView }) {
  const { school, meta, pages, go } = view;
  const { site } = school;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [school.heroImageUrl]);
  const photo = failed ? '' : school.heroImageUrl;
  const style = photo ? site.hero.style : 'logo';
  const open = site.admissions.open;

  const words = (centered = false) => (
    <div className={centered ? 'mx-auto max-w-3xl text-center' : 'max-w-xl'}>
      {site.hero.headline.trim() && <p className="mb-3 text-base font-bold text-accent-light">{school.name}</p>}
      <h1 tabIndex={-1} className="font-display text-[clamp(2.35rem,10.5cqw,4.5rem)] font-extrabold leading-[1.02] tracking-[-0.03em] text-white outline-none">
        {site.hero.headline.trim() || school.name}
      </h1>
      <p className={`mt-4 text-lg leading-relaxed text-white/85 @3xl:text-xl ${centered ? 'mx-auto max-w-xl' : ''}`}>
        {site.hero.subtitle.trim() || school.motto || 'A caring school where children learn with confidence and grow in character.'}
      </p>
      <div className={`mt-7 flex flex-col gap-3 @lg:flex-row ${centered ? '@lg:justify-center' : ''}`}>
        {open ? (
          <button type="button" onClick={() => go('apply')} className={accentBtn}>
            {site.hero.applyLabel.trim() || 'Apply for admission'}
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : (
          pages.includes('contact') && (
            <button type="button" onClick={() => go('contact')} className={accentBtn}>
              Contact the school
            </button>
          )
        )}
        {pages.includes('classes') && (
          <button type="button" onClick={() => go('classes')} className={ghostOnBrandBtn}>
            See our classes
          </button>
        )}
      </div>
    </div>
  );

  const image = (className: string) => (
    <img src={photo} alt={`${school.name} seen from the front`} referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${className} object-cover`} />
  );

  if (style === 'photo') {
    return (
      <section className="relative isolate flex min-h-[600px] flex-col justify-end overflow-hidden bg-slate-900 @3xl:min-h-[680px]">
        {image('absolute inset-0 -z-20 h-full w-full')}
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 via-black/60 via-50% to-black/0 to-90%" />
        <div className={`${wrap} pb-10 pt-52 @3xl:pb-20`}>{words()}</div>
      </section>
    );
  }

  if (style === 'logo') {
    return (
      <section className="bg-brand">
        <div className={`${wrap} flex flex-col items-center pb-14 pt-12 @3xl:py-24`}>
          <Crest school={school} className="mb-8 h-24 w-24 @3xl:h-32 @3xl:w-32" onDark />
          {words(true)}
          <p className="mt-8 text-base text-white/75">
            {meta.levelRange}
            {school.state ? `, ${school.state}` : ''}
          </p>
        </div>
      </section>
    );
  }

  // The photo hangs over the edge of the coloured panel, with the school's accent colour behind it.
  return (
    <section className="relative bg-linear-to-b from-brand from-[calc(100%-6rem)] to-white to-[calc(100%-6rem)] @5xl:bg-brand @5xl:bg-none">
      <div className={`${wrap} grid gap-10 pt-10 @5xl:grid-cols-2 @5xl:items-center @5xl:gap-16 @5xl:py-20`}>
        {words()}
        <div className="relative pb-3 pr-3 @5xl:pb-5 @5xl:pr-5">
          <span aria-hidden="true" className="absolute bottom-0 right-0 h-2/3 w-2/3 rounded-2xl bg-accent" />
          {image('relative aspect-[4/3] w-full rounded-2xl @5xl:aspect-[5/5]')}
          <p className="absolute bottom-7 left-4 flex items-center gap-2.5 rounded-xl bg-white px-4 py-3 text-base font-bold text-brand shadow-lg @5xl:bottom-10 @5xl:left-6">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${open ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            {open ? 'Admissions are open' : 'Admissions are closed'}
          </p>
        </div>
      </div>
    </section>
  );
}

/** Pick a level, see its classes: answers "do you have a place for my child's stage?" without reading a page. */
function ClassFinder({ view }: { view: SiteView }) {
  const { school, meta, go } = view;
  const [picked, setPicked] = useState(0);
  const level = meta.programmes[picked] || meta.programmes[0];
  return (
    <section className={`${wrap} py-12 @3xl:py-20`}>
      <div className="grid gap-7 @5xl:grid-cols-12 @5xl:gap-14">
        <div className="@5xl:col-span-5">
          <h2 className={h2Cls}>Which stage is your child at?</h2>
          <div role="group" aria-label="School level" className="mt-6 grid gap-2.5 @lg:grid-cols-2 @5xl:grid-cols-1">
            {meta.programmes.map((p, i) => {
              const on = p === level;
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked(i)}
                  className={`flex min-h-[60px] items-center justify-between gap-3 rounded-xl border-2 px-5 py-2.5 text-left transition-colors ${
                    on ? 'border-brand bg-brand text-white' : 'border-brand/15 bg-white text-brand hover:border-brand/40'
                  }`}
                >
                  <span className="text-lg font-bold">{p.title}</span>
                  {on && <Check className="h-5 w-5 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
        <div aria-live="polite" className="rounded-2xl bg-blue-50 p-6 @3xl:p-10 @5xl:col-span-7">
          <h3 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-brand">{level.title}</h3>
          <p className={`mt-2 ${textCls}`}>{school.site.programmes.notes[level.key] || level.text}</p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {level.classes.map((c) => (
              <li key={c} className="rounded-lg bg-white px-3.5 py-2 text-base font-semibold text-brand">
                {c}
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => go('classes')} className="mt-6 inline-flex min-h-[44px] items-center gap-1.5 text-base font-bold text-brand hover:underline">
            More about our classes
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}

export function HomePage({ view }: { view: SiteView }) {
  const { school, pages, go } = view;
  const { site } = school;

  const blocks: Record<HomeBlockId, () => React.ReactNode> = {
    shortcuts: () => (
      <nav aria-label="Shortcuts" className={`${wrap} py-8 @3xl:py-14`}>
        <ul className="grid grid-cols-2 gap-3 @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:grid-cols-none @3xl:gap-4">
          {pages.slice(0, 6).map((id) => {
            const Icon = PAGE_ICONS[id];
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => go(id)}
                  className={`flex h-full w-full flex-col gap-5 rounded-2xl p-4 text-left transition-colors @3xl:p-5 ${id === 'admissions' ? 'bg-accent text-on-accent hover:bg-accent-hover' : 'bg-blue-50 text-brand hover:bg-blue-100'}`}
                >
                  <Icon className="h-7 w-7" aria-hidden="true" />
                  <span>
                    <span className="block text-lg font-bold leading-tight">{pageLabel(site, id)}</span>
                    <span className="mt-1 block text-base leading-snug opacity-85">{SHORTCUT_TEXT[id]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    ),

    classes: () => <ClassFinder view={view} />,

    welcome: () => (
      <section className="bg-brand-page">
        <div className={`${wrap} grid items-center gap-8 py-12 @3xl:grid-cols-[auto_1fr] @3xl:gap-14 @3xl:py-20`}>
          {site.welcome.photoUrl && (
            <SitePhoto src={site.welcome.photoUrl} alt={site.welcome.name || site.welcome.role} className="aspect-[4/5] w-44 rounded-2xl @3xl:w-72" />
          )}
          <div className="max-w-2xl">
            <h2 className={h2Cls}>{site.welcome.heading}</h2>
            {/* The opening paragraph only; the full message is on the About page. */}
            <Paragraphs value={site.welcome.message.split(/\n{2,}/)[0]} className="mt-4 text-lg leading-relaxed text-slate-700 @3xl:text-xl" />
            <p className="mt-5 text-base">
              <span className="block text-lg font-bold text-brand">{site.welcome.name}</span>
              <span className="text-slate-600">{site.welcome.role}</span>
            </p>
            {pages.includes('about') && (
              <button type="button" onClick={() => go('about')} className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-base font-bold text-brand hover:underline">
                More about the school
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>
    ),

    facts: () => <Facts view={view} />,

    life: () => (
      <section className="py-12 @3xl:py-20">
        <div className={wrap}>
          <BlockHeading title={site.gallery.heading} more="See all" onMore={() => go('life')} />
        </div>
        <ul className={`${wrap} mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scroll-padding-inline:1.25rem] @3xl:grid @3xl:grid-cols-3 @3xl:gap-5 @3xl:overflow-visible`}>
          {site.gallery.photos.slice(0, 3).map((p, i) => (
            <li key={p.url} className="min-w-0 shrink-0 basis-[82%] snap-start @3xl:basis-auto">
              <button type="button" onClick={() => go('life')} aria-label={`Open ${pageLabel(site, 'life')}`} className="block w-full overflow-hidden rounded-2xl">
                <SitePhoto src={p.url} alt={p.caption || `${school.name}, photo ${i + 1}`} className="aspect-[4/3] w-full" />
              </button>
              {p.caption && <p className="mt-2 text-base text-slate-600">{p.caption}</p>}
            </li>
          ))}
        </ul>
      </section>
    ),

    news: () => {
      const { upcoming, earlier } = splitNews(site.news.items, localToday());
      return (
        <section className={`${wrap} py-12 @3xl:py-20`}>
          <BlockHeading title={site.news.heading} more="All news" onMore={() => go('news')} />
          <ul className="mt-6 grid gap-3 @3xl:grid-cols-2 @3xl:gap-5">
            {[...upcoming, ...earlier].slice(0, 2).map((n, i) => (
              <li key={i} className="flex gap-4 rounded-2xl border-2 border-brand/10 p-4 @3xl:p-6">
                {n.date && <DateTile iso={n.date} />}
                <div className="min-w-0">
                  <h3 className={h3Cls}>{n.title}</h3>
                  {n.text.trim() && <p className={`mt-1 line-clamp-2 ${textCls}`}>{n.text}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      );
    },

    quote: () => {
      const quote = site.testimonials.items.find((t) => t.quote.trim())!;
      return (
        <section className="bg-blue-50">
          <figure className={`${wrap} py-12 text-center @3xl:py-20`}>
            <blockquote className="mx-auto max-w-3xl text-balance font-display text-[1.65rem] font-bold leading-snug tracking-[-0.02em] text-brand @3xl:text-4xl">
              “{quote.quote.trim()}”
            </blockquote>
            <figcaption className="mt-5 text-base text-slate-600">{[quote.name, quote.detail].filter((v) => v.trim()).join(', ')}</figcaption>
          </figure>
        </section>
      );
    },
  };

  return (
    <>
      <Hero view={view} />
      {site.home
        .filter((b) => b.show && blockHasContent(site, b.id))
        .map((b) => (
          <React.Fragment key={b.id}>{blocks[b.id]()}</React.Fragment>
        ))}
      {site.admissions.open && pages.includes('admissions') ? (
        <NextStep title="Ready to join us?" text={site.admissions.text} action="See how to apply" onAction={() => go('admissions')} />
      ) : (
        <NextStep title="Is your child already here?" text="Sign in to see results, attendance, fees and messages." action="Portal login" onAction={view.onOpenPortal} />
      )}
    </>
  );
}

export function Facts({ view }: { view: SiteView }) {
  const facts = view.school.site.facts.filter((f) => f.value.trim());
  return (
    <section className="bg-brand">
      <dl className={`${wrap} grid grid-cols-2 gap-x-6 gap-y-9 py-11 @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:grid-cols-none @3xl:py-16`}>
        {facts.map((f, i) => (
          <div key={i} className="flex flex-col-reverse justify-end">
            <dt className="mt-1.5 text-base leading-snug text-white/85">{f.label}</dt>
            <dd className="font-display text-[2.75rem] font-extrabold leading-none tracking-[-0.03em] text-accent-light tabular-nums @3xl:text-6xl">{f.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

