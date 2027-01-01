import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  BookText,
  CalendarCheck,
  CalendarDays,
  Clock,
  FileSpreadsheet,
  Globe,
  GraduationCap,
  House,
  ListChecks,
  MessageCircle,
  Settings,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAdminReminders } from '../../hooks/useAdminReminders';
import { useSetupGuideData } from '../../hooks/useSetupGuideData';
import { AppShell, type NavItem } from '../layout/AppShell';
import { ProductTour } from '../help/ProductTour';
import { CommandLauncher } from '../shared/CommandLauncher';
import { useHashTab } from '../../hooks/useHashTab';
import type { AttentionItem } from '../../lib/attention';
import { setSearchHandoff } from '../../lib/searchHandoff';
import { SkeletonRows } from '../ui/Primitives';
import { SetupGuideSheet } from './SetupChecklist';

const AcademicManagement = lazy(() =>
  import('./AcademicManagement').then((m) => ({ default: m.AcademicManagement }))
);
const AdmissionApplicationsModule = lazy(() =>
  import('./AdmissionApplicationsModule').then((m) => ({ default: m.AdmissionApplicationsModule }))
);
const AdminOverview = lazy(() =>
  import('./AdminOverview').then((m) => ({ default: m.AdminOverview }))
);
const WebsiteModule = lazy(() =>
  import('./WebsiteModule').then((m) => ({ default: m.WebsiteModule }))
);
const AdminReportsModule = lazy(() =>
  import('./AdminReportsModule').then((m) => ({ default: m.AdminReportsModule }))
);
const AttendanceManagement = lazy(() =>
  import('./AttendanceManagement').then((m) => ({ default: m.AttendanceManagement }))
);
const ClassManagement = lazy(() =>
  import('./ClassManagement').then((m) => ({ default: m.ClassManagement }))
);
const FeesPaymentsManagement = lazy(() =>
  import('./FeesPaymentsManagement').then((m) => ({ default: m.FeesPaymentsManagement }))
);
const LessonPlansReview = lazy(() =>
  import('./LessonPlansReview').then((m) => ({ default: m.LessonPlansReview }))
);
const ParentDirectoryModule = lazy(() =>
  import('./ParentDirectoryModule').then((m) => ({ default: m.ParentDirectoryModule }))
);
const SchoolSettingsModule = lazy(() =>
  import('./SchoolSettingsModule').then((m) => ({ default: m.SchoolSettingsModule }))
);
const StudentManagement = lazy(() =>
  import('./StudentManagement').then((m) => ({ default: m.StudentManagement }))
);
const TeacherManagement = lazy(() =>
  import('./TeacherManagement').then((m) => ({ default: m.TeacherManagement }))
);
const UsersAndApprovalsModule = lazy(() =>
  import('./UsersAndApprovalsModule').then((m) => ({ default: m.UsersAndApprovalsModule }))
);
const CalendarModule = lazy(() =>
  import('../shared/CalendarModule').then((m) => ({ default: m.CalendarModule }))
);
const CommunicationModule = lazy(() =>
  import('../shared/CommunicationModule').then((m) => ({ default: m.CommunicationModule }))
);
const TimetableModule = lazy(() =>
  import('../shared/TimetableModule').then((m) => ({ default: m.TimetableModule }))
);

const ADMIN_NAV: NavItem[] = [
  { id: 'overview', label: 'Today', icon: House },
  { id: 'students', label: 'Students', icon: GraduationCap, group: 'People' },
  { id: 'teachers', label: 'Teachers', icon: Users, group: 'People' },
  { id: 'parents', label: 'Parents', icon: UserCheck, group: 'People' },
  { id: 'admissions', label: 'Admissions', icon: UserPlus, group: 'People' },
  { id: 'classes', label: 'Classes', icon: BookOpen, group: 'Learning' },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck, group: 'Learning' },
  { id: 'academics', label: 'Results', icon: Award, group: 'Learning' },
  { id: 'timetable', label: 'Timetable', icon: Clock, group: 'Learning' },
  { id: 'lessons', label: 'Lesson plans', icon: BookText, group: 'Learning' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'Learning' },
  { id: 'fees', label: 'Fees', icon: Wallet, group: 'Money and messages' },
  { id: 'communication', label: 'Messages', icon: MessageCircle, group: 'Money and messages' },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet, group: 'Money and messages' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'School' },
  { id: 'website', label: 'Website', icon: Globe, group: 'School' },
  { id: 'approvals', label: 'Who can sign in', icon: ShieldCheck, group: 'School' },
];

const ADMIN_TAB_IDS = ADMIN_NAV.map((i) => i.id);

// Quick-access tabs for phones; everything else is under "Menu".
const ADMIN_BOTTOM_TABS: NavItem[] = ADMIN_NAV.filter((i) =>
  ['overview', 'students', 'attendance', 'fees'].includes(i.id)
);

/** The setup guide leaves the Today page once it is finished or closed. */
const NO_SETUP_GUIDE_HIDDEN_STEPS = ['setup-guide'];

export function AdminDashboard() {
  const { activeMembership, activeSchool, user, settings } = useAuth();
  const [activeTab, setActiveTab] = useHashTab(ADMIN_TAB_IDS);
  const setupGuide = useSetupGuideData();
  const reminders = useAdminReminders({
    schoolId: activeSchool?.id,
    userId: user?.id,
    currencySymbol: settings?.currency_symbol || '₦',
    enabled: true,
  });
  const refreshReminders = reminders.refresh;
  const previousTabRef = useRef(activeTab);
  useEffect(() => {
    // Coming back to Today after doing a task: bring the list up to date.
    if (activeTab === 'overview' && previousTabRef.current !== 'overview') void refreshReminders();
    previousTabRef.current = activeTab;
  }, [activeTab, refreshReminders]);

  const openReminder = useCallback(
    (item: AttentionItem) => {
      // Land on the exact list, not just the page.
      if (item.key === 'child-links') setSearchHandoff({ tab: 'parents', query: '', view: 'requests' });
      if (item.key === 'payment-proofs') setSearchHandoff({ tab: 'fees', query: '', view: 'proofs' });
      if (item.key === 'absent') setSearchHandoff({ tab: 'attendance', query: '', view: 'absent' });
      setActiveTab(item.tab);
    },
    [setActiveTab]
  );

  // Search can point at the page that is already open, so each result starts that page afresh.
  const [searchRun, setSearchRun] = useState(0);
  const [guideSheetOpen, setGuideSheetOpen] = useState(false);

  const setupGuideShown =
    Boolean(setupGuide.progress) && !setupGuide.progress?.allComplete && !setupGuide.state.dismissed_at;

  const navItems = useMemo<NavItem[]>(() => {
    const done = setupGuide.progress?.doneCount ?? 0;
    const total = setupGuide.progress?.totalCount ?? 0;
    const badge = total > 0 ? `${done}/${total}` : undefined;
    const setupItem: NavItem = {
      id: 'setup-guide',
      label: 'Set up your school',
      icon: ListChecks,
      group: 'Getting started',
      badge,
      onClick: () => setGuideSheetOpen(true),
    };
    if (!setupGuide.progress || setupGuide.progress.allComplete) return ADMIN_NAV;
    return [ADMIN_NAV[0], setupItem, ...ADMIN_NAV.slice(1)];
  }, [setupGuide.progress?.doneCount, setupGuide.progress?.totalCount, setupGuide.progress?.allComplete]);

  const roleLabel =
    activeMembership?.role === 'super_admin'
      ? 'Head administrator'
      : activeMembership?.role === 'sub_admin'
      ? 'Assistant administrator'
      : 'School administrator';

  return (
    <AppShell
      navItems={navItems}
      mobileBottomTabs={ADMIN_BOTTOM_TABS}
      headerExtra={
        <CommandLauncher
          role="admin"
          onNavigate={(tab) => {
            setSearchRun((n) => n + 1);
            setActiveTab(tab);
          }}
        />
      }
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      roleLabel={roleLabel}
      helpRole="admin"
      remindersConfig={{
        items: reminders.reminders,
        hiddenCount: reminders.hiddenCount,
        loading: reminders.loading,
        refresh: reminders.refresh,
        snooze: reminders.snooze,
        dismiss: reminders.dismiss,
        resetHidden: reminders.resetHidden,
        onSelectItem: openReminder,
      }}
    >
      <Suspense key={searchRun} fallback={<SkeletonRows rows={6} cols={4} />}>
        {activeTab === 'overview' && (
          <AdminOverview
            onNavigate={setActiveTab}
            guide={setupGuide}
            onOpenSetupGuide={() => setGuideSheetOpen(true)}
            setupGuideShown={setupGuideShown}
            today={reminders}
            onOpenReminder={openReminder}
          />
        )}
        {activeTab === 'admissions' && <AdmissionApplicationsModule />}
        {activeTab === 'students' && (
          <StudentManagement
            onViewFees={(student) => {
              setSearchHandoff({ tab: 'fees', query: student.admission_number });
              setActiveTab('fees');
            }}
          />
        )}
        {activeTab === 'teachers' && <TeacherManagement />}
        {activeTab === 'parents' && <ParentDirectoryModule />}
        {activeTab === 'approvals' && <UsersAndApprovalsModule />}
        {activeTab === 'classes' && <ClassManagement />}
        {activeTab === 'timetable' && <TimetableModule mode="admin" />}
        {activeTab === 'attendance' && (
          <AttendanceManagement
            onOpenStudent={(student) => {
              setSearchHandoff({ tab: 'students', query: student.admission_number });
              setActiveTab('students');
            }}
          />
        )}
        {activeTab === 'fees' && <FeesPaymentsManagement />}
        {activeTab === 'academics' && <AcademicManagement onNavigate={setActiveTab} />}
        {activeTab === 'lessons' && <LessonPlansReview />}
        {activeTab === 'communication' && <CommunicationModule allowAnnouncements />}
        {activeTab === 'calendar' && <CalendarModule canManage />}
        {activeTab === 'reports' && <AdminReportsModule />}
        {activeTab === 'website' && <WebsiteModule onNavigate={setActiveTab} />}
        {activeTab === 'settings' && <SchoolSettingsModule />}
      </Suspense>

      {!setupGuide.progress?.allComplete && (
        <SetupGuideSheet
        open={guideSheetOpen}
        onClose={() => setGuideSheetOpen(false)}
        guide={setupGuide}
        onNavigate={(tab) => {
          setGuideSheetOpen(false);
          setActiveTab(tab);
        }}
      />
      )}

      <ProductTour
        role="admin"
        autoStart={activeTab === 'overview' && !setupGuide.loading}
        hiddenStepIds={setupGuideShown ? undefined : NO_SETUP_GUIDE_HIDDEN_STEPS}
        onNavigate={setActiveTab}
      />
    </AppShell>
  );
}
