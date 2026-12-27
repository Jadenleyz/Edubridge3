import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_THEME,
  THEME_PRESETS,
  contrastRatio,
  evaluateThemeContrast,
  loadCachedTheme,
  normalizeHex,
  sanitizeThemeConfig,
  saveCachedTheme,
} from '../themes';
import {
  cacheKey,
  clearAllCache,
  getCached,
  invalidateCachePrefix,
  setCached,
} from '../cache';

describe('theme utilities', () => {
  it('provides curated presets with WCAG AA primary colors on white', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of THEME_PRESETS) {
      const check = evaluateThemeContrast(preset.config.brand_primary, preset.config.brand_accent);
      expect(check.aaPass).toBe(true);
      expect(check.whiteOnPrimary).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('normalizes 3-digit and 6-digit hex strings and rejects invalid values', () => {
    expect(normalizeHex('#abc')).toBe('#AABBCC');
    expect(normalizeHex('  #0f2547 ')).toBe('#0F2547');
    expect(normalizeHex('0F2547')).toBeNull();
    expect(normalizeHex('#zzzzzz')).toBeNull();
    expect(normalizeHex('javascript:alert(1)')).toBeNull();
    expect(normalizeHex(null)).toBeNull();
  });

  it('sanitizes partial or malformed theme configs safely to defaults', () => {
    expect(sanitizeThemeConfig(null)).toEqual(DEFAULT_THEME);
    expect(
      sanitizeThemeConfig({
        theme_preset: 'custom',
        brand_primary: 'not-a-hex',
        brand_accent: '#abc',
        font_pairing: 'invalid-font' as never,
        corner_style: 'invalid-corner' as never,
      })
    ).toEqual({
      theme_preset: 'custom',
      brand_primary: DEFAULT_THEME.brand_primary,
      brand_accent: '#AABBCC',
      font_pairing: DEFAULT_THEME.font_pairing,
      corner_style: DEFAULT_THEME.corner_style,
    });
  });

  it('evaluates contrast ratios accurately', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBe(21);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBe(1);
    expect(evaluateThemeContrast('#0F2547', '#C9A24B').aaPass).toBe(true);
    expect(evaluateThemeContrast('#E2E8F0', '#FFFFFF').aaPass).toBe(false);
  });

  describe('localStorage theme cache', () => {
    const store = new Map<string, string>();

    beforeEach(() => {
      store.clear();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => {
          store.clear();
        },
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('persists and restores sanitized theme config by school key and default fallback', () => {
      const config = THEME_PRESETS[1].config;
      saveCachedTheme(config, 'demo-school');

      expect(loadCachedTheme('demo-school')).toEqual(config);
      expect(loadCachedTheme(undefined)).toEqual(config);
    });
  });
});

describe('scoped query cache', () => {
  beforeEach(() => {
    clearAllCache();
  });

  it('keys entries by school id and tracks staleness', () => {
    const k = cacheKey('school-1', 'overview');
    expect(k).toBe('school-1:overview');
    expect(getCached(k)).toEqual({ hit: false, stale: true });

    setCached(k, { students: 42 });
    const fresh = getCached<{ students: number }>(k, 60_000);
    expect(fresh.hit).toBe(true);
    expect(fresh.stale).toBe(false);
    expect(fresh.data).toEqual({ students: 42 });

    const expired = getCached<{ students: number }>(k, -1);
    expect(expired.hit).toBe(true);
    expect(expired.stale).toBe(true);
  });

  it('invalidates only matching prefixes and clears all on sign out', () => {
    setCached(cacheKey('s1', 'overview'), 1);
    setCached(cacheKey('s1', 'parent-children'), 2);
    setCached(cacheKey('s2', 'overview'), 3);

    invalidateCachePrefix('s1:parent-');
    expect(getCached(cacheKey('s1', 'parent-children')).hit).toBe(false);
    expect(getCached(cacheKey('s1', 'overview')).hit).toBe(true);
    expect(getCached(cacheKey('s2', 'overview')).hit).toBe(true);

    clearAllCache();
    expect(getCached(cacheKey('s1', 'overview')).hit).toBe(false);
    expect(getCached(cacheKey('s2', 'overview')).hit).toBe(false);
  });
});
