import React, { useState } from 'react';
import { contrastRatio, sanitizeThemeConfig } from '../../lib/themes';
import { accentIdeas, fixContrast, logoColours } from '../../lib/themeTools';
import type { SchoolThemeConfig } from '../../types/database';

export function ThemeTools({ value, onChange }: { value: SchoolThemeConfig; onChange: (next: SchoolThemeConfig) => void }) {
  const [found, setFound] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const apply = (patch: Partial<SchoolThemeConfig>) => onChange({ ...value, ...patch, theme_preset: 'custom' });
  const btn = 'min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700';

  const onLogo = async (file?: File) => {
    if (!file) return;
    try {
      const colours = await logoColours(file);
      if (!colours.length) return setMessage('No strong colours found in that image.');
      setFound(colours);
      const primary = fixContrast(colours[0]);
      apply({ brand_primary: primary, brand_accent: colours[1] || accentIdeas(primary)[0] });
      setMessage('Theme built from your logo.');
    } catch {
      setMessage('Could not read that image.');
    }
  };

  const swatch = (hex: string, key: 'brand_primary' | 'brand_accent') => (
    <button key={key + hex} type="button" title={hex} aria-label={`Use ${hex}`} onClick={() => apply({ [key]: hex })}
      className="h-8 w-8 rounded-md border border-black/10" style={{ backgroundColor: hex }} />
  );

  const importCode = () => {
    try {
      onChange(sanitizeThemeConfig(JSON.parse(code)));
      setMessage('Theme imported.');
    } catch {
      setMessage('That theme code is not valid.');
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
      <p className="text-xs font-semibold text-slate-700">Theme tools</p>
      <label className="block text-xs text-slate-600">
        Build from your school logo
        <input type="file" accept="image/*" onChange={(e) => void onLogo(e.target.files?.[0])} className="mt-1 block w-full text-xs" />
      </label>
      {found.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          Use as main: {found.map((c) => swatch(c, 'brand_primary'))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        Matching accents: {accentIdeas(value.brand_primary).map((c) => swatch(c, 'brand_accent'))}
      </div>
      {contrastRatio(value.brand_primary, '#FFFFFF') < 4.5 && (
        <button type="button" className={btn} onClick={() => apply({ brand_primary: fixContrast(value.brand_primary) })}>Fix readability</button>
      )}
      <div className="flex flex-wrap gap-2">
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste theme code" aria-label="Theme code"
          className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs" />
        <button type="button" className={btn} onClick={importCode}>Import</button>
        <button type="button" className={btn} onClick={() => { setCode(JSON.stringify(value)); setMessage('Copy the code from the box.'); }}>Export</button>
      </div>
      {message && <p role="status" className="text-xs text-slate-600">{message}</p>}
    </div>
  );
}
