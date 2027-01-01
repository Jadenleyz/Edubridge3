import React, { useEffect, useMemo, useState } from 'react';
import { GraduationCap, Minus, PlayCircle, Plus, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { applyThemeConfig, persistAndApplyTheme, updateDocumentMeta } from '../../lib/brand';
import {
  buildClassesWithArms,
  deriveShortName,
  suggestAcademicSession,
} from '../../lib/onboarding';
import {
  ALL_LEVELS,
  LEVEL_LABELS,
  getCurrentHostname,
  identityFromSchoolRow,
  isEphemeralHost,
  levelCategoryToSchoolType,
  saveCachedSchoolIdentity,
  type LevelKey,
} from '../../lib/school';
import { requireSupabase } from '../../lib/supabase';
import { accentIdeas, fixContrast, logoColours } from '../../lib/themeTools';
import { DEFAULT_THEME, sanitizeThemeConfig } from '../../lib/themes';
import type { SchoolThemeConfig } from '../../types/database';
import { SchoolMark } from '../ui/SchoolMark';
import { Meter, useAppSurface } from '../layout/Band';
import { ThemePickerStudio } from '../shared/ThemePickerStudio';
import { textLink } from '../ui/buttons';
import { Fold } from '../ui/Fold';
import { List, ListRow } from '../ui/ListRow';
import { PickFile } from '../ui/PickFile';
import { useToast } from '../ui/Toast';

interface WizardDraft {
  step: 1 | 2 | 3;
  name: string;
  shortName: string;
  shortNameEdited: boolean;
  phone: string;
  whatsapp: string;
  address: string;
  levels: LevelKey[];
  extraArms: number;
  sessionName: string;
  currentTermOrder: 1 | 2 | 3;
  theme: SchoolThemeConfig;
}

const STEPS: Array<{ id: 1 | 2 | 3; label: string }> = [
  { id: 1, label: 'Your school' },
  { id: 2, label: 'Classes and term' },
  { id: 3, label: 'Check and finish' },
];

const ARM_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function FirstRunSchoolWizard({ onComplete }: { onComplete?: () => void }) {
  const {
    activeSchool,
    settings,
    currentAcademicSession,
    currentTerm,
    refreshWorkspace,
    refreshBootstrap,
  } = useAuth();
  const { notify } = useToast();
  useAppSurface();

  const storageKey = `edubridge:school-wizard-v2:${activeSchool?.id || 'draft'}`;

  const [draft, setDraft] = useState<WizardDraft>(() => {
    const suggested = suggestAcademicSession();
    const baseLevels = (activeSchool?.levels as LevelKey[] | undefined)?.length
      ? (activeSchool?.levels as LevelKey[])
      : (['primary', 'jss', 'sss'] as LevelKey[]);
    const baseName = activeSchool?.name || '';
    const defaultDraft: WizardDraft = {
      step: 1,
      name: baseName === 'Demo School' ? '' : baseName,
      shortName:
        activeSchool?.short_name && activeSchool.short_name !== 'Demo School'
          ? activeSchool.short_name
          : deriveShortName(baseName === 'Demo School' ? '' : baseName),
      shortNameEdited: false,
      phone: activeSchool?.phone || '',
      whatsapp: activeSchool?.whatsapp || activeSchool?.phone || '',
      address: activeSchool?.address || '',
      levels: baseLevels,
      extraArms: 0,
      sessionName: currentAcademicSession?.name || suggested.sessionName,
      currentTermOrder:
        currentTerm?.term_order === 1 || currentTerm?.term_order === 2 || currentTerm?.term_order === 3
          ? currentTerm.term_order
          : suggested.termOrder,
      theme: sanitizeThemeConfig(settings || DEFAULT_THEME),
    };

    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<WizardDraft>;
        const step: 1 | 2 | 3 = parsed.step === 2 || parsed.step === 3 ? parsed.step : 1;
        const termOrder: 1 | 2 | 3 =
          parsed.currentTermOrder === 1 || parsed.currentTermOrder === 2 || parsed.currentTermOrder === 3
            ? parsed.currentTermOrder
            : defaultDraft.currentTermOrder;
        return {
          ...defaultDraft,
          ...parsed,
          step,
          currentTermOrder: termOrder,
          levels: Array.isArray(parsed.levels) && parsed.levels.length ? parsed.levels : defaultDraft.levels,
          extraArms:
            typeof parsed.extraArms === 'number'
              ? Math.max(0, Math.min(5, Math.floor(parsed.extraArms)))
              : 0,
          theme: sanitizeThemeConfig(parsed.theme || defaultDraft.theme),
        };
      }
    } catch {
      // Ignore invalid saved wizard state
    }
    return defaultDraft;
  });

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string>(activeSchool?.logo_url || '');
  const [heroFile, setHeroFile] = useState<File | null>(null);
  const [heroPreviewUrl, setHeroPreviewUrl] = useState<string>(activeSchool?.hero_image_url || '');
  const [heroRemoved, setHeroRemoved] = useState(false);
  const [logoPalette, setLogoPalette] = useState<string[]>([]);
  const [extractingColors, setExtractingColors] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [launchedSchoolName, setLaunchedSchoolName] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft, storageKey]);

  useEffect(() => {
    applyThemeConfig(draft.theme);
  }, [draft.theme]);

  useEffect(() => {
    return () => {
      if (logoPreviewUrl && logoPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(logoPreviewUrl);
      }
    };
  }, [logoPreviewUrl]);

  useEffect(() => {
    return () => {
      if (heroPreviewUrl && heroPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(heroPreviewUrl);
      }
    };
  }, [heroPreviewUrl]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [draft.step, launchedSchoolName]);

  const generatedClasses = useMemo(
    () => buildClassesWithArms(draft.levels, draft.extraArms),
    [draft.levels, draft.extraArms]
  );

  const currentStepMeta = STEPS.find((s) => s.id === draft.step) || STEPS[0];
  const armLabel = ARM_LETTERS.slice(0, draft.extraArms + 1).join(', ');
  const effectiveShortName = draft.shortName.trim() || deriveShortName(draft.name) || draft.name.trim();

  const patch = (next: Partial<WizardDraft>) => {
    setDraft((prev) => ({ ...prev, ...next }));
    setErrors((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const copy = { ...prev };
      Object.keys(next).forEach((k) => delete copy[k]);
      return copy;
    });
  };

  const handleNameChange = (value: string) => {
    patch({
      name: value,
      shortName: draft.shortNameEdited ? draft.shortName : deriveShortName(value),
    });
  };

  const handleLogoUpload = async (file: File) => {
    setLogoFile(file);
    const blobUrl = URL.createObjectURL(file);
    setLogoPreviewUrl(blobUrl);
    setExtractingColors(true);
    try {
      const colors = await logoColours(file);
      setLogoPalette(colors);
      if (colors.length > 0) {
        const primary = fixContrast(colors[0]);
        const accent = colors[1] || accentIdeas(primary)[0] || draft.theme.brand_accent;
        patch({
          theme: {
            ...draft.theme,
            theme_preset: 'custom',
            brand_primary: primary,
            brand_accent: accent,
          },
        });
        notify('success', 'The app now uses your logo colours');
      }
    } catch {
      // SVG or unusual image formats fall back cleanly to manual pickers
    } finally {
      setExtractingColors(false);
    }
  };

  const toggleLevel = (lvl: LevelKey) => {
    const exists = draft.levels.includes(lvl);
    const nextLevels = exists
      ? draft.levels.filter((l) => l !== lvl)
      : ALL_LEVELS.filter((l) => draft.levels.includes(l) || l === lvl);
    if (nextLevels.length === 0) {
      setErrors((prev) => ({ ...prev, levels: 'Choose at least one.' }));
      return;
    }
    patch({ levels: nextLevels });
  };

  const validateStep = (step: 1 | 2): boolean => {
    const next: Record<string, string> = {};
    if (step === 1) {
      if (!draft.name.trim()) next.name = 'Type your school name.';
    } else if (step === 2) {
      if (draft.levels.length === 0) next.levels = 'Choose at least one.';
      if (!/^\d{4}\/\d{4}$/.test(draft.sessionName.trim())) {
        next.sessionName = 'Type it like this: 2026/2027.';
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const goNext = () => {
    if (draft.step === 1 && !validateStep(1)) return;
    if (draft.step === 2 && !validateStep(2)) return;
    patch({ step: Math.min(3, draft.step + 1) as 1 | 2 | 3 });
  };

  const handleLaunch = async () => {
    if (!activeSchool) return;
    if (!validateStep(1)) {
      patch({ step: 1 });
      return;
    }
    if (!validateStep(2)) {
      patch({ step: 2 });
      return;
    }

    setSaving(true);
    try {
      const sb = requireSupabase();
      let finalLogoUrl = activeSchool.logo_url || null;
      let finalHeroUrl = heroRemoved ? null : activeSchool.hero_image_url || null;

      if (logoFile) {
        const safeExt = (logoFile.name.split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'png';
        const path = `${activeSchool.id}/logo-${Date.now()}.${safeExt}`;
        const { error: upErr } = await sb.storage.from('school-logos').upload(path, logoFile, { upsert: true });
        if (upErr) throw upErr;
        const { data: pub } = sb.storage.from('school-logos').getPublicUrl(path);
        finalLogoUrl = pub.publicUrl;
      }

      if (heroFile) {
        const safeExt = (heroFile.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
        const path = `${activeSchool.id}/front-view-${Date.now()}.${safeExt}`;
        const { error: upErr } = await sb.storage.from('school-logos').upload(path, heroFile, { upsert: true });
        if (upErr) throw upErr;
        const { data: pub } = sb.storage.from('school-logos').getPublicUrl(path);
        finalHeroUrl = pub.publicUrl;
      }

      const cleanTheme = sanitizeThemeConfig(draft.theme);
      const cleanName = draft.name.trim();
      const cleanShort = effectiveShortName || cleanName;
      const cleanPhone = draft.phone.trim() || null;
      const cleanWhatsapp = draft.whatsapp.trim() || cleanPhone;

      const currentHost = getCurrentHostname();
      const autoDomain =
        !activeSchool.domain && currentHost && !isEphemeralHost(currentHost) ? currentHost : undefined;

      const { error: schErr } = await sb
        .from('schools')
        .update({
          name: cleanName,
          short_name: cleanShort,
          phone: cleanPhone,
          whatsapp: cleanWhatsapp,
          address: draft.address.trim() || null,
          logo_url: finalLogoUrl,
          hero_image_url: finalHeroUrl,
          levels: draft.levels,
          school_type: levelCategoryToSchoolType(draft.levels),
          ...(autoDomain ? { domain: autoDomain } : {}),
          onboarding_completed: true,
        })
        .eq('id', activeSchool.id);
      if (schErr) throw schErr;

      // Default Nigerian scoring split: CA1 20 + CA2 20 = 40, Exam 60.
      const { error: setErr } = await sb
        .from('school_settings')
        .update({
          ca_weight: 40,
          exam_weight: 60,
          theme_preset: cleanTheme.theme_preset,
          brand_primary: cleanTheme.brand_primary,
          brand_accent: cleanTheme.brand_accent,
          font_pairing: cleanTheme.font_pairing,
          corner_style: cleanTheme.corner_style,
        })
        .eq('school_id', activeSchool.id);
      if (setErr) throw setErr;

      // Save suggested/edited session and current term.
      if (currentAcademicSession && draft.sessionName.trim()) {
        await sb
          .from('academic_sessions')
          .update({ name: draft.sessionName.trim() })
          .eq('id', currentAcademicSession.id);

        const { data: sessionTerms } = await sb
          .from('terms')
          .select('id, term_order')
          .eq('session_id', currentAcademicSession.id);
        if (sessionTerms && sessionTerms.length > 0) {
          await Promise.all(
            sessionTerms.map((t) =>
              sb
                .from('terms')
                .update({ is_current: t.term_order === draft.currentTermOrder })
                .eq('id', t.id)
            )
          );
        }
      }

      // Sync classes safely without wiping classes that already have students.
      const { count: studentCount } = await sb
        .from('students')
        .select('id', { count: 'exact', head: true })
        .eq('school_id', activeSchool.id);

      if ((studentCount ?? 0) === 0 && generatedClasses.length > 0) {
        await sb.from('classes').delete().eq('school_id', activeSchool.id);
        await sb.from('classes').insert(
          generatedClasses.map((c) => ({
            school_id: activeSchool.id,
            name: c.name,
            level_category: c.level_category,
            level_order: c.level_order,
            arm: c.arm,
          }))
        );
      } else if (generatedClasses.length > 0) {
        await sb.from('classes').upsert(
          generatedClasses.map((c) => ({
            school_id: activeSchool.id,
            name: c.name,
            level_category: c.level_category,
            level_order: c.level_order,
            arm: c.arm,
          })),
          { onConflict: 'school_id,name,arm', ignoreDuplicates: true }
        );
      }

      const cacheIdentity = identityFromSchoolRow({
        ...activeSchool,
        name: cleanName,
        short_name: cleanShort,
        phone: cleanPhone,
        whatsapp: cleanWhatsapp,
        address: draft.address.trim() || null,
        logo_url: finalLogoUrl,
        hero_image_url: finalHeroUrl,
        levels: draft.levels,
        school_type: levelCategoryToSchoolType(draft.levels),
        onboarding_completed: true,
      });
      saveCachedSchoolIdentity(cacheIdentity, getCurrentHostname(), activeSchool.slug);
      persistAndApplyTheme(cleanTheme, getCurrentHostname() || activeSchool.slug || activeSchool.id);
      updateDocumentMeta(cacheIdentity, cleanTheme.brand_primary);

      try {
        localStorage.removeItem(storageKey);
      } catch {
        // Ignore
      }

      setLaunchedSchoolName(cleanName);
      notify('success', `${cleanName} is ready`);
    } catch (err) {
      notify('error', 'Not finished', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const finishLaunchTo = async (destination: 'teachers' | 'students' | 'tour') => {
    try {
      if (destination === 'teachers' || destination === 'students') {
        window.location.hash = `#/${destination}`;
      } else {
        window.location.hash = '#/overview';
      }
    } catch {
      // ignore hash errors
    }
    await Promise.all([refreshWorkspace(), refreshBootstrap()]);
    onComplete?.();
    if (destination === 'tour') {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('edubridge:replay-tour'));
      }, 900);
    }
  };

  const band = (title: string, children?: React.ReactNode) => (
    <header className="bg-brand px-5 pb-6 pt-[calc(20px+env(safe-area-inset-top))] text-white">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center gap-3">
          <SchoolMark name={draft.name || 'School'} logoUrl={logoPreviewUrl || null} size="md" />
          <p className="min-w-0 truncate font-bold">{draft.name.trim() || 'Your school'}</p>
        </div>
        <h1 className="mt-5 text-[28px] font-bold leading-tight tracking-tight">{title}</h1>
        {children}
      </div>
    </header>
  );

  if (launchedSchoolName) {
    return (
      <div className="min-h-screen bg-white">
        {band('Your school is ready')}
        <main className="mx-auto max-w-2xl px-5 py-6">
          <h2 className="text-lg font-bold">What would you like to do first?</h2>
          <List>
            <ListRow icon={Users} highlight title="Add teachers" detail="Up to 20 at once" onClick={() => void finishLaunchTo('teachers')} />
            <ListRow icon={GraduationCap} title="Add students" detail="One by one, or from a file" onClick={() => void finishLaunchTo('students')} />
            <ListRow icon={PlayCircle} title="Show me around" detail="A one-minute tour of the app" onClick={() => void finishLaunchTo('tour')} />
          </List>
        </main>
      </div>
    );
  }

  const problem = (text?: string) => text && <p className="mt-1.5 text-sm font-bold text-red-700">{text}</p>;
  const termName = ['First Term', 'Second Term', 'Third Term'][draft.currentTermOrder - 1];
  const summary: Array<[string, string, 1 | 2]> = [
    ['School name', draft.name.trim(), 1],
    ['Short name', effectiveShortName, 1],
    ['Phone', draft.phone.trim() || 'Not added', 1],
    ['Address', draft.address.trim() || 'Not added', 1],
    ['Classes', `${generatedClasses.length}`, 2],
    ['School year and term', `${draft.sessionName}, ${termName}`, 2],
  ];

  return (
    <div className="min-h-screen bg-white">
      {band(
        currentStepMeta.label,
        <div className="mt-4">
          <p className="mb-2 text-sm text-white/80">Step {draft.step} of 3</p>
          <Meter value={draft.step} max={3} label="Setup steps" onBand />
        </div>
      )}

      <main className="mx-auto max-w-2xl px-5 pb-32 pt-6 sm:px-0">
        {draft.step === 1 && (
          <div className="space-y-7">
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="label">School name</span>
                <input type="text" value={draft.name} onChange={(e) => handleNameChange(e.target.value)} className="field mt-1.5" />
                {problem(errors.name)}
              </label>
              <label className="block">
                <span className="label">Short name</span>
                <input
                  type="text"
                  value={draft.shortName}
                  onChange={(e) => patch({ shortName: e.target.value, shortNameEdited: true })}
                  className="field mt-1.5"
                />
                <span className="mt-1 block text-sm text-slate-600">Shown on the app icon</span>
              </label>
              <label className="block">
                <span className="label">School phone or WhatsApp</span>
                <input
                  type="tel"
                  value={draft.phone}
                  onChange={(e) =>
                    patch({ phone: e.target.value, whatsapp: draft.whatsapp === draft.phone ? e.target.value : draft.whatsapp })
                  }
                  placeholder="0803 000 0000"
                  className="field mt-1.5"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="label">School address</span>
                <input type="text" value={draft.address} onChange={(e) => patch({ address: e.target.value })} className="field mt-1.5" />
              </label>
            </div>

            <section className="border-t border-slate-200 pt-5">
              <h2 className="text-lg font-bold">Logo and colours</h2>
              <p className="text-sm text-slate-600">Add your logo and we match the app to its colours. You can change them later in Settings.</p>
              <div className="mt-4 flex flex-wrap items-center gap-4">
                <SchoolMark name={draft.name || 'School'} logoUrl={logoPreviewUrl || null} size="lg" />
                <PickFile
                  label={extractingColors ? 'Reading colours...' : logoPreviewUrl ? 'Change logo' : 'Add logo'}
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  disabled={extractingColors}
                  onPick={(file) => void handleLogoUpload(file)}
                />
              </div>
              {logoPalette.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-sm text-slate-600">Main colour</span>
                  {logoPalette.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Use ${hex}`}
                      onClick={() => patch({ theme: { ...draft.theme, theme_preset: 'custom', brand_primary: fixContrast(hex) } })}
                      className="h-11 w-11 rounded-xl border border-black/15"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              )}
              <div className="mt-5">
                <Fold title="Choose the colours yourself">
                  <ThemePickerStudio value={draft.theme} onChange={(theme) => patch({ theme })} schoolName={draft.name.trim() || undefined} />
                </Fold>
              </div>
            </section>

            <section>
              <h2 className="text-lg font-bold">Photo of the school</h2>
              <p className="text-sm text-slate-600">Shown at the top of your website. You can add it later.</p>
              {heroPreviewUrl && <img src={heroPreviewUrl} alt="Front of the school" className="mt-3 aspect-[16/9] w-full max-w-md rounded-xl object-cover" />}
              <div className="mt-3 flex flex-wrap gap-3">
                <PickFile
                  label={heroPreviewUrl ? 'Change photo' : 'Add photo'}
                  accept="image/jpeg,image/png,image/webp"
                  onPick={(file) => {
                    if (file.size > 5 * 1024 * 1024) {
                      notify('error', 'That photo is too big', 'Choose one smaller than 5 MB.');
                      return;
                    }
                    setHeroFile(file);
                    setHeroRemoved(false);
                    setHeroPreviewUrl(URL.createObjectURL(file));
                  }}
                />
                {heroPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setHeroFile(null);
                      setHeroRemoved(true);
                      setHeroPreviewUrl('');
                    }}
                    className="btn-plain btn-red"
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </section>
          </div>
        )}

        {draft.step === 2 && (
          <div className="space-y-7">
            <fieldset>
              <legend className="text-lg font-bold">Which classes does your school have?</legend>
              <div className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
                {ALL_LEVELS.map((lvl) => (
                  <label key={lvl} className="flex min-h-[56px] cursor-pointer items-center gap-3.5 font-bold">
                    <input
                      type="checkbox"
                      checked={draft.levels.includes(lvl)}
                      onChange={() => toggleLevel(lvl)}
                      className="h-6 w-6 shrink-0 accent-[var(--brand)]"
                    />
                    {LEVEL_LABELS[lvl]}
                  </label>
                ))}
              </div>
              {problem(errors.levels)}
            </fieldset>

            <section>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold">Arms in each class</h2>
                  <p className="text-sm text-slate-600">{draft.extraArms === 0 ? 'One arm, such as JSS 1 A' : `Arms ${armLabel}, such as JSS 1 A and JSS 1 B`}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label="One arm fewer"
                    disabled={draft.extraArms <= 0}
                    onClick={() => patch({ extraArms: Math.max(0, draft.extraArms - 1) })}
                    className="btn-plain h-12 w-12 !p-0"
                  >
                    <Minus className="h-5 w-5" />
                  </button>
                  <span className="w-10 text-center text-xl font-bold" aria-live="polite">
                    {draft.extraArms + 1}
                  </span>
                  <button
                    type="button"
                    aria-label="One more arm"
                    disabled={draft.extraArms >= 5}
                    onClick={() => patch({ extraArms: Math.min(5, draft.extraArms + 1) })}
                    className="btn-plain h-12 w-12 !p-0"
                  >
                    <Plus className="h-5 w-5" />
                  </button>
                </div>
              </div>
              <div className="mt-3 rounded-xl bg-slate-100 p-4">
                <p className="font-bold">We will make {generatedClasses.length} classes</p>
                <p className="mt-0.5 text-sm text-slate-600">
                  {generatedClasses
                    .slice(0, 12)
                    .map((c) => `${c.name} ${c.arm}`)
                    .join(', ')}
                  {generatedClasses.length > 12 && ` and ${generatedClasses.length - 12} more`}. You can change them later.
                </p>
              </div>
            </section>

            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block">
                <span className="label">School year</span>
                <input type="text" value={draft.sessionName} onChange={(e) => patch({ sessionName: e.target.value })} placeholder="2026/2027" className="field mt-1.5" />
                {problem(errors.sessionName)}
              </label>
              <label className="block">
                <span className="label">Term you are in now</span>
                <select
                  value={draft.currentTermOrder}
                  onChange={(e) => patch({ currentTermOrder: Number(e.target.value) as 1 | 2 | 3 })}
                  className="field mt-1.5"
                >
                  <option value={1}>First Term</option>
                  <option value={2}>Second Term</option>
                  <option value={3}>Third Term</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {draft.step === 3 && (
          <div>
            <dl className="divide-y divide-slate-200 border-y border-slate-200">
              {summary.map(([label, value, step]) => (
                <div key={label} className="flex min-h-[64px] items-center justify-between gap-4 py-2">
                  <div className="min-w-0">
                    <dt className="text-sm text-slate-600">{label}</dt>
                    <dd className="font-bold [overflow-wrap:anywhere]">{value}</dd>
                  </div>
                  <button type="button" onClick={() => patch({ step })} className={textLink} aria-label={`Change ${label.toLowerCase()}`}>
                    Change
                  </button>
                </div>
              ))}
            </dl>
            <p className="mt-5 text-slate-600">Your app and website open as soon as you finish. Next you add teachers and students.</p>
          </div>
        )}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto flex max-w-2xl gap-3">
          {draft.step > 1 && (
            <button type="button" disabled={saving} onClick={() => patch({ step: (draft.step - 1) as 1 | 2 | 3 })} className="btn-plain">
              Back
            </button>
          )}
          <button type="button" disabled={saving} onClick={() => (draft.step < 3 ? goNext() : void handleLaunch())} className="btn-main flex-1">
            {draft.step < 3 ? 'Continue' : saving ? 'Setting up...' : 'Finish and open my school'}
          </button>
        </div>
      </div>
    </div>
  );
}
