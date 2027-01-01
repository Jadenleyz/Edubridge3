import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { accentIdeas, fixContrast, logoColours } from '../../lib/themeTools';
import {
  CORNER_STYLES,
  DEFAULT_THEME,
  FONT_PAIRINGS,
  THEME_PRESETS,
  contrastRatio,
  evaluateThemeContrast,
  normalizeHex,
  sanitizeThemeConfig,
} from '../../lib/themes';
import type { SchoolThemeConfig, ThemeCornerStyle, ThemeFontPairing } from '../../types/database';
import { textLink } from '../ui/buttons';
import { Fold } from '../ui/Fold';
import { PickFile } from '../ui/PickFile';

/** Choose the school's colours, lettering and corners. Changes show at once through `onChange`. */
export function ThemePickerStudio({
  value,
  onChange,
  schoolName = 'Your school',
}: {
  value: SchoolThemeConfig;
  onChange: (next: SchoolThemeConfig) => void;
  schoolName?: string;
}) {
  const [primaryInput, setPrimaryInput] = useState(value.brand_primary);
  const [accentInput, setAccentInput] = useState(value.brand_accent);
  const [logoFound, setLogoFound] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const custom = (patch: Partial<SchoolThemeConfig>) => onChange({ ...value, ...patch, theme_preset: 'custom' });

  React.useEffect(() => {
    setPrimaryInput(value.brand_primary);
    setAccentInput(value.brand_accent);
  }, [value.brand_primary, value.brand_accent]);

  const readable = evaluateThemeContrast(value.brand_primary, value.brand_accent).aaPass;

  const fromLogo = async (file: File) => {
    try {
      const colours = await logoColours(file);
      if (!colours.length) return setMessage('We found no strong colours in that picture.');
      const primary = fixContrast(colours[0]);
      setLogoFound(colours);
      custom({ brand_primary: primary, brand_accent: colours[1] || accentIdeas(primary)[0] });
      setMessage('These colours are from your logo.');
    } catch {
      setMessage('We could not read that picture.');
    }
  };

  const swatches = (label: string, colours: string[], key: 'brand_primary' | 'brand_accent') =>
    colours.length > 0 && (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">{label}</span>
        {colours.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`Use ${hex}`}
            onClick={() => custom({ [key]: hex })}
            className="h-11 w-11 rounded-xl border border-black/15"
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
    );

  const colourBox = (id: string, label: string, hex: string, text: string, setText: (t: string) => void, key: 'brand_primary' | 'brand_accent') => {
    const change = (raw: string) => {
      setText(raw);
      const clean = normalizeHex(raw);
      if (clean) custom({ [key]: clean });
    };
    return (
      <div>
        <label className="label" htmlFor={id}>{label}</label>
        <div className="mt-1.5 flex gap-2">
          <input
            type="color"
            aria-label={`Pick the ${label.toLowerCase()}`}
            value={hex}
            onChange={(e) => change(e.target.value)}
            className="h-[50px] w-14 shrink-0 cursor-pointer rounded-xl border border-slate-400 bg-white p-1"
          />
          <input id={id} type="text" value={text} maxLength={7} onChange={(e) => change(e.target.value)} className="field min-w-0 flex-1" />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-7">
      <section>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-bold">Ready-made colours</h3>
          <button type="button" onClick={() => onChange({ ...DEFAULT_THEME })} className={textLink}>
            Start again
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {THEME_PRESETS.map((preset) => {
            const on =
              value.theme_preset === preset.id &&
              value.brand_primary.toUpperCase() === preset.config.brand_primary.toUpperCase() &&
              value.brand_accent.toUpperCase() === preset.config.brand_accent.toUpperCase();
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...preset.config })}
                className={`overflow-hidden rounded-xl border-2 text-left ${on ? 'border-brand' : 'border-slate-200 hover:border-slate-400'}`}
              >
                <span className="flex h-12">
                  <span className="flex-[3]" style={{ backgroundColor: preset.config.brand_primary }} />
                  <span className="flex-1" style={{ backgroundColor: preset.config.brand_accent }} />
                </span>
                <span className="flex min-h-[44px] items-center justify-between gap-1 px-3 py-1.5 text-sm font-bold">
                  {preset.name}
                  {on && <Check className="h-4 w-4 shrink-0" />}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h3 className="mb-3 text-lg font-bold">Your own colours</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {colourBox('theme-main', 'Main colour', value.brand_primary, primaryInput, setPrimaryInput, 'brand_primary')}
          <div>
            {colourBox('theme-button', 'Button colour', value.brand_accent, accentInput, setAccentInput, 'brand_accent')}
            {swatches('These match', accentIdeas(value.brand_primary), 'brand_accent')}
          </div>
        </div>
        {!readable && (
          <div className="mt-3 rounded-xl bg-amber-50 p-4 text-amber-950">
            <p>White words are hard to read on this main colour.</p>
            {contrastRatio(value.brand_primary, '#FFFFFF') < 4.5 && (
              <button type="button" className="btn-plain mt-2" onClick={() => custom({ brand_primary: fixContrast(value.brand_primary) })}>
                Make it darker
              </button>
            )}
          </div>
        )}
        <div className="mt-4">
          <PickFile label="Take colours from our logo" accept="image/*" onPick={(file) => void fromLogo(file)} />
          {swatches('Main colour', logoFound, 'brand_primary')}
          {message && (
            <p role="status" className="mt-2 text-sm text-slate-600">
              {message}
            </p>
          )}
        </div>
      </section>

      <section>
        <h3 className="mb-3 text-lg font-bold">Lettering</h3>
        <div className="grid grid-cols-3 gap-3">
          {(Object.keys(FONT_PAIRINGS) as ThemeFontPairing[]).map((id) => {
            const f = FONT_PAIRINGS[id];
            const on = value.font_pairing === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...value, font_pairing: id })}
                className={`rounded-xl border-2 px-2 py-3 text-center ${on ? 'border-brand bg-slate-100' : 'border-slate-200 hover:border-slate-400'}`}
              >
                <span className="block text-2xl font-bold" style={{ fontFamily: f.app || f.display }}>
                  Aa
                </span>
                <span className="mt-1 block text-sm font-bold">{f.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h3 className="mb-3 text-lg font-bold">Corners</h3>
        <div className="grid grid-cols-3 gap-3">
          {(Object.keys(CORNER_STYLES) as ThemeCornerStyle[]).map((id) => {
            const c = CORNER_STYLES[id];
            const on = value.corner_style === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...value, corner_style: id })}
                className={`min-h-[52px] border-2 px-2 text-sm font-bold ${on ? 'border-brand bg-slate-100' : 'border-slate-200 hover:border-slate-400'}`}
                style={{ borderRadius: c.radius2xl }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h3 className="mb-3 text-lg font-bold">How it looks</h3>
        <div className="max-w-sm overflow-hidden border border-slate-200" style={{ borderRadius: CORNER_STYLES[value.corner_style].radius2xl }}>
          <div className="p-5 text-white" style={{ backgroundColor: value.brand_primary }}>
            <p className="text-xl font-bold" style={{ fontFamily: FONT_PAIRINGS[value.font_pairing].app || FONT_PAIRINGS[value.font_pairing].display }}>
              {schoolName}
            </p>
            <p className="mt-0.5 text-sm text-white/80">Good morning, Grace</p>
          </div>
          <div className="bg-white p-5">
            <span
              className="flex min-h-[48px] items-center justify-center text-sm font-bold"
              style={{
                backgroundColor: value.brand_accent,
                color: contrastRatio(value.brand_accent, '#FFFFFF') >= 4.5 ? '#FFFFFF' : value.brand_primary,
                borderRadius: CORNER_STYLES[value.corner_style].radiusXl,
              }}
            >
              Record a payment
            </span>
          </div>
        </div>
      </section>

      <Fold title="Use the same look in another school" detail="Copy this look as a code, or paste one">
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste a code here" aria-label="Look code" className="field w-full" />
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-plain" onClick={() => setCode(JSON.stringify(value))}>
            Show our code
          </button>
          <button
            type="button"
            className="btn-plain"
            disabled={!code.trim()}
            onClick={() => {
              try {
                onChange(sanitizeThemeConfig(JSON.parse(code)));
                setMessage('');
              } catch {
                setMessage('That code is not right. Copy all of it and try again.');
              }
            }}
          >
            Use this code
          </button>
        </div>
      </Fold>
    </div>
  );
}
