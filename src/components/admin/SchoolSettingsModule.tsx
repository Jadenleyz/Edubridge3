import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Banknote, Bell, Building2, CreditCard, GraduationCap, Palette, ScrollText, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { applyThemeConfig, persistAndApplyTheme } from '../../lib/brand';
import { isOnlinePaymentEnabled } from '../../lib/paymentConfig';
import {
  ALL_LEVELS,
  LEVEL_LABELS,
  getCurrentHostname,
  levelCategoryToSchoolType,
  normalizeLevels,
  saveCachedSchoolIdentity,
  identityFromSchoolRow,
  type LevelKey,
} from '../../lib/school';
import { requireSupabase } from '../../lib/supabase';
import { DEFAULT_THEME, THEME_PRESETS, sanitizeThemeConfig } from '../../lib/themes';
import type { School, SchoolThemeConfig } from '../../types/database';
import { StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { ThemePickerStudio } from '../shared/ThemePickerStudio';
import { btnMain, btnPlain } from '../ui/buttons';
import { List, ListRow } from '../ui/ListRow';
import { PickFile } from '../ui/PickFile';
import { PageHeader } from '../ui/Primitives';
import { SwitchRow } from '../ui/Switch';
import { useToast } from '../ui/Toast';
import { PaymentAccountSettings } from './PaymentAccountSettings';

type Section = 'school' | 'look' | 'classes' | 'scores' | 'bank' | 'messages' | 'online';

const TITLES: Record<Section, string> = {
  school: 'School details',
  look: 'Colours and style',
  classes: 'Classes and terms',
  scores: 'Scores and report cards',
  bank: 'Bank account',
  messages: 'Messages to parents',
  online: 'Online payments',
};

const ICONS: Record<Section, LucideIcon> = {
  school: Building2,
  look: Palette,
  classes: GraduationCap,
  scores: ScrollText,
  bank: Banknote,
  messages: Bell,
  online: CreditCard,
};

const MAX_PICTURE = 5 * 1024 * 1024;

export function SchoolSettingsModule() {
  const { activeSchool, settings, refreshWorkspace, refreshBootstrap } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();
  const [section, setSection] = useState<Section | null>(null);

  const [schoolName, setSchoolName] = useState('');
  const [shortName, setShortName] = useState('');
  const [motto, setMotto] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [address, setAddress] = useState('');
  const [stateName, setStateName] = useState('');
  const [domain, setDomain] = useState('');
  const [levels, setLevels] = useState<LevelKey[]>(['primary', 'jss', 'sss']);
  const [examNames, setExamNames] = useState('WAEC and NECO');
  const [termCount, setTermCount] = useState(3);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('');
  const [heroFile, setHeroFile] = useState<File | null>(null);
  const [heroPreviewUrl, setHeroPreviewUrl] = useState('');
  const [heroRemoved, setHeroRemoved] = useState(false);

  const [passMark, setPassMark] = useState('50');
  const [showRankings, setShowRankings] = useState(true);
  const [autoAbsence, setAutoAbsence] = useState(true);
  const [autoResults, setAutoResults] = useState(true);
  const [autoFees, setAutoFees] = useState(true);
  const [bankName, setBankName] = useState('');
  const [bankAcctName, setBankAcctName] = useState('');
  const [bankAcctNo, setBankAcctNo] = useState('');
  const [themeDraft, setThemeDraft] = useState<SchoolThemeConfig>(DEFAULT_THEME);
  const [saving, setSaving] = useState(false);

  const savedThemeRef = useRef<SchoolThemeConfig>(DEFAULT_THEME);

  /** Puts every box back to what is saved. */
  const reset = useCallback(() => {
    setLogoFile(null);
    setHeroFile(null);
    setHeroRemoved(false);
    if (activeSchool) {
      setSchoolName(activeSchool.name || '');
      setShortName(activeSchool.short_name || activeSchool.name || '');
      setMotto(activeSchool.motto || '');
      setEmail(activeSchool.email || '');
      setPhone(activeSchool.phone || '');
      setWhatsapp(activeSchool.whatsapp || '');
      setAddress(activeSchool.address || '');
      setStateName(activeSchool.state || '');
      setDomain(activeSchool.domain || '');
      setLevels(normalizeLevels(activeSchool.levels));
      setExamNames(activeSchool.exam_names ?? 'WAEC and NECO');
      setTermCount(activeSchool.term_count || 3);
      setLogoPreviewUrl(activeSchool.logo_url || '');
      setHeroPreviewUrl(activeSchool.hero_image_url || '');
    }
    if (settings) {
      setPassMark(String(settings.pass_mark ?? 50));
      setShowRankings(Boolean(settings.show_class_rankings));
      setAutoAbsence(Boolean(settings.auto_notify_absence));
      setAutoResults(Boolean(settings.auto_notify_results));
      setAutoFees(Boolean(settings.auto_notify_fees));
      setBankName(settings.bank_name || '');
      setBankAcctName(settings.bank_account_name || '');
      setBankAcctNo(settings.bank_account_number || '');

      const resolvedTheme = sanitizeThemeConfig({
        theme_preset: settings.theme_preset,
        brand_primary: settings.brand_primary,
        brand_accent: settings.brand_accent,
        font_pairing: settings.font_pairing,
        corner_style: settings.corner_style,
      });
      savedThemeRef.current = resolvedTheme;
      setThemeDraft(resolvedTheme);
    }
  }, [activeSchool, settings]);

  useEffect(reset, [reset]);

  // Colours show straight away while choosing, so leaving without saving puts the saved ones back.
  useEffect(
    () => () => {
      applyThemeConfig(savedThemeRef.current);
    },
    []
  );

  const closeSection = () => {
    setSection(null);
    reset();
    applyThemeConfig(savedThemeRef.current);
  };

  const handleThemeChange = (next: SchoolThemeConfig) => {
    setThemeDraft(next);
    applyThemeConfig(next);
  };

  const toggleLevel = (lvl: LevelKey) => {
    const next = levels.includes(lvl) ? levels.filter((l) => l !== lvl) : ALL_LEVELS.filter((l) => levels.includes(l) || l === lvl);
    if (next.length === 0) {
      notify('info', 'Keep at least one', 'Your school needs at least one group of classes.');
      return;
    }
    setLevels(next);
  };

  const pickPicture = (file: File, use: (file: File, url: string) => void) => {
    if (file.size > MAX_PICTURE) {
      notify('error', 'That picture is too big', 'Choose one smaller than 5 MB.');
      return;
    }
    use(file, URL.createObjectURL(file));
  };

  const upload = async (file: File, name: string, fallbackExt: string) => {
    if (!activeSchool) throw new Error('No school is open.');
    const sb = requireSupabase();
    const ext = (file.name.split('.').pop() || fallbackExt).replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || fallbackExt;
    const path = `${activeSchool.id}/${name}-${Date.now()}.${ext}`;
    const { error } = await sb.storage.from('school-logos').upload(path, file, { upsert: true });
    if (error) throw error;
    return sb.storage.from('school-logos').getPublicUrl(path).data.publicUrl;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !section) return;
    const mark = Number(passMark);
    if (section === 'scores' && (passMark.trim() === '' || !(mark >= 0 && mark <= 100))) {
      notify('error', 'Check the pass mark', 'It must be a number from 0 to 100.');
      return;
    }

    setSaving(true);
    try {
      const sb = requireSupabase();
      const cleanTheme = sanitizeThemeConfig(themeDraft);

      // Each page saves only its own boxes, so it can't undo a change made somewhere else.
      let schoolPatch: Partial<School> | null = null;
      let settingsPatch: Record<string, unknown> | null = null;
      if (section === 'school') {
        const logoUrl = logoFile ? await upload(logoFile, 'logo', 'png') : activeSchool.logo_url;
        const heroUrl = heroFile ? await upload(heroFile, 'front-view', 'jpg') : heroRemoved ? null : activeSchool.hero_image_url || null;
        schoolPatch = {
          name: schoolName.trim(),
          short_name: shortName.trim() || schoolName.trim(),
          motto: motto.trim() || null,
          email: email.trim() || null,
          phone: phone.trim() || null,
          whatsapp: whatsapp.trim() || null,
          address: address.trim() || null,
          state: stateName.trim() || null,
          domain: domain.trim().toLowerCase() || null,
          logo_url: logoUrl,
          hero_image_url: heroUrl,
        } as Partial<School>;
      } else if (section === 'classes') {
        schoolPatch = {
          levels,
          school_type: levelCategoryToSchoolType(levels),
          exam_names: examNames.trim() || null,
          term_count: termCount,
        } as Partial<School>;
      } else if (section === 'scores') {
        settingsPatch = { pass_mark: mark, show_class_rankings: showRankings };
      } else if (section === 'bank') {
        settingsPatch = {
          bank_name: bankName.trim() || null,
          bank_account_name: bankAcctName.trim() || null,
          bank_account_number: bankAcctNo.trim() || null,
        };
      } else if (section === 'messages') {
        settingsPatch = { auto_notify_absence: autoAbsence, auto_notify_results: autoResults, auto_notify_fees: autoFees };
      } else if (section === 'look') {
        settingsPatch = {
          theme_preset: cleanTheme.theme_preset,
          brand_primary: cleanTheme.brand_primary,
          brand_accent: cleanTheme.brand_accent,
          font_pairing: cleanTheme.font_pairing,
          corner_style: cleanTheme.corner_style,
        };
      }

      if (schoolPatch) {
        const { error } = await sb.from('schools').update(schoolPatch).eq('id', activeSchool.id);
        if (error) throw error;
        const cacheId = identityFromSchoolRow({ ...activeSchool, ...schoolPatch } as Partial<School>);
        saveCachedSchoolIdentity(cacheId, getCurrentHostname(), activeSchool.slug);
      }
      if (settingsPatch) {
        const { error } = await sb.from('school_settings').update(settingsPatch).eq('school_id', activeSchool.id);
        if (error) throw error;
      }
      if (section === 'look') {
        savedThemeRef.current = cleanTheme;
        persistAndApplyTheme(cleanTheme, getCurrentHostname() || activeSchool.slug || activeSchool.id);
      }

      await Promise.all([refreshWorkspace(), refreshBootstrap()]);
      setLogoFile(null);
      setHeroFile(null);
      notify('success', 'Saved', section === 'look' ? 'Your app and website now use this look.' : undefined);
    } catch (err) {
      notify('error', 'Not saved', err instanceof Error ? err.message : 'Check your network and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!section) {
    const messagesOn = [autoAbsence, autoResults, autoFees].filter(Boolean).length;
    const look = THEME_PRESETS.find((p) => p.id === themeDraft.theme_preset);
    const details: Record<Section, string> = {
      school: 'Name, logo, phone and address',
      look: look ? look.name : 'Your own colours',
      classes: `${levels.length === 1 ? LEVEL_LABELS[levels[0]] : `${levels.length} groups of classes`}, ${termCount} ${termCount === 1 ? 'term' : 'terms'} a year`,
      scores: `Pass mark ${passMark}`,
      bank: bankAcctNo ? `${bankName || 'Account'} ${bankAcctNo}` : 'Parents need this to pay by transfer',
      messages: messagesOn === 0 ? 'All off' : `${messagesOn} of 3 on`,
      online: isOnlinePaymentEnabled(settings) ? 'On' : 'Off',
    };
    return (
      <div>
        <PageHeader title="Settings" />
        <List columns>
          {(Object.keys(TITLES) as Section[]).map((id) => (
            <ListRow
              key={id}
              icon={ICONS[id]}
              title={TITLES[id]}
              detail={details[id]}
              side={id === 'bank' && !bankAcctNo ? 'Not added' : undefined}
              sideTone="warn"
              onClick={() => setSection(id)}
            />
          ))}
        </List>
      </div>
    );
  }

  if (section === 'online') {
    return (
      <SubPage key="online" id="settings-online" onClose={closeSection}>
        <PaymentAccountSettings />
      </SubPage>
    );
  }

  const text = (
    label: string,
    value: string,
    set: (v: string) => void,
    props: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string; wide?: boolean } = {}
  ) => {
    const { hint, wide, ...rest } = props;
    return (
      <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
        <span className="label">{label}</span>
        <input type="text" value={value} onChange={(e) => set(e.target.value)} className="field mt-1.5" {...rest} />
        {hint && <span className="mt-1 block text-sm text-slate-600">{hint}</span>}
      </label>
    );
  };

  const save = (
    <button type="submit" form="settings-form" disabled={saving} className={btnMain}>
      {saving ? 'Saving...' : 'Save'}
    </button>
  );

  return (
    <SubPage key={section} id={`settings-${section}`} onClose={closeSection}>
      <PageHeader title={TITLES[section]} actions={desktop ? save : undefined} barActions={null} />
      <form id="settings-form" onSubmit={handleSave} className="max-w-3xl">
        {section === 'look' && <ThemePickerStudio value={themeDraft} onChange={handleThemeChange} schoolName={schoolName || activeSchool?.name} />}

        {section === 'school' && (
          <div className="space-y-7">
            <div className="grid gap-5 sm:grid-cols-2">
              {text('School name', schoolName, setSchoolName, { required: true })}
              {text('Short name', shortName, setShortName, { hint: 'Shown on the app icon and menu' })}
              {text('Motto', motto, setMotto)}
              {text('Phone', phone, setPhone, { type: 'tel' })}
              {text('WhatsApp number', whatsapp, setWhatsapp, { type: 'tel', placeholder: '+234...' })}
              {text('Email', email, setEmail, { type: 'email' })}
              {text('Street address', address, setAddress)}
              {text('State', stateName, setStateName)}
              {text('Web address', domain, setDomain, {
                wide: true,
                placeholder: 'portal.myschool.edu.ng',
                autoCapitalize: 'none',
                spellCheck: false,
                hint: 'Leave this empty if you do not have your own.',
              })}
            </div>

            <section className="border-t border-slate-200 pt-5">
              <h2 className="text-lg font-bold">School logo</h2>
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-slate-100 p-2">
                  {logoPreviewUrl ? (
                    <img src={logoPreviewUrl} alt="Your logo" className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-sm text-slate-600">No logo</span>
                  )}
                </span>
                <PickFile
                  label={logoPreviewUrl ? 'Change logo' : 'Add logo'}
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onPick={(f) =>
                    pickPicture(f, (file, url) => {
                      setLogoFile(file);
                      setLogoPreviewUrl(url);
                    })
                  }
                />
              </div>
            </section>

            <section className="border-t border-slate-200 pt-5">
              <h2 className="text-lg font-bold">Photo of the school</h2>
              <p className="text-sm text-slate-600">Shown at the top of your website.</p>
              {heroPreviewUrl && <img src={heroPreviewUrl} alt="Front of the school" className="mt-3 aspect-[16/9] w-full max-w-md rounded-xl object-cover" />}
              <div className="mt-3 flex flex-wrap gap-3">
                <PickFile
                  label={heroPreviewUrl ? 'Change photo' : 'Add photo'}
                  accept="image/jpeg,image/png,image/webp"
                  onPick={(f) =>
                    pickPicture(f, (file, url) => {
                      setHeroFile(file);
                      setHeroRemoved(false);
                      setHeroPreviewUrl(url);
                    })
                  }
                />
                {heroPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setHeroFile(null);
                      setHeroRemoved(true);
                      setHeroPreviewUrl('');
                    }}
                    className={`${btnPlain} btn-red`}
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </section>
          </div>
        )}

        {section === 'classes' && (
          <div className="space-y-7">
            <fieldset>
              <legend className="text-lg font-bold">Classes your school has</legend>
              <div className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
                {ALL_LEVELS.map((lvl) => (
                  <label key={lvl} className="flex min-h-[56px] cursor-pointer items-center gap-3.5 font-bold">
                    <input type="checkbox" checked={levels.includes(lvl)} onChange={() => toggleLevel(lvl)} className="h-6 w-6 shrink-0 accent-[var(--brand)]" />
                    {LEVEL_LABELS[lvl]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block">
                <span className="label">Terms in a school year</span>
                <select value={termCount} onChange={(e) => setTermCount(Number(e.target.value))} className="field mt-1.5">
                  <option value={3}>3 terms</option>
                  <option value={2}>2 terms</option>
                  <option value={1}>1 term</option>
                </select>
              </label>
              {text('Outside exams your students write', examNames, setExamNames, { placeholder: 'WAEC and NECO', hint: 'Shown on your website.' })}
            </div>
          </div>
        )}

        {section === 'scores' && (
          <div className="space-y-5">
            <div className="rounded-xl bg-slate-100 p-4">
              <p className="font-bold">Each subject is marked out of 100</p>
              <p className="mt-0.5 text-sm text-slate-600">First test 20, second test 20, exam 60.</p>
            </div>
            <div className="max-w-xs">
              {text('Pass mark', passMark, setPassMark, { type: 'number', min: 0, max: 100, inputMode: 'numeric' })}
            </div>
            <div className="border-y border-slate-200">
              <SwitchRow
                label="Show positions on report cards"
                hint="Such as 3rd out of 28"
                checked={showRankings}
                onChange={setShowRankings}
              />
            </div>
          </div>
        )}

        {section === 'bank' && (
          <div className="space-y-5">
            <p className="text-slate-600">Parents see this on their fees page and pay into it by bank transfer.</p>
            <div className="grid gap-5 sm:grid-cols-2">
              {text('Bank', bankName, setBankName, { placeholder: 'Zenith Bank' })}
              {text('Account number', bankAcctNo, setBankAcctNo, { inputMode: 'numeric', placeholder: '1012345678' })}
              {text('Account name', bankAcctName, setBankAcctName, { wide: true })}
            </div>
          </div>
        )}

        {section === 'messages' && (
          <div>
            <p className="text-slate-600">Tell parents on their phones when:</p>
            <div className="mt-3 divide-y divide-slate-200 border-y border-slate-200">
              <SwitchRow label="Their child is marked absent" checked={autoAbsence} onChange={setAutoAbsence} />
              <SwitchRow label="Results are out" checked={autoResults} onChange={setAutoResults} />
              <SwitchRow label="There is a new bill or receipt" checked={autoFees} onChange={setAutoFees} />
            </div>
          </div>
        )}
        <StickyAction>{save}</StickyAction>
      </form>
    </SubPage>
  );
}
