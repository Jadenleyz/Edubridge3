import { EditMyName } from '../shared/EditMyName';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  HelpCircle,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ChevronRight,
} from 'lucide-react';
import { Chips } from '../ui/Chips';
import { textLink } from '../ui/buttons';
import { useAuth } from '../../context/AuthContext';
import { useAdminReminders } from '../../hooks/useAdminReminders';
import type { AttentionItem } from '../../lib/attention';
import { formatDateTime } from '../../lib/formatters';
import type { HelpRole } from '../../lib/helpContent';
import { PageTip } from '../help/PageTip';
import { HelpCenter } from '../help/HelpCenter';
import { Avatar } from '../ui/Primitives';
import { SchoolMark } from '../ui/SchoolMark';
import { InstallAppButton, InstallBanner } from '../ui/InstallApp';
import { SubscriptionBanner } from '../subscription/SubscriptionGate';
import { useToast } from '../ui/Toast';
import { openSearch } from '../../lib/openSearch';
import { BandContext, useAppSurface, type BandSlots } from './Band';
import { OfflineStrip } from '../ui/OfflineStrip';
import { VoiceFieldButton } from '../ui/VoiceFieldButton';

export interface RemindersConfig {
  items: AttentionItem[];
  hiddenCount: number;
  loading?: boolean;
  refresh?: () => void | Promise<void>;
  snooze: (key: string, days: 1 | 7) => void;
  dismiss: (key: string) => void;
  resetHidden: () => void;
  onSelectItem?: (item: AttentionItem) => void;
}

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group?: string;
  badge?: string;
  onClick?: () => void;
}

const NOTIFICATION_PATH_ALIASES: Record<string, string[]> = {
  dashboard: ['overview'],
  home: ['overview'],
  overview: ['overview'],
  fee: ['fees'],
  fees: ['fees'],
  payment: ['fees'],
  payments: ['fees'],
  attendance: ['attendance'],
  result: ['class-results', 'academics'],
  results: ['class-results', 'academics'],
  academic: ['academics'],
  academics: ['academics'],
  exam: ['academics'],
  exams: ['academics'],
  report: ['reports', 'academics'],
  reports: ['reports', 'academics'],
  'class-results': ['class-results', 'academics'],
  lesson: ['lessons'],
  lessons: ['lessons'],
  'lesson-plan': ['lessons'],
  'lesson-plans': ['lessons'],
  'lesson-notes': ['lessons'],
  assignment: ['assignments'],
  assignments: ['assignments'],
  homework: ['assignments'],
  timetable: ['timetable'],
  schedule: ['timetable'],
  class: ['classes'],
  classes: ['classes'],
  approval: ['approvals'],
  approvals: ['approvals'],
  admission: ['admissions'],
  admissions: ['admissions'],
  student: ['students', 'children'],
  students: ['students', 'children'],
  children: ['children'],
  teacher: ['teachers'],
  teachers: ['teachers'],
  parent: ['parents'],
  parents: ['parents'],
  communication: ['communication'],
  message: ['communication'],
  messages: ['communication'],
  announcement: ['communication'],
  announcements: ['communication'],
  calendar: ['calendar'],
  event: ['calendar'],
  events: ['calendar'],
  setting: ['settings'],
  settings: ['settings'],
  setup: ['setup-guide', 'settings'],
  'setup-guide': ['setup-guide', 'settings'],
};

function resolveNotificationTab(
  notification: { link_path?: string | null; title?: string | null; message?: string | null },
  navItems: NavItem[]
): string | null {
  const validIds = new Set(navItems.map((item) => item.id));
  const pick = (candidates: string[] | undefined): string | null => {
    if (!candidates) return null;
    for (const id of candidates) {
      if (validIds.has(id)) return id;
    }
    return null;
  };

  if (notification.link_path) {
    const cleaned = notification.link_path
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\/[^/]+/, '')
      .replace(/^\/?portal/, '')
      .split('?')[0]
      .replace(/^#?\/+/, '')
      .split('/')[0];
    if (cleaned) {
      if (validIds.has(cleaned)) return cleaned;
      const aliased = pick(NOTIFICATION_PATH_ALIASES[cleaned]);
      if (aliased) return aliased;
    }
  }

  const haystack = `${notification.title || ''} ${notification.message || ''}`.toLowerCase();
  if (/(fee|payment|invoice|receipt|tuition|proof)/.test(haystack)) return pick(['fees', 'overview']);
  if (/(attendance|absent|late|roll call)/.test(haystack)) return pick(['attendance']);
  if (/(lesson note|lesson plan)/.test(haystack)) return pick(['lessons']);
  if (/(assignment|homework|submission)/.test(haystack)) return pick(['assignments']);
  if (/(result|report card|grade|score|exam)/.test(haystack)) return pick(['academics', 'class-results']);
  if (/(timetable|period|schedule)/.test(haystack)) return pick(['timetable']);
  if (/(admission|applicant|enrol)/.test(haystack)) return pick(['admissions']);
  if (/(approval|pending link|link request)/.test(haystack)) return pick(['approvals']);
  if (/(message|announcement|notice)/.test(haystack)) return pick(['communication']);
  if (/(calendar|holiday|event)/.test(haystack)) return pick(['calendar']);
  return null;
}

export function AppShell({
  navItems,
  activeTab,
  onSelectTab,
  mobileBottomTabs,
  roleLabel,
  helpRole,
  headerExtra,
  remindersConfig,
  children,
}: {
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  mobileBottomTabs?: NavItem[];
  roleLabel: string;
  /** Role used to filter Help Center articles. Derived from activeMembership if omitted. */
  helpRole?: HelpRole;
  /** Optional controls shown in the top bar, next to notifications (e.g. global search). */
  headerExtra?: React.ReactNode;
  /** Optional role-specific reminders shown in the bell dropdown Reminders tab. */
  remindersConfig?: RemindersConfig;
  children: React.ReactNode;
}) {
  const {
    user,
    profile,
    activeSchool,
    activeMembership,
    settings,
    schoolIdentity,
    memberships,
    currentAcademicSession,
    currentTerm,
    notifications,
    unreadCount,
    subscription,
    switchSchool,
    signOut,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAuth();
  const { notify } = useToast();
  useAppSurface();
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);
  const [bandSlot, setBandSlot] = useState<HTMLElement | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
  const [back, setBackState] = useState<(() => void) | null>(null);
  const setBack = useCallback((next: (() => void) | null) => setBackState(() => next), []);
  const slots = useMemo<BandSlots>(
    () => ({ title: titleSlot, band: bandSlot, actions: actionsSlot, bar: barSlot, setBack }),
    [titleSlot, bandSlot, actionsSlot, barSlot, setBack]
  );
  const isGraceReadOnly = subscription?.status === 'grace';
  const isAdmin =
    activeMembership?.role === 'super_admin' ||
    activeMembership?.role === 'school_admin' ||
    activeMembership?.role === 'sub_admin';

  const adminReminders = useAdminReminders({
    schoolId: activeSchool?.id,
    userId: user?.id,
    currencySymbol: settings?.currency_symbol || '₦',
    enabled: isAdmin && !remindersConfig,
  });

  const showRemindersTab = Boolean(remindersConfig) || isAdmin;
  const reminders = remindersConfig ? remindersConfig.items : adminReminders.reminders;
  const hiddenRemindersCount = remindersConfig ? remindersConfig.hiddenCount : adminReminders.hiddenCount;
  const remindersLoading = remindersConfig ? Boolean(remindersConfig.loading) : adminReminders.loading;
  const refreshReminders = remindersConfig ? remindersConfig.refresh : adminReminders.refresh;
  const snoozeReminder = remindersConfig ? remindersConfig.snooze : adminReminders.snooze;
  const dismissReminder = remindersConfig ? remindersConfig.dismiss : adminReminders.dismiss;
  const resetHiddenReminders = remindersConfig ? remindersConfig.resetHidden : adminReminders.resetHidden;
  const onSelectReminder = remindersConfig?.onSelectItem;

  const badgeCount = unreadCount + (showRemindersTab ? reminders.length : 0);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [bellTab, setBellTab] = useState<'notifications' | 'reminders'>('notifications');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpArticleId, setHelpArticleId] = useState<string | null>(null);

  const resolvedHelpRole: HelpRole =
    helpRole ||
    (activeMembership?.role === 'teacher'
      ? 'teacher'
      : activeMembership?.role === 'parent'
      ? 'parent'
      : 'admin');

  // Listen for global help requests from PageHeader, EmptyState, and CommandLauncher
  useEffect(() => {
    const onOpenHelp = (event: Event) => {
      const detail = (event as CustomEvent<{ helpId?: string }>).detail;
      setHelpArticleId(detail?.helpId || null);
      setHelpOpen(true);
    };
    window.addEventListener('edubridge:open-help', onOpenHelp);
    return () => window.removeEventListener('edubridge:open-help', onOpenHelp);
  }, []);

  // Start each page at the top instead of keeping the previous page's scroll position.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab]);

  // Close the phone menu on Escape, and keep the page behind it still.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  const termMissing = !currentAcademicSession || !currentTerm;
  const termFixTab = navItems.some((i) => i.id === 'settings') && navItems.some((i) => i.id === 'academics') ? 'academics' : null;

  const groupedItems = useMemo(() => {
    const groups = new Map<string, NavItem[]>();
    navItems.forEach((item) => {
      const group = item.group || '';
      groups.set(group, [...(groups.get(group) || []), item]);
    });
    return [...groups.entries()];
  }, [navItems]);

  const visibleBottomTabs = useMemo(
    () => (mobileBottomTabs || []).slice(0, 4),
    [mobileBottomTabs]
  );

  const handleNavClick = (item: NavItem) => {
    if (item.onClick) {
      item.onClick();
    } else if (back && item.id === activeTab) {
      back();
    } else {
      onSelectTab(item.id);
    }
    setMobileMenuOpen(false);
  };

  const schoolName = activeSchool?.name || schoolIdentity.name;
  const logoUrl = activeSchool?.logo_url || schoolIdentity.logoUrl;
  const homeTab = navItems[0];
  const onHome = activeTab === homeTab?.id;
  const currentLabel = navItems.find((item) => item.id === activeTab)?.label || '';
  const inMenu = mobileMenuOpen || !visibleBottomTabs.some((t) => t.id === activeTab);

  const schoolSwitcher = memberships.length > 1 && (
    <label className="relative block">
      <span className="sr-only">Switch school</span>
      <select
        value={activeSchool?.id || ''}
        onChange={(e) => switchSchool(e.target.value)}
        className="min-h-[44px] w-full appearance-none rounded-xl border border-slate-300 bg-white pl-3 pr-9 text-sm font-semibold text-slate-900"
      >
        {memberships.map((m) => (
          <option key={m.id} value={m.school_id}>{m.school?.name || m.school_id}</option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600" />
    </label>
  );

  const openHelp = () => {
    setHelpArticleId(null);
    setMobileMenuOpen(false);
    setHelpOpen(true);
  };

  const renderSidebarNav = (compact: boolean) => (
    <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Primary navigation">
      {groupedItems.map(([group, items]) => (
        <section key={group || 'home'} className="mb-2">
          {!compact && group && <p className="px-3 pb-1 pt-2 text-xs text-white/75">{group}</p>}
          {items.map((item) => {
            const Icon = item.icon;
            const active = !item.onClick && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={`nav-${item.id}`}
                onClick={() => handleNavClick(item)}
                title={compact ? item.label : undefined}
                aria-label={compact ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors ${
                  active ? 'bg-white font-bold text-brand' : 'font-medium text-white hover:bg-white/10'
                } ${compact ? 'justify-center px-2' : ''}`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {!compact && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                {!compact && item.badge && (
                  <span className={`shrink-0 text-xs font-bold ${active ? '' : 'text-white/80'}`}>{item.badge}</span>
                )}
              </button>
            );
          })}
        </section>
      ))}
    </nav>
  );

  const tileCls =
    'flex min-h-[78px] flex-col items-start justify-between gap-2 rounded-xl bg-slate-100 p-3 text-left text-sm font-semibold leading-tight text-slate-900 transition-colors hover:bg-slate-200';

  return (
    <BandContext.Provider value={slots}>
    <div className="min-h-[100dvh] bg-white lg:flex">
      {/* Computer: side menu on the school's colour */}
      <aside className={`no-print sticky top-0 hidden h-[100dvh] shrink-0 flex-col bg-brand text-white transition-[width] duration-200 lg:flex ${sidebarCollapsed ? 'w-[76px]' : 'w-[250px]'}`}>
        <div className={`flex min-h-[84px] shrink-0 items-center ${sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-5'}`}>
          <SchoolMark size="md" name={schoolName} logoUrl={logoUrl} />
          {!sidebarCollapsed && <p className="line-clamp-2 min-w-0 flex-1 font-display text-base font-bold leading-tight">{schoolName}</p>}
        </div>
        {!sidebarCollapsed && schoolSwitcher && <div className="px-4 pb-3">{schoolSwitcher}</div>}

        {renderSidebarNav(sidebarCollapsed)}

        <div className="shrink-0 space-y-1 border-t border-white/15 p-3">
          <div className={`flex items-center py-1 ${sidebarCollapsed ? 'justify-center' : 'gap-2.5 pl-1'}`}>
            <Avatar name={profile?.full_name || 'User'} src={profile?.avatar_url} size="sm" />
            {!sidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{profile?.full_name || 'Account'}</p>
                <p className="truncate text-xs text-white/75">{roleLabel}</p>
              </div>
            )}
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Make the menu smaller"
                aria-label="Make the menu smaller"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/10"
              >
                <PanelLeftClose className="h-5 w-5" />
              </button>
            )}
          </div>
          <InstallAppButton compact={sidebarCollapsed} />
          <button
            type="button"
            onClick={signOut}
            title={sidebarCollapsed ? 'Sign out' : undefined}
            aria-label="Sign out"
            className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-white hover:bg-white/10 ${sidebarCollapsed ? 'justify-center px-2' : ''}`}
          >
            <LogOut className="h-5 w-5" />
            {!sidebarCollapsed && <span>Sign out</span>}
          </button>
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title="Make the menu wider"
              aria-label="Make the menu wider"
              className="flex min-h-[44px] w-full items-center justify-center rounded-xl text-white hover:bg-white/10"
            >
              <PanelLeftOpen className="h-5 w-5" />
            </button>
          )}
        </div>
      </aside>

      {/* Phone: the Menu page. The bottom bar stays in place under it. */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-x-0 top-0 z-40 overflow-y-auto overscroll-contain bg-white lg:hidden"
          style={{ bottom: 'calc(65px + env(safe-area-inset-bottom))' }}
          role="dialog"
          aria-label="Menu"
        >
          <div className="space-y-4 bg-brand px-5 pb-5 pt-[calc(16px+env(safe-area-inset-top))] text-white">
            <div className="flex items-center gap-3">
              <Avatar name={profile?.full_name || 'User'} src={profile?.avatar_url} size="md" tone="accent" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-lg font-bold leading-tight">{profile?.full_name || 'Account'}</p>
                <p className="truncate text-sm text-white/80">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={signOut}
                className="min-h-[44px] shrink-0 rounded-xl border border-white/60 px-4 text-sm font-bold hover:bg-white/10"
              >
                Sign out
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                openSearch();
              }}
              className="flex min-h-[50px] w-full items-center gap-3 rounded-xl bg-white px-4 text-left text-base text-slate-600"
            >
              <Search className="h-5 w-5 shrink-0 text-slate-700" />
              {isAdmin ? 'Find a page or a student' : 'Find a page'}
            </button>
            {schoolSwitcher}
          </div>

          <nav className="space-y-6 px-5 py-5" aria-label="All pages">
            {groupedItems.map(([group, items]) => {
              const tiles = items.filter((item) => item !== homeTab);
              if (tiles.length === 0) return null;
              const columns = tiles.length === 2 || tiles.length === 4 ? 'grid-cols-2' : 'grid-cols-3';
              return (
                <section key={group || 'home'}>
                  {group && <h2 className="mb-2.5 text-base font-bold">{group}</h2>}
                  <div className={`grid gap-2 ${columns}`}>
                    {tiles.map((item) => {
                      const Icon = item.icon;
                      const active = !item.onClick && activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-tour={`nav-${item.id}`}
                          onClick={() => handleNavClick(item)}
                          aria-current={active ? 'page' : undefined}
                          className={`${tileCls} ${active ? 'ring-2 ring-inset ring-brand' : ''}`}
                        >
                          <Icon className="h-5 w-5 text-brand" />
                          <span>
                            {item.label}
                            {item.badge && <span className="ml-1.5 font-medium text-slate-600">{item.badge}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            <section className="space-y-2 border-t border-slate-200 pt-5">
              <button
                type="button"
                onClick={openHelp}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-xl bg-slate-100 px-4 text-left text-sm font-semibold hover:bg-slate-200"
              >
                <HelpCircle className="h-5 w-5 text-brand" />
                Help and guides
              </button>
              <InstallAppButton />
              <EditMyName />
            </section>
          </nav>
        </div>
      )}

      {/* Page */}
      <div className="flex min-h-[100dvh] min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 shrink-0 bg-brand pt-[env(safe-area-inset-top)] text-white lg:static lg:bg-white lg:pt-0 lg:text-slate-900">
          <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-1 pl-5 pr-3 lg:h-auto lg:min-h-[104px] lg:flex-wrap lg:gap-3 lg:px-10 lg:py-5">
            {onHome ? (
              <div className="flex min-w-0 flex-1 items-center gap-3 lg:hidden">
                <SchoolMark size="sm" name={schoolName} logoUrl={logoUrl} />
                <p className="truncate font-display text-base font-bold">{schoolName}</p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => (back ? back() : homeTab && onSelectTab(homeTab.id))}
                aria-label={back ? 'Back' : `Back to ${homeTab?.label || 'the start'}`}
                className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-white/10 lg:hidden"
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
            )}
            {back && (
              <button
                type="button"
                onClick={back}
                aria-label="Back"
                className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-brand text-brand hover:bg-slate-50 lg:flex"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <div className={`min-w-0 flex-1 lg:block ${onHome ? 'hidden' : ''}`}>
              <div ref={setTitleSlot} className="band-title min-w-0" />
              <p className="band-title-fallback truncate font-display text-xl font-bold lg:text-[32px]">{currentLabel}</p>
            </div>

            <div className="relative flex shrink-0 items-center gap-1 lg:flex-wrap lg:justify-end lg:gap-2.5">
              <div ref={setActionsSlot} className="hidden flex-wrap items-center justify-end gap-2.5 empty:hidden lg:flex" />
              <div ref={setBarSlot} className="bar-actions flex items-center gap-1 empty:hidden lg:hidden" />
              <div className="bar-search contents">{headerExtra}</div>
              <button
                type="button"
                data-tour="help-button"
                onClick={openHelp}
                aria-label="Help and guides"
                title="Help"
                className="hidden h-12 w-12 items-center justify-center rounded-xl border-2 border-brand bg-white text-brand hover:bg-slate-50 lg:flex"
              >
                <HelpCircle className="h-5 w-5" />
              </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !notifOpen;
                  setNotifOpen(nextOpen);
                  if (nextOpen && showRemindersTab && refreshReminders) void refreshReminders();
                }}
                className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-white/10 lg:h-12 lg:w-12 lg:border-2 lg:border-brand lg:text-brand lg:hover:bg-slate-50 ${
                  notifOpen ? 'bg-white/15 lg:bg-slate-100' : ''
                }`}
                aria-label={`Notifications${badgeCount > 0 ? `, ${badgeCount} unread` : ''}`}
                aria-expanded={notifOpen}
              >
                <Bell className="h-[22px] w-[22px] lg:h-5 lg:w-5" />
                {badgeCount > 0 && (
                  <span className="absolute right-0 top-0 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 text-xs font-bold text-on-accent lg:-right-1.5 lg:-top-1.5">
                    {badgeCount > 9 ? '9+' : badgeCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <>
                  <button type="button" className="fixed inset-0 z-40 cursor-default" onClick={() => setNotifOpen(false)} aria-label="Close notifications" />
                  <div className="absolute right-0 top-[52px] z-50 w-[min(420px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-xl">
                    {showRemindersTab ? (
                      <div className="border-b border-slate-200 px-5 py-3">
                        <Chips<'notifications' | 'reminders'>
                          label="Show"
                          value={bellTab}
                          onChange={setBellTab}
                          options={[
                            { id: 'notifications', label: `News${unreadCount > 0 ? ` ${unreadCount}` : ''}` },
                            { id: 'reminders', label: `To do${reminders.length > 0 ? ` ${reminders.length}` : ''}` },
                          ]}
                        />
                      </div>
                    ) : (
                      <p className="border-b border-slate-200 px-5 py-4 text-lg font-bold">Notifications</p>
                    )}

                    {!showRemindersTab || bellTab === 'notifications' ? (
                      <div className="max-h-[min(480px,65dvh)] overflow-y-auto px-5">
                        {unreadCount > 0 && (
                          <button type="button" onClick={markAllNotificationsRead} className={textLink}>
                            Mark all as read
                          </button>
                        )}
                        {notifications.length === 0 ? (
                          <p className="py-10 text-center text-slate-600">Nothing new.</p>
                        ) : (
                          <ul className="divide-y divide-slate-200">
                            {notifications.map((n) => {
                              const targetTab = resolveNotificationTab(n, navItems);
                              return (
                                <li key={n.id}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void markNotificationRead(n.id);
                                      if (targetTab) onSelectTab(targetTab);
                                      setNotifOpen(false);
                                    }}
                                    className="flex w-full items-start gap-3 py-3.5 text-left hover:bg-slate-50"
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.is_read ? 'bg-slate-200' : 'bg-accent'}`}
                                    />
                                    <span className="min-w-0 flex-1">
                                      <span className={`block ${n.is_read ? '' : 'font-bold'}`}>
                                        {n.title}
                                        {!n.is_read && <span className="sr-only"> (not read)</span>}
                                      </span>
                                      <span className="block text-sm text-slate-600">{n.message}</span>
                                      <span className="mt-0.5 block text-[13px] text-slate-500">{formatDateTime(n.created_at)}</span>
                                    </span>
                                    {targetTab && <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />}
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <div className="max-h-[min(480px,65dvh)] overflow-y-auto px-5">
                        {remindersLoading && reminders.length === 0 ? (
                          <p className="py-10 text-center text-slate-600">Loading...</p>
                        ) : reminders.length === 0 ? (
                          <p className="py-10 text-center text-slate-600">Nothing to do right now.</p>
                        ) : (
                          <ul className="divide-y divide-slate-200">
                            {reminders.map((item) => (
                              <li key={item.key} className="py-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onSelectReminder) onSelectReminder(item);
                                    else onSelectTab(item.tab);
                                    setNotifOpen(false);
                                  }}
                                  className="flex w-full items-start gap-3 pt-1.5 text-left hover:bg-slate-50"
                                >
                                  <span
                                    aria-hidden="true"
                                    className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                                      item.level === 'urgent' ? 'bg-red-700' : item.level === 'soon' ? 'bg-amber-500' : 'bg-slate-400'
                                    }`}
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block font-bold">{item.label}</span>
                                    <span className="block text-sm text-slate-600">{item.detail}</span>
                                  </span>
                                  <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
                                </button>
                                <div className="ml-5 flex flex-wrap gap-x-5 text-sm text-slate-600">
                                  <button type="button" onClick={() => snoozeReminder(item.key, 1)} className="min-h-[44px] underline underline-offset-4">
                                    Tell me tomorrow
                                  </button>
                                  <button type="button" onClick={() => snoozeReminder(item.key, 7)} className="min-h-[44px] underline underline-offset-4">
                                    Next week
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => dismissReminder(item.key)}
                                    aria-label={`Hide ${item.label}`}
                                    className="min-h-[44px] underline underline-offset-4"
                                  >
                                    Hide
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                        {hiddenRemindersCount > 0 && (
                          <button type="button" onClick={resetHiddenReminders} className={textLink}>
                            Show {hiddenRemindersCount} hidden
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
            </div>
          </div>
        </header>
        <div ref={setBandSlot} className="no-print bg-brand text-white empty:hidden lg:hidden" />

        <main
          className={`min-w-0 flex-1 px-5 py-5 lg:px-10 lg:pt-2 ${visibleBottomTabs.length > 0 ? 'pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-10' : ''}`}
          onSubmitCapture={(e) => {
            if (isGraceReadOnly) {
              e.preventDefault();
              e.stopPropagation();
              notify('info', 'Read-only until renewed', 'Changes are paused during the grace period. Renew to resume editing.');
            }
          }}
        >
          <div className="mx-auto w-full max-w-[1440px]">
            <OfflineStrip page={activeTab} />
            <InstallBanner />
            <SubscriptionBanner />
            {termMissing && termFixTab && activeTab !== termFixTab && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-950">
                <p>Choose the current session and term so records go to the right place.</p>
                <button
                  type="button"
                  onClick={() => onSelectTab(termFixTab)}
                  className="min-h-[44px] font-bold underline underline-offset-4"
                >
                  Set the term
                </button>
              </div>
            )}
            {activeSchool && user && (
              <PageTip scope={`${activeSchool.id}:${user.id}`} role={resolvedHelpRole} tab={activeTab} />
            )}
            {children}
          </div>
        </main>

        {visibleBottomTabs.length > 0 && (
          <nav
            className="no-print fixed bottom-0 left-0 right-0 z-30 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
            aria-label="Main pages"
          >
            {visibleBottomTabs.map((tab) => (
              <BottomTab
                key={tab.id}
                icon={tab.icon}
                label={tab.label}
                active={!inMenu && activeTab === tab.id}
                tour={`nav-${tab.id}`}
                onClick={() => handleNavClick(tab)}
              />
            ))}
            <BottomTab
              icon={Menu}
              label="Menu"
              active={inMenu}
              tour="mobile-more"
              expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
            />
          </nav>
        )}
      </div>

      <HelpCenter
        open={helpOpen}
        onClose={() => {
          setHelpOpen(false);
          setHelpArticleId(null);
        }}
        role={resolvedHelpRole}
        roleLabel={roleLabel}
        onNavigate={(tab) => onSelectTab(tab)}
        initialArticleId={helpArticleId}
      />
      <VoiceFieldButton />
    </div>
    </BandContext.Provider>
  );
}

function BottomTab({
  icon: Icon,
  label,
  active,
  tour,
  expanded,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  tour: string;
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour={tour}
      onClick={onClick}
      aria-current={active && expanded === undefined ? 'page' : undefined}
      aria-expanded={expanded}
      className={`relative flex min-h-[64px] min-w-0 flex-auto flex-col items-center justify-center gap-1 px-0.5 text-[13px] leading-none ${
        active ? 'font-bold text-brand' : 'font-medium text-slate-600'
      }`}
    >
      {active && <span aria-hidden="true" className="absolute -top-px h-1 w-8 rounded-b bg-accent" />}
      <Icon className="h-6 w-6" />
      <span className="max-w-full truncate py-0.5">{label}</span>
    </button>
  );
}
