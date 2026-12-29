import React, { useEffect, useRef, useState } from 'react';
import { Palette, Save, Sparkles, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { applyThemeConfig, persistAndApplyTheme } from '../../lib/brand';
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
import { accentIdeas, fixContrast, logoColours } from '../../lib/themeTools';
import { DEFAULT_THEME, sanitizeThemeConfig } from '../../lib/themes';
import type { School, SchoolThemeConfig } from '../../types/database';
import { ThemePickerStudio } from '../shared/ThemePickerStudio';
import { PageHeader } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { PaymentAccountSettings } from './PaymentAccountSettings';

export function SchoolSettingsModule() {
  const { activeSchool, settings, refreshWorkspace, refreshBootstrap } = useAuth();
  const { notify } = useToast();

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
  const [heroFile, setHeroFile] = useState<File | null>(null);
  const [heroPreviewUrl, setHeroPreviewUrl] = useState<string>('');
  const [heroRemoved, setHeroRemoved] = useState(false);
  const [samplingLogo, setSamplingLogo] = useState(false);

  const [caWeight, setCaWeight] = useState(40);
  const [examWeight, setExamWeight] = useState(60);
  const [passMark, setPassMark] = useState(50);
  const [showRankings, setShowRankings] = useState(true);
  const [autoAbsence, setAutoAbsence] = useState(true);
  const [autoResults, setAutoResults] = useState(true);
  const [autoFees, setAutoFees] = useState(true);
  const [bankName, setBankName] = useState('');
  const [bankAcctName, setBankAcctName] = useState('');
  const [bankAcctNo, setBankAcctNo] = useState('');
  const [themeDraft, setThemeDraft] = useState<SchoolThemeConfig>(DEFAULT_THEME);
  const [livePreview, setLivePreview] = useState(true);
  const [saving, setSaving] = useState(false);

  const savedThemeRef = useRef<SchoolThemeConfig>(DEFAULT_THEME);

  useEffect(() => {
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
      setHeroPreviewUrl(activeSchool.hero_image_url || '');
      setHeroRemoved(false);
    }
    if (settings) {
      setCaWeight(settings.ca_weight);
      setExamWeight(settings.exam_weight);
      setPassMark(Number(settings.pass_mark));
      setShowRankings(settings.show_class_rankings);
      setAutoAbsence(settings.auto_notify_absence);
      setAutoResults(settings.auto_notify_results);
      setAutoFees(settings.auto_notify_fees);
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

  useEffect(() => {
    return () => {
      applyThemeConfig(savedThemeRef.current);
    };
  }, []);

  const handleThemeChange = (next: SchoolThemeConfig) => {
    setThemeDraft(next);
    if (livePreview) {
      applyThemeConfig(next);
    }
  };

  const toggleLevel = (lvl: LevelKey) => {
    const next = levels.includes(lvl)
      ? levels.filter((l) => l !== lvl)
      : ALL_LEVELS.filter((l) => levels.includes(l) || l === lvl);
    if (next.length === 0) {
      notify('info', 'Select at least one section', 'Keep at least one school section enabled.');
      return;
    }
    setLevels(next);
  };

  const handleSampleLogoColors = async (file: File | null) => {
    if (!file) return;
    setSamplingLogo(true);
    try {
      const colors = await logoColours(file);
      if (colors.length > 0) {
        const primary = fixContrast(colors[0]);
        const accent = colors[1] || accentIdeas(primary)[0] || themeDraft.brand_accent;
        const next: SchoolThemeConfig = {
          ...themeDraft,
          theme_preset: 'custom',
          brand_primary: primary,
          brand_accent: accent,
        };
        handleThemeChange(next);
        notify('success', 'Colors sampled from logo', 'Updated brand palette from your school logo.');
      }
    } catch {
      notify('info', 'Could not sample colors', 'Choose colors manually below.');
    } finally {
      setSamplingLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    if (caWeight + examWeight !== 100) {
      notify('error', 'Invalid weight split', 'CA weight + Exam weight must equal 100%.');
      return;
    }

    setSaving(true);
    try {
      const sb = requireSupabase();
      let logoUrl = activeSchool.logo_url;
      let heroImageUrl = heroRemoved ? null : activeSchool.hero_image_url || null;

      if (logoFile) {
        const safeExt = (logoFile.name.split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'png';
        const path = `${activeSchool.id}/logo-${Date.now()}.${safeExt}`;
        const { error: upErr } = await sb.storage.from('school-logos').upload(path, logoFile, { upsert: true });
        if (upErr) throw upErr;
        const { data: pub } = sb.storage.from('school-logos').getPublicUrl(path);
        logoUrl = pub.publicUrl;
      }

      if (heroFile) {
        const safeExt = (heroFile.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
        const path = `${activeSchool.id}/front-view-${Date.now()}.${safeExt}`;
        const { error: upErr } = await sb.storage.from('school-logos').upload(path, heroFile, { upsert: true });
        if (upErr) throw upErr;
        const { data: pub } = sb.storage.from('school-logos').getPublicUrl(path);
        heroImageUrl = pub.publicUrl;
      }

      const cleanTheme = sanitizeThemeConfig(themeDraft);
      const schoolPatch = {
        name: schoolName.trim(),
        short_name: shortName.trim() || schoolName.trim(),
        motto: motto.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        whatsapp: whatsapp.trim() || null,
        address: address.trim() || null,
        state: stateName.trim() || null,
        domain: domain.trim().toLowerCase() || null,
        levels,
        school_type: levelCategoryToSchoolType(levels),
        exam_names: examNames.trim() || null,
        term_count: termCount,
        logo_url: logoUrl,
        hero_image_url: heroImageUrl,
      };

      const [schRes, setRes] = await Promise.all([
        sb.from('schools').update(schoolPatch).eq('id', activeSchool.id),
        sb
          .from('school_settings')
          .update({
            ca_weight: caWeight,
            exam_weight: examWeight,
            pass_mark: passMark,
            show_class_rankings: showRankings,
            auto_notify_absence: autoAbsence,
            auto_notify_results: autoResults,
            auto_notify_fees: autoFees,
            bank_name: bankName.trim() || null,
            bank_account_name: bankAcctName.trim() || null,
            bank_account_number: bankAcctNo.trim() || null,
            theme_preset: cleanTheme.theme_preset,
            brand_primary: cleanTheme.brand_primary,
            brand_accent: cleanTheme.brand_accent,
            font_pairing: cleanTheme.font_pairing,
            corner_style: cleanTheme.corner_style,
          })
          .eq('school_id', activeSchool.id),
      ]);

      if (schRes.error) throw schRes.error;
      if (setRes.error) throw setRes.error;

      savedThemeRef.current = cleanTheme;
      const cacheId = identityFromSchoolRow({ ...activeSchool, ...schoolPatch } as Partial<School>);
      saveCachedSchoolIdentity(cacheId, getCurrentHostname(), activeSchool.slug);
      persistAndApplyTheme(cleanTheme, getCurrentHostname() || activeSchool.slug || activeSchool.id);

      await Promise.all([refreshWorkspace(), refreshBootstrap()]);
      setLogoFile(null);
      setHeroFile(null);
      notify('success', 'Settings saved', 'School profile, levels, custom theme, and rules updated across portal and website.');
    } catch (err) {
      notify('error', 'Save failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="School Settings"
        subtitle="Manage school identity, sections offered, custom brand theme, logo, bank details, and grading rules."
      />

      <form onSubmit={handleSave} className="space-y-6">
        <details className="rounded-xl border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">Appearance and school branding</summary>
          <section className="pt-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Palette className="h-4 w-4 text-brand" />
                <span>Appearance &amp; Custom Brand Theme</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Customize colors, typography, and corner style for both your public school website and your staff/parent portal.
              </p>
            </div>
          </div>

          <ThemePickerStudio
            value={themeDraft}
            onChange={handleThemeChange}
            schoolName={schoolName || activeSchool?.name}
            livePreviewEnabled={livePreview}
            onLivePreviewToggle={(enabled) => {
              setLivePreview(enabled);
              if (enabled) applyThemeConfig(themeDraft);
              else applyThemeConfig(savedThemeRef.current);
            }}
          />
          </section>
        </details>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">School profile and contact details</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Full School Name</label>
              <input type="text" required value={schoolName} onChange={(e) => setSchoolName(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Short Name</label>
              <input type="text" value={shortName} onChange={(e) => setShortName(e.target.value)} placeholder="Short sidebar/app name" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Motto</label>
              <input type="text" value={motto} onChange={(e) => setMotto(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Website Hostname / Domain (optional)</label>
              <input type="text" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="portal.myschool.edu.ng" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Official Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Phone</label>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">WhatsApp Number</label>
              <input type="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="+234..." className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">State</label>
              <input type="text" value={stateName} onChange={(e) => setStateName(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Street Address</label>
              <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Upload className="h-3.5 w-3.5" />
                <span>School Logo (PNG/JPG/SVG)</span>
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                  className="block w-full max-w-sm text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-700"
                />
                {logoFile && (
                  <button
                    type="button"
                    disabled={samplingLogo}
                    onClick={() => void handleSampleLogoColors(logoFile)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-brand" />
                    <span>{samplingLogo ? 'Sampling...' : 'Pick colours from logo'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="sm:col-span-2 border-t border-slate-100 pt-4">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Upload className="h-3.5 w-3.5" />
                <span>School Front View Photo <span className="font-normal text-slate-500">(optional, shown on public website)</span></span>
              </label>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
                {heroPreviewUrl ? (
                  <img
                    src={heroPreviewUrl}
                    alt="School front view preview"
                    className="h-20 w-36 shrink-0 rounded-lg border border-slate-200 object-cover"
                  />
                ) : (
                  <div className="flex h-20 w-36 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 text-center text-[11px] font-medium text-slate-400">
                    No photo
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (file.size > 5 * 1024 * 1024) {
                        notify('error', 'Photo too large', 'Please choose an image smaller than 5 MB.');
                        e.target.value = '';
                        return;
                      }
                      setHeroFile(file);
                      setHeroRemoved(false);
                      setHeroPreviewUrl(URL.createObjectURL(file));
                    }}
                    className="block w-full max-w-sm text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-700"
                  />
                  {heroPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setHeroFile(null);
                        setHeroRemoved(true);
                        setHeroPreviewUrl('');
                      }}
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Remove photo
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">JPG, PNG or WEBP, max 5 MB. Without one, your website shows your logo and school colours. Change the rest of the website on the Website page.</p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Sections Offered &amp; Calendar</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Controls which levels appear on your public website, admissions form, and class/subject selectors.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {ALL_LEVELS.map((lvl) => (
              <label key={lvl} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 text-sm text-slate-800">
                <input
                  type="checkbox"
                  checked={levels.includes(lvl)}
                  onChange={() => toggleLevel(lvl)}
                  className="h-4 w-4 rounded"
                />
                <span>{LEVEL_LABELS[lvl]}</span>
              </label>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">External Exams Named on Website</label>
              <input type="text" value={examNames} onChange={(e) => setExamNames(e.target.value)} placeholder="WAEC and NECO" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Terms per Academic Year</label>
              <select value={termCount} onChange={(e) => setTermCount(Number(e.target.value))} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
                <option value={3}>3 Terms</option>
                <option value={2}>2 Terms</option>
                <option value={1}>1 Term</option>
              </select>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Academic &amp; Grading Configuration</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">CA Weight (%)</label>
              <input type="number" min={0} max={100} value={caWeight} onChange={(e) => setCaWeight(Number(e.target.value))} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Exam Weight (%)</label>
              <input type="number" min={0} max={100} value={examWeight} onChange={(e) => setExamWeight(Number(e.target.value))} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Pass Mark (%)</label>
              <input type="number" min={0} max={100} value={passMark} onChange={(e) => setPassMark(Number(e.target.value))} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
            </div>
          </div>
          <label className="mt-4 flex items-center gap-2.5 text-sm text-slate-700">
            <input type="checkbox" checked={showRankings} onChange={(e) => setShowRankings(e.target.checked)} className="h-4 w-4 rounded" />
            <span>Display class position rankings on published report cards</span>
          </label>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">School Bank Account (For Manual Bank Transfers)</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Shown to parents on fee pages. If you also want online card/USSD payments, enable Online Fee Payments below.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Bank Name</label>
              <input type="text" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Zenith Bank" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Account Name</label>
              <input type="text" value={bankAcctName} onChange={(e) => setBankAcctName(e.target.value)} className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">NUBAN Account Number</label>
              <input type="text" value={bankAcctNo} onChange={(e) => setBankAcctNo(e.target.value)} placeholder="1012345678" className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Notification Preferences</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Web push delivery keys are configured once at the platform level. Choose which automated alerts to send parents.
          </p>
          <div className="mt-3 space-y-2.5 text-sm text-slate-700">
            <label className="flex items-center gap-2.5">
              <input type="checkbox" checked={autoAbsence} onChange={(e) => setAutoAbsence(e.target.checked)} className="h-4 w-4 rounded" />
              <span>Notify parents automatically when students are marked absent</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" checked={autoResults} onChange={(e) => setAutoResults(e.target.checked)} className="h-4 w-4 rounded" />
              <span>Notify parents when terminal examination results are published</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" checked={autoFees} onChange={(e) => setAutoFees(e.target.checked)} className="h-4 w-4 rounded" />
              <span>Notify parents when new fee invoices or payment receipts are issued</span>
            </label>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Saving Settings...' : 'Save School Settings'}</span>
          </button>
        </div>
      </form>

      <PaymentAccountSettings />
    </div>
  );
}
