import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SITE_CONFIG,
  SITE_LIMITS,
  blockHasContent,
  moveItem,
  pageLabel,
  splitNews,
  visiblePages,
  safeWebUrl,
  sanitizeSiteConfig,
  socialUrl,
} from '../siteConfig';

describe('sanitizeSiteConfig', () => {
  it('gives a complete website for a school that has never edited it', () => {
    for (const input of [undefined, null, {}, 'nonsense', []]) {
      expect(sanitizeSiteConfig(input)).toEqual(DEFAULT_SITE_CONFIG);
    }
  });

  it('is stable, so a saved config never looks edited', () => {
    const once = sanitizeSiteConfig({ hero: { headline: 'Hi' }, programmes: { notes: { sss: 'b', primary: 'a' } } });
    const shuffled = JSON.parse(JSON.stringify(once, Object.keys(once).reverse().concat(['headline', 'style', 'subtitle', 'applyLabel'])));
    expect(JSON.stringify(sanitizeSiteConfig(once))).toBe(JSON.stringify(once));
    expect(sanitizeSiteConfig(shuffled).hero).toEqual(once.hero);
  });

  it('keeps text a school cleared instead of bringing the default back', () => {
    const config = sanitizeSiteConfig({ about: { text: '', points: [] } });
    expect(config.about.text).toBe('');
    expect(config.about.points).toEqual([]);
  });

  it('keeps the saved page order and names, drops unknown pages and adds missing ones', () => {
    const config = sanitizeSiteConfig({
      pages: [{ id: 'contact', show: false }, { id: 'bogus' }, { id: 'about', label: 'Our story' }, { id: 'about', show: false }],
    });
    expect(config.pages.slice(0, 2)).toEqual([
      { id: 'contact', show: false, label: '' },
      { id: 'about', show: true, label: 'Our story' },
    ]);
    expect(config.pages).toHaveLength(DEFAULT_SITE_CONFIG.pages.length);
    expect(pageLabel(config, 'about')).toBe('Our story');
    expect(pageLabel(config, 'news')).toBe('News');
  });

  it('caps long lists and rejects unsafe photo addresses', () => {
    const photos = Array.from({ length: 30 }, (_, i) => ({ url: `https://cdn.example.com/${i}.jpg` }));
    expect(sanitizeSiteConfig({ gallery: { photos } }).gallery.photos).toHaveLength(SITE_LIMITS.photos);
    expect(sanitizeSiteConfig({ gallery: { photos: [{ url: 'javascript:alert(1)' }] } }).gallery.photos).toEqual([]);
  });

  it('stays inside the database size limit when every box is full', () => {
    const t = '"'.repeat(3000);
    const fill = (n: number, item: object) => Array.from({ length: n }, () => item);
    const full = sanitizeSiteConfig({
      hero: { headline: t, subtitle: t, applyLabel: t },
      notice: { text: t },
      facts: fill(9, { value: t, label: t }),
      about: { heading: t, text: t, points: fill(9, { title: t, text: t }) },
      programmes: { heading: t, notes: { nursery: t, primary: t, jss: t, sss: t } },
      welcome: { heading: t, message: t, name: t, role: t },
      gallery: { heading: t, photos: fill(20, { url: `https://e.com/${'a'.repeat(480)}`, caption: t }) },
      news: { heading: t, items: fill(20, { title: t, text: t }) },
      testimonials: { heading: t, items: fill(20, { quote: t, name: t, detail: t }) },
      admissions: { heading: t, text: t, closedMessage: t, steps: fill(20, { title: t, text: t }) },
      faq: { heading: t, items: fill(20, { question: t, answer: t }) },
    });
    expect(JSON.stringify(full).length).toBeLessThan(100000);
  });
});

describe('links', () => {
  it('only allows web addresses', () => {
    expect(safeWebUrl('facebook.com/myschool')).toBe('https://facebook.com/myschool');
    expect(safeWebUrl('http://example.com/a')).toBe('https://example.com/a');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'my school', 'https://a@evil.com', '', null]) {
      expect(safeWebUrl(bad)).toBe('');
    }
  });

  it('turns a handle into a link', () => {
    expect(socialUrl('instagram', '@my.school')).toBe('https://www.instagram.com/my.school');
    expect(socialUrl('tiktok', 'myschool')).toBe('https://www.tiktok.com/@myschool');
    expect(socialUrl('facebook', 'facebook.com/myschool')).toBe('https://facebook.com/myschool');
  });
});

describe('pages', () => {
  it('leaves empty and hidden pages out of the menu', () => {
    expect(visiblePages(sanitizeSiteConfig({}))).toEqual(['about', 'classes', 'admissions', 'contact']);
    const config = sanitizeSiteConfig({
      pages: [{ id: 'news' }, { id: 'classes', show: false }],
      news: { items: [{ title: 'Open day' }] },
    });
    expect(visiblePages(config)).toEqual(['news', 'about', 'admissions', 'contact']);
    expect(blockHasContent(config, 'news')).toBe(true);
    expect(blockHasContent(config, 'classes')).toBe(false);
    expect(blockHasContent(config, 'facts')).toBe(false);
  });

  it('puts coming events first, soonest at the top', () => {
    const item = (title: string, date: string) => ({ title, date, text: '' });
    const { upcoming, earlier } = splitNews([item('c', '2027-03-01'), item('old', '2026-01-01'), item('a', '2027-01-10'), item('none', ''), item(' ', '2027-02-02')], '2027-01-10');
    expect(upcoming.map((n) => n.title)).toEqual(['a', 'c']);
    expect(earlier.map((n) => n.title)).toEqual(['old', 'none']);
  });

  it('moves an item one place and stops at the ends', () => {
    const { pages } = DEFAULT_SITE_CONFIG;
    expect(moveItem(pages, 'classes', -1)[0].id).toBe('classes');
    expect(moveItem(pages, 'about', -1)).toBe(pages);
    expect(moveItem(pages, 'contact', 1)).toBe(pages);
  });
});
