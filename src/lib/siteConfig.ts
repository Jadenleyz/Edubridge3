/**
 * What a school can change about its public website.
 * Stored as JSON in schools.site_config. Anything missing or invalid falls back to the defaults here,
 * so an empty config still gives a complete website.
 */

/** The website's pages. Home always exists, so it is not in this list. */
export type SitePageId = 'about' | 'classes' | 'admissions' | 'life' | 'news' | 'contact';

/** Blocks on the home page. Each one is a short look at another page. */
export type HomeBlockId = 'shortcuts' | 'classes' | 'welcome' | 'facts' | 'life' | 'news' | 'quote';

export type SiteHeroStyle = 'panel' | 'photo' | 'logo';
export type SiteTypeface = 'modern' | 'classic' | 'portal';
export type SocialKey = 'facebook' | 'instagram' | 'tiktok' | 'youtube' | 'x';

/** Same keys as LevelKey in school.ts, which imports this file. */
const PROGRAMME_KEYS = ['creche', 'prenursery', 'kg', 'nursery', 'primary', 'jss', 'sss'] as const;

export interface SiteConfig {
  hero: { style: SiteHeroStyle; headline: string; subtitle: string; applyLabel: string };
  typeface: SiteTypeface;
  notice: { show: boolean; text: string; link: 'none' | SitePageId };
  /** Menu order, and the school's own name for each page ('' means the usual name). */
  pages: Array<{ id: SitePageId; show: boolean; label: string }>;
  home: Array<{ id: HomeBlockId; show: boolean }>;
  facts: Array<{ value: string; label: string }>;
  about: { heading: string; text: string; points: Array<{ title: string; text: string }> };
  programmes: { heading: string; notes: Partial<Record<(typeof PROGRAMME_KEYS)[number], string>> };
  welcome: { heading: string; message: string; name: string; role: string; photoUrl: string };
  gallery: { heading: string; photos: Array<{ url: string; caption: string }> };
  news: { heading: string; items: Array<{ title: string; date: string; text: string }> };
  testimonials: { heading: string; items: Array<{ quote: string; name: string; detail: string }> };
  admissions: {
    open: boolean;
    closedMessage: string;
    heading: string;
    text: string;
    steps: Array<{ title: string; text: string }>;
  };
  faq: { heading: string; items: Array<{ question: string; answer: string }> };
  contact: { heading: string; hours: string; showMap: boolean };
  social: Record<SocialKey, string>;
  /** A round WhatsApp button that stays on screen. */
  whatsappButton: boolean;
}

export const PAGE_LABELS: Record<SitePageId, string> = {
  about: 'About us',
  classes: 'Classes',
  admissions: 'Admissions',
  life: 'School life',
  news: 'News',
  contact: 'Contact',
};

export const HOME_BLOCK_LABELS: Record<HomeBlockId, string> = {
  shortcuts: 'Shortcuts',
  classes: 'Class finder',
  welcome: 'Welcome message',
  facts: 'School facts',
  life: 'Latest photos',
  news: 'Latest news',
  quote: 'Words from a parent',
};

export const SOCIAL_LABELS: Record<SocialKey, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  x: 'X (Twitter)',
};

export const SITE_LIMITS = { facts: 4, points: 6, photos: 12, news: 6, testimonials: 6, steps: 6, faq: 12 } as const;

const PAGE_ORDER = Object.keys(PAGE_LABELS) as SitePageId[];
const HOME_ORDER = Object.keys(HOME_BLOCK_LABELS) as HomeBlockId[];
const SOCIAL_KEYS = Object.keys(SOCIAL_LABELS) as SocialKey[];

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  hero: { style: 'panel', headline: '', subtitle: '', applyLabel: 'Apply for admission' },
  typeface: 'modern',
  notice: { show: false, text: '', link: 'none' },
  pages: PAGE_ORDER.map((id) => ({ id, show: true, label: '' })),
  home: HOME_ORDER.map((id) => ({ id, show: true })),
  facts: [],
  about: {
    heading: 'A school that knows your child',
    text: 'We work with parents to give every pupil a solid start in class, good values and the confidence to use both.',
    points: [
      { title: 'Learning that builds up', text: 'Regular tests and feedback, so gaps are found early in the term.' },
      { title: 'Good character', text: 'Respect, honesty and discipline are part of every school day.' },
      { title: 'A safe place', text: 'Clear routines and teachers who pay attention.' },
      { title: 'Room to grow', text: 'Creativity, sport and leadership alongside the core subjects.' },
    ],
  },
  programmes: { heading: 'A class for every stage', notes: {} },
  welcome: { heading: 'A word of welcome', message: '', name: '', role: 'Head Teacher', photoUrl: '' },
  gallery: { heading: 'Life at school', photos: [] },
  news: { heading: 'What’s happening', items: [] },
  testimonials: { heading: 'What parents say', items: [] },
  admissions: {
    open: true,
    closedMessage: 'Admissions are closed for now. Please contact the school office to ask about the next intake.',
    heading: 'Join our school',
    text: 'Start online. It takes a few minutes, and you can apply for more than one child at once.',
    steps: [
      { title: 'Send the online form', text: 'Give your contact details and the class each child is applying for.' },
      { title: 'Visit the school', text: 'Bring your child and their documents to the school office.' },
      { title: 'Hear from us', text: 'The school reviews the application and confirms a class.' },
      { title: 'Get your parent login', text: 'Once approved, you can follow results, attendance and fees online.' },
    ],
  },
  faq: { heading: 'Questions parents ask', items: [] },
  contact: { heading: 'Come and see us', hours: '', showMap: true },
  social: { facebook: '', instagram: '', tiktok: '', youtube: '', x: '' },
  whatsappButton: true,
};

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown, max: number): Raw[] => (Array.isArray(v) ? v.slice(0, max).map(obj) : []);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
/** A missing value means "use the default"; an empty one means the school cleared it. */
const textOr = (v: unknown, fallback: string, max: number): string => (typeof v === 'string' ? v.slice(0, max) : fallback);
const flag = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;

/** Returns a safe https address, or '' when the text is not a web address. */
export function safeWebUrl(input: unknown): string {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw || /\s/.test(raw)) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.username) return '';
    return url.toString().slice(0, 500);
  } catch {
    return '';
  }
}

const SOCIAL_HOME: Record<SocialKey, string> = {
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
  tiktok: 'https://www.tiktok.com/@',
  youtube: 'https://www.youtube.com/@',
  x: 'https://x.com/',
};

/** Accepts a full link or just a handle such as @myschool. */
export function socialUrl(key: SocialKey, input: string): string {
  const raw = input.trim();
  if (/^@?[\w.-]+$/.test(raw) && (raw.startsWith('@') || !/\.(com|net|org|be|ng)$/i.test(raw))) {
    return `${SOCIAL_HOME[key]}${raw.replace(/^@/, '')}`;
  }
  return safeWebUrl(raw);
}

export function sanitizeSiteConfig(input: unknown): SiteConfig {
  const raw = obj(input);
  const d = DEFAULT_SITE_CONFIG;
  const hero = obj(raw.hero);
  const notice = obj(raw.notice);
  const about = obj(raw.about);
  const programmes = obj(raw.programmes);
  const notes = obj(programmes.notes);
  const welcome = obj(raw.welcome);
  const gallery = obj(raw.gallery);
  const news = obj(raw.news);
  const testimonials = obj(raw.testimonials);
  const admissions = obj(raw.admissions);
  const faq = obj(raw.faq);
  const contact = obj(raw.contact);
  const social = obj(raw.social);

  // Keeps the school's order, drops anything unknown, and adds pages the app gained later at the end.
  const arrange = <T extends string>(saved: unknown, order: T[]): Array<{ id: T; raw: Raw }> => {
    const out: Array<{ id: T; raw: Raw }> = [];
    for (const item of list(saved, 50)) {
      const id = item.id as T;
      if (order.includes(id) && !out.some((x) => x.id === id)) out.push({ id, raw: item });
    }
    for (const id of order) if (!out.some((x) => x.id === id)) out.push({ id, raw: {} });
    return out;
  };

  const cleanNotes: SiteConfig['programmes']['notes'] = {};
  for (const key of PROGRAMME_KEYS) {
    const value = text(notes[key], 300);
    if (value.trim()) cleanNotes[key] = value;
  }

  return {
    hero: {
      style: oneOf(hero.style, ['panel', 'photo', 'logo'] as const, d.hero.style),
      headline: text(hero.headline, 90),
      subtitle: text(hero.subtitle, 240),
      applyLabel: textOr(hero.applyLabel, d.hero.applyLabel, 30),
    },
    typeface: oneOf(raw.typeface, ['modern', 'classic', 'portal'] as const, d.typeface),
    notice: {
      show: flag(notice.show, false),
      text: text(notice.text, 160),
      link: oneOf(notice.link, ['none', ...PAGE_ORDER] as const, 'none'),
    },
    pages: arrange(raw.pages, PAGE_ORDER).map(({ id, raw: p }) => ({ id, show: flag(p.show, true), label: text(p.label, 18) })),
    home: arrange(raw.home, HOME_ORDER).map(({ id, raw: b }) => ({ id, show: flag(b.show, true) })),
    facts: list(raw.facts, SITE_LIMITS.facts).map((f) => ({ value: text(f.value, 14), label: text(f.label, 40) })),
    about: {
      heading: textOr(about.heading, d.about.heading, 90),
      text: textOr(about.text, d.about.text, 1200),
      points: Array.isArray(about.points)
        ? list(about.points, SITE_LIMITS.points).map((p) => ({ title: text(p.title, 60), text: text(p.text, 220) }))
        : d.about.points,
    },
    programmes: { heading: textOr(programmes.heading, d.programmes.heading, 90), notes: cleanNotes },
    welcome: {
      heading: textOr(welcome.heading, d.welcome.heading, 90),
      message: text(welcome.message, 1500),
      name: text(welcome.name, 80),
      role: textOr(welcome.role, d.welcome.role, 60),
      photoUrl: safeWebUrl(welcome.photoUrl),
    },
    gallery: {
      heading: textOr(gallery.heading, d.gallery.heading, 90),
      photos: list(gallery.photos, SITE_LIMITS.photos)
        .map((p) => ({ url: safeWebUrl(p.url), caption: text(p.caption, 100) }))
        .filter((p) => p.url),
    },
    news: {
      heading: textOr(news.heading, d.news.heading, 90),
      items: list(news.items, SITE_LIMITS.news).map((n) => ({
        title: text(n.title, 100),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(n.date)) ? String(n.date) : '',
        text: text(n.text, 500),
      })),
    },
    testimonials: {
      heading: textOr(testimonials.heading, d.testimonials.heading, 90),
      items: list(testimonials.items, SITE_LIMITS.testimonials).map((t) => ({
        quote: text(t.quote, 400),
        name: text(t.name, 60),
        detail: text(t.detail, 60),
      })),
    },
    admissions: {
      open: flag(admissions.open, true),
      closedMessage: textOr(admissions.closedMessage, d.admissions.closedMessage, 300),
      heading: textOr(admissions.heading, d.admissions.heading, 90),
      text: textOr(admissions.text, d.admissions.text, 500),
      steps: Array.isArray(admissions.steps)
        ? list(admissions.steps, SITE_LIMITS.steps).map((s) => ({ title: text(s.title, 60), text: text(s.text, 220) }))
        : d.admissions.steps,
    },
    faq: {
      heading: textOr(faq.heading, d.faq.heading, 90),
      items: list(faq.items, SITE_LIMITS.faq).map((q) => ({ question: text(q.question, 140), answer: text(q.answer, 700) })),
    },
    contact: {
      heading: textOr(contact.heading, d.contact.heading, 90),
      hours: text(contact.hours, 160),
      showMap: flag(contact.showMap, true),
    },
    social: Object.fromEntries(SOCIAL_KEYS.map((k) => [k, text(social[k], 200)])) as SiteConfig['social'],
    whatsappButton: flag(raw.whatsappButton, true),
  };
}

const filled = (...values: string[]) => values.some((v) => v.trim());

/** The school's name for a page, or the usual one. */
export function pageLabel(config: SiteConfig, id: SitePageId): string {
  return config.pages.find((p) => p.id === id)?.label.trim() || PAGE_LABELS[id];
}

/** True when a page has something to show. Empty pages stay out of the menu even when switched on. */
export function pageHasContent(config: SiteConfig, id: SitePageId): boolean {
  if (id === 'life') return config.gallery.photos.length > 0 || config.testimonials.items.some((t) => filled(t.quote));
  if (id === 'news') return config.news.items.some((n) => filled(n.title));
  return true;
}

export function visiblePages(config: SiteConfig): SitePageId[] {
  return config.pages.filter((p) => p.show && pageHasContent(config, p.id)).map((p) => p.id);
}

/** True when a home page block has something to show, and the page it points to is on the website. */
export function blockHasContent(config: SiteConfig, id: HomeBlockId): boolean {
  const pages = visiblePages(config);
  switch (id) {
    case 'facts':
      return config.facts.some((f) => filled(f.value));
    case 'welcome':
      return filled(config.welcome.message);
    case 'life':
      return config.gallery.photos.length > 0 && pages.includes('life');
    case 'news':
      return pages.includes('news');
    case 'quote':
      return config.testimonials.items.some((t) => filled(t.quote));
    case 'classes':
      return pages.includes('classes');
    default:
      return pages.length > 0;
  }
}

/** Splits news into what is still to come, soonest first, and everything else in the school's own order. */
export function splitNews(items: SiteConfig['news']['items'], today: string) {
  const shown = items.filter((n) => filled(n.title));
  const upcoming = shown.filter((n) => n.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  return { upcoming, earlier: shown.filter((n) => !(n.date >= today)) };
}

/** Font settings for the website's outer element. */
export function siteTypefaceStyle(config: SiteConfig): Record<string, string> {
  const modern = '"Schibsted Grotesk Variable", system-ui, sans-serif';
  if (config.typeface === 'modern') return { '--font-display': modern, '--font-sans': modern, fontFamily: modern };
  if (config.typeface === 'classic') return { '--font-display': '"Source Serif 4", Georgia, serif' };
  return {};
}

/** Moves an item one place up (-1) or down (1). */
export function moveItem<T extends { id: string }>(items: T[], id: T['id'], by: -1 | 1): T[] {
  const from = items.findIndex((s) => s.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= items.length) return items;
  const next = [...items];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
