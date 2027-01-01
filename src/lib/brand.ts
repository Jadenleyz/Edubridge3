import {
  SCHOOL,
  SCHOOL_SLUG,
  getCurrentHostname,
  loadCachedSchoolIdentity,
  type PublicSchoolIdentity,
} from './school';
import {
  CORNER_STYLES,
  DEFAULT_THEME,
  FONT_PAIRINGS,
  contrastRatio,
  loadCachedTheme,
  normalizeHex,
  sanitizeThemeConfig,
  saveCachedTheme,
} from './themes';
import type { SchoolThemeConfig } from '../types/database';

/** Shared support WhatsApp contact used in the Help Center. */
export const SUPPORT_WHATSAPP_NUMBER =
  (import.meta.env.VITE_SUPPORT_WHATSAPP as string | undefined)?.replace(/\D/g, '') || '2348000000000';

export function buildSupportWhatsAppUrl(schoolName?: string | null, roleLabel?: string | null): string {
  const school = schoolName?.trim() || SCHOOL.name;
  const role = roleLabel?.trim() || 'user';
  const text = `Hello Edubridge Support, I need help with ${school} (${role}).`;
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

/**
 * Applies a complete theme configuration (colors, font pairing, corner radius) to `:root`
 * so both the public site and staff/parent portal update instantly without page reloads.
 */
export function applyThemeConfig(raw?: Partial<SchoolThemeConfig> | null): SchoolThemeConfig {
  const cfg = sanitizeThemeConfig(raw);
  const root = document.documentElement;
  const fonts = FONT_PAIRINGS[cfg.font_pairing];
  const corners = CORNER_STYLES[cfg.corner_style];

  root.style.setProperty('--brand', cfg.brand_primary);
  root.style.setProperty('--accent', cfg.brand_accent);
  // Whichever text colour is easiest to read on an accent-coloured button.
  const onAccent = [cfg.brand_primary, '#FFFFFF', '#111827'].reduce((best, c) =>
    contrastRatio(c, cfg.brand_accent) > contrastRatio(best, cfg.brand_accent) ? c : best
  );
  root.style.setProperty('--on-accent', contrastRatio(cfg.brand_primary, cfg.brand_accent) >= 4.5 ? cfg.brand_primary : onAccent);
  root.style.setProperty('--theme-font-display', fonts.display);
  root.style.setProperty('--theme-font-sans', fonts.body);
  root.style.setProperty('--app-font-display', fonts.app || fonts.display);
  root.style.setProperty('--app-font-sans', fonts.app || fonts.body);
  root.style.setProperty('--theme-radius-md', corners.radiusMd);
  root.style.setProperty('--theme-radius-lg', corners.radiusLg);
  root.style.setProperty('--theme-radius-xl', corners.radiusXl);
  root.style.setProperty('--theme-radius-2xl', corners.radius2xl);
  root.dataset.themePreset = cfg.theme_preset;
  root.dataset.cornerStyle = cfg.corner_style;

  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', cfg.brand_primary);
  return cfg;
}

export function themeCacheKey(slugOrId?: string | null): string {
  return getCurrentHostname() || slugOrId || SCHOOL_SLUG || 'default';
}

export function persistAndApplyTheme(raw: Partial<SchoolThemeConfig>, slugOrId?: string | null): SchoolThemeConfig {
  const applied = applyThemeConfig(raw);
  saveCachedTheme(applied, themeCacheKey(slugOrId));
  if (slugOrId) {
    saveCachedTheme(applied, slugOrId);
  }
  return applied;
}

export function updateDocumentMeta(
  identity: Pick<PublicSchoolIdentity, 'name' | 'shortName'> & Partial<Pick<PublicSchoolIdentity, 'logoUrl'>>,
  themeColorOverride?: string | null
): void {
  const titleName = identity.name || SCHOOL.name;
  const shortName = identity.shortName || titleName;
  const description = `${titleName}: admissions information and a secure portal for parents and teachers.`;
  document.title = titleName;

  const setMeta = (selector: string, content: string) => {
    const el = document.querySelector(selector);
    if (el) el.setAttribute('content', content);
  };

  setMeta('meta[name="description"]', description);
  setMeta('meta[property="og:title"]', titleName);
  setMeta('meta[property="og:site_name"]', titleName);
  setMeta('meta[property="og:description"]', description);
  setMeta('meta[name="twitter:title"]', titleName);
  setMeta('meta[name="twitter:description"]', description);
  setMeta('meta[name="apple-mobile-web-app-title"]', shortName);

  const shareImage = identity.logoUrl?.trim() || '/pwa-512x512.png';
  setMeta('meta[property="og:image"]', shareImage);
  setMeta('meta[name="twitter:image"]', shareImage);

  const activeThemeColor =
    normalizeHex(themeColorOverride) ||
    document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ||
    DEFAULT_THEME.brand_primary;
  setMeta('meta[name="theme-color"]', activeThemeColor);

}

/**
 * Runs before React renders: resolves cached school identity + cached school theme
 * for the active hostname/slug, falling back cleanly to env defaults.
 */
export function applyBrand(): void {
  const hostKey = themeCacheKey();
  const cachedTheme = loadCachedTheme(hostKey) || loadCachedTheme(SCHOOL_SLUG);
  const envPrimary = normalizeHex(import.meta.env.VITE_BRAND_PRIMARY);
  const envAccent = normalizeHex(import.meta.env.VITE_BRAND_ACCENT);

  const applied = applyThemeConfig(
    cachedTheme || {
      ...DEFAULT_THEME,
      brand_primary: envPrimary || DEFAULT_THEME.brand_primary,
      brand_accent: envAccent || DEFAULT_THEME.brand_accent,
    }
  );

  const cachedIdentity = loadCachedSchoolIdentity() || SCHOOL;
  updateDocumentMeta(cachedIdentity, applied.brand_primary);
}
