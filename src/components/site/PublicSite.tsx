import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarCheck,
  ClipboardList,
  CreditCard,
  HeartHandshake,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  Phone,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import heroCampusImg from '../../assets/images/hero_school_campus_1796832597115.jpg';
import { phoneHref, whatsappHref } from '../../lib/school';
import { useSchool } from '../../context/AuthContext';
import { SchoolMark } from '../ui/SchoolMark';

export type PortalMode = 'login';

const VALUES = [
  { icon: BookOpen, title: 'Academic excellence', text: 'A structured curriculum, continuous assessment and regular feedback so every child keeps progressing.' },
  { icon: HeartHandshake, title: 'Character & values', text: 'Respect, discipline and integrity are taught every day, in the classroom and beyond it.' },
  { icon: ShieldCheck, title: 'Safe, caring environment', text: 'Attentive teachers and clear routines that help children feel secure and ready to learn.' },
  { icon: Sparkles, title: 'Whole-child growth', text: 'Room for creativity, leadership and talent alongside strong results in core subjects.' },
];

const PORTAL_FEATURES = [
  { icon: ClipboardList, label: 'Termly report cards and results' },
  { icon: CalendarCheck, label: 'Daily attendance and absence alerts' },
  { icon: CreditCard, label: 'School fees, secure payment and receipts' },
  { icon: MessageSquare, label: 'Announcements and messages from teachers' },
];

const STEPS = [
  {
    n: '01',
    title: 'Submit an admission query',
    text: 'Complete the online application with parent contact details and the class each child is applying for.',
  },
  {
    n: '02',
    title: 'Come to the school',
    text: 'Visit the school office with your child and supporting documents to complete enrollment and assessment.',
  },
  {
    n: '03',
    title: 'Application review',
    text: 'The school administrator reviews your query and confirms class placement for your child.',
  },
  {
    n: '04',
    title: 'Portal account created',
    text: 'Once approved, your parent account is created so you can sign in to view results, attendance and fees.',
  },
];

export function PublicSite({
  schoolName,
  onOpenPortal,
  onOpenAdmissions,
}: {
  schoolName?: string | null;
  onOpenPortal: (mode?: PortalMode) => void;
  onOpenAdmissions: (tab?: 'apply' | 'track') => void;
}) {
  const { school, meta } = useSchool();
  const [menuOpen, setMenuOpen] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);
  const heroSrc = school.heroImageUrl || heroCampusImg;
  useEffect(() => {
    setHeroImgError(false);
  }, [heroSrc]);
  const displayName = schoolName || school.name;
  const hasContact = Boolean(school.address || school.phone || school.email || school.whatsapp);

  const navLinks = [
    { type: 'anchor' as const, href: '#about', label: 'About' },
    { type: 'anchor' as const, href: '#programmes', label: 'Programmes' },
    { type: 'action' as const, label: 'Admissions', onClick: () => onOpenAdmissions('apply') },
    { type: 'anchor' as const, href: '#parents', label: 'Portal' },
    ...(hasContact ? [{ type: 'anchor' as const, href: '#contact', label: 'Contact' }] : []),
  ];

  return (
    <div className="min-h-screen bg-white text-slate-800">
      {/* Header — clean 3-zone top bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a href="#top" className="flex min-w-0 items-center gap-3 whitespace-nowrap shrink-0" aria-label={`${displayName} home`}>
            <SchoolMark name={displayName} size="sm" tone="navy" />
            <span className="truncate font-display text-sm font-bold text-brand sm:text-base">{displayName}</span>
          </a>

          <nav className="hidden items-center gap-7 lg:flex" aria-label="Main">
            {navLinks.map((item) =>
              item.type === 'action' ? (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onClick}
                  className="whitespace-nowrap shrink-0 text-sm font-medium text-slate-600 transition-colors hover:text-brand hover:underline underline-offset-4"
                >
                  {item.label}
                </button>
              ) : (
                <a
                  key={item.href}
                  href={item.href}
                  className="whitespace-nowrap shrink-0 text-sm font-medium text-slate-600 transition-colors hover:text-brand hover:underline underline-offset-4"
                >
                  {item.label}
                </a>
              )
            )}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenPortal('login')}
              className="hidden min-h-[40px] items-center whitespace-nowrap shrink-0 rounded-lg bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover sm:inline-flex"
            >
              Portal Login
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 lg:hidden"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 pb-4 lg:hidden">
            <nav className="flex flex-col py-2" aria-label="Mobile">
              {navLinks.map((item) =>
                item.type === 'action' ? (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      item.onClick();
                    }}
                    className="flex min-h-[44px] items-center text-left text-sm font-medium text-slate-700"
                  >
                    {item.label}
                  </button>
                ) : (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[44px] items-center text-sm font-medium text-slate-700"
                  >
                    {item.label}
                  </a>
                )
              )}
            </nav>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenPortal('login');
              }}
              className="mt-1 min-h-[44px] w-full rounded-lg bg-brand text-sm font-semibold text-white"
            >
              Portal Login
            </button>
          </div>
        )}
      </header>

      <main id="top">
        {/* Hero with redesigned At a Glance showcase */}
        <section className="relative overflow-hidden bg-brand text-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.14]"
            style={{
              backgroundImage:
                'radial-gradient(circle at 15% 15%, var(--color-accent-light) 0, transparent 36%), radial-gradient(circle at 90% 85%, var(--color-blue-600) 0, transparent 42%)',
            }}
          />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-12 lg:items-stretch lg:gap-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide text-accent-light">
                <span>{meta.educationLabel}</span>
                <span aria-hidden="true" className="text-white/40">/</span>
                <span className="tabular-nums text-blue-100/90">{meta.levelRange}</span>
              </div>
              <h1 className="mt-4 font-display text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl">
                {displayName}
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-blue-100/90 sm:text-lg">
                {school.motto || 'A caring community where every child learns with confidence, grows in character and is prepared to lead.'}
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => onOpenAdmissions('apply')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-accent px-6 text-sm font-semibold text-brand transition-colors hover:bg-accent-hover"
                >
                  <span>Apply for Admission</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPortal('login')}
                  className="inline-flex min-h-[48px] items-center justify-center whitespace-nowrap shrink-0 rounded-lg border border-white/30 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  Parent &amp; Staff Login
                </button>
              </div>
              <p className="mt-4 text-xs text-blue-200/80">
                Existing families and staff sign in directly. New families apply through Admissions first.
              </p>
            </div>

            {/* Redesigned At a Glance Showcase Card */}
            <div className="lg:col-span-6">
              <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-950/35 backdrop-blur-sm">
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-900">
                  {!heroImgError ? (
                    <img
                      src={heroSrc}
                      alt={`${displayName} front view`}
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-brand to-slate-900 p-6 text-center">
                      <Building2 className="h-10 w-10 text-accent-light/80" />
                      <p className="mt-2 font-display text-base font-semibold text-white">{displayName}</p>
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                    <p className="text-xs font-semibold tracking-wider text-accent-light">At a glance</p>
                    <p className="mt-1 font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                      Structured learning from {meta.programmes[0]?.start || 'Nursery'} to {meta.programmes[meta.programmes.length - 1]?.end || 'SSS 3'}
                    </p>
                  </div>
                </div>

                <dl className="grid flex-1 grid-cols-2 divide-x divide-y divide-white/10 border-t border-white/15 bg-white/[0.04]">
                  <div className="p-4 sm:p-5">
                    <dt className="text-xs text-blue-200/80">Grade levels</dt>
                    <dd className="mt-1 font-display text-base font-bold text-white tabular-nums sm:text-lg">
                      {meta.levelRange}
                    </dd>
                  </div>
                  <div className="p-4 sm:p-5">
                    <dt className="text-xs text-blue-200/80">Academic calendar</dt>
                    <dd className="mt-1 font-display text-base font-bold text-white tabular-nums sm:text-lg">
                      {meta.termCount} Term{meta.termCount === 1 ? '' : 's'} / Year
                    </dd>
                  </div>
                  <div className="p-4 sm:p-5">
                    <dt className="text-xs text-blue-200/80">Assessment model</dt>
                    <dd className="mt-1 font-display text-base font-bold text-white tabular-nums sm:text-lg">
                      40% CA · 60% Exam
                    </dd>
                  </div>
                  <div className="p-4 sm:p-5">
                    <dt className="text-xs text-blue-200/80">Enrollment</dt>
                    <dd className="mt-1 font-display text-base font-bold text-white sm:text-lg">
                      Apply online · Visit school
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center justify-between gap-4 border-t border-white/15 bg-white/[0.07] px-5 py-3.5">
                  <span className="text-xs text-blue-100/85">
                    Portal accounts open after admission approval
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenAdmissions('apply')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-xs font-semibold text-accent-light hover:text-white"
                  >
                    <span>Start admission query</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* About */}
        <section id="about" className="scroll-mt-16 bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-wider text-accent-dark">About us</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-brand">
                Education that shapes the whole child
              </h2>
              <p className="mt-4 leading-relaxed text-slate-600">
                At {displayName}, we partner with parents to give every pupil a solid academic foundation, good values and the
                confidence to succeed. Our teachers combine high expectations with real care for each child.
              </p>
            </div>
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {VALUES.map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-xl border border-slate-200 bg-brand-page p-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand text-accent-light">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-brand">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Programmes */}
        <section id="programmes" className="scroll-mt-16 bg-brand-page py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="text-xs font-semibold tracking-wider text-accent-dark">Programmes</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-brand">From first day to final exams</h2>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {meta.programmes.map((p) => (
                <article key={p.title} className="flex flex-col rounded-xl border border-slate-200 bg-white p-6">
                  <p className="text-xs font-semibold tracking-wide text-accent-dark tabular-nums">{p.levels}</p>
                  <h3 className="mt-2.5 font-display text-xl font-bold text-brand">{p.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{p.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Admissions */}
        <section id="admissions" className="scroll-mt-16 bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold tracking-wider text-accent-dark">Admissions</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-brand">
                  How to join {displayName}
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
                  Submit an admission query online, then visit the school office to complete enrollment. Parent portal
                  accounts are created once your application is approved.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenAdmissions('track')}
                  className="inline-flex min-h-[46px] items-center justify-center whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  Track Application
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAdmissions('apply')}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover"
                >
                  <span>Apply for Admission</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
            <ol className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s) => (
                <li key={s.n} className="relative rounded-xl border border-slate-200 bg-brand-page p-5">
                  <p className="font-mono text-xs font-semibold text-accent-dark tabular-nums">{s.n}</p>
                  <h3 className="mt-2.5 text-base font-bold text-brand">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Parent portal */}
        <section id="parents" className="scroll-mt-16 bg-brand py-16 text-white sm:py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="text-xs font-semibold tracking-wider text-accent-light">Parent &amp; Staff Portal</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight">Stay close to your child’s progress</h2>
              <p className="mt-4 max-w-lg leading-relaxed text-blue-100/90">
                Existing parents and staff sign in directly. New accounts cannot be self-registered—submit an admission
                query, complete enrollment at the school, and your account will be created once approved.
              </p>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onOpenPortal('login')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-accent px-6 text-sm font-semibold text-brand transition-colors hover:bg-accent-hover"
                >
                  <span>Sign In</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAdmissions('apply')}
                  className="inline-flex min-h-[48px] items-center justify-center whitespace-nowrap shrink-0 rounded-lg border border-white/30 px-6 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  Apply for Admission
                </button>
              </div>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {PORTAL_FEATURES.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-start gap-3 rounded-xl border border-white/15 bg-white/5 p-4">
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-accent-light" />
                  <span className="text-sm font-medium text-blue-50">{label}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Contact */}
        {hasContact && (
          <section id="contact" className="scroll-mt-16 bg-brand-page py-16 sm:py-20">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <p className="text-xs font-semibold tracking-wider text-accent-dark">Contact</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-brand">Get in touch with the school office</h2>
              <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {school.address && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <MapPin className="h-5 w-5 text-accent-dark" />
                    <p className="mt-3 text-xs font-semibold text-slate-500">Visit</p>
                    <p className="mt-1 text-sm text-slate-800">{school.address}</p>
                  </div>
                )}
                {school.phone && (
                  <a href={phoneHref(school.phone)} className="rounded-xl border border-slate-200 bg-white p-5 hover:border-accent">
                    <Phone className="h-5 w-5 text-accent-dark" />
                    <p className="mt-3 text-xs font-semibold text-slate-500">Call</p>
                    <p className="mt-1 text-sm text-slate-800">{school.phone}</p>
                  </a>
                )}
                {school.whatsapp && (
                  <a
                    href={whatsappHref(school.whatsapp)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl border border-slate-200 bg-white p-5 hover:border-accent"
                  >
                    <MessageCircle className="h-5 w-5 text-accent-dark" />
                    <p className="mt-3 text-xs font-semibold text-slate-500">WhatsApp</p>
                    <p className="mt-1 text-sm text-slate-800">{school.whatsapp}</p>
                  </a>
                )}
                {school.email && (
                  <a href={`mailto:${school.email}`} className="rounded-xl border border-slate-200 bg-white p-5 hover:border-accent">
                    <Mail className="h-5 w-5 text-accent-dark" />
                    <p className="mt-3 text-xs font-semibold text-slate-500">Email</p>
                    <p className="mt-1 break-all text-sm text-slate-800">{school.email}</p>
                  </a>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6">
          <p>
            © {new Date().getFullYear()} {displayName}. All rights reserved.
          </p>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => onOpenAdmissions('apply')} className="font-medium text-slate-600 hover:text-brand hover:underline">
              Admissions
            </button>
            <button type="button" onClick={() => onOpenAdmissions('track')} className="font-medium text-slate-600 hover:text-brand hover:underline">
              Track Application
            </button>
            <button type="button" onClick={() => onOpenPortal('login')} className="font-medium text-brand hover:underline">
              Portal Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
