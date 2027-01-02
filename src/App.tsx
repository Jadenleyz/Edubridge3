import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Building2, Clock, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { AuthPortal } from './components/auth/AuthPortal';
import { ParentInviteScreen } from './components/auth/ParentInviteScreen';
import { ResetPasswordScreen } from './components/auth/ResetPasswordScreen';
import { FirstRunSchoolWizard } from './components/setup/FirstRunSchoolWizard';
import { TeacherInviteScreen } from './components/auth/TeacherInviteScreen';
import { SupabaseSetupWizard } from './components/setup/SupabaseSetupWizard';
import { AdmissionsPage } from './components/site/AdmissionsPage';
import { useAppSurface } from './components/layout/Band';
import { PublicSite, type SitePage } from './components/site/PublicSite';
import { NotificationPrompt } from './components/ui/NotificationPrompt';
import { PWAUpdatePrompt } from './components/ui/PWAUpdatePrompt';
import { SuspendedScreen } from './components/subscription/SubscriptionGate';
import { PlatformOwnerPage } from './components/platform/PlatformOwnerPage';
import { Fold } from './components/ui/Fold';
import { useNet } from './hooks/useOffline';
import { ToastProvider, useToast } from './components/ui/Toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { isSupabaseConfigured, requireSupabase } from './lib/supabase';
import { applyThemeConfig, persistAndApplyTheme, updateDocumentMeta } from './lib/brand';
import { pageLabel } from './lib/siteConfig';
import { SCHOOL_SLUG, getCurrentHostname, isEphemeralHost, registerSchoolWorkspaceWithDomain } from './lib/school';
import { DEFAULT_THEME, loadCachedTheme } from './lib/themes';
import { ThemePickerStudio } from './components/shared/ThemePickerStudio';
import type { SchoolMembership, SchoolThemeConfig } from './types/database';

const AdminDashboard = lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const TeacherDashboard = lazy(() =>
  import('./components/teacher/TeacherDashboard').then((m) => ({ default: m.TeacherDashboard }))
);
const ParentDashboard = lazy(() =>
  import('./components/parent/ParentDashboard').then((m) => ({ default: m.ParentDashboard }))
);

function LoadingScreen({ message = 'Loading workspace...' }: { message?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-4">
      <div className="h-9 w-9 animate-spin rounded-full border-3 border-slate-200 border-t-accent" />
      <p className="mt-3 text-sm text-slate-600">{message}</p>
    </div>
  );
}

function SiteNotSetUpScreen({
  title = "This site isn't set up yet",
  message,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
}: {
  title?: string;
  message: string;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  useAppSurface();
  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-brand">
          <Building2 className="h-6 w-6" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">{message}</p>
        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onPrimary}
            className="btn-main w-full"
          >
            {primaryLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              className="btn-plain w-full"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function PendingSchoolOnboarding({ onOpenAdmissions }: { onOpenAdmissions: () => void }) {
  useAppSurface();
  const { user, bootstrapStatus, schoolIdentity, refreshWorkspace, signOut } = useAuth();
  const { notify } = useToast();
  const [schoolName, setSchoolName] = useState(schoolIdentity.name);
  const [schoolType, setSchoolType] = useState<'primary' | 'secondary' | 'combined'>('combined');
  const [stateName, setStateName] = useState('Lagos');
  const [theme, setTheme] = useState<SchoolThemeConfig>(
    () => loadCachedTheme(getCurrentHostname() || SCHOOL_SLUG) || DEFAULT_THEME
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!bootstrapStatus.hasSchool) {
      applyThemeConfig(theme);
    }
  }, [bootstrapStatus.hasSchool, theme]);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const sb = requireSupabase();
      persistAndApplyTheme(theme, getCurrentHostname() || SCHOOL_SLUG);
      const { schoolId: newSchoolId, error } = await registerSchoolWorkspaceWithDomain(sb, {
        schoolName: schoolName.trim(),
        schoolType,
        state: stateName,
        slug: SCHOOL_SLUG || null,
        domain: getCurrentHostname() || null,
      });
      if (error) throw new Error(error.message);
      if (newSchoolId) {
        await sb
          .from('school_settings')
          .update({
            theme_preset: theme.theme_preset,
            brand_primary: theme.brand_primary,
            brand_accent: theme.brand_accent,
            font_pairing: theme.font_pairing,
            corner_style: theme.corner_style,
          })
          .eq('school_id', newSchoolId);
      }
      await refreshWorkspace();
      notify('success', 'School created', `${schoolName.trim()} is ready. Finish configuring your school details.`);
    } catch (err) {
      notify('error', 'Failed to create school', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (bootstrapStatus.hasSchool) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
        <div className="w-full max-w-md">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight">You cannot sign in yet</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            <span className="font-bold text-slate-900 [overflow-wrap:anywhere]">{user?.email}</span> is not on the list at{' '}
            {bootstrapStatus.schoolName || schoolIdentity.name}.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Apply for admission or visit the school office. They will let you in once you are approved.
          </p>

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                void signOut().then(onOpenAdmissions);
              }}
              className="btn-main w-full"
            >
              Apply for admission
            </button>
            <button
              type="button"
              onClick={signOut}
              className="btn-plain w-full"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-brand">
          <Building2 className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">Set up your school</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          You are signed in as <span className="font-bold text-slate-900 [overflow-wrap:anywhere]">{user?.email}</span>. You will be the
          head admin of this school.
        </p>
        {(() => {
          const host = getCurrentHostname();
          const label = host && !isEphemeralHost(host) ? host : SCHOOL_SLUG;
          return label ? (
            <p className="mt-3 rounded-xl bg-slate-100 p-4 text-sm">
              Web address: <span className="font-bold [overflow-wrap:anywhere]">{label}</span>
            </p>
          ) : null;
        })()}

        <form onSubmit={handleProvision} className="mt-5 space-y-3.5">
          <div>
            <label className="label">School name</label>
            <input
              type="text"
              required
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              
              className="field mt-1.5"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Level</label>
              <select
                value={schoolType}
                onChange={(e) => setSchoolType(e.target.value as 'primary' | 'secondary' | 'combined')}
                className="field mt-1.5"
              >
                <option value="combined">Combined</option>
                <option value="primary">Primary</option>
                <option value="secondary">Secondary</option>
              </select>
            </div>
            <div>
              <label className="label">State</label>
              <input
                type="text"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                className="field mt-1.5"
              />
            </div>
          </div>

          <Fold title="School colours" detail="You can also do this later">
            <ThemePickerStudio value={theme} onChange={setTheme} schoolName={schoolName || schoolIdentity.name} />
          </Fold>

          <button
            type="submit"
            disabled={busy}
            className="btn-main w-full"
          >
            {busy ? 'Setting up...' : 'Continue'}
          </button>
        </form>

        <button
          type="button"
          onClick={signOut}
          className="btn-plain w-full"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}

function MembershipStatusGate({ membership }: { membership: SchoolMembership }) {
  useAppSurface();
  const { user, refreshWorkspace, signOut } = useAuth();
  const { notify } = useToast();
  const [checking, setChecking] = useState(false);

  const isPending = membership.status === 'pending';
  const roleTitle =
    membership.role === 'teacher'
      ? 'Teacher'
      : membership.role === 'parent'
      ? 'Parent'
      : membership.role.replace('_', ' ');

  const handleRecheck = async () => {
    setChecking(true);
    await refreshWorkspace();
    setChecking(false);
    notify('info', 'Checked', 'The app opens here as soon as the school lets you in.');
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md">
        <div
          className={`flex h-12 w-12 items-center justify-center rounded-xl ${
            isPending ? 'bg-amber-50 text-amber-600' : 'bg-red-50 text-red-600'
          }`}
        >
          {isPending ? <Clock className="h-6 w-6" /> : <ShieldAlert className="h-6 w-6" />}
        </div>

        <h1 className="mt-4 text-2xl font-bold tracking-tight">
          {isPending ? 'Waiting for the school to let you in' : 'You cannot sign in now'}
        </h1>

        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {isPending ? (
            <>
              {membership.school?.name || 'The school'} has your details. You signed up as a {roleTitle.toLowerCase()}. The app opens
              as soon as the school office lets you in.
            </>
          ) : (
            <>
              {membership.school?.name || 'The school'} has turned off your account. Call the school office if this is a mistake.
            </>
          )}
        </p>

        <div className="mt-4 text-sm text-slate-600">
          Signed in as <span className="font-bold text-slate-900 [overflow-wrap:anywhere]">{user?.email}</span>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          {isPending && (
            <button
              type="button"
              onClick={handleRecheck}
              disabled={checking}
              className="btn-main w-full"
            >
              <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Checking...' : 'Check again'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={signOut}
            className="btn-plain w-full"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

function LoadFailedScreen({ message }: { message: string }) {
  useAppSurface();
  const { refreshWorkspace, signOut } = useAuth();
  const [busy, setBusy] = useState(false);

  const retry = async () => {
    setBusy(true);
    await refreshWorkspace();
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">Your account did not load</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Check your network and try again.
        </p>
        <p className="mt-2 break-words text-sm text-slate-500">{message}</p>
        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={retry}
            disabled={busy}
            className="btn-main w-full"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            <span>{busy ? 'Retrying...' : 'Try again'}</span>
          </button>
          <button
            type="button"
            onClick={signOut}
            className="btn-plain w-full"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

function OfflineFallbackScreen({ schoolName, onRetry }: { schoolName: string; onRetry?: () => void }) {
  useAppSurface();
  const handleRetry = () => {
    if (onRetry) onRetry();
    else window.location.reload();
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
          <WifiOff className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">You&apos;re offline</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Turn on your data or Wi-Fi to open {schoolName}. Sign in once with internet, and the app will open without it after that.
        </p>
        <button
          type="button"
          onClick={handleRetry}
          className="btn-main w-full"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Try again</span>
        </button>
      </div>
    </div>
  );
}

type PublicView = SitePage | 'portal' | 'setup' | 'platform';

/** The public website for people who are signed in; for them '/' opens their dashboard. */
const SITE_PATH = '/site';
const PORTAL_PATH = '/portal';
const SETUP_PATH = '/setup';
const PLATFORM_PATH = '/platform';

const SITE_PATHS: Record<Exclude<SitePage, 'home'>, string> = {
  about: '/about',
  classes: '/classes',
  admissions: '/admissions',
  apply: '/admissions/apply',
  track: '/admissions/track',
  life: '/life',
  news: '/news',
  contact: '/contact',
};

const isSitePage = (view: PublicView): view is SitePage => view === 'home' || view in SITE_PATHS;

const getPublicViewFromLocation = (): PublicView => {
  const p = window.location.pathname.replace(/\/+$/, '');
  if (p === PORTAL_PATH) return 'portal';
  // Links shared before the website had separate pages.
  if (p === SITE_PATHS.admissions && window.location.search.includes('track=1')) return 'track';
  if (p === SETUP_PATH) return 'setup';
  if (p === PLATFORM_PATH) return 'platform';
  const page = (Object.keys(SITE_PATHS) as Array<keyof typeof SITE_PATHS>).find((k) => SITE_PATHS[k] === p);
  return page || 'home';
};

function AppRouter() {
  const {
    loading,
    user,
    bootstrapStatus,
    schoolIdentity,
    schoolMeta,
    activeSchool,
    activeMembership,
    subscription,
    isPlatformAdmin,
    isRecovering,
    clearRecovery,
    loadError,
  } = useAuth();
  const { online: isOnline } = useNet();
  const [bootedOffline, setBootedOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [publicView, setPublicView] = useState<PublicView>(getPublicViewFromLocation);

  // For people who are signed in, '/' and '/admissions' open their dashboard (notifications link there),
  // so they only see the website after opening it at /site.
  const [browsingSite, setBrowsingSite] = useState(() => window.location.pathname.replace(/\/+$/, '') === SITE_PATH);
  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const t = new URLSearchParams(window.location.search).get('parent_invite');
    return t && t.trim() ? t.trim() : null;
  });

  const [teacherToken, setTeacherToken] = useState(() => new URLSearchParams(window.location.search).get('teacher_invite'));

  useEffect(() => {
    updateDocumentMeta(schoolIdentity);
    // Each website page gets its own title in the browser tab and history.
    if ((!user || browsingSite) && isSitePage(publicView) && publicView !== 'home') {
      const page = publicView === 'apply' || publicView === 'track' ? 'admissions' : publicView;
      document.title = `${pageLabel(schoolIdentity.site, page)} | ${schoolIdentity.name}`;
    }
  }, [schoolIdentity, publicView, user, browsingSite]);

  useEffect(() => {
    if (isOnline && bootedOffline) {
      setBootedOffline(false);
    }
  }, [isOnline, bootedOffline]);

  useEffect(() => {
    const onPop = () => {
      setPublicView(getPublicViewFromLocation());
      if (window.location.pathname.replace(/\/+$/, '') === SITE_PATH) setBrowsingSite(true);
      else if (['/', PORTAL_PATH].includes(window.location.pathname)) setBrowsingSite(false);
      const t = new URLSearchParams(window.location.search).get('parent_invite');
      setInviteToken(t && t.trim() ? t.trim() : null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const [portalSetupMode, setPortalSetupMode] = useState<'login' | 'setup'>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('setup') === '1'
      ? 'setup'
      : 'login'
  );

  const openPortal = useCallback((mode: 'login' | 'setup' = 'login') => {
    const target = mode === 'setup' ? `${PORTAL_PATH}?setup=1` : PORTAL_PATH;
    window.history.pushState({}, '', target);
    setPortalSetupMode(mode);
    setBrowsingSite(false);
    setPublicView('portal');
    window.scrollTo(0, 0);
  }, []);

  const openSitePage = useCallback(
    (page: SitePage) => {
      const target = page === 'home' ? (browsingSite ? SITE_PATH : '/') : SITE_PATHS[page];
      if (window.location.pathname !== target) window.history.pushState({}, '', target);
      setPublicView(page);
    },
    [browsingSite]
  );

  const openSetup = useCallback(() => {
    window.history.pushState({}, '', SETUP_PATH);
    setPublicView('setup');
    window.scrollTo(0, 0);
  }, []);

  const openHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setPublicView('home');
    window.scrollTo(0, 0);
  }, []);

  // People who are signed in carry on with what this device has kept.
  if (!isOnline && !loading && (loadError || (bootedOffline && !user))) {
    return (
      <OfflineFallbackScreen
        schoolName={schoolIdentity.name}
        onRetry={() => {
          if (navigator.onLine) {
            setBootedOffline(false);
            window.location.reload();
          }
        }}
      />
    );
  }

  if (publicView === 'setup') {
    return <SupabaseSetupWizard onBack={openHome} />;
  }

  if (!isSupabaseConfigured) {
    return (
      <SiteNotSetUpScreen
        title="Missing environment variables"
        message="Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your hosting environment and redeploy, or open the setup guide below to verify your Supabase project."
        primaryLabel="Open Setup Guide"
        onPrimary={openSetup}
      />
    );
  }

  if (loading) {
    return <LoadingScreen message="Loading..." />;
  }

  // Password-setup / recovery links land directly on ResetPasswordScreen even when targeting /platform.
  if (user && isRecovering) {
    return <ResetPasswordScreen onDone={clearRecovery} />;
  }

  if (teacherToken) {
    return (
      <TeacherInviteScreen
        token={teacherToken}
        onDone={() => {
          setTeacherToken(null);
          openPortal();
        }}
      />
    );
  }

  // Parent invitation links (?parent_invite=TOKEN) open the dedicated sign-up screen.
  if (inviteToken) {
    return (
      <ParentInviteScreen
        token={inviteToken}
        onDone={() => {
          setInviteToken(null);
          setPublicView('home');
        }}
        onOpenPortal={() => {
          setInviteToken(null);
          openPortal();
        }}
      />
    );
  }

  // Platform owner page: shows setup + sign-in when signed out, 404 for non-admins, console for platform_admins.
  if (publicView === 'platform') {
    return <PlatformOwnerPage onBack={openHome} />;
  }

  const publicSite = (
    <PublicSite
      school={schoolIdentity}
      meta={schoolMeta}
      page={isSitePage(publicView) ? publicView : 'home'}
      onNavigate={openSitePage}
      onOpenPortal={() => openPortal('login')}
      renderForm={(tab) => (
        <AdmissionsPage tab={tab} onTabChange={openSitePage} onBack={() => openSitePage('admissions')} onOpenPortal={() => openPortal('login')} />
      )}
    />
  );

  if (user && activeMembership && browsingSite && isSitePage(publicView)) return publicSite;

  if (!user) {
    if (bootstrapStatus.resolutionFailed && publicView !== 'portal') {
      const host = getCurrentHostname();
      return (
        <SiteNotSetUpScreen
          title="Set up your school"
          message={`There is no school at ${host || SCHOOL_SLUG || 'this address'} yet.`}
          primaryLabel="Start"
          onPrimary={() => openPortal('setup')}
          secondaryLabel="I already have an account"
          onSecondary={() => openPortal('login')}
        />
      );
    }
    if (publicView === 'portal') {
      return (
        <AuthPortal
          initialMode={portalSetupMode}
          onBack={openHome}
          onOpenAdmissions={() => openSitePage('apply')}
        />
      );
    }
    if (publicView === 'apply' || publicView === 'track') return publicSite;
    if (!bootstrapStatus.hasSchool && bootstrapStatus.schoolCount === 0) {
      return (
        <SiteNotSetUpScreen
          message="Your backend is connected and ready. Start setup to create your school administrator account and brand this site."
          primaryLabel="Start Setup"
          onPrimary={() => openPortal('setup')}
          secondaryLabel="Sign In"
          onSecondary={() => openPortal('login')}
        />
      );
    }
    return publicSite;
  }

  if (loadError) {
    return <LoadFailedScreen message={loadError} />;
  }

  if (!activeMembership) {
    return <PendingSchoolOnboarding onOpenAdmissions={() => openSitePage('apply')} />;
  }

  if (activeMembership.status !== 'active') {
    return <MembershipStatusGate membership={activeMembership} />;
  }

  // Launch the 3-step "Set up your school" wizard for the first admin until onboarding is completed
  if (
    activeSchool &&
    activeSchool.onboarding_completed === false &&
    (activeMembership.role === 'super_admin' || activeMembership.role === 'school_admin')
  ) {
    return <FirstRunSchoolWizard />;
  }

  // Block suspended schools on the frontend (DB RLS enforces the real gate).
  // Platform admins and the public school website remain accessible in every status.
  if (subscription?.status === 'suspended' && !isPlatformAdmin) {
    return <SuspendedScreen />;
  }

  return (
    <Suspense fallback={<LoadingScreen message="Loading..." />}>
      {(activeMembership.role === 'super_admin' ||
        activeMembership.role === 'school_admin' ||
        activeMembership.role === 'sub_admin') && <AdminDashboard />}
      {activeMembership.role === 'teacher' && <TeacherDashboard />}
      {activeMembership.role === 'parent' && <ParentDashboard />}
    </Suspense>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppRouter />
        <NotificationPrompt />
        <PWAUpdatePrompt />
      </AuthProvider>
    </ToastProvider>
  );
}
