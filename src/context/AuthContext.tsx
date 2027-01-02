import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase, supabaseSessionKey } from '../lib/supabase';
import { isOffline } from '../lib/offline/net';
import { waitingSheets } from '../lib/offline/outbox';
import { clearStored } from '../lib/offline/readStore';
import { forgetSession } from '../lib/offline/session';
import { unregisterPush } from '../lib/push';
import { persistAndApplyTheme, updateDocumentMeta } from '../lib/brand';
import { clearAllCache } from '../lib/cache';
import {
  SCHOOL_SLUG,
  clearCachedSchoolIdentity,
  deriveSchoolMeta,
  getCurrentHostname,
  getEnvFallbackIdentity,
  identityFromSchoolRow,
  loadCachedSchoolIdentity,
  registerSchoolWorkspaceWithDomain,
  saveCachedSchoolIdentity,
  type DerivedSchoolMeta,
  type PublicSchoolIdentity,
} from '../lib/school';
import {
  clearCachedSubscription,
  readCachedSubscription,
  writeCachedSubscription,
  type MySchoolSubscription,
} from '../lib/subscriptions';
import type {
  AcademicSession,
  NotificationRecord,
  Profile,
  School,
  SchoolMembership,
  SchoolSettings,
  SchoolThemeConfig,
  Term,
} from '../types/database';

export interface SchoolBootstrapStatus {
  hasSchool: boolean;
  schoolCount: number;
  resolutionFailed: boolean;
  schoolId: string | null;
  schoolName: string | null;
  slug: string | null;
  domain: string | null;
  onboardingCompleted: boolean;
  school?: PublicSchoolIdentity | null;
  theme?: SchoolThemeConfig | null;
}

interface AuthContextValue {
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  bootstrapStatus: SchoolBootstrapStatus;
  schoolIdentity: PublicSchoolIdentity;
  schoolMeta: DerivedSchoolMeta;
  memberships: SchoolMembership[];
  activeMembership: SchoolMembership | null;
  activeSchool: School | null;
  settings: SchoolSettings | null;
  currentAcademicSession: AcademicSession | null;
  currentTerm: Term | null;
  notifications: NotificationRecord[];
  unreadCount: number;
  subscription: MySchoolSubscription | null;
  isPlatformAdmin: boolean;
  /** True while the user is in a password-recovery session or must replace a temporary password. */
  isRecovering: boolean;
  requirePasswordChange: () => void;
  clearRecovery: () => void;
  /** Set when the account/workspace could not be loaded (e.g. network failure). */
  loadError: string | null;
  switchSchool: (schoolId: string) => void;
  refreshBootstrap: () => Promise<SchoolBootstrapStatus>;
  refreshSubscription: (schoolId?: string, force?: boolean) => Promise<MySchoolSubscription | null>;
  refreshWorkspace: () => Promise<void>;
  signOut: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const initialCachedIdentity = loadCachedSchoolIdentity();

const DEFAULT_BOOTSTRAP: SchoolBootstrapStatus = {
  hasSchool: Boolean(initialCachedIdentity?.id),
  schoolCount: initialCachedIdentity?.id ? 1 : 0,
  resolutionFailed: false,
  schoolId: initialCachedIdentity?.id || null,
  schoolName: initialCachedIdentity?.name || null,
  slug: initialCachedIdentity?.slug || null,
  domain: initialCachedIdentity?.domain || null,
  onboardingCompleted: Boolean(initialCachedIdentity?.onboardingCompleted),
  school: initialCachedIdentity,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<SchoolBootstrapStatus>(DEFAULT_BOOTSTRAP);
  const [memberships, setMemberships] = useState<SchoolMembership[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [currentAcademicSession, setCurrentAcademicSession] = useState<AcademicSession | null>(null);
  const [currentTerm, setCurrentTerm] = useState<Term | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [subscription, setSubscription] = useState<MySchoolSubscription | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [isRecovering, setIsRecovering] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const selectedSchoolRef = useRef<string | null>(null);
  const loadedUserIdRef = useRef<string | null>(null);
  const updateSelectedSchool = (id: string | null) => {
    selectedSchoolRef.current = id;
    setSelectedSchoolId(id);
  };

  const refreshBootstrap = useCallback(async (): Promise<SchoolBootstrapStatus> => {
    if (!supabase) return DEFAULT_BOOTSTRAP;
    try {
      const hostname = getCurrentHostname();
      let { data, error } = await supabase.rpc('get_school_bootstrap_status', {
        p_slug: SCHOOL_SLUG || null,
        p_hostname: hostname || null,
      });

      // Fallback for databases still running the 0-arg get_school_bootstrap_status() signature
      if (error) {
        const legacyRes = await supabase.rpc('get_school_bootstrap_status');
        if (!legacyRes.error && legacyRes.data) {
          data = legacyRes.data;
          error = null;
        }
      }

      if (error || !data) {
        // Last resort: check get_setup_health so an existing school isn't mistaken for an empty DB
        const healthRes = await supabase.rpc('get_setup_health');
        const count = Number((healthRes.data as { school_count?: number } | null)?.school_count || 0);
        if (!healthRes.error && count > 0) {
          const recovered: SchoolBootstrapStatus = {
            ...DEFAULT_BOOTSTRAP,
            hasSchool: Boolean(DEFAULT_BOOTSTRAP.schoolId),
            schoolCount: count,
            resolutionFailed: !DEFAULT_BOOTSTRAP.schoolId,
          };
          setBootstrapStatus(recovered);
          return recovered;
        }
        return DEFAULT_BOOTSTRAP;
      }

      const raw = data as {
        has_school?: boolean;
        school_count?: number;
        resolution_failed?: boolean;
        school_id?: string | null;
        school_name?: string | null;
        slug?: string | null;
        domain?: string | null;
        onboarding_completed?: boolean;
        school?: Partial<School> | null;
        theme?: Partial<SchoolThemeConfig> | null;
      };

      const resolvedIdentity = raw.school
        ? identityFromSchoolRow(raw.school)
        : raw.has_school && raw.school_id
        ? identityFromSchoolRow({
            id: raw.school_id,
            name: raw.school_name || undefined,
            slug: raw.slug || undefined,
            domain: raw.domain || undefined,
            onboarding_completed: raw.onboarding_completed,
          })
        : null;

      if (resolvedIdentity) {
        saveCachedSchoolIdentity(resolvedIdentity, hostname, SCHOOL_SLUG);
        updateDocumentMeta(resolvedIdentity);
      } else if (raw.school_count === 0) {
        clearCachedSchoolIdentity(hostname, SCHOOL_SLUG);
      }

      const appliedTheme = raw.theme
        ? persistAndApplyTheme(raw.theme, hostname || raw.slug || SCHOOL_SLUG || raw.school_id)
        : null;

      const parsed: SchoolBootstrapStatus = {
        hasSchool: Boolean(raw.has_school),
        schoolCount: typeof raw.school_count === 'number' ? raw.school_count : raw.has_school ? 1 : 0,
        resolutionFailed: Boolean(raw.resolution_failed),
        schoolId: raw.school_id || null,
        schoolName: raw.school_name || null,
        slug: raw.slug || null,
        domain: raw.domain || null,
        onboardingCompleted: Boolean(raw.onboarding_completed),
        school: resolvedIdentity,
        theme: appliedTheme,
      };
      setBootstrapStatus(parsed);
      return parsed;
    } catch {
      return DEFAULT_BOOTSTRAP;
    }
  }, []);

  const loadSchoolContext = useCallback(async (schoolId: string) => {
    if (!supabase) return;
    const [settingsRes, sessionRes, termRes] = await Promise.all([
      supabase.from('school_settings').select('*').eq('school_id', schoolId).maybeSingle(),
      supabase
        .from('academic_sessions')
        .select('*')
        .eq('school_id', schoolId)
        .eq('is_current', true)
        .maybeSingle(),
      supabase
        .from('terms')
        .select('*')
        .eq('school_id', schoolId)
        .eq('is_current', true)
        .maybeSingle(),
    ]);
    if (settingsRes.data) {
      const sData = settingsRes.data as SchoolSettings;
      setSettings(sData);
      persistAndApplyTheme(
        {
          theme_preset: sData.theme_preset,
          brand_primary: sData.brand_primary,
          brand_accent: sData.brand_accent,
          font_pairing: sData.font_pairing,
          corner_style: sData.corner_style,
        },
        getCurrentHostname() || SCHOOL_SLUG || schoolId
      );
    }
    setCurrentAcademicSession((sessionRes.data as AcademicSession) || null);
    setCurrentTerm((termRes.data as Term) || null);
  }, []);

  const refreshSubscription = useCallback(
    async (schoolId?: string, force = false): Promise<MySchoolSubscription | null> => {
      const targetId = schoolId || selectedSchoolRef.current;
      if (!supabase || !targetId) {
        setSubscription(null);
        return null;
      }
      if (!force) {
        const cached = readCachedSubscription(targetId);
        if (cached) {
          setSubscription(cached);
          return cached;
        }
      }
      try {
        const { data, error } = await supabase.rpc('get_my_school_subscription', {
          p_school_id: targetId,
        });
        if (error || !data) {
          return null;
        }
        const parsed = data as MySchoolSubscription;
        setSubscription(parsed);
        writeCachedSubscription(targetId, parsed);
        return parsed;
      } catch {
        return null;
      }
    },
    []
  );

  const loadUserState = useCallback(
    async (activeUser: User | null) => {
      setLoadError(null);
      const latestBootstrap = await refreshBootstrap();

      if (!supabase || !activeUser) {
        loadedUserIdRef.current = null;
        setProfile(null);
        setMemberships([]);
        setSettings(null);
        setCurrentAcademicSession(null);
        setCurrentTerm(null);
        setNotifications([]);
        setSubscription(null);
        setIsPlatformAdmin(false);
        setLoading(false);
        return;
      }

      try {
        const [profileRes, memberRes, notifRes, platformAdminRes] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', activeUser.id).maybeSingle(),
          supabase
            .from('school_memberships')
            .select('*, school:schools(*)')
            .eq('user_id', activeUser.id),
          supabase
            .from('notifications')
            .select('*')
            .eq('user_id', activeUser.id)
            .order('created_at', { ascending: false })
            .limit(30),
          supabase.rpc('is_platform_admin'),
        ]);
        setIsPlatformAdmin(platformAdminRes.data === true);

        if (memberRes.error || profileRes.error) {
          setLoadError(
            memberRes.error?.message || profileRes.error?.message || 'Unable to load your account.'
          );
          return;
        }

        let resolvedMemberships = (memberRes.data as SchoolMembership[]) || [];

        const siteSchoolId = latestBootstrap.schoolId;
        if (siteSchoolId) {
          const siteMatches = resolvedMemberships.filter((m) => m.school_id === siteSchoolId);
          if (SCHOOL_SLUG || latestBootstrap.domain || siteMatches.length > 0) {
            resolvedMemberships = siteMatches;
          }
        } else if (latestBootstrap.resolutionFailed) {
          // This custom link/slug has no school yet — never expose another school's workspace here.
          resolvedMemberships = [];
        }

        const meta = activeUser.user_metadata as
          | {
              pending_school_name?: string;
              pending_school_type?: string;
              pending_state?: string;
              pending_phone?: string;
              pending_role?: 'teacher' | 'parent' | null;
              pending_theme?: Partial<SchoolThemeConfig> | null;
            }
          | undefined;

        if (resolvedMemberships.length === 0 && meta?.pending_school_name && !latestBootstrap.hasSchool) {
          const { schoolId: newSchoolId, error: rpcErr } = await registerSchoolWorkspaceWithDomain(supabase, {
            slug: SCHOOL_SLUG || null,
            domain: getCurrentHostname() || null,
            schoolName: meta.pending_school_name,
            schoolType: meta.pending_school_type || 'combined',
            state: meta.pending_state || 'Lagos',
            phone: meta.pending_phone || null,
          });
          if (!rpcErr) {
            if (newSchoolId && meta.pending_theme) {
              const applied = persistAndApplyTheme(
                meta.pending_theme,
                getCurrentHostname() || SCHOOL_SLUG || (newSchoolId as string)
              );
              await supabase
                .from('school_settings')
                .update({
                  theme_preset: applied.theme_preset,
                  brand_primary: applied.brand_primary,
                  brand_accent: applied.brand_accent,
                  font_pairing: applied.font_pairing,
                  corner_style: applied.corner_style,
                })
                .eq('school_id', newSchoolId as string);
            }
            await supabase.auth.updateUser({
              data: { pending_school_name: null, pending_school_type: null, pending_theme: null },
            });
            const postRegBootstrap = await refreshBootstrap();
            const recheck = await supabase
              .from('school_memberships')
              .select('*, school:schools(*)')
              .eq('user_id', activeUser.id);
            resolvedMemberships = (recheck.data as SchoolMembership[]) || [];
            if (postRegBootstrap.schoolId) {
              resolvedMemberships = resolvedMemberships.filter((m) => m.school_id === postRegBootstrap.schoolId);
            }
          }
        }

        setProfile((profileRes.data as Profile) || null);
        setMemberships(resolvedMemberships);
        setNotifications((notifRes.data as NotificationRecord[]) || []);

        const preferred =
          resolvedMemberships.find((m) => m.school_id === selectedSchoolRef.current) ||
          resolvedMemberships[0] ||
          null;

        loadedUserIdRef.current = activeUser.id;

        if (preferred) {
          updateSelectedSchool(preferred.school_id);
          if (preferred.school) {
            const idObj = identityFromSchoolRow(preferred.school);
            saveCachedSchoolIdentity(idObj, getCurrentHostname(), SCHOOL_SLUG);
            updateDocumentMeta(idObj);
          }
          if (preferred.status === 'active') {
            await Promise.all([
              refreshSubscription(preferred.school_id, true),
              loadSchoolContext(preferred.school_id),
            ]);
          } else {
            setSubscription(null);
            setSettings(null);
            setCurrentAcademicSession(null);
            setCurrentTerm(null);
          }
        }
      } finally {
        setLoading(false);
      }
    },
    [loadSchoolContext, refreshBootstrap, refreshSubscription]
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user?.user_metadata?.must_change_password === true) {
        setIsRecovering(true);
      }
      loadUserState(data.session?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'INITIAL_SESSION') return;

      // Signed out from another tab or by the school: leave nothing readable on the device.
      if (event === 'SIGNED_OUT') void clearStored();

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (event === 'PASSWORD_RECOVERY' || nextSession?.user?.user_metadata?.must_change_password === true) {
        setIsRecovering(true);
      }

      if (event === 'TOKEN_REFRESHED') {
        void refreshSubscription(undefined, true);
        return;
      }
      if (event === 'USER_UPDATED') return;
      if (event === 'SIGNED_IN' && nextSession?.user && loadedUserIdRef.current === nextSession.user.id) return;

      setTimeout(() => {
        if (!cancelled) void loadUserState(nextSession?.user ?? null);
      }, 0);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [loadUserState, refreshSubscription]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!supabase || !userId) return;
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const incoming = payload.new as NotificationRecord;
          setNotifications((prev) => [incoming, ...prev.slice(0, 29)]);
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [userId]);

  const activeMembership =
    memberships.find((m) => m.school_id === selectedSchoolId) || memberships[0] || null;
  const activeSchool = (activeMembership?.school as School) || null;
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const schoolIdentity = useMemo<PublicSchoolIdentity>(() => {
    if (activeSchool) return identityFromSchoolRow(activeSchool);
    if (bootstrapStatus.school) return bootstrapStatus.school;
    return loadCachedSchoolIdentity() || getEnvFallbackIdentity();
  }, [activeSchool, bootstrapStatus.school]);

  const schoolMeta = useMemo(() => deriveSchoolMeta(schoolIdentity), [schoolIdentity]);

  const switchSchool = (schoolId: string) => {
    updateSelectedSchool(schoolId);
    const target = memberships.find((m) => m.school_id === schoolId);
    if (target?.school) {
      const idObj = identityFromSchoolRow(target.school);
      saveCachedSchoolIdentity(idObj, getCurrentHostname(), SCHOOL_SLUG);
      updateDocumentMeta(idObj);
    }
    if (target?.status === 'active') {
      void refreshSubscription(schoolId, true);
      void loadSchoolContext(schoolId);
    }
  };

  const refreshWorkspace = async () => {
    await loadUserState(user);
  };

  const signOut = async () => {
    if (!supabase) return;
    const waiting = waitingSheets().filter((e) => e.userId === user?.id).length;
    if (
      waiting > 0 &&
      !window.confirm(
        `${waiting === 1 ? '1 thing you saved has' : `${waiting} things you saved have`} not been sent to the school yet. They stay on this device until you sign in here again. Sign out now?`
      )
    ) {
      return;
    }
    await unregisterPush();
    // Without internet the server cannot be told, but this device must still forget the sign-in.
    if (!isOffline()) await supabase.auth.signOut().catch(() => undefined);
    forgetSession(supabaseSessionKey);
    await clearStored();
    clearAllCache();
    clearCachedSubscription();
    setSession(null);
    setUser(null);
    setProfile(null);
    setMemberships([]);
    setSettings(null);
    setCurrentAcademicSession(null);
    setCurrentTerm(null);
    setNotifications([]);
    setSubscription(null);
    setIsPlatformAdmin(false);
    setIsRecovering(false);
    loadedUserIdRef.current = null;
    updateSelectedSchool(null);
    await refreshBootstrap();
  };

  const effectiveRecovering = isRecovering || Boolean(user?.user_metadata?.must_change_password);
  const requirePasswordChange = () => setIsRecovering(true);
  const clearRecovery = () => {
    setIsRecovering(false);
    setUser((prev) =>
      prev
        ? { ...prev, user_metadata: { ...prev.user_metadata, must_change_password: false } }
        : prev
    );
  };

  const markNotificationRead = async (id: string) => {
    if (!supabase) return;
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    await supabase.from('notifications').update({ is_read: true }).eq('id', id);
  };

  const markAllNotificationsRead = async () => {
    if (!supabase || !user) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false);
  };

  return (
    <AuthContext.Provider
      value={{
        loading,
        session,
        user,
        profile,
        bootstrapStatus,
        schoolIdentity,
        schoolMeta,
        memberships,
        activeMembership,
        activeSchool,
        settings,
        currentAcademicSession,
        currentTerm,
        notifications,
        unreadCount,
        subscription,
        isPlatformAdmin,
        isRecovering: effectiveRecovering,
        requirePasswordChange,
        clearRecovery,
        loadError,
        switchSchool,
        refreshBootstrap,
        refreshSubscription,
        refreshWorkspace,
        signOut,
        markNotificationRead,
        markAllNotificationsRead,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function useSchool(): { school: PublicSchoolIdentity; meta: DerivedSchoolMeta } {
  const { schoolIdentity, schoolMeta } = useAuth();
  return { school: schoolIdentity, meta: schoolMeta };
}

export function useOptionalSchool(): { school: PublicSchoolIdentity; meta: DerivedSchoolMeta } | null {
  const ctx = useContext(AuthContext);
  if (!ctx) return null;
  return { school: ctx.schoolIdentity, meta: ctx.schoolMeta };
}
