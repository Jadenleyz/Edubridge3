import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, CalendarCheck, CalendarDays, CheckCircle2, Clock, CreditCard, House, Info, MessageCircle, NotebookPen, Plus, Users, Wallet } from 'lucide-react';
import { useAuth, useSchool } from '../../context/AuthContext';
import { cacheKey, getCached, invalidateCachePrefix, setCached } from '../../lib/cache';
import { displayHomeworkTitle, formatAverage, formatNaira, loadFlutterwaveScript } from '../../lib/formatters';
import { buildReportCardPdf, downloadPdfFile } from '../../lib/sharePdf';
import { requireSupabase } from '../../lib/supabase';
import { buildParentToday, localIsoDate, type ParentTodayItem } from '../../lib/today';
import type {
  Announcement,
  Assignment,
  AssignmentSubmission,
  AttendanceRecord,
  PaymentProof,
  PaymentRecord,
  ReportCard,
  Student,
  StudentFee,
  StudentScore,
} from '../../types/database';
import { sortInvoicesDefault } from '../../lib/fees';
import { AppShell, type NavItem } from '../layout/AppShell';
import { useHashTab } from '../../hooks/useHashTab';
import { isOnlinePaymentEnabled, resolveFlutterwavePublicKey } from '../../lib/paymentConfig';
import { CalendarModule } from '../shared/CalendarModule';
import { CommandLauncher } from '../shared/CommandLauncher';
import { CommunicationModule } from '../shared/CommunicationModule';
import { TimetableModule } from '../shared/TimetableModule';
import { TodayList } from '../shared/TodayList';
import { AddChildPanel, BulkAddChildrenModal } from './AddChildPanel';
import { ChildAttendance, ChildHomework, ChildResults, ChooseChild } from './ParentChildPages';
import { FamilyOverview, type FamilyData } from './FamilyViews';
import { ParentFees } from './ParentFees';
import { isHere } from '../shared/AttendanceTools';
import { List, ListRow } from '../ui/ListRow';
import { PaymentReceiptModal, ReportCardModal } from '../shared/PrintViews';
import {
  Avatar,
  Modal,
  PageHeader,
  SkeletonRows,
  StatCard,
} from '../ui/Primitives';
import { noticesFor } from '../../lib/notices';
import { NoticeList } from '../shared/NoticeList';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { HomeGreeting, PageBand, StickyAction } from '../layout/Band';
import { greetingFor, todayLine } from '../../lib/greeting';
import { useToast } from '../ui/Toast';
import { ProductTour } from '../help/ProductTour';
import { triggerReplayTour } from '../../lib/tours';

const PARENT_NAV: NavItem[] = [
  { id: 'overview', label: 'Home', icon: House },
  { id: 'academics', label: 'Results', icon: Award, group: 'My child' },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck, group: 'My child' },
  { id: 'assignments', label: 'Homework', icon: NotebookPen, group: 'My child' },
  { id: 'timetable', label: 'Timetable', icon: Clock, group: 'My child' },
  { id: 'fees', label: 'Fees', icon: Wallet, group: 'The school' },
  { id: 'communication', label: 'Messages', icon: MessageCircle, group: 'The school' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'The school' },
  { id: 'children', label: 'My children', icon: Users, group: 'My family' },
];

/** With one child there is nothing to switch between. */
const SINGLE_CHILD_HIDDEN_STEPS = ['child-switcher'];

const PARENT_TAB_IDS = PARENT_NAV.map((i) => i.id);

const MOBILE_BOTTOM_TABS: NavItem[] = PARENT_NAV.filter((i) =>
  ['overview', 'academics', 'fees', 'communication'].includes(i.id)
);

function ChildChip({
  label,
  detail,
  avatar,
  selected,
  onClick,
}: {
  label: string;
  detail: string;
  avatar?: React.ReactNode;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex min-h-[58px] min-w-[136px] shrink-0 items-center gap-2.5 rounded-xl border px-3 text-left ${
        selected ? 'border-white bg-white text-slate-900' : 'border-white/60 text-white hover:bg-white/10'
      }`}
    >
      {avatar}
      <span>
        <span className="block whitespace-nowrap text-base font-bold leading-tight">{label}</span>
        <span className="block whitespace-nowrap text-sm">{detail}</span>
      </span>
    </button>
  );
}

/** The first thing a parent wants to know: is my child in school? */
function InSchoolToday({ name, attendance }: { name: string; attendance: AttendanceRecord[] }) {
  const status = attendance.find((a) => a.attendance_date.slice(0, 10) === localIsoDate())?.status;
  const weekend = [0, 6].includes(new Date().getDay());
  if (!status && weekend) return null;
  const here = Boolean(status && isHere(status));
  const text =
    status === 'present'
      ? `${name} is in school today`
      : status === 'late'
      ? `${name} is in school and came late`
      : status === 'excused'
      ? `${name} is away today with permission`
      : status === 'absent'
      ? `${name} is not in school today`
      : `The school has not marked ${name} yet today`;
  return (
    <p
      role="status"
      className={`mb-7 flex min-h-[54px] items-center gap-3 rounded-xl px-4 py-3 text-base font-bold ${
        here ? 'bg-emerald-50 text-emerald-700' : status === 'absent' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700'
      }`}
    >
      {here ? <CheckCircle2 className="h-6 w-6 shrink-0" /> : <Info className="h-6 w-6 shrink-0" />}
      {text}
    </p>
  );
}

export function ParentDashboard() {
  const { activeSchool, settings, user, profile } = useAuth();
  const { school } = useSchool();
  const { notify } = useToast();
  const symbol = settings?.currency_symbol || '₦';
  const onlinePaymentsEnabled = isOnlinePaymentEnabled(settings);

  const [activeTab, setActiveTab] = useHashTab(PARENT_TAB_IDS);
  const [children, setChildren] = useState<Student[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [reportCards, setReportCards] = useState<ReportCard[]>([]);
  const [scores, setScores] = useState<StudentScore[]>([]);
  const [fees, setFees] = useState<StudentFee[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [family, setFamily] = useState<FamilyData | null>(null);
  const [familyFailed, setFamilyFailed] = useState(false);
  /** The child whose details are on screen; until it matches, the Today list is still loading. */
  const [detailsChildId, setDetailsChildId] = useState<string | null>(null);
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [openedResultIds, setOpenedResultIds] = useState<ReadonlySet<string>>(new Set());

  const [viewReport, setViewReport] = useState<{ card: ReportCard; scores: StudentScore[] } | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<PaymentRecord | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [paymentProofs, setPaymentProofs] = useState<PaymentProof[]>([]);
  const [confirmingHomeworkId, setConfirmingHomeworkId] = useState<string | null>(null);
  const [pendingLinkCount, setPendingLinkCount] = useState(0);
  const [parentWelcomeDismissed, setParentWelcomeDismissed] = useState(false);
  const [addChildOpen, setAddChildOpen] = useState(false);
  const [bulkChildrenOpen, setBulkChildrenOpen] = useState(false);
  const [downloadingCardId, setDownloadingCardId] = useState<string | null>(null);

  const parentWelcomeKey =
    activeSchool && user ? `edubridge:parent-welcome:${activeSchool.id}:${user.id}` : '';

  useEffect(() => {
    if (!parentWelcomeKey) return;
    try {
      setParentWelcomeDismissed(localStorage.getItem(parentWelcomeKey) === '1');
    } catch {
      setParentWelcomeDismissed(false);
    }
  }, [parentWelcomeKey]);

  const dismissParentWelcome = () => {
    setParentWelcomeDismissed(true);
    if (!parentWelcomeKey) return;
    try {
      localStorage.setItem(parentWelcomeKey, '1');
    } catch {
      // ignore storage errors
    }
  };

  const parentChildStorageKey =
    activeSchool && user ? `edubridge:parent-child:${activeSchool.id}:${user.id}` : '';

  const selectChild = useCallback(
    (id: string) => {
      setSelectedChildId(id);
      if (parentChildStorageKey) {
        try {
          localStorage.setItem(parentChildStorageKey, id);
        } catch {
          // ignore storage write failure
        }
      }
    },
    [parentChildStorageKey]
  );

  const resolveInitialChild = useCallback(
    (list: Student[], current: string): string => {
      if (list.length === 0) return '';
      if (current === 'all' && list.length > 1) return 'all';
      if (current && list.some((c) => c.id === current)) return current;
      if (parentChildStorageKey) {
        try {
          const saved = localStorage.getItem(parentChildStorageKey);
          if (saved === 'all' && list.length > 1) return 'all';
          if (saved && list.some((c) => c.id === saved)) return saved;
        } catch {
          // ignore storage read failure
        }
      }
      return list.length > 1 ? 'all' : list[0].id;
    },
    [parentChildStorageKey]
  );

  const loadUnreadCount = useCallback(async () => {
    if (!activeSchool || !user) return;
    try {
      const sb = requireSupabase();
      const { count } = await sb
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('school_id', activeSchool.id)
        .eq('recipient_id', user.id)
        .eq('is_read', false);
      setUnreadMessagesCount(count || 0);
    } catch {
      // keep existing count
    }
  }, [activeSchool, user]);

  const loadChildren = useCallback(async (quiet?: boolean) => {
    if (!activeSchool || !user) return;
    const key = cacheKey(activeSchool.id, `parent-children:${user.id}`);
    const cached = getCached<Student[]>(key, 90_000);
    if (cached.hit && cached.data) {
      setChildren(cached.data);
      const next = resolveInitialChild(cached.data, selectedChildId);
      if (next !== selectedChildId) setSelectedChildId(next);
      setLoading(false);
    } else {
      if (quiet !== true) setLoading(true);
    }

    try {
      const sb = requireSupabase();
      const { data: parentRow } = await sb
        .from('parents')
        .select('id')
        .eq('school_id', activeSchool.id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (!parentRow) {
        setChildren([]);
        setLoading(false);
        return;
      }

      const { data: links } = await sb
        .from('student_guardians')
        .select('student:students(*, class:classes(*))')
        .eq('parent_id', parentRow.id);

      const list = ((links || []) as Array<{ student: Student | Student[] | null }>)
        .map((l) => (Array.isArray(l.student) ? l.student[0] : l.student))
        .filter(Boolean) as Student[];

      setChildren(list);
      setCached(key, list);
      const next = resolveInitialChild(list, selectedChildId);
      if (next !== selectedChildId) setSelectedChildId(next);

      try {
        const { count } = await sb
          .from('guardian_link_requests')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', activeSchool.id)
          .eq('user_id', user.id)
          .eq('status', 'pending');
        setPendingLinkCount(count || 0);
      } catch {
        setPendingLinkCount(0);
      }
    } finally {
      setLoading(false);
    }
  }, [activeSchool, resolveInitialChild, selectedChildId, user]);
  useLiveRefresh(() => loadChildren(true));

  const loadChildDetails = useCallback(async () => {
    if (!activeSchool || !selectedChildId) return;
    const child = children.find((c) => c.id === selectedChildId);
    if (!child) return;

    const detailKey = cacheKey(activeSchool.id, `parent-child:${child.id}`);
    const cached = getCached<{
      attendance: AttendanceRecord[];
      reportCards: ReportCard[];
      scores: StudentScore[];
      fees: StudentFee[];
      payments: PaymentRecord[];
      assignments: Assignment[];
      submissions: AssignmentSubmission[];
      announcements: Announcement[];
    }>(detailKey, 60_000);

    if (cached.hit && cached.data) {
      setAttendance(cached.data.attendance);
      setReportCards(cached.data.reportCards);
      setScores(cached.data.scores);
      setFees(cached.data.fees);
      setPayments(cached.data.payments);
      setAssignments(cached.data.assignments);
      setSubmissions(cached.data.submissions);
      setAnnouncements(cached.data.announcements);
    }

    const sb = requireSupabase();
    const [attRes, rcRes, scRes, feeRes, payRes, proofRes, hwRes, subRes, annRes] = await Promise.all([
      sb
        .from('attendance')
        .select('*')
        .eq('student_id', child.id)
        .order('attendance_date', { ascending: false })
        .limit(90),
      sb
        .from('report_cards')
        .select('*, student:students(*), class:classes(*), examination:examinations(*)')
        .eq('student_id', child.id)
        .eq('is_published', true)
        .order('published_at', { ascending: false }),
      sb
        .from('student_scores')
        .select('*, subject:subjects(name, code)')
        .eq('student_id', child.id),
      sb
        .from('student_fees')
        .select('*, student:students(id, first_name, last_name, admission_number), fee_category:fee_categories(name), term:terms(name)')
        .eq('student_id', child.id)
        .order('created_at', { ascending: false }),
      sb
        .from('payments')
        .select('*, student:students(first_name, last_name, admission_number)')
        .eq('student_id', child.id)
        .order('paid_at', { ascending: false }),
      sb
        .from('payment_proofs')
        .select('*')
        .eq('student_id', child.id)
        .order('created_at', { ascending: false })
        .then((res) => res, () => ({ data: [] })),
      child.current_class_id
        ? sb
            .from('assignments')
            .select('*, subject:subjects(name)')
            .eq('class_id', child.current_class_id)
            .eq('status', 'published')
            .order('due_date', { ascending: true })
        : Promise.resolve({ data: [] }),
      sb.from('assignment_submissions').select('*').eq('student_id', child.id),
      sb
        .from('announcements')
        .select('*')
        .eq('school_id', activeSchool.id)
        .order('published_at', { ascending: false })
        .limit(20),
    ]);

    const snapshot = {
      attendance: (attRes.data as AttendanceRecord[]) || [],
      reportCards: (rcRes.data as ReportCard[]) || [],
      scores: (scRes.data as StudentScore[]) || [],
      fees: sortInvoicesDefault((feeRes.data as StudentFee[]) || []),
      payments: (payRes.data as PaymentRecord[]) || [],
      assignments: (hwRes.data as Assignment[]) || [],
      submissions: (subRes.data as AssignmentSubmission[]) || [],
      announcements: (annRes.data as Announcement[]) || [],
    };
    setAttendance(snapshot.attendance);
    setReportCards(snapshot.reportCards);
    setScores(snapshot.scores);
    setFees(snapshot.fees);
    setPayments(snapshot.payments);
    setPaymentProofs(((proofRes as { data?: PaymentProof[] | null }).data as PaymentProof[]) || []);
    setAssignments(snapshot.assignments);
    setSubmissions(snapshot.submissions);
    setAnnouncements(snapshot.announcements);
    setDetailsChildId(child.id);
    const failed = [attRes, rcRes, scRes, feeRes, payRes, hwRes, subRes].some((res) => 'error' in res && res.error);
    setDetailsFailed(failed);
    if (!failed) setCached(detailKey, snapshot);
  }, [activeSchool, children, selectedChildId]);

  useEffect(() => {
    loadChildren();
  }, [loadChildren]);

  useEffect(() => {
    loadChildDetails();
  }, [loadChildDetails]);

  useEffect(() => {
    loadUnreadCount();
  }, [loadUnreadCount, activeTab]);

  const loadFamily = useCallback(async () => {
    if (!activeSchool || children.length < 2) {
      setFamily(null);
      return;
    }
    const ids = children.map((c) => c.id);
    const sb = requireSupabase();
    const classIds = [...new Set(children.map((c) => c.current_class_id).filter((id): id is string => Boolean(id)))];
    const [attRes, rcRes, scRes, feeRes, payRes, proofRes, hwRes, subRes, annRes] = await Promise.all([
      sb
        .from('attendance')
        .select('*')
        .in('student_id', ids)
        .order('attendance_date', { ascending: false })
        .limit(90 * ids.length),
      sb
        .from('report_cards')
        .select('*, student:students(*), class:classes(*), examination:examinations(*)')
        .in('student_id', ids)
        .eq('is_published', true)
        .order('published_at', { ascending: false }),
      sb.from('student_scores').select('*, subject:subjects(name, code)').in('student_id', ids),
      sb
        .from('student_fees')
        .select('*, student:students(id, first_name, last_name, admission_number), fee_category:fee_categories(name), term:terms(name)')
        .in('student_id', ids)
        .order('created_at', { ascending: false }),
      sb
        .from('payments')
        .select('*, student:students(first_name, last_name, admission_number)')
        .in('student_id', ids)
        .order('paid_at', { ascending: false }),
      sb
        .from('payment_proofs')
        .select('*')
        .in('student_id', ids)
        .order('created_at', { ascending: false })
        .then((res) => res, () => ({ data: [] })),
      sb
        .from('assignments')
        .select('*, subject:subjects(name)')
        .in('class_id', classIds)
        .eq('status', 'published')
        .order('due_date', { ascending: false })
        .limit(100),
      sb
        .from('assignment_submissions')
        .select('*')
        .in('student_id', ids)
        .order('submitted_at', { ascending: false })
        .limit(500),
      sb
        .from('announcements')
        .select('*')
        .eq('school_id', activeSchool.id)
        .order('published_at', { ascending: false })
        .limit(20),
    ]);
    if (!annRes.error) setAnnouncements((annRes.data as Announcement[]) || []);
    setFamilyFailed([attRes, rcRes, scRes, feeRes, payRes, hwRes, subRes].some((res) => res.error));
    setFamily({
      attendance: (attRes.data as AttendanceRecord[]) || [],
      reportCards: (rcRes.data as ReportCard[]) || [],
      scores: (scRes.data as StudentScore[]) || [],
      fees: sortInvoicesDefault((feeRes.data as StudentFee[]) || []),
      payments: (payRes.data as PaymentRecord[]) || [],
      proofs: ((proofRes as { data?: PaymentProof[] | null }).data as PaymentProof[]) || [],
      assignments: (hwRes.data as Assignment[]) || [],
      submissions: (subRes.data as AssignmentSubmission[]) || [],
    });
  }, [activeSchool, children]);

  useEffect(() => {
    loadFamily();
  }, [loadFamily]);

  const isAll = selectedChildId === 'all' && children.length > 1;

  /** One Flutterwave payment covering several invoices (several children). */
  const handlePayFamily = async (feeList: StudentFee[]) => {
    const pubKey =
      activeSchool && onlinePaymentsEnabled
        ? await resolveFlutterwavePublicKey(activeSchool.id, onlinePaymentsEnabled)
        : null;
    if (!pubKey) {
      notify('info', 'Online payment is not working now', 'Please pay into the school’s account.');
      setActiveTab('fees');
      return;
    }
    const payable = feeList.filter((f) => Number(f.amount_due) - Number(f.amount_paid) > 0);
    const total = Math.round(payable.reduce((sum, f) => sum + (Number(f.amount_due) - Number(f.amount_paid)), 0) * 100) / 100;
    if (payable.length === 0 || total <= 0) return;
    const kidCount = new Set(payable.map((f) => f.student_id)).size;

    try {
      await loadFlutterwaveScript();
      const txRef = `EDB-FAM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const flw = (window as unknown as { FlutterwaveCheckout: (cfg: Record<string, unknown>) => void }).FlutterwaveCheckout;
      flw({
        public_key: pubKey,
        tx_ref: txRef,
        amount: total,
        currency: 'NGN',
        payment_options: 'card, banktransfer, ussd',
        customer: { email: profile?.email || user?.email || '', name: profile?.full_name || 'Parent' },
        meta: {
          school_id: activeSchool?.id,
          student_fee_ids: payable.map((f) => f.id),
        },
        customizations: {
          title: `${activeSchool?.name || school.name} Fees`,
          description: `School fees for ${kidCount} ${kidCount === 1 ? 'child' : 'children'}`,
        },
        callback: async (response: { transaction_id?: number }) => {
          if (!response.transaction_id) return;
          notify('info', 'Checking your payment', 'Please wait a moment.');
          const sb = requireSupabase();
          const { data, error } = await sb.functions.invoke('verify-flutterwave-payment', {
            body: {
              transaction_id: response.transaction_id,
              tx_ref: txRef,
              student_fee_ids: payable.map((f) => f.id),
              school_id: activeSchool?.id,
            },
          });
          if (error || data?.error) {
            notify('error', 'We could not confirm the payment yet', 'If money left your account, write to the school with your bank receipt.');
          } else {
            const n = Array.isArray(data?.receipts) ? data.receipts.length : payable.length;
            notify('success', 'Payment received', `${n} receipt${n === 1 ? ' is' : 's are'} ready.`);
            if (activeSchool) invalidateCachePrefix(`${activeSchool.id}:parent-`);
            await Promise.all([loadFamily(), loadChildDetails()]);
          }
        },
        onclose: () => {},
      });
    } catch {
      notify('error', 'Payment page did not open', 'Check your internet and try again.');
    }
  };

  const activeChild = children.find((c) => c.id === selectedChildId) || null;

  const openedResultsKey =
    activeSchool && user ? `edubridge:opened-results:${activeSchool.id}:${user.id}` : '';
  useEffect(() => {
    if (!openedResultsKey) return;
    try {
      setOpenedResultIds(new Set(JSON.parse(localStorage.getItem(openedResultsKey) || '[]') as string[]));
    } catch {
      setOpenedResultIds(new Set());
    }
  }, [openedResultsKey]);

  const markResultSeen = useCallback(
    (cardId: string) =>
      setOpenedResultIds((prev) => {
        if (prev.has(cardId)) return prev;
        const next = [...prev, cardId].slice(-100);
        try {
          if (openedResultsKey) localStorage.setItem(openedResultsKey, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return new Set(next);
      }),
    [openedResultsKey]
  );

  const todayFees = isAll ? family?.fees : fees;
  const todayProofs = isAll ? family?.proofs : paymentProofs;
  const todayReady = isAll ? family !== null : detailsChildId === selectedChildId;
  const todayItems = useMemo<ParentTodayItem[]>(() => {
    if (!todayReady) return [];
    return buildParentToday({
      now: new Date(),
      children: isAll ? children : children.filter((c) => c.id === selectedChildId),
      fees: todayFees || [],
      proofs: todayProofs || [],
      reportCards: (isAll ? family?.reportCards : reportCards) || [],
      attendance: (isAll ? family?.attendance : attendance) || [],
      assignments: (isAll ? family?.assignments : assignments) || [],
      submissions: (isAll ? family?.submissions : submissions) || [],
      unreadMessages: unreadMessagesCount,
      openedResultIds,
      formatMoney: (amount) => formatNaira(amount, symbol),
    });
  }, [
    assignments,
    attendance,
    children,
    family,
    isAll,
    openedResultIds,
    reportCards,
    selectedChildId,
    submissions,
    symbol,
    todayFees,
    todayProofs,
    todayReady,
    unreadMessagesCount,
  ]);

  const notices = noticesFor(announcements, 'parents', children.map((c) => c.current_class_id));
  const noticeSection = notices.length > 0 && (
    <section className="mb-8">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">From the school</h2>
        <button type="button" onClick={() => setActiveTab('communication')} className={textLink}>
          Messages
        </button>
      </div>
      <NoticeList items={notices.slice(0, 3)} />
    </section>
  );

  const openTodayItem = (item: ParentTodayItem) => {
    if (item.reportCardId) {
      const card = ((isAll ? family?.reportCards : reportCards) || []).find((c) => c.id === item.reportCardId);
      if (card) {
        setOpenCardId(card.id);
        selectChild(card.student_id);
        setActiveTab('academics');
        return;
      }
    }
    if (item.childId) selectChild(item.childId);
    setActiveTab(item.tab);
  };

  const attendancePct =
    attendance.length > 0 ? Math.round((attendance.filter((a) => isHere(a.status)).length / attendance.length) * 100) : 0;
  const outstandingTotal = fees.reduce(
    (acc, f) => acc + Math.max(0, Number(f.amount_due) - Number(f.amount_paid)),
    0
  );
  const latestAverage = reportCards[0] ? formatAverage(reportCards[0].average_score) : '—';

  const downloadReportCard = async (card: ReportCard, cardScores: StudentScore[]) => {
    setDownloadingCardId(card.id);
    try {
      const file = await buildReportCardPdf({
        schoolName: activeSchool?.name || school.name,
        schoolMotto: activeSchool?.motto ?? school.motto,
        schoolAddress: activeSchool?.address ?? school.address,
        schoolState: activeSchool?.state,
        reportCard: card,
        scores: cardScores,
        showRankings: settings?.show_class_rankings !== false,
      });
      downloadPdfFile(file);
    } catch (err) {
      notify('error', 'Could not build the PDF', err instanceof Error ? err.message : undefined);
    } finally {
      setDownloadingCardId(null);
    }
  };

  const handleConfirmHomeworkDone = async (assignment: Assignment) => {
    if (!activeSchool || !activeChild) return;
    setConfirmingHomeworkId(assignment.id);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('assignment_submissions').upsert(
        {
          school_id: activeSchool.id,
          assignment_id: assignment.id,
          student_id: activeChild.id,
          submission_text: 'Confirmed done by parent',
          status: 'submitted',
          submitted_at: new Date().toISOString(),
        },
        { onConflict: 'assignment_id,student_id' }
      );
      if (error) throw error;
      notify('success', 'Marked as done', displayHomeworkTitle(assignment.title, assignment.subject?.name));
      invalidateCachePrefix(`${activeSchool.id}:parent-`);
      await loadChildDetails();
    } catch {
      notify('error', 'Not saved', 'Check your internet and try again.');
    } finally {
      setConfirmingHomeworkId(null);
    }
  };

  const pageLoading = ['academics', 'attendance', 'assignments', 'fees'].includes(activeTab) && !todayReady;
  const addChildButton = (
    <button type="button" onClick={() => setAddChildOpen(true)} className={btnMain}>
      <Plus className="h-5 w-5" />
      Add a child
    </button>
  );

  return (
    <AppShell
      navItems={PARENT_NAV}
      mobileBottomTabs={MOBILE_BOTTOM_TABS}
      headerExtra={<CommandLauncher role="parent" onNavigate={setActiveTab} />}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      roleLabel="Parent"
      helpRole="parent"
    >
      {loading ? (
        <SkeletonRows rows={5} cols={3} />
      ) : children.length === 0 && pendingLinkCount === 0 ? (
        <AddChildPanel onboarding onLinked={() => void loadChildren()} />
      ) : children.length === 0 ? (
        // Waiting for approval: the parent can look around the whole portal meanwhile.
        <>
          <div role="status" className="mb-6 flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-amber-950">
            <Clock className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-bold">Waiting for the school</p>
              <p className="text-sm">The school must say yes before you can see your child. You can look around now.</p>
            </div>
          </div>

          {activeTab === 'communication' ? (
            <CommunicationModule allowAnnouncements={false} notices={notices} />
          ) : activeTab === 'calendar' ? (
            <CalendarModule canManage={false} />
          ) : activeTab === 'children' ? (
            <AddChildPanel onLinked={() => void loadChildren()} />
          ) : (
            <section className="rounded-2xl bg-slate-100 p-6 text-center">
              <h2 className="text-lg font-bold">
                {({
                  academics: 'Results and report cards',
                  attendance: 'Attendance',
                  fees: 'Fees and receipts',
                  assignments: 'Homework',
                  timetable: 'Class timetable',
                } as Record<string, string>)[activeTab] || 'Your family overview'}
              </h2>
              <p className="mt-1 text-slate-600">
                {({
                  academics: 'Scores and report cards will show here after the school publishes them.',
                  attendance: 'You will see each day your child was present, late or absent.',
                  fees: 'Invoices, how to pay and your receipts will show here.',
                  assignments: 'Homework set by your child’s teachers will show here.',
                  timetable: 'Your child’s weekly lessons will show here.',
                } as Record<string, string>)[activeTab] || 'A summary of your child’s results, attendance and fees will show here.'}
              </p>
              <button type="button" onClick={() => setActiveTab('communication')} className="btn-main mt-4">
                Write to the school
              </button>
              <button type="button" onClick={() => setAddChildOpen(true)} className="mt-2 block min-h-[44px] w-full text-sm font-semibold text-brand">
                Add another child
              </button>
            </section>
          )}
        </>
      ) : (
        <>
          {pendingLinkCount > 0 && (
            <div className="mb-6 rounded-xl bg-amber-50 p-4 text-amber-950">
              <p>
                <strong>Waiting for the school</strong> to add {pendingLinkCount === 1 ? 'another child' : `${pendingLinkCount} more children`} to your account.
              </p>
            </div>
          )}

          {activeTab === 'overview' && (
            <HomeGreeting greeting={greetingFor(profile?.full_name)} date={todayLine()} />
          )}

          {children.length > 1 && !['communication', 'children', 'calendar'].includes(activeTab) && (
            <PageBand className="lg:!p-4">
              <div data-tour="child-switcher" className="-mx-5 flex gap-2.5 overflow-x-auto px-5 lg:mx-0 lg:px-0">
                <ChildChip label="All children" detail={`${children.length} children`} selected={isAll} onClick={() => selectChild('all')} />
                {children.map((child) => (
                  <ChildChip
                    key={child.id}
                    label={child.first_name}
                    detail={child.class ? `${child.class.name} ${child.class.arm}`.trim() : child.admission_number}
                    avatar={<Avatar name={`${child.first_name} ${child.last_name}`} src={child.photo_url} size="sm" tone="accent" />}
                    selected={child.id === selectedChildId}
                    onClick={() => selectChild(child.id)}
                  />
                ))}
              </div>
            </PageBand>
          )}

          {activeTab === 'overview' && activeChild && todayReady && (
            <InSchoolToday name={activeChild.first_name} attendance={attendance} />
          )}

          {activeTab === 'overview' && (
            <TodayList
              title="For you"
              items={todayItems}
              loading={!todayReady}
              failed={isAll ? familyFailed : detailsFailed}
              onRetry={() => void (isAll ? loadFamily() : loadChildDetails())}
              onSelect={openTodayItem}
            />
          )}

          {!parentWelcomeDismissed && activeTab === 'overview' && (
            <div className="mb-8 rounded-2xl bg-slate-100 p-5">
              <h2 className="text-lg font-bold">Welcome</h2>
              <p className="mt-1 text-sm text-slate-700">
                {children.length === 1 ? `${children[0].first_name} is linked to you.` : `Your ${children.length} children are linked to you.`}{' '}
                See attendance, homework, results and school fees here.
              </p>
              <button
                type="button"
                onClick={() => {
                  dismissParentWelcome();
                  triggerReplayTour();
                }}
                className={`${btnPlain} mt-4`}
              >
                Show me around
              </button>
            </div>
          )}

          {activeTab === 'overview' && activeChild && (
            <div>
              {noticeSection}

              <h2 className="mb-3 text-xl font-bold">How {activeChild.first_name} is doing</h2>
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <StatCard
                  label="Attendance"
                  value={attendance.length > 0 ? `${attendancePct}%` : 'None yet'}
                  icon={CalendarCheck}
                  onClick={() => setActiveTab('attendance')}
                />
                <StatCard label="Latest average" value={latestAverage} icon={Award} onClick={() => setActiveTab('academics')} />
                <StatCard
                  label="Fees to pay"
                  value={formatNaira(outstandingTotal, symbol)}
                  icon={Wallet}
                  onClick={() => setActiveTab('fees')}
                />
                <StatCard
                  label="Homework"
                  value={assignments.filter((a) => !submissions.some((s) => s.assignment_id === a.id)).length}
                  icon={NotebookPen}
                  onClick={() => setActiveTab('assignments')}
                />
              </div>

              {onlinePaymentsEnabled && outstandingTotal > 0 && (
                <button type="button" onClick={() => void handlePayFamily(fees)} className={`${btnMain} mt-4 w-full lg:w-auto`}>
                  <CreditCard className="h-5 w-5" />
                  Pay {formatNaira(outstandingTotal, symbol)} now
                </button>
              )}
            </div>
          )}

          {activeTab === 'children' && (
            <div>
              <PageHeader title="My children" barActions={null} actions={addChildButton} />
              <List columns>
                {children.map((ch) => (
                  <ListRow
                    key={ch.id}
                    lead={<Avatar name={`${ch.first_name} ${ch.last_name}`} src={ch.photo_url} />}
                    title={`${ch.first_name} ${ch.last_name}`}
                    detail={`${ch.class ? `${ch.class.name} ${ch.class.arm}`.trim() : 'No class yet'}, number ${ch.admission_number}`}
                    onClick={() => {
                      selectChild(ch.id);
                      setActiveTab('overview');
                    }}
                  />
                ))}
              </List>
              <button type="button" onClick={() => setBulkChildrenOpen(true)} className={`${textLink} mt-4`}>
                Add more than one child
              </button>
              <StickyAction>{addChildButton}</StickyAction>
            </div>
          )}

          {activeTab === 'overview' && isAll && (
            family ? (
              <>
              {noticeSection}
              <FamilyOverview
                kids={children}
                data={family}
                symbol={symbol}
                onlinePaymentsEnabled={onlinePaymentsEnabled}
                onOpenChild={selectChild}
                onOpenChildTab={(id, tab) => {
                  selectChild(id);
                  setActiveTab(tab);
                }}
                onGoTab={setActiveTab}
                onPayAll={() => handlePayFamily(family.fees)}
              />
              </>
            ) : (
              <SkeletonRows rows={4} cols={3} />
            )
          )}

          {pageLoading && <SkeletonRows rows={5} cols={2} />}

          {activeTab === 'academics' && isAll && family && (
            <ChooseChild
              title="Results"
              kids={children}
              onOpen={selectChild}
              side={(kid) => {
                const card = family.reportCards.find((c) => c.student_id === kid.id);
                return card ? formatAverage(card.average_score) : 'No result yet';
              }}
            />
          )}
          {activeTab === 'academics' && activeChild && !pageLoading && (
            <ChildResults
              key={`${activeChild.id}:${openCardId ?? ''}`}
              child={activeChild}
              cards={reportCards}
              scores={scores}
              openCardId={openCardId}
              showRankings={settings?.show_class_rankings !== false}
              downloadingId={downloadingCardId}
              onSeen={markResultSeen}
              onFull={(card, cardScores) => setViewReport({ card, scores: cardScores })}
              onDownload={(card, cardScores) => void downloadReportCard(card, cardScores)}
            />
          )}

          {activeTab === 'attendance' && isAll && family && (
            <ChooseChild
              title="Attendance"
              kids={children}
              onOpen={selectChild}
              side={(kid) => {
                const rows = family.attendance.filter((a) => a.student_id === kid.id).slice(0, 90);
                return rows.length ? `${rows.filter((a) => isHere(a.status)).length} of ${rows.length} days` : 'Not marked yet';
              }}
            />
          )}
          {activeTab === 'attendance' && activeChild && !pageLoading && (
            <ChildAttendance key={activeChild.id} child={activeChild} records={attendance} />
          )}

          {activeTab === 'assignments' && isAll && family && (
            <ChooseChild
              title="Homework"
              kids={children}
              onOpen={selectChild}
              side={(kid) => {
                const left = (family.assignments || []).filter(
                  (a) =>
                    a.class_id === kid.current_class_id &&
                    !(family.submissions || []).some((s) => s.assignment_id === a.id && s.student_id === kid.id)
                ).length;
                return left ? `${left} to finish` : 'All done';
              }}
            />
          )}
          {activeTab === 'assignments' && activeChild && !pageLoading && (
            <ChildHomework
              key={activeChild.id}
              child={activeChild}
              assignments={assignments}
              submissions={submissions}
              savingId={confirmingHomeworkId}
              onDone={(a) => void handleConfirmHomeworkDone(a)}
            />
          )}

          {activeTab === 'fees' && !pageLoading && (
            <ParentFees
              key={selectedChildId}
              kids={isAll ? children : children.filter((c) => c.id === selectedChildId)}
              fees={todayFees || []}
              payments={(isAll ? family?.payments : payments) || []}
              proofs={todayProofs || []}
              symbol={symbol}
              onlinePayments={onlinePaymentsEnabled}
              onPayOnline={(list) => void handlePayFamily(list)}
              onProofSent={() => {
                if (activeSchool) invalidateCachePrefix(`${activeSchool.id}:parent-`);
                void Promise.all([loadChildDetails(), loadFamily()]);
              }}
              onReceipt={setReceiptPayment}
              onMessageSchool={() => setActiveTab('communication')}
            />
          )}

          {activeTab === 'timetable' && (
            <TimetableModule mode="parent" childrenList={children} selectedChildId={selectedChildId} />
          )}
          {activeTab === 'communication' && <CommunicationModule allowAnnouncements={false} notices={notices} />}
          {activeTab === 'calendar' && <CalendarModule canManage={false} />}
        </>
      )}



      <ReportCardModal
        open={Boolean(viewReport)}
        onClose={() => setViewReport(null)}
        school={activeSchool}
        reportCard={viewReport?.card || null}
        scores={viewReport?.scores || []}
        showRankings={settings?.show_class_rankings !== false}
        gradingScale={settings?.grading_scale}
      />

      <PaymentReceiptModal
        open={Boolean(receiptPayment)}
        onClose={() => setReceiptPayment(null)}
        school={activeSchool}
        payment={receiptPayment}
        currencySymbol={symbol}
      />

      <Modal
        open={addChildOpen}
        onClose={() => setAddChildOpen(false)}
        size="lg"
        title="Add a child"
      >
        <AddChildPanel
          onLinked={() => {
            void loadChildren();
          }}
        />
      </Modal>

      <BulkAddChildrenModal
        open={bulkChildrenOpen}
        onClose={() => setBulkChildrenOpen(false)}
        onSubmitted={() => void loadChildren()}
      />

      <ProductTour
        role="parent"
        autoStart={!loading && activeTab === 'overview' && children.length > 0 && parentWelcomeDismissed}
        hiddenStepIds={children.length > 1 ? undefined : SINGLE_CHILD_HIDDEN_STEPS}
        onNavigate={setActiveTab}
      />
    </AppShell>
  );
}
