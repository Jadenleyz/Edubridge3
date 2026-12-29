import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Layers,
  Minus,
  PlayCircle,
  Plus,
  Rocket,
  Upload,
  Users,
  GraduationCap,
} from 'lucide-react';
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
  deriveSchoolMeta,
  getCurrentHostname,
  identityFromSchoolRow,
  isEphemeralHost,
  levelCategoryToSchoolType,
  saveCachedSchoolIdentity,
  type LevelKey,
} from '../../lib/school';
import { requireSupabase } from '../../lib/supabase';
import { accentIdeas, fixContrast, logoColours } from '../../lib/themeTools';
import { DEFAULT_THEME, normalizeHex, sanitizeThemeConfig } from '../../lib/themes';
import type { SchoolThemeConfig } from '../../types/database';
import { SchoolMark } from '../ui/SchoolMark';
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

const STEPS: Array<{ id: 1 | 2 | 3; label: string; minutesLeft: number }> = [
  { id: 1, label: 'School', minutesLeft: 3 },
  { id: 2, label: 'Classes', minutesLeft: 2 },
  { id: 3, label: 'Review & Launch', minutesLeft: 1 },
];

const ARM_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const inputCls =
  'mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';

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

  const generatedClasses = useMemo(
    () => buildClassesWithArms(draft.levels, draft.extraArms),
    [draft.levels, draft.extraArms]
  );

  const previewMeta = useMemo(
    () =>
      deriveSchoolMeta({
        levels: draft.levels,
        exams: activeSchool?.exam_names ?? 'WAEC and NECO',
        termCount: activeSchool?.term_count || 3,
      }),
    [draft.levels, activeSchool?.exam_names, activeSchool?.term_count]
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

  const handleLogoUpload = async (file: File | null) => {
    setLogoFile(file);
    if (!file) return;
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
        notify('success', 'Colours matched to your logo', 'You can fine-tune them anytime below.');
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
      setErrors((prev) => ({ ...prev, levels: 'Keep at least one school section selected.' }));
      return;
    }
    patch({ levels: nextLevels });
  };

  const validateStep = (step: 1 | 2): boolean => {
    const next: Record<string, string> = {};
    if (step === 1) {
      if (!draft.name.trim()) next.name = 'Enter your school name to continue.';
    } else if (step === 2) {
      if (draft.levels.length === 0) next.levels = 'Select at least one school section.';
      if (!/^\d{4}\/\d{4}$/.test(draft.sessionName.trim())) {
        next.sessionName = 'Use the format 2026/2027.';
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
      notify('success', `${cleanName} is live`, 'Choose your next step below.');
    } catch (err) {
      notify('error', 'Could not launch school', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const previewWebsite = (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 bg-white px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <SchoolMark name={draft.name || 'Your School'} logoUrl={logoPreviewUrl || null} size="sm" tone="navy" />
          <span className="truncate font-display text-xs font-bold text-brand">
            {effectiveShortName || 'Your School'}
          </span>
        </div>
        <span
          className="shrink-0 rounded px-2 py-1 text-[10px] font-semibold text-white"
          style={{ backgroundColor: draft.theme.brand_primary }}
        >
          Portal Login
        </span>
      </div>
      <div className="p-5 text-white" style={{ backgroundColor: draft.theme.brand_primary }}>
        <p className="text-[11px] font-medium" style={{ color: draft.theme.brand_accent }}>
          {previewMeta.educationLabel} · {previewMeta.levelRange}
        </p>
        <h3 className="mt-1.5 font-display text-xl font-bold leading-snug">
          {draft.name.trim() || 'Your School Name'}
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-white/85">
          {activeSchool?.motto || 'Admissions information and a secure portal for parents, teachers, and staff.'}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span
            className="rounded-md px-3 py-1.5 text-[11px] font-semibold"
            style={{ backgroundColor: draft.theme.brand_accent, color: draft.theme.brand_primary }}
          >
            Apply for Admission
          </span>
        </div>
      </div>
      <dl className="grid grid-cols-2 divide-x divide-slate-100 bg-white p-3 text-[11px]">
        <div className="pr-2">
          <dt className="text-slate-400">Session</dt>
          <dd className="font-semibold text-slate-800">{draft.sessionName}</dd>
        </div>
        <div className="pl-2">
          <dt className="text-slate-400">Classes</dt>
          <dd className="font-semibold text-slate-800 tabular-nums">{generatedClasses.length} classes</dd>
        </div>
      </dl>
    </div>
  );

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

  if (launchedSchoolName) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-brand-page px-4 py-10">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">
            Your school is live
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{launchedSchoolName}</span> is ready to use.
            Pick what you&apos;d like to do first.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => void finishLaunchTo('teachers')}
              className="flex min-h-[108px] flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-center transition hover:border-brand hover:bg-blue-50/40"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-brand">
                <Users className="h-5 w-5" />
              </span>
              <span className="text-sm font-bold text-slate-900">Add teachers</span>
              <span className="text-[11px] text-slate-500">Up to 20 at once</span>
            </button>

            <button
              type="button"
              onClick={() => void finishLaunchTo('students')}
              className="flex min-h-[108px] flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-center transition hover:border-brand hover:bg-blue-50/40"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <GraduationCap className="h-5 w-5" />
              </span>
              <span className="text-sm font-bold text-slate-900">Add students</span>
              <span className="text-[11px] text-slate-500">One by one or CSV</span>
            </button>

            <button
              type="button"
              onClick={() => void finishLaunchTo('tour')}
              className="flex min-h-[108px] flex-col items-center justify-center gap-2 rounded-xl border border-brand bg-brand p-4 text-center text-white transition hover:bg-brand-hover"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white">
                <PlayCircle className="h-5 w-5" />
              </span>
              <span className="text-sm font-bold">Take a 60-second tour</span>
              <span className="text-[11px] text-white/80">See where things live</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-brand-page px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Compact Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <SchoolMark name={draft.name || 'School'} logoUrl={logoPreviewUrl || null} size="md" />
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-bold text-slate-900 sm:text-xl">
                Set up your school
              </h1>
              <p className="text-xs font-medium text-slate-600 tabular-nums">
                Step {draft.step} of 3 · about {currentStepMeta.minutesLeft} min
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-500">Progress saves automatically</span>
        </div>

        {/* 3-Step Indicator */}
        <nav aria-label="Setup steps" className="grid grid-cols-3 gap-2">
          {STEPS.map((s) => {
            const active = s.id === draft.step;
            const done = s.id < draft.step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id > draft.step) {
                    if (draft.step === 1 && !validateStep(1)) return;
                    if (s.id === 3 && !validateStep(2)) return;
                  }
                  patch({ step: s.id });
                }}
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition sm:justify-start ${
                  active
                    ? 'border-brand bg-brand text-white'
                    : done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current/25 text-[11px] tabular-nums">
                  {done ? <Check className="h-3 w-3" /> : s.id}
                </span>
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Main Form Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 lg:col-span-8">
            {draft.step === 1 && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center gap-2 text-brand">
                    <Building2 className="h-5 w-5" />
                    <h2 className="text-lg font-bold text-slate-900">Your school</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Add the basics parents and staff will see. Motto, custom domain, payments, and extra theme options live in Settings after launch.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="wizard-school-name" className="block text-xs font-semibold text-slate-700">
                      School name *
                    </label>
                    <input
                      id="wizard-school-name"
                      type="text"
                      value={draft.name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      placeholder="e.g. Crescent Heights Academy"
                      className={inputCls}
                    />
                    {errors.name && <p className="mt-1 text-xs font-medium text-red-600">{errors.name}</p>}
                  </div>

                  <div>
                    <label htmlFor="wizard-short-name" className="block text-xs font-semibold text-slate-700">
                      Short name (auto-filled)
                    </label>
                    <input
                      id="wizard-short-name"
                      type="text"
                      value={draft.shortName}
                      onChange={(e) => patch({ shortName: e.target.value, shortNameEdited: true })}
                      placeholder="e.g. Crescent"
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label htmlFor="wizard-phone" className="block text-xs font-semibold text-slate-700">
                      Phone / WhatsApp
                    </label>
                    <input
                      id="wizard-phone"
                      type="tel"
                      value={draft.phone}
                      onChange={(e) =>
                        patch({ phone: e.target.value, whatsapp: draft.whatsapp === draft.phone ? e.target.value : draft.whatsapp })
                      }
                      placeholder="+234 803 000 0000"
                      className={inputCls}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="wizard-address" className="block text-xs font-semibold text-slate-700">
                      School address
                    </label>
                    <input
                      id="wizard-address"
                      type="text"
                      value={draft.address}
                      onChange={(e) => patch({ address: e.target.value })}
                      placeholder="e.g. 14 Admiralty Way, Lekki Phase 1, Lagos"
                      className={inputCls}
                    />
                  </div>
                </div>

                {/* Logo upload + automatic colour extraction */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <SchoolMark name={draft.name || 'School'} logoUrl={logoPreviewUrl || null} size="lg" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">School logo &amp; colours</p>
                        <p className="text-xs text-slate-500">
                          Upload your crest and we&apos;ll automatically pick matching school colours.
                        </p>
                      </div>
                      <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{extractingColors ? 'Reading colours...' : logoPreviewUrl ? 'Change logo' : 'Upload logo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="sr-only"
                          onChange={(e) => void handleLogoUpload(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                  </div>

                  {logoPalette.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
                      <span className="text-[11px] font-medium text-slate-500">From logo:</span>
                      {logoPalette.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() =>
                            patch({
                              theme: {
                                ...draft.theme,
                                theme_preset: 'custom',
                                brand_primary: fixContrast(hex),
                              },
                            })
                          }
                          title={`Use ${hex} as primary colour`}
                          className="h-7 w-7 rounded-lg border border-black/10 shadow-xs"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  )}

                  <div className="mt-4 border-t border-slate-200/80 pt-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      {heroPreviewUrl ? (
                        <img
                          src={heroPreviewUrl}
                          alt="School front view preview"
                          className="h-16 w-28 shrink-0 rounded-lg border border-slate-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-2 text-center text-[10px] font-medium text-slate-400">
                          No photo yet
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-800">
                          School front view photo <span className="font-normal text-slate-500">(optional)</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Shown as the main banner photo on your public school website. JPG, PNG or WEBP, max 5 MB.
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                            <span>{heroPreviewUrl ? 'Change photo' : 'Upload photo'}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                if (file.size > 5 * 1024 * 1024) {
                                  notify('error', 'Photo too large', 'Please choose an image smaller than 5 MB.');
                                  return;
                                }
                                setHeroFile(file);
                                setHeroRemoved(false);
                                setHeroPreviewUrl(URL.createObjectURL(file));
                              }}
                            />
                          </label>
                          {heroPreviewUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setHeroFile(null);
                                setHeroRemoved(true);
                                setHeroPreviewUrl('');
                              }}
                              className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200/80 pt-3">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Primary colour</span>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="color"
                          value={draft.theme.brand_primary}
                          onChange={(e) =>
                            patch({
                              theme: { ...draft.theme, theme_preset: 'custom', brand_primary: e.target.value },
                            })
                          }
                          className="h-10 w-11 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5"
                        />
                        <input
                          type="text"
                          value={draft.theme.brand_primary}
                          onChange={(e) => {
                            const hex = normalizeHex(e.target.value);
                            patch({
                              theme: {
                                ...draft.theme,
                                theme_preset: 'custom',
                                brand_primary: hex || e.target.value,
                              },
                            });
                          }}
                          className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-800"
                        />
                      </div>
                    </label>

                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Accent colour</span>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="color"
                          value={draft.theme.brand_accent}
                          onChange={(e) =>
                            patch({
                              theme: { ...draft.theme, theme_preset: 'custom', brand_accent: e.target.value },
                            })
                          }
                          className="h-10 w-11 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5"
                        />
                        <input
                          type="text"
                          value={draft.theme.brand_accent}
                          onChange={(e) => {
                            const hex = normalizeHex(e.target.value);
                            patch({
                              theme: {
                                ...draft.theme,
                                theme_preset: 'custom',
                                brand_accent: hex || e.target.value,
                              },
                            });
                          }}
                          className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-800"
                        />
                      </div>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {draft.step === 2 && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center gap-2 text-brand">
                    <Layers className="h-5 w-5" />
                    <h2 className="text-lg font-bold text-slate-900">Classes &amp; term</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Pick the sections you run and we&apos;ll create every class automatically. You can rename or add classes anytime later.
                  </p>
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-700">School sections</p>
                  <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
                    {ALL_LEVELS.map((lvl) => {
                      const active = draft.levels.includes(lvl);
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => toggleLevel(lvl)}
                          className={`flex min-h-[48px] items-center justify-between rounded-xl border px-4 text-left text-sm font-semibold transition ${
                            active
                              ? 'border-brand bg-brand/5 text-brand'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span>{LEVEL_LABELS[lvl]}</span>
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                              active ? 'border-brand bg-brand text-white' : 'border-slate-300'
                            }`}
                          >
                            {active && <Check className="h-3 w-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {errors.levels && <p className="mt-1.5 text-xs font-medium text-red-600">{errors.levels}</p>}
                </div>

                {/* Extra streams stepper */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Streams per class</p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Arms are streams of the same class, like JSS 1 A and JSS 1 B.
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        Groups: <span className="font-semibold text-slate-900">{armLabel}</span> ·{' '}
                        <span className="tabular-nums font-semibold text-slate-900">{generatedClasses.length}</span> classes total
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Remove stream"
                        disabled={draft.extraArms <= 0}
                        onClick={() => patch({ extraArms: Math.max(0, draft.extraArms - 1) })}
                        className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="min-w-[2.5rem] text-center text-sm font-bold text-slate-900 tabular-nums">
                        {draft.extraArms + 1}
                      </span>
                      <button
                        type="button"
                        aria-label="Add extra stream"
                        disabled={draft.extraArms >= 5}
                        onClick={() => patch({ extraArms: Math.min(5, draft.extraArms + 1) })}
                        className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Live preview of class names */}
                  <div className="border-t border-slate-200/80 pt-3">
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-500">
                      Preview of classes that will be created
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {generatedClasses.slice(0, 18).map((c) => (
                        <span
                          key={`${c.name}-${c.arm}`}
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                        >
                          {c.name} {c.arm}
                        </span>
                      ))}
                      {generatedClasses.length > 18 && (
                        <span className="rounded-md bg-slate-200/70 px-2 py-1 text-[11px] font-semibold text-slate-600">
                          +{generatedClasses.length - 18} more
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Session, Term, Default Scoring */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="wizard-session" className="block text-xs font-semibold text-slate-700">
                      Academic session
                    </label>
                    <input
                      id="wizard-session"
                      type="text"
                      value={draft.sessionName}
                      onChange={(e) => patch({ sessionName: e.target.value })}
                      placeholder="2026/2027"
                      className={inputCls}
                    />
                    {errors.sessionName && <p className="mt-1 text-xs font-medium text-red-600">{errors.sessionName}</p>}
                  </div>

                  <div>
                    <label htmlFor="wizard-term" className="block text-xs font-semibold text-slate-700">
                      Current term
                    </label>
                    <select
                      id="wizard-term"
                      value={draft.currentTermOrder}
                      onChange={(e) => patch({ currentTermOrder: Number(e.target.value) as 1 | 2 | 3 })}
                      className={inputCls}
                    >
                      <option value={1}>First Term</option>
                      <option value={2}>Second Term</option>
                      <option value={3}>Third Term</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
                  <span className="font-semibold text-slate-700">Default report card scoring</span>
                  <span className="font-semibold text-slate-900 tabular-nums">CA1 20 · CA2 20 · Exam 60</span>
                </div>
              </div>
            )}

            {draft.step === 3 && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center gap-2 text-emerald-700">
                    <CheckCircle2 className="h-5 w-5" />
                    <h2 className="text-lg font-bold text-slate-900">Review &amp; launch</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Check the summary below and tap <strong>Launch School</strong>. Your website and portal go live right away.
                  </p>
                </div>

                <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-500">School name</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">{draft.name || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Short name</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">{effectiveShortName || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Phone / WhatsApp</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">{draft.phone || 'Add in checklist'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Address</dt>
                    <dd className="mt-0.5 text-slate-800">{draft.address || 'Add in checklist'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Session &amp; term</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">
                      {draft.sessionName} · Term {draft.currentTermOrder}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Classes &amp; streams</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                      {generatedClasses.length} classes ({armLabel})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Default scoring</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">CA1 20 · CA2 20 · Exam 60</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Next after launch</dt>
                    <dd className="mt-0.5 text-slate-800">Setup guide (teachers, students, fees, WhatsApp invites)</dd>
                  </div>
                </dl>

                <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-xs text-slate-700">
                  <p className="font-bold text-slate-900">What happens next</p>
                  <ol className="mt-2 space-y-1.5 list-decimal pl-4">
                    <li>Your school website and portal go live right away with your colours and classes.</li>
                    <li>Add your teachers and students (we let you paste up to 20 teachers or upload a student CSV).</li>
                    <li>Invite parents on WhatsApp once fees and class teachers are set.</li>
                  </ol>
                </div>

                <div className="lg:hidden">
                  <p className="mb-2 text-xs font-semibold text-slate-500">Live public website preview</p>
                  {previewWebsite}
                </div>
              </div>
            )}

            {/* Wizard Footer Navigation — one primary action per step */}
            <div className="mt-8 flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
              {draft.step > 1 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => patch({ step: (draft.step - 1) as 1 | 2 | 3 })}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back</span>
                </button>
              ) : (
                <span />
              )}

              {draft.step < 3 ? (
                <button
                  type="button"
                  onClick={goNext}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover"
                >
                  <span>{draft.step === 1 ? 'Continue to Classes' : 'Review & Launch'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleLaunch()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Rocket className="h-4 w-4" />
                  <span>{saving ? 'Launching...' : 'Launch School'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Public Website Preview (desktop side column) */}
          <aside className="hidden rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4 lg:block">
            <p className="mb-3 text-xs font-semibold text-slate-500">Live public website preview</p>
            {previewWebsite}
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              After launching, add your motto, custom domain, online payment keys, timetable, and extra theme controls from the Go-Live Checklist.
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}
