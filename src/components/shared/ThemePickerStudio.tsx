import React, { useState } from 'react';
import { Check, Copy, Palette, RotateCcw, Sparkles, Type } from 'lucide-react';
import {
  CORNER_STYLES,
  DEFAULT_THEME,
  FONT_PAIRINGS,
  THEME_PRESETS,
  evaluateThemeContrast,
  normalizeHex,
} from '../../lib/themes';
import { ThemeTools } from './ThemeTools';
import type { SchoolThemeConfig, ThemeCornerStyle, ThemeFontPairing } from '../../types/database';

interface ThemePickerStudioProps {
  value: SchoolThemeConfig;
  onChange: (next: SchoolThemeConfig) => void;
  schoolName?: string;
  compact?: boolean;
  showEnvExport?: boolean;
  onLivePreviewToggle?: (enabled: boolean) => void;
  livePreviewEnabled?: boolean;
}

export function ThemePickerStudio({
  value,
  onChange,
  schoolName = 'Demo School',
  compact = false,
  showEnvExport = false,
  onLivePreviewToggle,
  livePreviewEnabled = true,
}: ThemePickerStudioProps) {
  const [primaryInput, setPrimaryInput] = useState(value.brand_primary);
  const [accentInput, setAccentInput] = useState(value.brand_accent);
  const [copiedEnv, setCopiedEnv] = useState(false);

  // Keep hex text inputs synchronized when preset changes externally
  React.useEffect(() => {
    setPrimaryInput(value.brand_primary);
    setAccentInput(value.brand_accent);
  }, [value.brand_primary, value.brand_accent]);

  const contrast = evaluateThemeContrast(value.brand_primary, value.brand_accent);
  const activeFonts = FONT_PAIRINGS[value.font_pairing];
  const activeCorners = CORNER_STYLES[value.corner_style];

  const selectPreset = (presetId: string) => {
    const found = THEME_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    onChange({ ...found.config });
  };

  const updatePrimary = (raw: string) => {
    setPrimaryInput(raw);
    const hex = normalizeHex(raw);
    if (hex) {
      onChange({ ...value, theme_preset: 'custom', brand_primary: hex });
    }
  };

  const updateAccent = (raw: string) => {
    setAccentInput(raw);
    const hex = normalizeHex(raw);
    if (hex) {
      onChange({ ...value, theme_preset: 'custom', brand_accent: hex });
    }
  };

  const copyEnvSnippet = async () => {
    const snippet = `VITE_BRAND_PRIMARY=${value.brand_primary}\nVITE_BRAND_ACCENT=${value.brand_accent}`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 2000);
    } catch {
      // Ignore clipboard failures cleanly
    }
  };

  return (
    <div className="space-y-5">
      {/* Curated Presets */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-700">Curated School Palettes</p>
          <div className="flex items-center gap-2">
            {onLivePreviewToggle && (
              <button
                type="button"
                onClick={() => onLivePreviewToggle(!livePreviewEnabled)}
                className="inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-slate-500" />
                <span>{livePreviewEnabled ? 'Live preview active' : 'Preview across portal'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_THEME })}
              className="inline-flex min-h-[32px] items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className={`mt-2.5 grid gap-2.5 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
          {THEME_PRESETS.map((preset) => {
            const active =
              value.theme_preset === preset.id &&
              value.brand_primary.toUpperCase() === preset.config.brand_primary.toUpperCase() &&
              value.brand_accent.toUpperCase() === preset.config.brand_accent.toUpperCase();
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset.id)}
                className={`group flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-brand bg-blue-50/60 ring-1 ring-brand/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-5 w-5 rounded-md border border-black/10"
                      style={{ backgroundColor: preset.config.brand_primary }}
                    />
                    <span
                      className="h-5 w-5 rounded-md border border-black/10"
                      style={{ backgroundColor: preset.config.brand_accent }}
                    />
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0 text-brand" />}
                </div>
                <p className="mt-2.5 text-xs font-semibold text-slate-900">{preset.name}</p>
                {!compact && <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{preset.description}</p>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Colors + Typography + Corners */}
      <div className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'}`}>
        <div className={`space-y-4 ${compact ? '' : 'lg:col-span-6'}`}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Palette className="h-3.5 w-3.5 text-slate-500" />
                <span>Primary Brand Color</span>
              </label>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick primary brand color"
                  value={value.brand_primary}
                  onChange={(e) => updatePrimary(e.target.value)}
                  className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-slate-300 bg-white p-0.5"
                />
                <input
                  type="text"
                  aria-label="Primary brand hex code"
                  value={primaryInput}
                  onChange={(e) => updatePrimary(e.target.value)}
                  maxLength={7}
                  className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Palette className="h-3.5 w-3.5 text-slate-500" />
                <span>Highlight Accent Color</span>
              </label>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick highlight accent color"
                  value={value.brand_accent}
                  onChange={(e) => updateAccent(e.target.value)}
                  className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-slate-300 bg-white p-0.5"
                />
                <input
                  type="text"
                  aria-label="Highlight accent hex code"
                  value={accentInput}
                  onChange={(e) => updateAccent(e.target.value)}
                  maxLength={7}
                  className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900"
                />
              </div>
            </div>
          </div>

          {/* Contrast Readout */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              contrast.aaPass
                ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <span>
              {contrast.aaPass
                ? 'WCAG AA legible contrast on white and dark headers'
                : 'Low contrast warning: choose a deeper Primary color for readable white header text'}
            </span>
            <span className="font-mono font-semibold tabular-nums">{contrast.whiteOnPrimary}:1</span>
          </div>

          <ThemeTools value={value} onChange={onChange} />

          {/* Typography Pairing */}
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Type className="h-3.5 w-3.5 text-slate-500" />
              <span>Typography Pairing</span>
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(Object.keys(FONT_PAIRINGS) as ThemeFontPairing[]).map((id) => {
                const f = FONT_PAIRINGS[id];
                const selected = value.font_pairing === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChange({ ...value, font_pairing: id })}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      selected
                        ? 'border-brand bg-blue-50/60 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-bold" style={{ fontFamily: f.display }}>
                      {f.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500" style={{ fontFamily: f.body }}>
                      {f.detail}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Corner Style */}
          <div>
            <p className="text-xs font-semibold text-slate-700">Surface Corner Style</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(Object.keys(CORNER_STYLES) as ThemeCornerStyle[]).map((id) => {
                const c = CORNER_STYLES[id];
                const selected = value.corner_style === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChange({ ...value, corner_style: id })}
                    className={`border px-3 py-2 text-left transition ${
                      selected
                        ? 'border-brand bg-blue-50/60 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                    style={{ borderRadius: c.radiusLg }}
                  >
                    <p className="text-xs font-semibold">{c.label}</p>
                    {!compact && <p className="mt-0.5 text-[11px] text-slate-500">{c.detail}</p>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Miniature Dual Preview (Public Website + Portal) */}
        <div className={`${compact ? '' : 'lg:col-span-6'}`}>
          <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-2 pb-3">
              <p className="text-xs font-semibold text-slate-700">Live Public Site &amp; Portal Preview</p>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {value.brand_primary} · {value.brand_accent}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {/* Public Website Hero Mini Preview */}
              <div
                className="overflow-hidden border border-slate-200 bg-white"
                style={{ borderRadius: activeCorners.radiusXl, fontFamily: activeFonts.body }}
              >
                <div className="p-3.5 text-white" style={{ backgroundColor: value.brand_primary }}>
                  <p className="text-[10px] font-semibold tracking-wider uppercase" style={{ color: value.brand_accent }}>
                    Public Website
                  </p>
                  <p
                    className="mt-1 truncate text-sm font-bold leading-snug"
                    style={{ fontFamily: activeFonts.display }}
                  >
                    {schoolName}
                  </p>
                  <p className="mt-1 text-[11px] text-white/80">Excellence in learning and character.</p>
                  <div className="mt-3 flex items-center gap-2">
                    <span
                      className="inline-flex items-center px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        backgroundColor: value.brand_accent,
                        color: value.brand_primary,
                        borderRadius: activeCorners.radiusMd,
                      }}
                    >
                      Apply Now
                    </span>
                    <span className="text-[11px] text-white/80">Portal Login</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 divide-x divide-slate-100 bg-white p-2.5 text-[11px] text-slate-600">
                  <div className="pr-2">
                    <span className="block text-[10px] text-slate-400">Levels</span>
                    <span className="font-semibold text-slate-800">Primary – SSS 3</span>
                  </div>
                  <div className="pl-2">
                    <span className="block text-[10px] text-slate-400">Calendar</span>
                    <span className="font-semibold text-slate-800">3 Terms / Year</span>
                  </div>
                </div>
              </div>

              {/* Staff / Parent Portal Mini Preview */}
              <div
                className="overflow-hidden border border-slate-200 bg-white p-3.5"
                style={{ borderRadius: activeCorners.radiusXl, fontFamily: activeFonts.body }}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span
                    className="text-xs font-bold"
                    style={{ fontFamily: activeFonts.display, color: value.brand_primary }}
                  >
                    Portal Workspace
                  </span>
                  <span className="text-[10px] font-medium text-slate-500">Term 1</span>
                </div>
                <div className="mt-2.5 space-y-2">
                  <div
                    className="flex items-center justify-between border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                    style={{ borderRadius: activeCorners.radiusMd }}
                  >
                    <span className="text-[11px] font-medium text-slate-700">Attendance</span>
                    <span className="font-mono text-xs font-bold tabular-nums" style={{ color: value.brand_primary }}>
                      96%
                    </span>
                  </div>
                  <div
                    className="flex items-center justify-between border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                    style={{ borderRadius: activeCorners.radiusMd }}
                  >
                    <span className="text-[11px] font-medium text-slate-700">Term Fees</span>
                    <span className="font-mono text-xs font-bold tabular-nums text-emerald-700">Verified</span>
                  </div>
                  <button
                    type="button"
                    tabIndex={-1}
                    className="w-full py-1.5 text-center text-[11px] font-semibold text-white"
                    style={{
                      backgroundColor: value.brand_primary,
                      borderRadius: activeCorners.radiusMd,
                    }}
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </div>

            {showEnvExport && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <span className="font-mono text-[11px] text-slate-600">
                  VITE_BRAND_PRIMARY={value.brand_primary} · VITE_BRAND_ACCENT={value.brand_accent}
                </span>
                <button
                  type="button"
                  onClick={copyEnvSnippet}
                  className="inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {copiedEnv ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedEnv ? 'Copied Env Vars' : 'Copy Env Vars'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
