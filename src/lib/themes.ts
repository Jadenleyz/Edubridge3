import type { SchoolThemeConfig, ThemeCornerStyle, ThemeFontPairing } from '../types/database';

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  config: SchoolThemeConfig;
}

export const DEFAULT_THEME: SchoolThemeConfig = {
  theme_preset: 'navy-gold',
  brand_primary: '#0F2547',
  brand_accent: '#C9A24B',
  font_pairing: 'geometric',
  corner_style: 'balanced',
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'navy-gold',
    name: 'Navy and gold',
    description: 'Classic academic prestige with crisp contrast.',
    config: {
      theme_preset: 'navy-gold',
      brand_primary: '#0F2547',
      brand_accent: '#C9A24B',
      font_pairing: 'geometric',
      corner_style: 'balanced',
    },
  },
  {
    id: 'forest-sand',
    name: 'Green and sand',
    description: 'Calm botanical heritage suited for all-through schools.',
    config: {
      theme_preset: 'forest-sand',
      brand_primary: '#123D2B',
      brand_accent: '#D4A359',
      font_pairing: 'editorial',
      corner_style: 'balanced',
    },
  },
  {
    id: 'burgundy-champagne',
    name: 'Burgundy and brass',
    description: 'Distinguished collegiate tone with editorial headings.',
    config: {
      theme_preset: 'burgundy-champagne',
      brand_primary: '#58182C',
      brand_accent: '#D9A441',
      font_pairing: 'editorial',
      corner_style: 'sharp',
    },
  },
  {
    id: 'indigo-amber',
    name: 'Indigo and amber',
    description: 'Contemporary STEM academy aesthetic with warm focus.',
    config: {
      theme_preset: 'indigo-amber',
      brand_primary: '#1E266D',
      brand_accent: '#E59F28',
      font_pairing: 'modern',
      corner_style: 'soft',
    },
  },
  {
    id: 'teal-amber',
    name: 'Teal and orange',
    description: 'Fresh, approachable palette for primary and early years.',
    config: {
      theme_preset: 'teal-amber',
      brand_primary: '#0F4C5C',
      brand_accent: '#E38B29',
      font_pairing: 'geometric',
      corner_style: 'soft',
    },
  },
  {
    id: 'obsidian-brass',
    name: 'Black and gold',
    description: 'Minimal, high-contrast executive layout.',
    config: {
      theme_preset: 'obsidian-brass',
      brand_primary: '#181E29',
      brand_accent: '#C89B3C',
      font_pairing: 'modern',
      corner_style: 'sharp',
    },
  },
];

export const FONT_PAIRINGS: Record<
  ThemeFontPairing,
  {
    id: ThemeFontPairing;
    label: string;
    detail: string;
    display: string;
    body: string;
    /** The app's own fonts, where they differ from the website's. */
    app?: string;
  }
> = {
  geometric: {
    id: 'geometric',
    label: 'Plain',
    detail: 'Plus Jakarta Sans + DM Sans',
    display: '"Plus Jakarta Sans", system-ui, sans-serif',
    body: '"DM Sans Variable", "DM Sans", system-ui, sans-serif',
    app: '"Schibsted Grotesk Variable", system-ui, sans-serif',
  },
  editorial: {
    id: 'editorial',
    label: 'Classic',
    detail: 'Fraunces + Public Sans',
    display: '"Fraunces", Georgia, serif',
    body: '"Public Sans", system-ui, sans-serif',
  },
  modern: {
    id: 'modern',
    label: 'Round',
    detail: 'Outfit + Manrope',
    display: '"Outfit", system-ui, sans-serif',
    body: '"Manrope", system-ui, sans-serif',
  },
};

export const CORNER_STYLES: Record<
  ThemeCornerStyle,
  {
    id: ThemeCornerStyle;
    label: string;
    detail: string;
    radiusMd: string;
    radiusLg: string;
    radiusXl: string;
    radius2xl: string;
  }
> = {
  sharp: {
    id: 'sharp',
    label: 'Sharp',
    detail: 'Crisp architectural edges',
    radiusMd: '0.25rem',
    radiusLg: '0.375rem',
    radiusXl: '0.5rem',
    radius2xl: '0.625rem',
  },
  balanced: {
    id: 'balanced',
    label: 'Medium',
    detail: 'Clean everyday polish',
    radiusMd: '0.375rem',
    radiusLg: '0.5rem',
    radiusXl: '0.75rem',
    radius2xl: '1rem',
  },
  soft: {
    id: 'soft',
    label: 'Soft',
    detail: 'Warm rounded surfaces',
    radiusMd: '0.5rem',
    radiusLg: '0.75rem',
    radiusXl: '1rem',
    radius2xl: '1.25rem',
  },
};

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!HEX_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return trimmed.toUpperCase();
}

export function sanitizeThemeConfig(raw?: Partial<SchoolThemeConfig> | null): SchoolThemeConfig {
  const preset =
    typeof raw?.theme_preset === 'string' && raw.theme_preset.trim()
      ? raw.theme_preset.trim()
      : DEFAULT_THEME.theme_preset;
  const brand_primary = normalizeHex(raw?.brand_primary) || DEFAULT_THEME.brand_primary;
  const brand_accent = normalizeHex(raw?.brand_accent) || DEFAULT_THEME.brand_accent;
  const font_pairing: ThemeFontPairing =
    raw?.font_pairing && raw.font_pairing in FONT_PAIRINGS
      ? raw.font_pairing
      : DEFAULT_THEME.font_pairing;
  const corner_style: ThemeCornerStyle =
    raw?.corner_style && raw.corner_style in CORNER_STYLES
      ? raw.corner_style
      : DEFAULT_THEME.corner_style;

  return { theme_preset: preset, brand_primary, brand_accent, font_pairing, corner_style };
}

function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex) || '#0F2547';
  const num = parseInt(norm.slice(1), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function evaluateThemeContrast(primary: string, accent: string): {
  primaryOnWhite: number;
  whiteOnPrimary: number;
  accentOnPrimary: number;
  aaPass: boolean;
} {
  const primaryOnWhite = contrastRatio(primary, '#FFFFFF');
  const whiteOnPrimary = primaryOnWhite;
  const accentOnPrimary = contrastRatio(accent, primary);
  return {
    primaryOnWhite,
    whiteOnPrimary,
    accentOnPrimary,
    aaPass: whiteOnPrimary >= 4.5,
  };
}

const THEME_STORAGE_PREFIX = 'edubridge:theme:';

export function getThemeStorageKey(slugOrId?: string | null): string {
  const key = (slugOrId || 'default').trim().toLowerCase() || 'default';
  return `${THEME_STORAGE_PREFIX}${key}`;
}

export function saveCachedTheme(config: SchoolThemeConfig, slugOrId?: string | null): void {
  try {
    const clean = sanitizeThemeConfig(config);
    localStorage.setItem(getThemeStorageKey(slugOrId), JSON.stringify(clean));
    if (slugOrId && slugOrId !== 'default') {
      localStorage.setItem(getThemeStorageKey('default'), JSON.stringify(clean));
    }
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export function loadCachedTheme(slugOrId?: string | null): SchoolThemeConfig | null {
  try {
    const raw =
      (slugOrId ? localStorage.getItem(getThemeStorageKey(slugOrId)) : null) ||
      localStorage.getItem(getThemeStorageKey('default'));
    if (!raw) return null;
    return sanitizeThemeConfig(JSON.parse(raw) as Partial<SchoolThemeConfig>);
  } catch {
    return null;
  }
}
