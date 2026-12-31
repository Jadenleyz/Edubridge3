import type { School } from '../types/database';
import { sanitizeSiteConfig, type SiteConfig } from './siteConfig';

const read = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export type LevelKey = 'creche' | 'prenursery' | 'kg' | 'nursery' | 'primary' | 'jss' | 'sss';
export const ALL_LEVELS: LevelKey[] = ['creche', 'prenursery', 'kg', 'nursery', 'primary', 'jss', 'sss'];

/**
 * What the database stores on classes and subjects. Crèche, Pre-Nursery and KG are saved under
 * 'nursery', so section fees and the database rules cover them without a schema change.
 */
export type LevelCategory = 'nursery' | 'primary' | 'jss' | 'sss';

export const LEVEL_LABELS: Record<LevelKey, string> = {
  creche: 'Crèche',
  prenursery: 'Pre-Nursery',
  kg: 'Kindergarten (KG 1–2)',
  nursery: 'Nursery (1–3)',
  primary: 'Primary (1–6)',
  jss: 'Junior Secondary (JSS 1–3)',
  sss: 'Senior Secondary (SSS 1–3)',
};

/** Optional fallback slug when several schools share one Supabase project without custom domains. */
export const SCHOOL_SLUG = read(import.meta.env.VITE_SCHOOL_SLUG).toLowerCase();

export interface PublicSchoolIdentity {
  id: string | null;
  slug: string;
  domain: string;
  name: string;
  shortName: string;
  motto: string;
  address: string;
  phone: string;
  whatsapp: string;
  email: string;
  logoUrl: string;
  heroImageUrl: string;
  state: string;
  levels: LevelKey[];
  exams: string;
  termCount: number;
  onboardingCompleted: boolean;
  site: SiteConfig;
}

export interface SchoolProgrammeInfo {
  key: LevelKey;
  classes: string[];
  title: string;
  levels: string;
  start: string;
  end: string;
  text: string;
  label: string;
}

export interface DerivedSchoolMeta {
  levels: LevelKey[];
  exams: string;
  termCount: number;
  admissionClassOptions: string[];
  programmes: SchoolProgrammeInfo[];
  levelRange: string;
  educationLabel: string;
}

export const LEVEL_CLASSES: Record<LevelKey, string[]> = {
  creche: ['Crèche'],
  prenursery: ['Pre-Nursery'],
  kg: ['KG 1', 'KG 2'],
  nursery: ['Nursery 1', 'Nursery 2', 'Nursery 3'],
  primary: ['Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6'],
  jss: ['JSS 1', 'JSS 2', 'JSS 3'],
  sss: ['SSS 1', 'SSS 2', 'SSS 3'],
};

/** Existing schools already have Nursery 1 at 1, so the younger classes sort below it. */
const LEVEL_START_ORDER: Record<LevelKey, number> = {
  creche: -5,
  prenursery: -4,
  kg: -3,
  nursery: 1,
  primary: 10,
  jss: 20,
  sss: 30,
};

export function categoryForLevel(level: LevelKey): LevelCategory {
  return level === 'creche' || level === 'prenursery' || level === 'kg' ? 'nursery' : level;
}

/** Database categories for the levels a school offers, without repeats. */
export function categoriesForLevels(levels: LevelKey[]): LevelCategory[] {
  return [...new Set(levels.map(categoryForLevel))];
}

export const CATEGORY_LABELS: Record<LevelCategory, string> = {
  nursery: 'Early years (Crèche to Nursery)',
  primary: LEVEL_LABELS.primary,
  jss: LEVEL_LABELS.jss,
  sss: LEVEL_LABELS.sss,
};

/** The precise level of a saved class. Early-years classes are told apart by name. */
export function levelOfClass(cls: { name: string; level_category: LevelCategory }): LevelKey {
  if (cls.level_category !== 'nursery') return cls.level_category;
  const name = cls.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/\bcreche\b/.test(name)) return 'creche';
  if (/\bpre[\s-]*nursery\b/.test(name)) return 'prenursery';
  if (/\bk\.?\s*g\b|\bkg\s*\d|\bkindergarten\b/.test(name)) return 'kg';
  return 'nursery';
}

export function normalizeLevels(input: unknown, fallback: LevelKey[] = ['primary', 'jss', 'sss']): LevelKey[] {
  const list = Array.isArray(input)
    ? input
    : typeof input === 'string'
    ? input.split(',')
    : [];
  const cleaned = list
    .map((v) => String(v || '').trim().toLowerCase())
    .filter((v): v is LevelKey => (ALL_LEVELS as string[]).includes(v));
  const ordered = ALL_LEVELS.filter((l) => cleaned.includes(l));
  return ordered.length > 0 ? ordered : fallback;
}

export function getEnvFallbackIdentity(): PublicSchoolIdentity {
  const envName = read(import.meta.env.VITE_SCHOOL_NAME) || 'Demo School';
  const envShort = read(import.meta.env.VITE_SCHOOL_SHORT_NAME) || envName;
  const envLevels = normalizeLevels(read(import.meta.env.VITE_SCHOOL_LEVELS));
  const envExams =
    import.meta.env.VITE_SCHOOL_EXAMS === undefined ? 'WAEC and NECO' : read(import.meta.env.VITE_SCHOOL_EXAMS);

  return {
    id: null,
    slug: SCHOOL_SLUG,
    domain: '',
    name: envName,
    shortName: envShort,
    motto: read(import.meta.env.VITE_SCHOOL_MOTTO),
    address: read(import.meta.env.VITE_SCHOOL_ADDRESS),
    phone: read(import.meta.env.VITE_SCHOOL_PHONE),
    whatsapp: read(import.meta.env.VITE_SCHOOL_WHATSAPP),
    email: read(import.meta.env.VITE_SCHOOL_EMAIL),
    logoUrl: read(import.meta.env.VITE_SCHOOL_LOGO_URL),
    heroImageUrl: read(import.meta.env.VITE_SCHOOL_HERO_IMAGE_URL),
    state: 'Lagos',
    levels: envLevels,
    exams: envExams,
    termCount: 3,
    onboardingCompleted: false,
    site: sanitizeSiteConfig(null),
  };
}

export function getCurrentHostname(): string {
  if (typeof window === 'undefined') return '';
  return (window.location.hostname || '').trim().toLowerCase();
}

/** True for local or platform preview hostnames that should not be locked as a school's custom domain. */
export function isEphemeralHost(hostname: string): boolean {
  const host = read(hostname).toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return true;
  return /^ais-(dev|pre)-/.test(host);
}

/** The one site Supabase sends every school's sign-up and password emails back to. See api/auth-return.js. */
const AUTH_RETURN_ORIGIN = 'https://edubridge-murex.vercel.app';

/** Address to give Supabase for links in emails, so they end up on this school's own site. */
export function authReturnUrl(origin: string = window.location.origin): string {
  const { protocol, hostname } = new URL(origin);
  if (protocol !== 'https:' || isEphemeralHost(hostname)) return origin;
  return `${AUTH_RETURN_ORIGIN}/api/auth-return?to=${hostname}`;
}

export function identityStorageKey(hostname?: string | null, slug?: string | null): string {
  const host = read(hostname).toLowerCase() || getCurrentHostname();
  const cleanSlug = read(slug).toLowerCase() || SCHOOL_SLUG;
  return `edubridge:school-identity:${host || cleanSlug || 'default'}`;
}

export function loadCachedSchoolIdentity(
  hostname?: string | null,
  slug?: string | null
): PublicSchoolIdentity | null {
  try {
    const raw = localStorage.getItem(identityStorageKey(hostname, slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicSchoolIdentity>;
    if (!parsed || typeof parsed.name !== 'string' || !parsed.name.trim()) return null;
    const fallback = getEnvFallbackIdentity();
    return {
      ...fallback,
      ...parsed,
      name: parsed.name.trim(),
      shortName: read(parsed.shortName) || parsed.name.trim(),
      levels: normalizeLevels(parsed.levels, fallback.levels),
      termCount:
        typeof parsed.termCount === 'number' && parsed.termCount >= 1 && parsed.termCount <= 3
          ? parsed.termCount
          : 3,
      site: sanitizeSiteConfig(parsed.site),
    };
  } catch {
    return null;
  }
}

export function saveCachedSchoolIdentity(
  identity: PublicSchoolIdentity,
  hostname?: string | null,
  slug?: string | null
): void {
  try {
    localStorage.setItem(identityStorageKey(hostname, slug), JSON.stringify(identity));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function clearCachedSchoolIdentity(hostname?: string | null, slug?: string | null): void {
  try {
    localStorage.removeItem(identityStorageKey(hostname, slug));
  } catch {
    // Ignore
  }
}

export function identityFromSchoolRow(school: Partial<School> & { short_name?: string | null }): PublicSchoolIdentity {
  const fallback = getEnvFallbackIdentity();
  const name = read(school.name) || fallback.name;
  return {
    id: school.id || null,
    slug: read(school.slug) || fallback.slug,
    domain: read(school.domain),
    name,
    shortName: read(school.short_name) || name,
    motto: read(school.motto),
    address: read(school.address),
    phone: read(school.phone),
    whatsapp: read(school.whatsapp),
    email: read(school.email),
    logoUrl: read(school.logo_url),
    heroImageUrl: read(school.hero_image_url),
    state: read(school.state) || 'Lagos',
    levels: normalizeLevels(school.levels, fallback.levels),
    exams: school.exam_names === null ? '' : school.exam_names === undefined ? fallback.exams : read(school.exam_names),
    termCount:
      typeof school.term_count === 'number' && school.term_count >= 1 && school.term_count <= 3
        ? school.term_count
        : 3,
    onboardingCompleted: Boolean(school.onboarding_completed),
    site: sanitizeSiteConfig(school.site_config),
  };
}

export function normalizeDomain(input?: string | null): string {
  const cleaned = read(input)
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '');
  if (!cleaned || isEphemeralHost(cleaned)) return '';
  return cleaned;
}

/**
 * Pure resolver matching the database rule:
 * (1) hostname matching school.domain,
 * (2) explicit slug matching school.slug (never falls back if unmatched),
 * (3) on a real custom/Vercel link, never fall back to another school,
 * (4) single-school fallback only for local and preview hosts.
 */
export function resolveSchoolFromRecords<T extends { id: string; slug?: string | null; domain?: string | null }>(
  records: T[],
  hostname?: string | null,
  slug?: string | null
): { school: T | null; resolutionFailed: boolean } {
  const host = read(hostname).toLowerCase().replace(/\.$/, '');
  const cleanSlug = read(slug).toLowerCase();

  if (host) {
    const byHost = records.find((r) => read(r.domain).toLowerCase() === host);
    if (byHost) return { school: byHost, resolutionFailed: false };
  }

  if (cleanSlug) {
    const bySlug = records.find((r) => read(r.slug).toLowerCase() === cleanSlug);
    if (bySlug) return { school: bySlug, resolutionFailed: false };
    return { school: null, resolutionFailed: records.length > 0 };
  }

  if (host && !isEphemeralHost(host)) {
    return { school: null, resolutionFailed: records.length > 0 };
  }

  if (records.length === 1) {
    return { school: records[0], resolutionFailed: false };
  }

  return { school: null, resolutionFailed: records.length > 0 };
}

/**
 * Calls register_school_workspace with p_domain (atomic domain lock),
 * falling back to the legacy 6-arg RPC + domain update if the DB hasn't been re-run yet.
 */
export async function registerSchoolWorkspaceWithDomain(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: { rpc: (fn: string, args: Record<string, unknown>) => any; from: (table: string) => any },
  params: {
    schoolName: string;
    schoolType: string;
    state: string;
    phone?: string | null;
    address?: string | null;
    slug?: string | null;
    domain?: string | null;
  }
): Promise<{ schoolId: string | null; error: { message: string } | null }> {
  const domain = normalizeDomain(params.domain) || null;
  const baseArgs = {
    p_school_name: params.schoolName.trim(),
    p_school_type: params.schoolType || 'combined',
    p_state: params.state || 'Lagos',
    p_phone: params.phone || null,
    p_address: params.address || null,
    p_slug: params.slug || null,
  };

  let res = await sb.rpc('register_school_workspace', {
    ...baseArgs,
    p_domain: domain,
  });

  if (res.error && /p_domain|Could not find the function/i.test(String(res.error.message || ''))) {
    res = await sb.rpc('register_school_workspace', baseArgs);
  }

  if (res.error) {
    return { schoolId: null, error: { message: String(res.error.message || 'Could not create school workspace.') } };
  }

  const schoolId = (res.data as string | null) || null;
  if (schoolId && domain) {
    await sb.from('schools').update({ domain }).eq('id', schoolId).is('domain', null);
  }

  return { schoolId, error: null };
}

export function deriveSchoolMeta(identity: Pick<PublicSchoolIdentity, 'levels' | 'exams' | 'termCount'>): DerivedSchoolMeta {
  const levels = normalizeLevels(identity.levels);
  const exams = read(identity.exams);
  const termCount = identity.termCount >= 1 && identity.termCount <= 3 ? identity.termCount : 3;

  const infoMap: Record<LevelKey, SchoolProgrammeInfo> = {
    creche: {
      key: 'creche',
      classes: LEVEL_CLASSES.creche,
      title: 'Crèche',
      levels: 'Crèche',
      start: 'Crèche',
      end: 'Crèche',
      label: 'Crèche',
      text: 'Gentle, attentive care for babies and toddlers, with time to play, rest and explore.',
    },
    prenursery: {
      key: 'prenursery',
      classes: LEVEL_CLASSES.prenursery,
      title: 'Pre-Nursery',
      levels: 'Pre-Nursery',
      start: 'Pre-Nursery',
      end: 'Pre-Nursery',
      label: 'Pre-Nursery',
      text: 'First steps into school life through songs, stories, play and simple routines.',
    },
    kg: {
      key: 'kg',
      classes: LEVEL_CLASSES.kg,
      title: 'Kindergarten',
      levels: 'KG 1 – 2',
      start: 'KG 1',
      end: 'KG 2',
      label: 'Kindergarten',
      text: 'Early letters, numbers and social skills, taught through play and hands-on activities.',
    },
    nursery: {
      key: 'nursery',
      classes: LEVEL_CLASSES.nursery,
      title: 'Nursery',
      levels: 'Nursery 1 – 3',
      start: 'Nursery 1',
      end: 'Nursery 3',
      label: 'Nursery',
      text: 'A warm, play-based start that builds early language, number skills and confidence.',
    },
    primary: {
      key: 'primary',
      classes: LEVEL_CLASSES.primary,
      title: 'Primary School',
      levels: 'Primary 1 – 6',
      start: 'Primary 1',
      end: 'Primary 6',
      label: 'Primary',
      text: 'A strong foundation in literacy, numeracy and curiosity, delivered by teachers who know every pupil by name.',
    },
    jss: {
      key: 'jss',
      classes: LEVEL_CLASSES.jss,
      title: 'Junior Secondary',
      levels: 'JSS 1 – 3',
      start: 'JSS 1',
      end: 'JSS 3',
      label: 'Junior Secondary',
      text: 'A broad, balanced curriculum that builds study habits and prepares students for the senior years.',
    },
    sss: {
      key: 'sss',
      classes: LEVEL_CLASSES.sss,
      title: 'Senior Secondary',
      levels: 'SSS 1 – 3',
      start: 'SSS 1',
      end: 'SSS 3',
      label: 'Senior Secondary',
      text: `Focused preparation for ${exams || 'external examinations'}, with guidance toward university and career choices.`,
    },
  };

  const programmes = levels.map((k) => infoMap[k]);
  const levelRange =
    programmes.length === 1
      ? programmes[0].levels
      : `${programmes[0].start} – ${programmes[programmes.length - 1].end}`;

  const parts: string[] = [];
  if (levels.includes('creche')) parts.push('Crèche');
  if (levels.includes('nursery') || levels.includes('prenursery')) parts.push('Nursery');
  else if (levels.includes('kg')) parts.push('Kindergarten');
  if (levels.includes('primary')) parts.push('Primary');
  if (levels.includes('jss') || levels.includes('sss')) parts.push('Secondary');
  const joined =
    parts.length > 1 ? `${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]}` : parts[0] || 'K–12';

  return {
    levels,
    exams,
    termCount,
    admissionClassOptions: levels.flatMap((l) => LEVEL_CLASSES[l]),
    programmes,
    levelRange,
    educationLabel: `${joined} Education`,
  };
}

export interface StandardClassSpec {
  name: string;
  level_category: LevelCategory;
  level_order: number;
  arm: string;
}

export function standardClassesForLevels(levels: LevelKey[]): StandardClassSpec[] {
  const ordered = normalizeLevels(levels);
  const rows: StandardClassSpec[] = [];
  for (const level of ordered) {
    const baseOrder = LEVEL_START_ORDER[level];
    LEVEL_CLASSES[level].forEach((name, idx) => {
      rows.push({
        name,
        level_category: categoryForLevel(level),
        level_order: baseOrder + idx,
        arm: 'A',
      });
    });
  }
  return rows;
}

export function levelCategoryToSchoolType(levels: LevelKey[]): 'primary' | 'secondary' | 'combined' {
  const hasEarly = categoriesForLevels(levels).some((c) => c === 'nursery' || c === 'primary');
  const hasSec = levels.includes('jss') || levels.includes('sss');
  if (hasEarly && !hasSec) return 'primary';
  if (!hasEarly && hasSec) return 'secondary';
  return 'combined';
}

// Initial snapshot resolved from cached DB identity (or env fallback on first visit)
const initialIdentity = loadCachedSchoolIdentity() || getEnvFallbackIdentity();
const initialMeta = deriveSchoolMeta(initialIdentity);

export const SCHOOL = initialIdentity;
export const SCHOOL_LEVELS: LevelKey[] = initialMeta.levels;
export const SCHOOL_EXAMS = initialMeta.exams;
export const ADMISSION_CLASS_OPTIONS: string[] = initialMeta.admissionClassOptions;
export const PROGRAMMES = initialMeta.programmes;
export const LEVEL_RANGE = initialMeta.levelRange;
export const EDUCATION_LABEL = initialMeta.educationLabel;

export function schoolInitials(value: string): string {
  const letters = value
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w) && !['of', 'the', 'and'].includes(w.toLowerCase()))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
  return letters || 'S';
}

export const phoneHref = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
export const whatsappHref = (p: string) => `https://wa.me/${p.replace(/\D/g, '')}`;
