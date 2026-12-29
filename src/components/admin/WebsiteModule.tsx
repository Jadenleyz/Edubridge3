import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ChevronDown, ExternalLink, Eye, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { applyThemeConfig, persistAndApplyTheme } from '../../lib/brand';
import { deriveSchoolMeta, getCurrentHostname, identityFromSchoolRow, type PublicSchoolIdentity } from '../../lib/school';
import {
  HOME_BLOCK_LABELS,
  PAGE_LABELS,
  SITE_LIMITS,
  SOCIAL_LABELS,
  blockHasContent,
  moveItem,
  pageHasContent,
  pageLabel,
  sanitizeSiteConfig,
  socialUrl,
  type SiteConfig,
  type SiteHeroStyle,
  type SitePageId,
  type SiteTypeface,
  type SocialKey,
} from '../../lib/siteConfig';
import { uploadSitePhoto } from '../../lib/sitePhotos';
import { requireSupabase } from '../../lib/supabase';
import { sanitizeThemeConfig } from '../../lib/themes';
import type { SchoolThemeConfig } from '../../types/database';
import { useStickyBarOffset, useUnsavedChangesWarning } from '../shared/AttendanceTools';
import { ThemePickerStudio } from '../shared/ThemePickerStudio';
import { PublicSite, type SitePage } from '../site/PublicSite';
import { ConfirmDialog, PageHeader } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

interface Draft {
  site: SiteConfig;
  heroImageUrl: string;
  theme: SchoolThemeConfig;
}

const inputCls =
  'mt-1 min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400';
const quietBtn =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const iconBtn =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30';

const draftKey = (schoolId: string) => `edubridge:site-draft:${schoolId}`;

/* ---------- Small form pieces ---------- */

function Field({
  label,
  hint,
  value,
  onChange,
  max,
  rows,
  placeholder,
  type = 'text',
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  rows?: number;
  placeholder?: string;
  type?: 'text' | 'date';
}) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-slate-800">{label}</span>
      {rows ? (
        <textarea
          value={value}
          rows={rows}
          maxLength={max}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputCls} py-2.5 leading-relaxed`}
        />
      ) : (
        <input type={type} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputCls} />
      )}
      {hint && <span className="mt-1 block text-sm text-slate-600">{hint}</span>}
    </label>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="flex h-11 w-14 shrink-0 items-center justify-center"
    >
      <span className={`flex h-7 w-12 items-center rounded-full p-1 transition-colors ${checked ? 'bg-brand' : 'bg-slate-300'}`}>
        <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  );
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-slate-800">{label}</p>
        {hint && <p className="mt-0.5 text-sm text-slate-600">{hint}</p>}
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string; art: React.ReactNode }>;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-800">{label}</legend>
      <div className="mt-2 grid grid-cols-3 gap-2.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
            className={`overflow-hidden rounded-xl border-2 text-center ${value === o.id ? 'border-brand' : 'border-slate-200 hover:border-slate-300'}`}
          >
            <span aria-hidden="true" className="block h-20 overflow-hidden">
              {o.art}
            </span>
            <span className={`block px-1 py-2 text-sm font-semibold ${value === o.id ? 'bg-brand text-white' : 'text-slate-700'}`}>{o.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** A list the school can add to, reorder and remove from. */
function ItemList<T>({
  items,
  max,
  noun,
  blank,
  onChange,
  children,
}: {
  items: T[];
  max: number;
  noun: string;
  blank: T;
  onChange: (next: T[]) => void;
  children: (item: T, update: (patch: Partial<T>) => void) => React.ReactNode;
}) {
  const swap = (a: number, b: number) => {
    const next = [...items];
    [next[a], next[b]] = [next[b], next[a]];
    onChange(next);
  };
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="mb-1 flex items-center justify-between">
            <p className="text-sm font-semibold capitalize text-slate-700">
              {noun} {i + 1}
            </p>
            <div className="flex">
              <button type="button" className={iconBtn} disabled={i === 0} onClick={() => swap(i, i - 1)} aria-label={`Move ${noun} ${i + 1} up`}>
                <ArrowUp className="h-4 w-4" />
              </button>
              <button type="button" className={iconBtn} disabled={i === items.length - 1} onClick={() => swap(i, i + 1)} aria-label={`Move ${noun} ${i + 1} down`}>
                <ArrowDown className="h-4 w-4" />
              </button>
              <button type="button" className={iconBtn} onClick={() => onChange(items.filter((_, x) => x !== i))} aria-label={`Remove ${noun} ${i + 1}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="space-y-3">
            {children(item, (patch) => onChange(items.map((it, x) => (x === i ? { ...it, ...patch } : it))))}
          </div>
        </div>
      ))}
      {items.length < max ? (
        <button type="button" className={quietBtn} onClick={() => onChange([...items, blank])}>
          <Plus className="h-4 w-4" />
          <span>Add {noun}</span>
        </button>
      ) : (
        <p className="text-sm text-slate-600">You can add up to {max}.</p>
      )}
    </div>
  );
}

function PhotoButton({
  schoolId,
  label,
  multiple = false,
  room = 1,
  onUploaded,
}: {
  schoolId: string;
  label: string;
  multiple?: boolean;
  room?: number;
  onUploaded: (url: string) => void;
}) {
  const { notify } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [left, setLeft] = useState(0);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(e.target.files || []);
    e.target.value = '';
    const files = chosen.slice(0, room);
    if (chosen.length > files.length) notify('info', 'Some photos were left out', `There is room for ${room} more.`);
    for (let i = 0; i < files.length; i++) {
      setLeft(files.length - i);
      try {
        onUploaded(await uploadSitePhoto(schoolId, files[i]));
      } catch (err) {
        notify('error', `Could not add ${files[i].name}`, err instanceof Error ? err.message : 'Check your connection and try again.');
      }
    }
    setLeft(0);
  };

  return (
    <>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple={multiple} onChange={(e) => void pick(e)} className="hidden" />
      <button type="button" className={quietBtn} disabled={left > 0} onClick={() => inputRef.current?.click()}>
        <ImagePlus className="h-4 w-4" />
        <span>{left > 0 ? `Uploading${left > 1 ? `, ${left} left` : ''}...` : label}</span>
      </button>
    </>
  );
}

function Panel({
  title,
  status,
  open,
  onToggle,
  controls,
  children,
}: {
  title: string;
  status?: string;
  open: boolean;
  onToggle: () => void;
  controls?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center pr-1">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left">
          <ChevronDown className={`h-5 w-5 shrink-0 text-slate-500 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-base font-semibold text-slate-900">{title}</span>
            {status && <span className="block text-sm text-slate-600">{status}</span>}
          </span>
        </button>
        {controls}
      </div>
      {open && <div className="space-y-4 border-t border-slate-200 p-4">{children}</div>}
    </section>
  );
}

/* ---------- Page ---------- */

export function WebsiteModule({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const { activeSchool, settings } = useAuth();
  // The editor copies the saved website once, so it must not start before that has loaded.
  if (!activeSchool || !settings || settings.school_id !== activeSchool.id) {
    return <p className="py-10 text-center text-base text-slate-600">Loading your website...</p>;
  }
  return <WebsiteEditor key={activeSchool.id} onNavigate={onNavigate} />;
}

function WebsiteEditor({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const { activeSchool, settings, refreshWorkspace, refreshBootstrap } = useAuth();
  const { notify } = useToast();
  const school = activeSchool!;

  const published = useMemo<Draft>(
    () => ({
      site: sanitizeSiteConfig(school.site_config),
      heroImageUrl: school.hero_image_url || '',
      theme: sanitizeThemeConfig(settings),
    }),
    [school.site_config, school.hero_image_url, settings]
  );
  const publishedJson = JSON.stringify(published);

  const [stale, setStale] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey(school.id)) || 'null') as { base: string; draft: Draft } | null;
      if (saved?.draft) {
        return {
          site: sanitizeSiteConfig(saved.draft.site),
          heroImageUrl: String(saved.draft.heroImageUrl || ''),
          theme: sanitizeThemeConfig(saved.draft.theme),
        };
      }
    } catch {
      // A damaged draft is dropped and the published website is used.
    }
    return published;
  });
  const [openPanel, setOpenPanel] = useState<string | null>(null);
  const [previewPage, setPreviewPage] = useState<SitePage>('home');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewWidth, setPreviewWidth] = useState<'phone' | 'computer'>('phone');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);

  const draftJson = JSON.stringify(draft);
  const dirty = draftJson !== publishedJson;
  const site = draft.site;

  useStickyBarOffset(true, 76);
  useUnsavedChangesWarning(dirty);

  // With no edits of our own, follow whatever gets published elsewhere.
  const lastPublishedRef = useRef(publishedJson);
  useEffect(() => {
    const previous = lastPublishedRef.current;
    lastPublishedRef.current = publishedJson;
    if (previous !== publishedJson) setDraft((d) => (JSON.stringify(d) === previous ? published : d));
  }, [published, publishedJson]);

  // Someone else may have published since this draft was started on this device.
  const baseRef = useRef<string | null>(null);
  useEffect(() => {
    if (baseRef.current === null) {
      try {
        const saved = JSON.parse(localStorage.getItem(draftKey(school.id)) || 'null') as { base?: string } | null;
        baseRef.current = saved?.base || publishedJson;
      } catch {
        baseRef.current = publishedJson;
      }
    }
    setStale(dirty && baseRef.current !== publishedJson);
  }, [school.id, publishedJson, dirty]);

  // Keep unpublished work if the page is closed or the admin opens another page.
  useEffect(() => {
    try {
      if (dirty) localStorage.setItem(draftKey(school.id), JSON.stringify({ base: baseRef.current, draft }));
      else {
        localStorage.removeItem(draftKey(school.id));
        baseRef.current = publishedJson;
      }
    } catch {
      // Private browsing: the draft just isn't kept.
    }
  }, [dirty, draft, school.id, publishedJson]);

  // Colours apply to the whole page while editing, and go back when leaving without publishing.
  const publishedThemeRef = useRef(published.theme);
  publishedThemeRef.current = published.theme;
  useEffect(() => {
    applyThemeConfig(draft.theme);
  }, [draft.theme]);
  useEffect(() => () => void applyThemeConfig(publishedThemeRef.current), []);

  const setSite = (patch: Partial<SiteConfig>) => setDraft((d) => ({ ...d, site: { ...d.site, ...patch } }));
  const setPart = <K extends keyof SiteConfig>(key: K, patch: Partial<SiteConfig[K]>) =>
    setDraft((d) => ({ ...d, site: { ...d.site, [key]: { ...(d.site[key] as object), ...patch } } }));

  const previewSchool = useMemo<PublicSchoolIdentity>(
    () => ({ ...identityFromSchoolRow(school), site: draft.site, heroImageUrl: draft.heroImageUrl }),
    [school, draft.site, draft.heroImageUrl]
  );
  const meta = useMemo(() => deriveSchoolMeta(previewSchool), [previewSchool]);

  const publish = async () => {
    setSaving(true);
    try {
      const sb = requireSupabase();
      const clean = sanitizeSiteConfig(draft.site);
      const { data, error } = await sb
        .from('schools')
        .update({ site_config: clean, hero_image_url: draft.heroImageUrl || null })
        .eq('id', school.id)
        .select('id');
      if (error) {
        throw new Error(
          /site_config/.test(error.message) && error.code !== '23514'
            ? 'The website update is still being installed. Your changes are kept on this device. Try again in a few minutes.'
            : error.message
        );
      }
      if (!data?.length) throw new Error('Your account is not allowed to change the website.');

      if (JSON.stringify(draft.theme) !== JSON.stringify(published.theme)) {
        const { data: themeRows, error: themeError } = await sb
          .from('school_settings')
          .update({ ...draft.theme })
          .eq('school_id', school.id)
          .select('id');
        if (themeError) throw themeError;
        if (!themeRows?.length) throw new Error('The text and photos were published, but the colours could not be changed.');
        persistAndApplyTheme(draft.theme, getCurrentHostname() || school.slug || school.id);
      }
      setDraft((d) => ({ ...d, site: clean }));
      await Promise.all([refreshWorkspace(), refreshBootstrap()]);
      notify('success', 'Published', 'Your website now shows these changes.');
    } catch (err) {
      notify('error', 'Not published', err instanceof Error ? err.message : 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  // The phone's Back button closes the preview instead of leaving the page.
  const openPreview = () => {
    window.history.pushState({ sitePreview: true }, '');
    setPreviewOpen(true);
  };
  const closePreview = () => window.history.back();
  useEffect(() => {
    if (!previewOpen) return;
    const onPop = () => setPreviewOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && window.history.back();
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [previewOpen]);

  const previewSite = (
    <PublicSite
      school={previewSchool}
      meta={meta}
      page={previewPage}
      onNavigate={setPreviewPage}
      onOpenPortal={() => notify('info', 'Preview', 'On your website this opens the login page.')}
      renderForm={() => (
        <div className="px-5 py-20 text-center">
          <h1 tabIndex={-1} className="font-display text-3xl font-extrabold text-brand outline-none">
            Your admissions form
          </h1>
          <p className="mt-3 text-base text-slate-700">Parents fill in the form here on your real website.</p>
          <button type="button" className={`${quietBtn} mt-6`} onClick={() => setPreviewPage('home')}>
            Back to the home page
          </button>
        </div>
      )}
    />
  );

  // Opening a panel also turns the preview to the page it changes.
  const toggle = (id: string) => {
    if (openPanel !== id) setPreviewPage(site.pages.find((p) => p.id === id)?.id || 'home');
    setOpenPanel(openPanel === id ? null : id);
  };

  const orderButtons = (label: string, i: number, count: number, move: (by: -1 | 1) => void) => (
    <>
      <button type="button" className={`${iconBtn} w-9`} disabled={i === 0} onClick={() => move(-1)} aria-label={`Move ${label} up`}>
        <ArrowUp className="h-4 w-4" />
      </button>
      <button type="button" className={`${iconBtn} w-9`} disabled={i === count - 1} onClick={() => move(1)} aria-label={`Move ${label} down`}>
        <ArrowDown className="h-4 w-4" />
      </button>
    </>
  );

  const subheading = (text: string) => <h3 className="border-t border-slate-200 pt-5 text-base font-bold text-slate-900">{text}</h3>;

  const renderEditor = (id: SitePageId): React.ReactNode => {
    switch (id) {
      case 'about':
        return (
          <>
            <Field label="Page title" value={site.about.heading} max={90} onChange={(heading) => setPart('about', { heading })} />
            <Field label="Text" rows={5} value={site.about.text} max={1200} onChange={(text) => setPart('about', { text })} />
            <ItemList items={site.about.points} max={SITE_LIMITS.points} noun="point" blank={{ title: '', text: '' }} onChange={(points) => setPart('about', { points })}>
              {(p, update) => (
                <>
                  <Field label="Title" value={p.title} max={60} onChange={(title) => update({ title })} />
                  <Field label="Text" rows={2} value={p.text} max={220} onChange={(text) => update({ text })} />
                </>
              )}
            </ItemList>
            {subheading('School facts')}
            <p className="text-sm text-slate-600">Short numbers visitors can take in at a glance. Only use figures you can back up.</p>
            <ItemList items={site.facts} max={SITE_LIMITS.facts} noun="fact" blank={{ value: '', label: '' }} onChange={(facts) => setSite({ facts })}>
              {(f, update) => (
                <>
                  <Field label="Number" value={f.value} max={14} placeholder="1998" onChange={(value) => update({ value })} />
                  <Field label="What it means" value={f.label} max={40} placeholder="Year we opened" onChange={(label) => update({ label })} />
                </>
              )}
            </ItemList>
            {subheading('Welcome message')}
            <Field label="Heading" value={site.welcome.heading} max={90} onChange={(heading) => setPart('welcome', { heading })} />
            <Field label="Message" rows={7} value={site.welcome.message} max={1500} placeholder="A few words from the head teacher to new parents" onChange={(message) => setPart('welcome', { message })} />
            <Field label="Name" value={site.welcome.name} max={80} onChange={(name) => setPart('welcome', { name })} />
            <Field label="Position" value={site.welcome.role} max={60} onChange={(role) => setPart('welcome', { role })} />
            <div className="flex flex-wrap items-center gap-3">
              {site.welcome.photoUrl && <img src={site.welcome.photoUrl} alt="Head teacher" className="h-24 w-20 rounded-lg object-cover" />}
              <PhotoButton schoolId={school.id} label={site.welcome.photoUrl ? 'Change photo' : 'Add their photo'} onUploaded={(photoUrl) => setPart('welcome', { photoUrl })} />
              {site.welcome.photoUrl && (
                <button type="button" className={quietBtn} onClick={() => setPart('welcome', { photoUrl: '' })}>
                  Remove photo
                </button>
              )}
            </div>
          </>
        );
      case 'classes':
        return (
          <>
            <Field label="Page title" value={site.programmes.heading} max={90} onChange={(heading) => setPart('programmes', { heading })} />
            {meta.programmes.map((p) => (
              <Field
                key={p.key}
                label={`${p.title} description`}
                rows={2}
                max={300}
                value={site.programmes.notes[p.key] || ''}
                placeholder={p.text}
                onChange={(v) => setPart('programmes', { notes: { ...site.programmes.notes, [p.key]: v } })}
              />
            ))}
            <p className="text-sm text-slate-600">
              Choose which class levels you offer in{' '}
              <button type="button" onClick={() => onNavigate('settings')} className="font-semibold text-brand underline">
                School Settings
              </button>
              .
            </p>
          </>
        );
      case 'admissions':
        return (
          <>
            <SwitchRow
              label="Accept applications"
              hint={site.admissions.open ? 'Parents can fill in the online form.' : 'The online form is closed. Parents can still check an application.'}
              checked={site.admissions.open}
              onChange={(open) => setPart('admissions', { open })}
            />
            {!site.admissions.open && (
              <Field label="Message while closed" rows={3} value={site.admissions.closedMessage} max={300} onChange={(closedMessage) => setPart('admissions', { closedMessage })} />
            )}
            <Field label="Page title" value={site.admissions.heading} max={90} onChange={(heading) => setPart('admissions', { heading })} />
            <Field label="Text" rows={3} value={site.admissions.text} max={500} onChange={(text) => setPart('admissions', { text })} />
            <ItemList items={site.admissions.steps} max={SITE_LIMITS.steps} noun="step" blank={{ title: '', text: '' }} onChange={(steps) => setPart('admissions', { steps })}>
              {(s, update) => (
                <>
                  <Field label="Title" value={s.title} max={60} onChange={(title) => update({ title })} />
                  <Field label="Text" rows={2} value={s.text} max={220} onChange={(text) => update({ text })} />
                </>
              )}
            </ItemList>
            {subheading('Questions parents ask')}
            <Field label="Heading" value={site.faq.heading} max={90} onChange={(heading) => setPart('faq', { heading })} />
            <ItemList items={site.faq.items} max={SITE_LIMITS.faq} noun="question" blank={{ question: '', answer: '' }} onChange={(items) => setPart('faq', { items })}>
              {(q, update) => (
                <>
                  <Field label="Question" value={q.question} max={140} placeholder="Is there a school bus?" onChange={(question) => update({ question })} />
                  <Field label="Answer" rows={3} value={q.answer} max={700} onChange={(answer) => update({ answer })} />
                </>
              )}
            </ItemList>
          </>
        );
      case 'life':
        return (
          <>
            <Field label="Page title" value={site.gallery.heading} max={90} onChange={(heading) => setPart('gallery', { heading })} />
            <p className="text-sm text-slate-600">
              Anyone can see these photos. Only add pictures of children whose parents have agreed. The first three also show on the home page.
            </p>
            <ul className="space-y-3">
              {site.gallery.photos.map((p, i) => (
                <li key={p.url} className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <img src={p.url} alt={p.caption || `Photo ${i + 1}`} className="h-20 w-24 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <input
                      type="text"
                      aria-label={`Caption for photo ${i + 1}`}
                      placeholder="Caption (optional)"
                      maxLength={100}
                      value={p.caption}
                      onChange={(e) =>
                        setPart('gallery', { photos: site.gallery.photos.map((x) => (x.url === p.url ? { ...x, caption: e.target.value } : x)) })
                      }
                      className={`${inputCls} mt-0`}
                    />
                    <div className="mt-1 flex justify-end">
                      <button
                        type="button"
                        className={iconBtn}
                        disabled={i === 0}
                        aria-label={`Move photo ${i + 1} earlier`}
                        onClick={() => {
                          const photos = [...site.gallery.photos];
                          [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]];
                          setPart('gallery', { photos });
                        }}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        className={iconBtn}
                        aria-label={`Remove photo ${i + 1}`}
                        onClick={() => setPart('gallery', { photos: site.gallery.photos.filter((x) => x.url !== p.url) })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {site.gallery.photos.length < SITE_LIMITS.photos ? (
              <PhotoButton
                schoolId={school.id}
                label="Add photos"
                multiple
                room={SITE_LIMITS.photos - site.gallery.photos.length}
                onUploaded={(url) =>
                  setDraft((d) => ({
                    ...d,
                    site: { ...d.site, gallery: { ...d.site.gallery, photos: [...d.site.gallery.photos, { url, caption: '' }] } },
                  }))
                }
              />
            ) : (
              <p className="text-sm text-slate-600">You have added all {SITE_LIMITS.photos} photos. Remove one to add another.</p>
            )}
            {subheading('What parents say')}
            <Field label="Heading" value={site.testimonials.heading} max={90} onChange={(heading) => setPart('testimonials', { heading })} />
            <p className="text-sm text-slate-600">Use real words from real people who agreed to be quoted.</p>
            <ItemList items={site.testimonials.items} max={SITE_LIMITS.testimonials} noun="quote" blank={{ quote: '', name: '', detail: '' }} onChange={(items) => setPart('testimonials', { items })}>
              {(t, update) => (
                <>
                  <Field label="What they said" rows={3} value={t.quote} max={400} onChange={(quote) => update({ quote })} />
                  <Field label="Name" value={t.name} max={60} onChange={(name) => update({ name })} />
                  <Field label="Who they are" value={t.detail} max={60} placeholder="Parent, Primary 4" onChange={(detail) => update({ detail })} />
                </>
              )}
            </ItemList>
          </>
        );
      case 'news':
        return (
          <>
            <Field label="Page title" value={site.news.heading} max={90} onChange={(heading) => setPart('news', { heading })} />
            <p className="text-sm text-slate-600">Dates still to come are listed first. Messages meant for your parents and staff belong in Messages.</p>
            <ItemList items={site.news.items} max={SITE_LIMITS.news} noun="item" blank={{ title: '', date: '', text: '' }} onChange={(items) => setPart('news', { items })}>
              {(n, update) => (
                <>
                  <Field label="Title" value={n.title} max={100} placeholder="Open day for new parents" onChange={(title) => update({ title })} />
                  <Field label="Date (optional)" type="date" value={n.date} onChange={(date) => update({ date })} />
                  <Field label="Details" rows={3} value={n.text} max={500} onChange={(text) => update({ text })} />
                </>
              )}
            </ItemList>
          </>
        );
      case 'contact':
        return (
          <>
            <Field label="Page title" value={site.contact.heading} max={90} onChange={(heading) => setPart('contact', { heading })} />
            <Field label="Opening hours" rows={2} value={site.contact.hours} max={160} placeholder="Monday to Friday, 7:30am to 4pm" onChange={(hours) => setPart('contact', { hours })} />
            <SwitchRow label="Show a directions link" hint="Opens your address in Google Maps." checked={site.contact.showMap} onChange={(showMap) => setPart('contact', { showMap })} />
            <p className="text-sm text-slate-600">
              Your address, phone, WhatsApp and email come from{' '}
              <button type="button" onClick={() => onNavigate('settings')} className="font-semibold text-brand underline">
                School Settings
              </button>
              .
            </p>
            {subheading('Social pages')}
            {(Object.keys(SOCIAL_LABELS) as SocialKey[]).map((key) => {
              const value = site.social[key];
              return (
                <Field
                  key={key}
                  label={SOCIAL_LABELS[key]}
                  value={value}
                  max={200}
                  placeholder="@yourschool or a link"
                  hint={value.trim() && !socialUrl(key, value) ? 'This is not a link we can use. Paste the full address of the page.' : undefined}
                  onChange={(v) => setPart('social', { [key]: v })}
                />
              );
            })}
          </>
        );
    }
  };

  const heroOptions: Array<{ id: SiteHeroStyle; label: string; art: React.ReactNode }> = [
    { id: 'panel', label: 'Photo and text', art: <span className="flex h-full flex-col justify-end bg-linear-to-b from-brand from-75% to-white to-75% p-2"><span className="h-1.5 w-3/4 bg-white" /><span className="relative mt-2 block h-9 w-[92%]"><span className="absolute -bottom-1 -right-1 h-6 w-2/3 rounded bg-accent" /><span className="absolute inset-0 rounded bg-slate-300" /></span></span> },
    { id: 'photo', label: 'Full photo', art: <span className="flex h-full flex-col justify-end bg-linear-to-t from-slate-800 to-slate-300 p-2"><span className="h-1.5 w-3/4 bg-white" /><span className="mt-1 h-1.5 w-1/2 bg-white/70" /></span> },
    { id: 'logo', label: 'Logo', art: <span className="flex h-full flex-col items-center justify-center bg-brand"><span className="h-8 w-8 rounded-lg bg-accent" /><span className="mt-2 h-1.5 w-1/2 bg-white" /></span> },
  ];
  const typefaceOptions: Array<{ id: SiteTypeface; label: string; art: React.ReactNode }> = [
    { id: 'modern', label: 'Modern', art: <span className="flex h-full items-center justify-center bg-white text-3xl font-extrabold text-brand [font-family:'Schibsted_Grotesk_Variable',sans-serif]">Aa</span> },
    { id: 'classic', label: 'Classic', art: <span className="flex h-full items-center justify-center bg-white text-3xl font-semibold text-brand [font-family:'Source_Serif_4',Georgia,serif]">Aa</span> },
    { id: 'portal', label: 'As portal', art: <span className="flex h-full items-center justify-center bg-white font-display text-3xl font-bold text-brand">Aa</span> },
  ];

  const publishButton = (
    <button
      type="button"
      onClick={() => void publish()}
      disabled={!dirty || saving}
      className="inline-flex min-h-[46px] flex-1 items-center justify-center rounded-lg bg-brand px-5 text-base font-semibold text-white hover:bg-brand-hover disabled:opacity-45 lg:flex-none"
    >
      {saving ? 'Publishing...' : dirty ? 'Publish' : 'Published'}
    </button>
  );

  return (
    <div className="pb-20 lg:pb-0">
      <PageHeader
        title="Website"
        subtitle="What visitors see before they log in. Nothing changes for them until you publish."
        helpId="admin-website"
        actions={
          <a href="/site" target="_blank" rel="noopener noreferrer" className={quietBtn}>
            <ExternalLink className="h-4 w-4" />
            <span>Open my website</span>
          </a>
        }
      />

      {stale && (
        <p role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950">
          The website was changed after you started these edits. Publishing will replace those changes with yours.
        </p>
      )}

      <div className="gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start">
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Whole website</h2>
          <Panel title="Colours and style" status="Also changes your portal" open={openPanel === 'look'} onToggle={() => toggle('look')}>
            <Choices label="Lettering" value={site.typeface} options={typefaceOptions} onChange={(typeface) => setSite({ typeface })} />
            <ThemePickerStudio value={draft.theme} onChange={(theme) => setDraft((d) => ({ ...d, theme }))} schoolName={school.name} compact />
          </Panel>

          <Panel
            title="Notice at the top"
            status={site.notice.show ? site.notice.text || 'Add your message' : 'Off'}
            open={openPanel === 'notice'}
            onToggle={() => toggle('notice')}
            controls={
              <Switch
                label="Show the notice"
                checked={site.notice.show}
                onChange={(show) => {
                  setPart('notice', { show });
                  if (show && !site.notice.text) setOpenPanel('notice');
                }}
              />
            }
          >
            <Field label="Message" value={site.notice.text} max={160} placeholder="Admission for next session is open" onChange={(text) => setPart('notice', { text })} />
            <label className="block">
              <span className="block text-sm font-medium text-slate-800">Link to</span>
              <select value={site.notice.link} onChange={(e) => setPart('notice', { link: e.target.value as SiteConfig['notice']['link'] })} className={inputCls}>
                <option value="none">No link</option>
                {site.pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {pageLabel(site, p.id)}
                  </option>
                ))}
              </select>
            </label>
          </Panel>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <SwitchRow
              label="WhatsApp button"
              hint={school.whatsapp ? 'Stays on screen on every page.' : 'Add your WhatsApp number in School Settings first.'}
              checked={site.whatsappButton}
              onChange={(whatsappButton) => setSite({ whatsappButton })}
            />
          </div>

          <h2 className="pt-4 text-lg font-bold text-slate-900">Home page</h2>
          <Panel title="Top of the home page" status="Photo, headline and main button" open={openPanel === 'hero'} onToggle={() => toggle('hero')}>
            <Choices label="Layout" value={site.hero.style} options={heroOptions} onChange={(style) => setPart('hero', { style })} />
            <div>
              <p className="text-sm font-medium text-slate-800">School photo</p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {draft.heroImageUrl && <img src={draft.heroImageUrl} alt="School" className="h-20 w-32 rounded-lg object-cover" />}
                <PhotoButton
                  schoolId={school.id}
                  label={draft.heroImageUrl ? 'Change photo' : 'Add a photo'}
                  onUploaded={(heroImageUrl) => setDraft((d) => ({ ...d, heroImageUrl }))}
                />
                {draft.heroImageUrl && (
                  <button type="button" className={quietBtn} onClick={() => setDraft((d) => ({ ...d, heroImageUrl: '' }))}>
                    Remove photo
                  </button>
                )}
              </div>
              {!draft.heroImageUrl && site.hero.style !== 'logo' && (
                <p className="mt-2 text-sm text-slate-600">Until you add a photo, your logo is shown here instead.</p>
              )}
            </div>
            <Field label="Headline" value={site.hero.headline} max={90} placeholder={school.name} hint="Leave empty to use the school name." onChange={(headline) => setPart('hero', { headline })} />
            <Field label="Line under the headline" rows={2} value={site.hero.subtitle} max={240} placeholder={school.motto || ''} hint="Leave empty to use your motto." onChange={(subtitle) => setPart('hero', { subtitle })} />
            <Field label="Words on the apply button" value={site.hero.applyLabel} max={30} onChange={(applyLabel) => setPart('hero', { applyLabel })} />
          </Panel>

          <Panel title="What the home page shows" status="Short looks at your other pages" open={openPanel === 'home'} onToggle={() => toggle('home')}>
            <ul className="-my-2 divide-y divide-slate-200">
              {site.home.map((b, i) => {
                const label = HOME_BLOCK_LABELS[b.id];
                return (
                  <li key={b.id} className="flex min-h-[60px] items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-medium text-slate-900">{label}</p>
                      {b.show && !blockHasContent(site, b.id) && <p className="text-sm text-slate-600">Nothing to show yet</p>}
                    </div>
                    {orderButtons(label, i, site.home.length, (by) => setSite({ home: moveItem(site.home, b.id, by) }))}
                    <Switch
                      label={`Show ${label}`}
                      checked={b.show}
                      onChange={(show) => setSite({ home: site.home.map((x) => (x.id === b.id ? { ...x, show } : x)) })}
                    />
                  </li>
                );
              })}
            </ul>
          </Panel>

          <h2 className="pt-4 text-lg font-bold text-slate-900">Other pages</h2>
          <p className="text-base text-slate-600">The menu follows this order. Tap a page to change its name, words and photos.</p>

          {site.pages.map((p, i) => {
            const label = pageLabel(site, p.id);
            const status = !p.show ? 'Hidden' : pageHasContent(site, p.id) ? 'On your website' : 'Empty, not shown';
            return (
              <Panel
                key={p.id}
                title={label}
                status={status}
                open={openPanel === p.id}
                onToggle={() => toggle(p.id)}
                controls={
                  <>
                    {orderButtons(label, i, site.pages.length, (by) => setSite({ pages: moveItem(site.pages, p.id, by) }))}
                    <Switch
                      label={`Show ${label}`}
                      checked={p.show}
                      onChange={(show) => setSite({ pages: site.pages.map((x) => (x.id === p.id ? { ...x, show } : x)) })}
                    />
                  </>
                }
              >
                <Field
                  label="Name in the menu"
                  value={p.label}
                  max={18}
                  placeholder={PAGE_LABELS[p.id]}
                  onChange={(v) => setSite({ pages: site.pages.map((x) => (x.id === p.id ? { ...x, label: v } : x)) })}
                />
                {renderEditor(p.id)}
              </Panel>
            );
          })}

          {dirty && (
            <button type="button" className={quietBtn} onClick={() => setConfirmDiscard(true)}>
              Discard my changes
            </button>
          )}
        </div>

        {/* Live preview beside the form on large screens */}
        <div className="sticky top-20 hidden lg:block">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex rounded-lg border border-slate-300 bg-white p-1" role="group" aria-label="Preview size">
              {(['phone', 'computer'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={previewWidth === w}
                  onClick={() => setPreviewWidth(w)}
                  className={`min-h-[36px] rounded-md px-4 text-sm font-semibold capitalize ${previewWidth === w ? 'bg-brand text-white' : 'text-slate-700'}`}
                >
                  {w}
                </button>
              ))}
            </div>
            {publishButton}
          </div>
          <div className="h-[calc(100dvh-11rem)] overflow-hidden rounded-xl border border-slate-300 bg-slate-200">
            <PreviewFrame width={previewWidth === 'phone' ? 390 : 1180}>{previewSite}</PreviewFrame>
          </div>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 flex gap-2.5 border-t border-slate-200 bg-white px-4 py-2.5 lg:hidden">
        <button type="button" onClick={openPreview} className={`${quietBtn} min-h-[46px] flex-1 text-base`}>
          <Eye className="h-5 w-5" />
          <span>Preview</span>
        </button>
        {publishButton}
      </div>

      {previewOpen &&
        createPortal(
          <div role="dialog" aria-modal="true" aria-label="Website preview" className="fixed inset-0 z-50 flex flex-col bg-white">
            <div className="flex items-center justify-between gap-3 bg-slate-900 px-4 py-2 text-white">
              <p className="text-base font-medium">Preview. Visitors can’t see this yet.</p>
              <button type="button" autoFocus onClick={closePreview} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-white/10" aria-label="Close preview">
                <X className="h-6 w-6" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{previewSite}</div>
          </div>,
          document.body
        )}

      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title="Discard your changes?"
        message="Everything you changed since you last published will be lost."
        confirmLabel="Discard"
        onConfirm={() => {
          setDraft(published);
          setConfirmDiscard(false);
        }}
      />
    </div>
  );
}

/** Shows the site at a fixed width, shrunk to fit the space when it is wider. */
function PreviewFrame({ width, children }: { width: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(width);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setRoom(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const zoom = Math.min(1, room / width);
  return (
    <div ref={ref} className="flex h-full justify-center">
      <div style={{ width, zoom }} className="h-full shrink-0 overflow-y-auto bg-white">
        {children}
      </div>
    </div>
  );
}
