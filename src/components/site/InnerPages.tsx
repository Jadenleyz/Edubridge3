import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Clock, Mail, MapPin, MessageCircle, Phone, Search, X } from 'lucide-react';
import { phoneHref, whatsappHref } from '../../lib/school';
import { SOCIAL_LABELS, pageLabel, socialUrl, splitNews, type SiteConfig, type SocialKey } from '../../lib/siteConfig';
import { Facts } from './HomePage';
import {
  DateTile,
  NextStep,
  PageTop,
  Paragraphs,
  SitePhoto,
  accentBtn,
  ghostBtn,
  h2Cls,
  h3Cls,
  localToday,
  parseSiteDate,
  textCls,
  wrap,
  type SiteView,
} from './siteParts';

export function AboutPage({ view }: { view: SiteView }) {
  const { school, pages, go } = view;
  const { about, welcome, facts } = school.site;
  const points = about.points.filter((p) => p.title.trim() || p.text.trim());
  return (
    <>
      <PageTop title={about.heading || pageLabel(school.site, 'about')} text={about.text} photo={school.site.gallery.photos[0]?.url} />
      {points.length > 0 && (
        <section className={`${wrap} py-12 @3xl:py-20`}>
          <h2 className={h2Cls}>What matters to us</h2>
          <ul className="mt-6 grid gap-3 @2xl:grid-cols-2 @3xl:gap-5">
            {points.map((p, i) => (
              <li key={i} className={`rounded-2xl p-5 @3xl:p-8 ${i % 4 === 0 || i % 4 === 3 ? 'bg-accent-tint' : 'bg-blue-50'}`}>
                <h3 className={h3Cls}>{p.title}</h3>
                <p className={`mt-2 ${textCls}`}>{p.text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {facts.some((f) => f.value.trim()) && <Facts view={view} />}
      {welcome.message.trim() && (
        <section className={`${wrap} grid items-start gap-8 py-12 @3xl:grid-cols-[auto_1fr] @3xl:gap-14 @3xl:py-20`}>
          {welcome.photoUrl && <SitePhoto src={welcome.photoUrl} alt={welcome.name || welcome.role} className="aspect-[4/5] w-full max-w-72 rounded-2xl @3xl:w-72" />}
          <div className="max-w-2xl">
            <h2 className={h2Cls}>{welcome.heading}</h2>
            <Paragraphs value={welcome.message} className="mt-4 text-lg leading-relaxed text-slate-700" />
            <p className="mt-6 text-base">
              <span className="block text-lg font-bold text-brand">{welcome.name}</span>
              <span className="text-slate-600">{welcome.role}</span>
            </p>
          </div>
        </section>
      )}
      {pages.includes('classes') && (
        <NextStep title="Find your child’s class" text="See the levels we teach and what each one is like." action={pageLabel(school.site, 'classes')} onAction={() => go('classes')} />
      )}
    </>
  );
}

/** Each level gets its own colour from the school's theme, so they are easy to tell apart. */
const LEVEL_LOOKS = [
  { card: 'bg-accent-tint text-brand', text: 'text-slate-700', chip: 'bg-white text-brand' },
  { card: 'bg-brand text-white', text: 'text-white/85', chip: 'bg-white/15 text-white' },
  { card: 'bg-blue-50 text-brand', text: 'text-slate-700', chip: 'bg-white text-brand' },
  { card: 'bg-white text-brand ring-2 ring-inset ring-brand/15', text: 'text-slate-700', chip: 'bg-blue-50 text-brand' },
];

export function ClassesPage({ view }: { view: SiteView }) {
  const { school, meta, pages, go } = view;
  const { programmes } = school.site;
  return (
    <>
      <PageTop title={programmes.heading || pageLabel(school.site, 'classes')} text={`We teach ${meta.levelRange}, over ${meta.termCount} term${meta.termCount === 1 ? '' : 's'} each year.`} />
      <ol className={`${wrap} grid gap-4 py-10 @3xl:gap-6 @3xl:py-20`}>
        {meta.programmes.map((p, i) => {
          const look = LEVEL_LOOKS[i % LEVEL_LOOKS.length];
          return (
            <li key={p.key} className={`grid gap-5 rounded-2xl p-5 @3xl:grid-cols-12 @3xl:gap-10 @3xl:p-9 ${look.card}`}>
              <div className="@3xl:col-span-7">
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.02em] @3xl:text-3xl">{p.title}</h2>
                <p className={`mt-2 text-base leading-relaxed ${look.text}`}>{programmes.notes[p.key] || p.text}</p>
              </div>
              <ul className="flex flex-wrap content-start gap-2 @3xl:col-span-5" aria-label={`${p.title} classes`}>
                {p.classes.map((c) => (
                  <li key={c} className={`rounded-lg px-3.5 py-2 text-base font-semibold ${look.chip}`}>
                    {c}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
      {pages.includes('admissions') && (
        <NextStep title="Found the right class?" text="See what happens when you apply, step by step." action="How to apply" onAction={() => go('admissions')} />
      )}
    </>
  );
}

export function AdmissionsInfoPage({ view }: { view: SiteView }) {
  const { school, pages, go } = view;
  const { admissions, faq, hero } = school.site;
  const steps = admissions.steps.filter((s) => s.title.trim());
  const questions = faq.items.filter((q) => q.question.trim() && q.answer.trim());
  return (
    <>
      <PageTop title={admissions.heading || pageLabel(school.site, 'admissions')} text={admissions.open ? admissions.text : admissions.closedMessage}>
        {admissions.open && (
          <button type="button" onClick={() => go('apply')} className={`${accentBtn} mt-7 w-full @lg:w-auto`}>
            {hero.applyLabel.trim() || 'Apply for admission'}
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </PageTop>
      {admissions.open && steps.length > 0 && (
        <section className={`${wrap} grid gap-7 py-12 @5xl:grid-cols-12 @3xl:py-20`}>
          <h2 className={`${h2Cls} @5xl:col-span-4`}>How it works</h2>
          <ol className="@5xl:col-span-8">
            {steps.map((s, i) => (
              <li key={i} className="relative flex gap-5 pb-8 last:pb-0">
                {i < steps.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[21px] top-11 w-0.5 bg-brand/15" />}
                <span aria-hidden="true" className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand text-lg font-extrabold text-white tabular-nums">
                  {i + 1}
                </span>
                <div className="pt-1.5">
                  <h3 className={h3Cls}>{s.title}</h3>
                  <p className={`mt-1 ${textCls}`}>{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className={`${wrap} ${admissions.open ? '' : 'pt-12'}`}>
        <button type="button" onClick={() => go('track')} className="flex w-full items-center gap-4 rounded-2xl bg-blue-50 p-5 text-left transition-colors hover:bg-blue-100 @3xl:p-8">
          <Search className="h-7 w-7 shrink-0 text-brand" aria-hidden="true" />
          <span className="flex-1">
            <span className={`block ${h3Cls}`}>Already applied?</span>
            <span className="mt-0.5 block text-base text-slate-600">Check your application with your reference code.</span>
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
        </button>
      </section>
      {questions.length > 0 && (
        <section className={`${wrap} grid gap-6 py-12 @5xl:grid-cols-12 @3xl:py-20`}>
          <h2 className={`${h2Cls} @5xl:col-span-4`}>{faq.heading}</h2>
          <div className="grid gap-3 @5xl:col-span-8">
            {questions.map((q, i) => (
              <details key={i} className="group rounded-2xl border-2 border-brand/10 open:border-brand/25">
                <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 text-lg font-bold text-brand [&::-webkit-details-marker]:hidden">
                  <span>{q.question}</span>
                  <span aria-hidden="true" className="text-2xl font-normal leading-none transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <Paragraphs value={q.answer} className={`px-5 pb-5 ${textCls}`} />
              </details>
            ))}
          </div>
        </section>
      )}
      {pages.includes('contact') && (
        <NextStep title="Still have a question?" text="The school office is happy to help." action={pageLabel(school.site, 'contact')} onAction={() => go('contact')} />
      )}
    </>
  );
}

export function LifePage({ view }: { view: SiteView }) {
  const { school, pages, go } = view;
  const { gallery, testimonials } = school.site;
  const photos = gallery.photos;
  const quotes = testimonials.items.filter((t) => t.quote.trim());
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const step = (by: number) => setIndex((i) => (i + by + photos.length) % photos.length);
  const photo = photos[index];
  const navBtn = 'flex h-12 w-12 items-center justify-center rounded-full bg-white text-slate-900';
  return (
    <>
      <PageTop title={photos.length > 0 ? gallery.heading || pageLabel(school.site, 'life') : pageLabel(school.site, 'life')} />
      {photos.length > 0 && (
        <ul className={`${wrap} grid grid-cols-2 gap-3 py-8 @3xl:grid-cols-3 @3xl:gap-5 @3xl:py-16`}>
          {photos.map((p, i) => (
            // Every fifth photo runs the full width on phones, so the grid has a rhythm and no gap at the start.
            <li key={p.url} className={i % 5 === 0 ? 'col-span-2 @3xl:col-span-1' : ''}>
              <button
                type="button"
                onClick={() => {
                  setIndex(i);
                  dialogRef.current?.showModal();
                }}
                aria-label={`Open photo ${i + 1}${p.caption ? `: ${p.caption}` : ''}`}
                className="block w-full overflow-hidden rounded-2xl"
              >
                <SitePhoto src={p.url} alt={p.caption || `${school.name}, photo ${i + 1}`} className="aspect-[4/3] w-full" />
              </button>
              {p.caption && <p className="mt-2 text-base leading-snug text-slate-600">{p.caption}</p>}
            </li>
          ))}
        </ul>
      )}
      {quotes.length > 0 && (
        <section className="bg-blue-50">
          <div className={`${wrap} py-12 @3xl:py-20`}>
            <h2 className={h2Cls}>{testimonials.heading}</h2>
            <div className="mt-6 grid gap-3 @3xl:grid-cols-2 @3xl:gap-5">
              {quotes.map((t, i) => (
                <figure key={i} className="flex flex-col justify-between rounded-2xl bg-white p-6 @3xl:p-8">
                  <blockquote className="text-lg font-semibold leading-relaxed text-brand">“{t.quote.trim()}”</blockquote>
                  <figcaption className="mt-4 text-base text-slate-600">{[t.name, t.detail].filter((v) => v.trim()).join(', ')}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}
      {pages.includes('contact') && (
        <NextStep title="See it for yourself" text="Come and visit us on a school day." action="Plan a visit" onAction={() => go('contact')} />
      )}

      <dialog
        ref={dialogRef}
        aria-label="Photo"
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') step(1);
          if (e.key === 'ArrowLeft') step(-1);
        }}
        className="m-auto max-h-none max-w-none bg-transparent backdrop:bg-black/90"
      >
        {photo && (
          <figure className="text-center">
            <img src={photo.url} alt={photo.caption || `${school.name}, photo ${index + 1}`} referrerPolicy="no-referrer" className="mx-auto max-h-[72dvh] max-w-[94vw] rounded-xl object-contain" />
            <figcaption className="mt-3 min-h-6 text-base text-white">{photo.caption}</figcaption>
            <div className="mt-3 flex items-center justify-center gap-4">
              {photos.length > 1 && (
                <button type="button" className={navBtn} onClick={() => step(-1)} aria-label="Previous photo">
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}
              <button type="button" className={navBtn} onClick={() => dialogRef.current?.close()} aria-label="Close photo">
                <X className="h-5 w-5" />
              </button>
              {photos.length > 1 && (
                <button type="button" className={navBtn} onClick={() => step(1)} aria-label="Next photo">
                  <ArrowRight className="h-5 w-5" />
                </button>
              )}
            </div>
          </figure>
        )}
      </dialog>
    </>
  );
}

export function NewsPage({ view }: { view: SiteView }) {
  const { school, pages, go } = view;
  const { news } = school.site;
  const { upcoming, earlier } = splitNews(news.items, localToday());
  const renderList = (title: string, items: SiteConfig['news']['items']) =>
    items.length > 0 && (
      <section>
        <h2 className={h2Cls}>{title}</h2>
        <ul className="mt-5 grid gap-3 @3xl:gap-5">
          {items.map((n, i) => (
            <li key={i} className="flex gap-4 rounded-2xl border-2 border-brand/10 p-4 @3xl:gap-7 @3xl:p-7">
              {n.date && <DateTile iso={n.date} />}
              <div className="min-w-0">
                <h3 className={h3Cls}>{n.title}</h3>
                {n.date && <p className="mt-0.5 text-base text-slate-600">{parseSiteDate(n.date)?.full}</p>}
                {n.text.trim() && <Paragraphs value={n.text} className={`mt-2 max-w-3xl ${textCls}`} />}
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      <PageTop title={news.heading || pageLabel(school.site, 'news')} />
      <div className={`${wrap} grid gap-12 pt-10 @3xl:pt-16`}>
        {renderList('Coming up', upcoming)}
        {renderList(upcoming.length > 0 ? 'Earlier' : 'Latest', earlier)}
      </div>
      {pages.includes('contact') && (
        <NextStep title="Want to come along?" text="Ask the school office about any of these." action={pageLabel(school.site, 'contact')} onAction={() => go('contact')} />
      )}
    </>
  );
}

export function ContactPage({ view }: { view: SiteView }) {
  const { school } = view;
  const { contact, social } = school.site;
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${school.name}, ${school.address}`)}`;
  const ways = [
    school.phone && { icon: Phone, title: 'Call', text: school.phone, href: phoneHref(school.phone) },
    school.whatsapp && { icon: MessageCircle, title: 'WhatsApp', text: school.whatsapp, href: whatsappHref(school.whatsapp) },
    school.email && { icon: Mail, title: 'Email', text: school.email, href: `mailto:${school.email}` },
  ].filter((w) => !!w);
  const socials = (Object.keys(SOCIAL_LABELS) as SocialKey[])
    .map((key) => ({ key, url: social[key].trim() ? socialUrl(key, social[key]) : '' }))
    .filter((s) => s.url);
  return (
    <>
      <PageTop title={contact.heading || pageLabel(school.site, 'contact')} photo={school.heroImageUrl || undefined} />
      <div className={`${wrap} grid gap-4 py-8 @3xl:gap-6 @3xl:py-16`}>
        {ways.length > 0 && (
          <ul className="grid gap-3 @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:gap-6">
            {ways.map(({ icon: Icon, title, text, href }) => (
              <li key={title}>
                <a
                  href={href}
                  {...(href.startsWith('https') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  className="flex h-full items-center gap-4 rounded-2xl bg-blue-50 p-5 transition-colors hover:bg-blue-100 @3xl:flex-col @3xl:items-start @3xl:p-8"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand text-white">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className={`block ${h3Cls}`}>{title}</span>
                    <span className="block break-words text-base text-slate-700">{text}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {(school.address || contact.hours.trim()) && (
          <div className="grid gap-6 rounded-2xl border-2 border-brand/10 p-5 @3xl:grid-cols-2 @3xl:p-8">
            {school.address && (
              <div>
                <h2 className={`flex items-center gap-2.5 ${h3Cls}`}>
                  <MapPin className="h-5 w-5" aria-hidden="true" />
                  Where we are
                </h2>
                <p className={`mt-2 ${textCls}`}>
                  {school.address}
                  {school.state ? `, ${school.state}` : ''}
                </p>
                {contact.showMap && (
                  <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={`${ghostBtn} mt-4 w-full @lg:w-auto`}>
                    Get directions
                  </a>
                )}
              </div>
            )}
            {contact.hours.trim() && (
              <div>
                <h2 className={`flex items-center gap-2.5 ${h3Cls}`}>
                  <Clock className="h-5 w-5" aria-hidden="true" />
                  Opening hours
                </h2>
                <p className={`mt-2 whitespace-pre-line ${textCls}`}>{contact.hours}</p>
              </div>
            )}
          </div>
        )}
        {socials.length > 0 && (
          <div className="pt-4">
            <h2 className={h3Cls}>Follow us</h2>
            <ul className="mt-3 flex flex-wrap gap-2.5">
              {socials.map((s) => (
                <li key={s.key}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[48px] items-center rounded-xl border-2 border-brand/15 px-5 text-base font-bold text-brand hover:border-brand/40">
                    {SOCIAL_LABELS[s.key]}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <NextStep title="Is your child already here?" text="Sign in to see results, attendance, fees and messages." action="Portal login" onAction={view.onOpenPortal} />
    </>
  );
}
