import { EditMyName } from '../shared/EditMyName';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  Clock,
  HelpCircle,
  LogOut,
  Menu,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react';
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
  const [navSearch, setNavSearch] = useState('');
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

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const termMissing = !currentAcademicSession || !currentTerm;
  const termFixTab = navItems.some((i) => i.id === 'settings') && navItems.some((i) => i.id === 'academics') ? 'academics' : null;

  const groupedItems = useMemo(() => {
    const groups = new Map<string, NavItem[]>();
    navItems.forEach((item) => {
      if (navSearch && !item.label.toLowerCase().includes(navSearch.toLowerCase())) return;
      const group = item.group || 'More';
      groups.set(group, [...(groups.get(group) || []), item]);
    });
    return [...groups.entries()];
  }, [navItems, navSearch]);

  const visibleBottomTabs = useMemo(
    () => (mobileBottomTabs || []).slice(0, 4),
    [mobileBottomTabs]
  );

  const handleNavClick = (item: NavItem) => {
    if (item.onClick) {
      item.onClick();
    } else {
      onSelectTab(item.id);
    }
    setMobileMenuOpen(false);
    setNavSearch('');
  };

  const renderNavigation = (compact = false) => (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
      {groupedItems.map(([group, items]) => (
        <section key={group}>
          {!compact && <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-slate-500">{group}</p>}
          <div className="space-y-1">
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
                  aria-current={active ? 'page' : undefined}
                  className={`group flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors duration-150 ${
                    active
                      ? 'bg-blue-50 font-semibold text-blue-700 ring-1 ring-blue-100'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                  } ${compact ? 'justify-center px-2' : ''}`}
                >
                  <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-blue-700' : 'text-slate-500 group-hover:text-slate-700'}`} />
                  {!compact && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                  {!compact && item.badge && (
                    <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {groupedItems.length === 0 && <p className="px-3 py-5 text-xs text-slate-500">No matching pages.</p>}
    </nav>
  );

  const schoolName = activeSchool?.name || schoolIdentity.name;

  return (
    <div className="min-h-[100dvh] bg-slate-50 lg:flex">
      {/* Desktop navigation */}
      <aside className={`no-print sticky top-0 hidden h-[100dvh] shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex ${sidebarCollapsed ? 'w-[76px]' : 'w-[260px]'}`}>
        <div className={`flex h-[68px] shrink-0 items-center border-b border-slate-100 ${sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-5'}`}>
          <SchoolMark size="sm" name={schoolName} logoUrl={activeSchool?.logo_url || schoolIdentity.logoUrl} />
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-[14px] font-bold tracking-tight text-slate-900">{activeSchool?.name || schoolIdentity.shortName}</p>
              <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500">{roleLabel}</p>
            </div>
          )}
        </div>

        {!sidebarCollapsed && memberships.length > 1 && (
          <div className="px-4 pt-3">
            <label className="mb-1 block text-xs font-medium text-slate-500">Switch school</label>
            <div className="relative">
              <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <select
                value={activeSchool?.id || ''}
                onChange={(e) => switchSchool(e.target.value)}
                className="min-h-[44px] w-full appearance-none rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-xs font-semibold text-slate-700 outline-none transition focus:border-brand focus:bg-white"
              >
                {memberships.map((m) => (
                  <option key={m.id} value={m.school_id}>{m.school?.name || m.school_id}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
          </div>
        )}

        {!sidebarCollapsed && navItems.length > 7 && (
          <div className="px-4 pt-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={navSearch}
                onChange={(e) => setNavSearch(e.target.value)}
                placeholder="Find page"
                aria-label="Search navigation"
                className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white"
              />
            </div>
          </div>
        )}

        {renderNavigation(sidebarCollapsed)}

        <div className="shrink-0 border-t border-slate-100 p-3">
          <div className={`flex items-center rounded-xl bg-slate-50 p-2 ${sidebarCollapsed ? 'justify-center' : 'gap-2.5'}`}>
            <Avatar name={profile?.full_name || 'User'} src={profile?.avatar_url} size="sm" />
            {!sidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-800">{profile?.full_name || 'Account'}</p>
                <p className="truncate text-[11px] text-slate-500">{profile?.email}</p>
              </div>
            )}
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={signOut}
                title="Sign out"
                aria-label="Sign out"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-red-50 hover:text-red-600"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="mt-2"><InstallAppButton compact={sidebarCollapsed} /></div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="mt-2 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /> Collapse menu</>}
          </button>
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={signOut}
              title="Sign out"
              aria-label="Sign out"
              className="mt-1 flex min-h-[40px] w-full items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile grouped "More" sheet / drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-end lg:hidden" role="dialog" aria-modal="true" aria-label="More pages">
          <button
            type="button"
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
          />
          <aside className="relative flex max-h-[88dvh] w-full flex-col rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-slate-300" aria-hidden="true" />
            <div className="flex h-[60px] shrink-0 items-center justify-between border-b border-slate-100 px-4">
              <div className="flex min-w-0 items-center gap-3">
                <SchoolMark size="sm" name={schoolName} logoUrl={activeSchool?.logo_url || schoolIdentity.logoUrl} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{activeSchool?.name || schoolIdentity.shortName}</p>
                  <p className="text-[11px] text-slate-500">{roleLabel}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {memberships.length > 1 && (
              <div className="px-4 pt-3">
                <label className="mb-1 block text-xs font-medium text-slate-500">Active school</label>
                <select
                  value={activeSchool?.id || ''}
                  onChange={(e) => switchSchool(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700"
                >
                  {memberships.map((m) => (
                    <option key={m.id} value={m.school_id}>{m.school?.name || m.school_id}</option>
                  ))}
                </select>
              </div>
            )}
            {navItems.length > 7 && (
              <div className="px-4 pt-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={navSearch}
                    onChange={(e) => setNavSearch(e.target.value)}
                    placeholder="Find page"
                    aria-label="Search navigation"
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white"
                  />
                </div>
              </div>
            )}
            {renderNavigation(false)}
            <div className="border-t border-slate-100 p-4">
              <div className="mb-3 flex items-center gap-3">
                <Avatar name={profile?.full_name || 'User'} src={profile?.avatar_url} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-800">{profile?.full_name}</p>
                  <p className="truncate text-[11px] text-slate-500">{profile?.email}</p>
                </div>
              </div>
              <EditMyName />
              <div className="mb-2"><InstallAppButton /></div>
              <button
                type="button"
                onClick={signOut}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700 transition hover:bg-red-50 hover:text-red-600"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main application area */}
      <div className="flex min-h-[100dvh] min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-[56px] shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:h-[64px] sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              data-tour="mobile-menu"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Building2 className="hidden h-4 w-4 shrink-0 text-blue-700 sm:block" />
                <span className="truncate text-sm font-bold text-slate-900">{schoolName}</span>
              </div>
              <p className="hidden truncate text-[11px] text-slate-500 sm:block">
                {roleLabel}
                <span className="mx-1.5 text-slate-300">·</span>
                {termMissing && termFixTab ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab(termFixTab);
                      setMobileMenuOpen(false);
                      setNavSearch('');
                    }}
                    className="font-semibold text-amber-700 underline underline-offset-2 hover:text-amber-800"
                  >
                    Set active session &amp; term
                  </button>
                ) : (
                  <>
                    {currentAcademicSession?.name || 'No active session'}
                    <span className="mx-1.5 text-slate-300">·</span>
                    {currentTerm?.name || 'No active term'}
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="relative flex shrink-0 items-center gap-2">
            {headerExtra}
            <button
              type="button"
              data-tour="help-button"
              onClick={() => {
                setHelpArticleId(null);
                setHelpOpen(true);
              }}
              aria-label="Help and guides"
              title="Help"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
            >
              <HelpCircle className="h-[18px] w-[18px]" />
            </button>
            <div className="hidden text-right sm:block">
              <p className="text-[11px] font-semibold text-slate-700">{profile?.full_name || 'Welcome'}</p>
              <p className="text-[11px] text-slate-500">{roleLabel}</p>
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !notifOpen;
                  setNotifOpen(nextOpen);
                  if (nextOpen && showRemindersTab && refreshReminders) void refreshReminders();
                }}
                className={`relative flex h-11 w-11 items-center justify-center rounded-xl border transition ${
                  notifOpen ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                aria-label={`Notifications${badgeCount > 0 ? `, ${badgeCount} unread` : ''}`}
                aria-expanded={notifOpen}
              >
                <Bell className="h-[18px] w-[18px]" />
                {badgeCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-rose-600 px-1 text-[10px] font-bold text-white tabular-nums">
                    {badgeCount > 9 ? '9+' : badgeCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <>
                  <button type="button" className="fixed inset-0 z-40 cursor-default" onClick={() => setNotifOpen(false)} aria-label="Close notifications" />
                  <div className="absolute right-0 top-12 z-50 w-[min(380px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10">
                    {showRemindersTab ? (
                      <div className="flex items-center gap-1 border-b border-slate-100 bg-slate-50/70 px-3 pt-2.5">
                        <button
                          type="button"
                          onClick={() => setBellTab('notifications')}
                          className={`min-h-[38px] flex-1 rounded-t-lg border-b-2 px-3 text-xs font-semibold transition ${
                            bellTab === 'notifications'
                              ? 'border-brand bg-white text-slate-900'
                              : 'border-transparent text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
                        </button>
                        <button
                          type="button"
                          onClick={() => setBellTab('reminders')}
                          className={`min-h-[38px] flex-1 rounded-t-lg border-b-2 px-3 text-xs font-semibold transition ${
                            bellTab === 'reminders'
                              ? 'border-brand bg-white text-slate-900'
                              : 'border-transparent text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          Reminders{reminders.length > 0 ? ` (${reminders.length})` : ''}
                        </button>
                      </div>
                    ) : null}

                    {(!showRemindersTab || bellTab === 'notifications') ? (
                      <>
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                          <div>
                            <p className="text-sm font-bold text-slate-900">Notifications</p>
                            <p className="text-xs text-slate-500 tabular-nums">{unreadCount} unread</p>
                          </div>
                          {unreadCount > 0 && (
                            <button
                              type="button"
                              onClick={markAllNotificationsRead}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                            >
                              <Check className="h-3.5 w-3.5" /> Mark all read
                            </button>
                          )}
                        </div>
                        <div className="max-h-[min(420px,65dvh)] divide-y divide-slate-100 overflow-y-auto">
                          {notifications.length === 0 ? (
                            <div className="px-5 py-10 text-center">
                              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100">
                                <Bell className="h-5 w-5 text-slate-400" />
                              </div>
                              <p className="text-xs font-semibold text-slate-700">All caught up</p>
                              <p className="mt-1 text-xs text-slate-500">New updates will appear here.</p>
                            </div>
                          ) : (
                            notifications.map((n) => {
                              const targetTab = resolveNotificationTab(n, navItems);
                              return (
                                <button
                                  key={n.id}
                                  type="button"
                                  onClick={() => {
                                    void markNotificationRead(n.id);
                                    if (targetTab) {
                                      onSelectTab(targetTab);
                                    }
                                    setNotifOpen(false);
                                  }}
                                  className={`block w-full px-4 py-3.5 text-left transition hover:bg-slate-50 ${!n.is_read ? 'bg-blue-50/50' : 'bg-white'}`}
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <span className="text-xs font-bold text-slate-900">{n.title}</span>
                                    <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">{formatDateTime(n.created_at)}</span>
                                  </div>
                                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{n.message}</p>
                                  <div className="mt-1.5 flex items-center justify-between gap-2">
                                    {!n.is_read ? (
                                      <span className="inline-block text-[11px] font-semibold text-blue-700">Unread</span>
                                    ) : (
                                      <span />
                                    )}
                                    {targetTab && (
                                      <span className="text-[11px] font-semibold text-slate-500">
                                        Open →
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                          <div>
                            <p className="text-sm font-bold text-slate-900">Reminders</p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {reminders.length} active{hiddenRemindersCount > 0 ? ` · ${hiddenRemindersCount} hidden` : ''}
                            </p>
                          </div>
                          {hiddenRemindersCount > 0 && (
                            <button
                              type="button"
                              onClick={resetHiddenReminders}
                              className="text-[11px] font-semibold text-brand hover:underline"
                            >
                              Show {hiddenRemindersCount} hidden
                            </button>
                          )}
                        </div>
                        <div className="max-h-[min(420px,65dvh)] divide-y divide-slate-100 overflow-y-auto">
                          {remindersLoading && reminders.length === 0 ? (
                            <p className="px-4 py-8 text-center text-xs text-slate-500">Checking reminders...</p>
                          ) : reminders.length === 0 ? (
                            <div className="px-5 py-10 text-center">
                              <p className="text-xs font-semibold text-emerald-700">All caught up</p>
                              <p className="mt-1 text-xs text-slate-500">Nothing needs action right now.</p>
                            </div>
                          ) : (
                            reminders.map((item) => (
                              <div key={item.key} className="px-4 py-3 hover:bg-slate-50">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onSelectReminder) {
                                      onSelectReminder(item);
                                    } else {
                                      onSelectTab(item.tab);
                                    }
                                    setNotifOpen(false);
                                  }}
                                  className="flex w-full items-start gap-2.5 text-left"
                                >
                                  <span
                                    aria-label={item.level}
                                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                                      item.level === 'urgent' ? 'bg-red-600' : item.level === 'soon' ? 'bg-amber-500' : 'bg-slate-400'
                                    }`}
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-xs font-bold text-slate-900">{item.label}</span>
                                    <span className="mt-0.5 block text-[11px] text-slate-500">{item.detail}</span>
                                    <span className="mt-1 inline-block text-[11px] font-semibold text-brand">{item.action} →</span>
                                  </span>
                                </button>
                                <div className="mt-2 flex items-center justify-end gap-1 text-[11px] text-slate-500">
                                  <button
                                    type="button"
                                    onClick={() => snoozeReminder(item.key, 1)}
                                    title="Snooze for 1 day"
                                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 hover:bg-slate-200/70 hover:text-slate-800"
                                  >
                                    <Clock className="h-3 w-3" />
                                    <span>1d</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => snoozeReminder(item.key, 7)}
                                    title="Snooze for 1 week"
                                    className="inline-flex min-h-[32px] items-center rounded-lg px-2 hover:bg-slate-200/70 hover:text-slate-800"
                                  >
                                    1w
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => dismissReminder(item.key)}
                                    title="Dismiss"
                                    aria-label={`Dismiss ${item.label}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-200/70 hover:text-slate-800"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
            <div className="hidden h-8 w-px bg-slate-200 sm:block" />
            <div className="hidden sm:block"><Avatar name={profile?.full_name || 'User'} src={profile?.avatar_url} size="sm" /></div>
          </div>
        </header>

        <main
          className={`min-w-0 flex-1 px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8 ${visibleBottomTabs.length > 0 ? 'pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-8' : ''}`}
          onSubmitCapture={(e) => {
            if (isGraceReadOnly) {
              e.preventDefault();
              e.stopPropagation();
              notify('info', 'Read-only until renewed', 'Changes are paused during the grace period. Renew to resume editing.');
            }
          }}
        >
          <div className="mx-auto w-full max-w-[1440px]">
            <InstallBanner />
            <SubscriptionBanner />
            {activeSchool && user && (
              <PageTip scope={`${activeSchool.id}:${user.id}`} role={resolvedHelpRole} tab={activeTab} />
            )}
            {children}
          </div>
        </main>

        {visibleBottomTabs.length > 0 && (
          <nav
            className="no-print fixed bottom-0 left-0 right-0 z-30 grid border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.05)] backdrop-blur-lg lg:hidden"
            style={{ gridTemplateColumns: `repeat(${visibleBottomTabs.length + 1}, minmax(0, 1fr))` }}
            aria-label="Quick navigation"
          >
            {visibleBottomTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-tour={`nav-${tab.id}`}
                  onClick={() => handleNavClick(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition ${
                    active ? 'text-blue-700' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className={`flex h-7 w-10 items-center justify-center rounded-xl transition ${active ? 'bg-blue-50' : ''}`}>
                    <Icon className="h-[19px] w-[19px]" />
                  </span>
                  <span className="max-w-full truncate whitespace-nowrap leading-tight">{tab.label}</span>
                  {active && <span className="absolute top-0 h-0.5 w-7 rounded-full bg-blue-700" />}
                </button>
              );
            })}
            {(() => {
              const inMore = !visibleBottomTabs.some((t) => t.id === activeTab);
              return (
                <button
                  type="button"
                  data-tour="mobile-more"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="More pages"
                  aria-current={inMore ? 'page' : undefined}
                  className={`relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition ${
                    inMore ? 'text-blue-700' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className={`flex h-7 w-10 items-center justify-center rounded-xl transition ${inMore ? 'bg-blue-50' : ''}`}>
                    <MoreHorizontal className="h-[19px] w-[19px]" />
                  </span>
                  <span className="max-w-full truncate whitespace-nowrap leading-tight">More</span>
                  {inMore && <span className="absolute top-0 h-0.5 w-7 rounded-full bg-blue-700" />}
                </button>
              );
            })()}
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
    </div>
  );
}
