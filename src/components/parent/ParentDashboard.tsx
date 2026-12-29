import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  Download,
  FileText,
  GraduationCap,
  LayoutDashboard,
  MessageCircle,
  MessageSquare,
  Plus,
  Receipt,
  Users,
} from 'lucide-react';
import { useAuth, useSchool } from '../../context/AuthContext';
import { cacheKey, getCached, invalidateCachePrefix, setCached } from '../../lib/cache';
import {
  buildGradeLegend,
  displayHomeworkTitle,
  formatAverage,
  formatDate,
  formatDateTime,
  formatDueChip,
  formatNaira,
  formatScore,
  loadFlutterwaveScript,
} from '../../lib/formatters';
import {
  buildPaymentReceiptPdf,
  buildReportCardPdf,
  downloadPdfFile,
  sharePdfOnWhatsApp,
} from '../../lib/sharePdf';
import { requireSupabase } from '../../lib/supabase';
import { buildParentToday, splitUnpaidFees, type ParentTodayItem } from '../../lib/today';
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
import { BankTransferModal } from './BankTransferModal';
import { FamilyAcademics, FamilyAttendance, FamilyFees, FamilyOverview, type FamilyData } from './FamilyViews';
import { PaymentReceiptModal, ReportCardModal } from '../shared/PrintViews';
import {
  Avatar,
  EmptyState,
  Modal,
  PageHeader,
  SkeletonRows,
  StatCard,
  StatusText,
} from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ExportButton } from '../ui/ExportButton';
import { ProductTour } from '../help/ProductTour';
import { triggerReplayTour } from '../../lib/tours';

const PARENT_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Home' },
  { id: 'children', label: 'My Children', icon: Users, group: 'Home' },
  { id: 'timetable', label: 'Timetable', icon: Clock, group: 'Learning' },
  { id: 'academics', label: 'Results', icon: Award, group: 'Learning' },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck, group: 'Learning' },
  { id: 'assignments', label: 'Homework', icon: ClipboardList, group: 'Learning' },
  { id: 'fees', label: 'Fees & Payments', icon: CreditCard, group: 'Fees' },
  { id: 'communication', label: 'Messages', icon: MessageSquare, group: 'Updates' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'Updates' },
];

/** With one child there is nothing to switch between. */
const SINGLE_CHILD_HIDDEN_STEPS = ['child-switcher'];

const PARENT_TAB_IDS = PARENT_NAV.map((i) => i.id);

const MOBILE_BOTTOM_TABS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'academics', label: 'Results', icon: Award },
  { id: 'fees', label: 'Fees', icon: CreditCard },
  { id: 'communication', label: 'Messages', icon: MessageSquare },
];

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
  const [bankTransferFee, setBankTransferFee] = useState<StudentFee | null>(null);
  const [bankTransferBatch, setBankTransferBatch] = useState<StudentFee[] | undefined>();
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
        .limit(5),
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
    const [attRes, rcRes, scRes, feeRes, payRes, proofRes, hwRes, subRes] = await Promise.all([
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
    ]);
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
      notify('info', 'Online payment unavailable', 'Use the school bank transfer details on the School Fees tab.');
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
          notify('info', 'Verifying transaction...', 'Confirming with payment server.');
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
            notify('error', 'Verification failed', data?.error || error?.message);
          } else {
            const n = Array.isArray(data?.receipts) ? data.receipts.length : payable.length;
            notify('success', 'Payment Verified', `${n} receipt${n === 1 ? '' : 's'} issued, one per child invoice.`);
            if (activeSchool) invalidateCachePrefix(`${activeSchool.id}:parent-`);
            await Promise.all([loadFamily(), loadChildDetails()]);
          }
        },
        onclose: () => {},
      });
    } catch (err) {
      notify('error', 'Unable to open checkout', err instanceof Error ? err.message : undefined);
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

  const viewedCardId = viewReport?.card.id;
  useEffect(() => {
    if (!viewedCardId || !openedResultsKey) return;
    setOpenedResultIds((prev) => {
      if (prev.has(viewedCardId)) return prev;
      const next = [...prev, viewedCardId].slice(-100);
      try {
        localStorage.setItem(openedResultsKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return new Set(next);
    });
  }, [openedResultsKey, viewedCardId]);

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

  const openTodayItem = (item: ParentTodayItem) => {
    // Without online payment there is one way to pay, so go straight to it.
    if (item.key === 'fees' && !onlinePaymentsEnabled) {
      const batch = splitUnpaidFees(todayFees || [], todayProofs || []).payable.map((f) => ({
        ...f,
        student: children.find((c) => c.id === f.student_id) || f.student,
      }));
      if (batch.length > 0) {
        setBankTransferBatch(batch);
        setBankTransferFee(batch[0]);
        return;
      }
    }
    if (item.reportCardId) {
      const card = ((isAll ? family?.reportCards : reportCards) || []).find((c) => c.id === item.reportCardId);
      const cardScores = ((isAll ? family?.scores : scores) || []).filter(
        (s) => s.examination_id === card?.examination_id && s.student_id === card?.student_id
      );
      if (card) {
        setViewReport({ card, scores: cardScores });
        return;
      }
    }
    if (item.childId) selectChild(item.childId);
    setActiveTab(item.tab);
  };

  const presentOrLate = attendance.filter(
    (a) => a.status === 'present' || a.status === 'late' || a.status === 'excused'
  ).length;
  const attendancePct = attendance.length > 0 ? Math.round((presentOrLate / attendance.length) * 100) : 0;
  const outstandingTotal = fees.reduce(
    (acc, f) => acc + Math.max(0, Number(f.amount_due) - Number(f.amount_paid)),
    0
  );
  const latestAverage = reportCards[0] ? formatAverage(reportCards[0].average_score) : '—';

  const handlePayWithFlutterwave = async (fee: StudentFee) => {
    const pubKey =
      activeSchool && onlinePaymentsEnabled
        ? await resolveFlutterwavePublicKey(activeSchool.id, onlinePaymentsEnabled)
        : null;
    if (!pubKey) {
      notify(
        'info',
        'Online payment unavailable',
        'Online payment is not available right now. Please use the school bank account details below.'
      );
      return;
    }
    const balance = Math.max(0, Number(fee.amount_due) - Number(fee.amount_paid));
    if (balance <= 0) return;

    try {
      await loadFlutterwaveScript();
      const txRef = `EDB-${fee.id.slice(0, 8)}-${Date.now()}`;
      const flw = (window as unknown as { FlutterwaveCheckout: (cfg: Record<string, unknown>) => void })
        .FlutterwaveCheckout;
      flw({
        public_key: pubKey,
        tx_ref: txRef,
        amount: balance,
        currency: 'NGN',
        payment_options: 'card, banktransfer, ussd',
        customer: {
          email: profile?.email || user?.email || '',
          name: profile?.full_name || 'Parent',
        },
        meta: {
          school_id: activeSchool?.id,
          student_fee_id: fee.id,
        },
        customizations: {
          title: `${activeSchool?.name || school.name} Fees`,
          description: `${fee.fee_category?.name || 'School Fee'} for ${activeChild?.first_name}`,
        },
        callback: async (response: { transaction_id?: number }) => {
          if (!response.transaction_id) return;
          notify('info', 'Verifying transaction...', 'Confirming with payment server.');
          const sb = requireSupabase();
          const { data, error } = await sb.functions.invoke('verify-flutterwave-payment', {
            body: {
              transaction_id: response.transaction_id,
              tx_ref: txRef,
              student_fee_id: fee.id,
              school_id: activeSchool?.id,
            },
          });
          if (error || data?.error) {
            notify('error', 'Verification failed', data?.error || error?.message);
          } else {
            notify('success', 'Payment Verified', `Receipt ${data.payment?.receipt_number} issued.`);
            if (activeSchool) invalidateCachePrefix(`${activeSchool.id}:parent-`);
            await Promise.all([loadChildDetails(), loadFamily()]);
          }
        },
        onclose: () => {},
      });
    } catch (err) {
      notify('error', 'Unable to open checkout', err instanceof Error ? err.message : undefined);
    }
  };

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
    } catch (err) {
      notify('error', 'Could not confirm homework', err instanceof Error ? err.message : undefined);
    } finally {
      setConfirmingHomeworkId(null);
    }
  };

  return (
    <AppShell
      navItems={PARENT_NAV}
      mobileBottomTabs={MOBILE_BOTTOM_TABS}
      headerExtra={<CommandLauncher role="parent" onNavigate={setActiveTab} />}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      roleLabel="Parent Portal"
      helpRole="parent"
    >
      {loading ? (
        <SkeletonRows rows={5} cols={3} />
      ) : children.length === 0 && pendingLinkCount === 0 ? (
        <AddChildPanel onboarding onLinked={() => void loadChildren()} />
      ) : children.length === 0 ? (
        // Waiting for approval: the parent can look around the whole portal meanwhile.
        <>
          <div role="status" className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
            <Clock className="h-5 w-5 shrink-0 text-amber-700" />
            <div className="text-sm">
              <p className="font-bold">Waiting for school approval</p>
              <p className="text-xs">You can look around now. Your child’s information appears once the school approves.</p>
            </div>
          </div>

          {activeTab === 'communication' ? (
            <CommunicationModule allowAnnouncements={false} />
          ) : activeTab === 'calendar' ? (
            <CalendarModule canManage={false} />
          ) : activeTab === 'children' ? (
            <AddChildPanel onLinked={() => void loadChildren()} />
          ) : (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
              <h2 className="text-base font-bold text-slate-900">
                {({
                  academics: 'Results and report cards',
                  attendance: 'Attendance',
                  fees: 'Fees and receipts',
                  assignments: 'Homework',
                  timetable: 'Class timetable',
                } as Record<string, string>)[activeTab] || 'Your family overview'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {({
                  academics: 'Scores and report cards will show here after the school publishes them.',
                  attendance: 'You will see each day your child was present, late or absent.',
                  fees: 'Invoices, how to pay and your receipts will show here.',
                  assignments: 'Homework set by your child’s teachers will show here.',
                  timetable: 'Your child’s weekly lessons will show here.',
                } as Record<string, string>)[activeTab] || 'A summary of your child’s results, attendance and fees will show here.'}
              </p>
              <button type="button" onClick={() => setActiveTab('communication')} className="mt-4 min-h-[44px] rounded-lg bg-brand px-4 text-sm font-semibold text-white">
                Message the school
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
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  <strong>Waiting for school approval:</strong> {pendingLinkCount} child-link request
                  {pendingLinkCount === 1 ? ' is' : 's are'} being reviewed by the School Office.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('communication')}
                className="font-semibold text-amber-900 underline underline-offset-2"
              >
                Message office
              </button>
            </div>
          )}

          {!parentWelcomeDismissed && activeTab === 'overview' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-emerald-950">
                  Welcome! {children.length === 1 ? `${children[0].first_name} is linked` : `${children.length} children are linked`}
                </p>
                <p className="mt-0.5 text-xs text-emerald-900/90">
                  Check attendance, homework, term results, and school fees in ₦ right from your phone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  dismissParentWelcome();
                  triggerReplayTour();
                }}
                className="min-h-[40px] shrink-0 rounded-lg bg-emerald-700 px-3.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Start quick tour
              </button>
            </div>
          )}

          {/* Multi-Child Switcher Bar */}
          <div data-tour="child-switcher" className="mb-5 flex items-center gap-2 overflow-x-auto pb-1">
            {children.length > 1 && (
              <button
                type="button"
                onClick={() => selectChild('all')}
                className={`flex min-h-[48px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-left text-xs font-bold transition-colors ${
                  isAll ? 'border-blue-600 bg-blue-50/70 text-slate-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Users className="h-4 w-4" />
                <span className="whitespace-nowrap">All children</span>
              </button>
            )}
            {children.map((child) => {
              const selected = child.id === selectedChildId;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => selectChild(child.id)}
                  className={`flex min-h-[48px] shrink-0 items-center gap-3 rounded-xl border px-3.5 py-2 text-left transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Avatar name={`${child.first_name} ${child.last_name}`} src={child.photo_url} size="sm" />
                  <div>
                    <p className="text-xs font-bold whitespace-nowrap">
                      {child.first_name} {child.last_name}
                    </p>
                    <p className="text-[11px] text-slate-500 whitespace-nowrap">
                      {child.class ? `${child.class.name} ${child.class.arm}` : child.admission_number}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {activeTab === 'overview' && (
            <TodayList
              items={todayItems}
              loading={!todayReady}
              failed={isAll ? familyFailed : detailsFailed}
              onRetry={() => void (isAll ? loadFamily() : loadChildDetails())}
              onSelect={openTodayItem}
            />
          )}

          {activeTab === 'overview' && activeChild && (
            <div>
              <PageHeader
                title={`${activeChild.first_name} ${activeChild.last_name}`}
                subtitle={`${activeChild.class ? `${activeChild.class.name} ${activeChild.class.arm}` : ''} · Admission No: ${activeChild.admission_number}`}
                actions={
                  onlinePaymentsEnabled && outstandingTotal > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handlePayFamily(fees)}
                      className="inline-flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-brand px-4 text-xs font-bold text-white"
                    >
                      <CreditCard className="h-4 w-4" />
                      <span className="tabular-nums">Pay now · {formatNaira(outstandingTotal, symbol)}</span>
                    </button>
                  ) : undefined
                }
              />

              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <StatCard
                  label="Attendance Rate"
                  value={`${attendancePct}%`}
                  meta="Tap to view history"
                  icon={CalendarCheck}
                  tone="emerald"
                  onClick={() => setActiveTab('attendance')}
                />
                <StatCard
                  label="Latest Average"
                  value={latestAverage}
                  meta="Tap for report cards"
                  icon={Award}
                  tone="blue"
                  onClick={() => setActiveTab('academics')}
                />
                <StatCard
                  label="Outstanding Fees"
                  value={formatNaira(outstandingTotal, symbol)}
                  meta={
                    outstandingTotal > 0
                      ? onlinePaymentsEnabled
                        ? 'Tap to pay or view details'
                        : 'Tap to view fee details'
                      : 'View verified receipts'
                  }
                  icon={CreditCard}
                  tone={outstandingTotal > 0 ? 'red' : 'emerald'}
                  onClick={() => setActiveTab('fees')}
                />
                <StatCard
                  label="Open homework"
                  value={assignments.filter((a) => !submissions.some((s) => s.assignment_id === a.id)).length}
                  meta="Tap to view homework"
                  icon={ClipboardList}
                  tone="amber"
                  onClick={() => setActiveTab('assignments')}
                />
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Newest Published Result
                    </p>
                    {reportCards[0] ? (
                      <>
                        <p className="mt-1 text-sm font-bold text-slate-900">
                          {reportCards[0].examination?.title || 'Term Report Card'}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          Average {formatAverage(reportCards[0].average_score)}
                          {settings?.show_class_rankings !== false && reportCards[0].class_position
                            ? ` · Position ${reportCards[0].class_position}/${reportCards[0].total_students_in_class}`
                            : ''}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">No published report card yet.</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (reportCards[0]) {
                        setViewReport({
                          card: reportCards[0],
                          scores: scores.filter((s) => s.examination_id === reportCards[0].examination_id),
                        });
                      } else {
                        setActiveTab('academics');
                      }
                    }}
                    className="min-h-[38px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    {reportCards[0] ? 'Open Report Card' : 'View Academics'}
                  </button>
                </section>

                <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Unread Messages
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
                      {unreadMessagesCount > 0
                        ? `${unreadMessagesCount} unread message${unreadMessagesCount === 1 ? '' : 's'}`
                        : 'All messages read'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Direct messages with teachers and bursar
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('communication')}
                    className="min-h-[38px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    Open Messages
                  </button>
                </section>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">Upcoming Homework</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('assignments')}
                      className="min-h-[36px] text-xs font-semibold text-brand hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {assignments.length === 0 ? (
                      <p className="text-xs text-slate-500">No active homework.</p>
                    ) : (
                      assignments.slice(0, 3).map((a) => {
                        const due = formatDueChip(a.due_date);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setActiveTab('assignments')}
                            className="block w-full border-b border-slate-100 pb-2 text-left text-xs last:border-0 hover:bg-slate-50/70"
                          >
                            <p className="font-semibold text-slate-900">
                              {displayHomeworkTitle(a.title, a.subject?.name)}
                            </p>
                            <p className="mt-0.5 text-slate-500 tabular-nums">
                              {a.subject?.name}
                              {due ? ` · ${due.label} (${due.relative})` : ''}
                            </p>
                          </button>
                        );
                      })
                    )}
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-slate-900">School Announcements</h2>
                  <div className="mt-3 space-y-3">
                    {announcements.length === 0 ? (
                      <p className="text-xs text-slate-500">No announcements yet.</p>
                    ) : (
                      announcements.slice(0, 3).map((a) => (
                        <div key={a.id} className="border-b border-slate-100 pb-2 text-xs last:border-0">
                          <p className="font-semibold text-slate-900">{a.title}</p>
                          <p className="mt-0.5 line-clamp-2 text-slate-600">{a.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {activeTab === 'children' && (
            <div>
              <PageHeader
                title="My Children"
                subtitle="Switch between linked children, inspect profiles, or request to link more siblings."
                helpId="parent-add-child"
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkChildrenOpen(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Users className="h-4 w-4" />
                      <span>Add several children</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddChildOpen(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add child</span>
                    </button>
                  </div>
                }
              />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {children.map((ch) => (
                  <div key={ch.id} className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center gap-4">
                      <Avatar name={`${ch.first_name} ${ch.last_name}`} src={ch.photo_url} size="lg" />
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {ch.first_name} {ch.last_name}
                        </h3>
                        <p className="font-mono text-xs text-slate-600">{ch.admission_number}</p>
                        <p className="mt-0.5 text-xs text-blue-700">
                          {ch.class ? `${ch.class.name} ${ch.class.arm}` : 'Class Unassigned'}
                        </p>
                      </div>
                    </div>
                    <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          selectChild(ch.id);
                          setActiveTab('overview');
                        }}
                        className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white"
                      >
                        View Dashboard
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'overview' && isAll && (
            family ? (
              <FamilyOverview
                kids={children}
                data={family}
                symbol={symbol}
                onlinePaymentsEnabled={onlinePaymentsEnabled}
                unreadMessagesCount={unreadMessagesCount}
                onOpenChild={selectChild}
                onOpenChildTab={(id, tab) => {
                  selectChild(id);
                  setActiveTab(tab);
                }}
                onGoTab={setActiveTab}
                onOpenReport={(card, sc) => setViewReport({ card, scores: sc })}
                onPayAll={() => handlePayFamily(family.fees)}
              />
            ) : (
              <SkeletonRows rows={4} cols={3} />
            )
          )}

          {activeTab === 'academics' && isAll && family && (
            <FamilyAcademics
              kids={children}
              data={family}
              showRankings={settings?.show_class_rankings !== false}
              gradingScale={settings?.grading_scale}
              onOpenReport={(card, sc) => setViewReport({ card, scores: sc })}
              onDownloadReport={(card, sc) => void downloadReportCard(card, sc)}
            />
          )}

          {activeTab === 'attendance' && isAll && family && <FamilyAttendance kids={children} data={family} />}

          {activeTab === 'fees' && isAll && family && (
            <FamilyFees
              kids={children}
              data={family}
              symbol={symbol}
              onlinePaymentsEnabled={onlinePaymentsEnabled}
              bankLine={settings?.bank_account_number ? `${settings.bank_name} · ${settings.bank_account_number} · ${settings.bank_account_name}` : undefined}
              onPay={handlePayFamily}
              onBankTransfer={(f) => setBankTransferFee(f)}
              onReceipt={setReceiptPayment}
              onShareReceipt={async (p) => {
                const schoolName = activeSchool?.name || school.name;
                const file = await buildPaymentReceiptPdf({
                  schoolName,
                  schoolAddress: activeSchool?.address ?? school.address,
                  payment: p,
                  currencySymbol: symbol,
                });
                const studentName = p.student
                  ? `${p.student.first_name} ${p.student.last_name}`.trim()
                  : 'Student';
                const outcome = await sharePdfOnWhatsApp({
                  file,
                  title: `Fee Receipt · ${p.receipt_number}`,
                  text: `${schoolName} Fee Receipt (${p.receipt_number}) for ${studentName}: ${formatNaira(p.amount, symbol)} verified.`,
                });
                if (outcome === 'fallback') {
                  notify('info', 'PDF receipt downloaded', 'Attach the downloaded PDF inside WhatsApp.');
                }
              }}
            />
          )}

          {activeTab === 'assignments' && isAll && (
            <div>
              <PageHeader title="Homework" subtitle="Choose a child to see and submit their homework." />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {children.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectChild(c.id)}
                    className="flex min-h-[56px] items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:bg-slate-50"
                  >
                    <Avatar name={`${c.first_name} ${c.last_name}`} src={c.photo_url} size="sm" />
                    <span className="text-sm font-semibold text-slate-900">{c.first_name} {c.last_name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'academics' && !isAll && (
            <div>
              <PageHeader
                title="Results & Report Cards"
                subtitle="Published examination results, CA scores, and downloadable PDF report cards."
                helpId="parent-results"
              />
              {reportCards.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No published report cards yet"
                  description="When your child's teachers submit scores and the school publishes results, you can view and download PDF report cards here."
                  helpId="parent-results"
                />
              ) : (
                <div className="space-y-4">
                  {reportCards.map((rc) => {
                    const cardScores = scores.filter((s) => s.examination_id === rc.examination_id);
                    const legend = buildGradeLegend(settings?.grading_scale);
                    return (
                      <div key={rc.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <h3 className="text-base font-bold text-slate-900">
                              {rc.examination?.title || 'Term Report Card'}
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                              Average: {formatAverage(rc.average_score)}
                              {settings?.show_class_rankings !== false && rc.class_position
                                ? ` · Class Position: ${rc.class_position}/${rc.total_students_in_class}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setViewReport({ card: rc, scores: cardScores })}
                              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:flex-none"
                            >
                              <FileText className="h-4 w-4" />
                              <span>View report card</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingCardId === rc.id}
                              onClick={() => void downloadReportCard(rc, cardScores)}
                              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60 sm:flex-none"
                            >
                              <Download className="h-4 w-4" />
                              <span>{downloadingCardId === rc.id ? 'Building PDF...' : 'Download PDF'}</span>
                            </button>
                          </div>
                        </div>

                        {cardScores.length > 0 && (
                          <>
                            {/* Mobile: fits 360px cleanly with Grade always visible */}
                            <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 md:hidden">
                              {cardScores.map((sc) => (
                                <div key={sc.id} className="px-3 py-2.5 text-xs">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="min-w-0 truncate font-semibold text-slate-900">
                                      {sc.subject?.name}
                                    </span>
                                    <div className="flex shrink-0 items-center gap-2 tabular-nums">
                                      <span className="font-bold text-slate-900">{formatScore(sc.total_score)}</span>
                                      <span className="inline-flex min-w-[2.25rem] justify-center rounded bg-slate-100 px-1.5 py-0.5 font-bold text-brand">
                                        {sc.grade || '—'}
                                      </span>
                                    </div>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                    CA {formatScore(Number(sc.ca1_score) + Number(sc.ca2_score))} · Exam {formatScore(sc.exam_score)}
                                  </p>
                                </div>
                              ))}
                            </div>

                            {/* Desktop table */}
                            <div className="mt-4 hidden overflow-x-auto md:block">
                              <table className="w-full text-left text-xs">
                                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2">Subject</th>
                                    <th className="px-3 py-2 text-right">CA</th>
                                    <th className="px-3 py-2 text-right">Exam</th>
                                    <th className="px-3 py-2 text-right">Total</th>
                                    <th className="px-3 py-2">Grade</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {cardScores.map((sc) => (
                                    <tr key={sc.id}>
                                      <td className="px-3 py-2 font-medium text-slate-900">{sc.subject?.name}</td>
                                      <td className="px-3 py-2 text-right tabular-nums">
                                        {formatScore(Number(sc.ca1_score) + Number(sc.ca2_score))}
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums">{formatScore(sc.exam_score)}</td>
                                      <td className="px-3 py-2 text-right font-bold tabular-nums">
                                        {formatScore(sc.total_score)}
                                      </td>
                                      <td className="px-3 py-2 font-semibold text-brand">{sc.grade}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>

                            <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 tabular-nums">
                              <span className="font-semibold text-slate-700">Grade key: </span>
                              {legend.map((b) => `${b.grade} (${b.min}–${b.max})`).join(' · ')}
                            </p>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'attendance' && !isAll && (() => {
            const currentMonthPrefix = new Date().toISOString().slice(0, 7);
            const monthRows = attendance.filter((a) => a.attendance_date.startsWith(currentMonthPrefix));
            const monthPresent = monthRows.filter((a) => a.status === 'present').length;
            const monthLate = monthRows.filter((a) => a.status === 'late').length;
            const monthAbsent = monthRows.filter((a) => a.status === 'absent').length;
            const monthExcused = monthRows.filter((a) => a.status === 'excused').length;
            const monthRate = monthRows.length > 0 ? Math.round(((monthPresent + monthLate + monthExcused) / monthRows.length) * 100) : null;
            return (
            <div className="space-y-4">
              <PageHeader
                title="Attendance History"
                subtitle={`Overall attendance rate: ${attendancePct}% across ${attendance.length} recorded school days`}
                actions={
                  <ExportButton
                    label="Attendance"
                    title={`Attendance History · ${activeChild?.first_name ?? ''} ${activeChild?.last_name ?? ''}`.trim()}
                    filename={`attendance-${activeChild?.admission_number}`}
                    load={() => ({
                      headers: ['Date', 'Status', 'Period', 'Notes'],
                      rows: attendance.map((a) => [a.attendance_date, a.status, a.period_label || '', a.remarks || '']),
                    })}
                  />
                }
              />

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3.5 sm:col-span-1">
                  <p className="text-[11px] font-medium text-slate-500">This Month</p>
                  <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{monthRate === null ? '—' : `${monthRate}%`}</p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-emerald-700">Present</p>
                  <p className="mt-1 text-xl font-bold text-emerald-800 tabular-nums">{monthPresent}</p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-red-700">Absent</p>
                  <p className="mt-1 text-xl font-bold text-red-800 tabular-nums">{monthAbsent}</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-amber-800">Late</p>
                  <p className="mt-1 text-xl font-bold text-amber-900 tabular-nums">{monthLate}</p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-blue-700">Excused</p>
                  <p className="mt-1 text-xl font-bold text-blue-800 tabular-nums">{monthExcused}</p>
                </div>
              </div>

              {attendance.length === 0 ? (
                <EmptyState
                  icon={CalendarCheck}
                  title="No attendance records yet"
                  description="Daily attendance marked by your child's teacher appears here."
                />
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {attendance.map((a) => (
                        <tr key={a.id}>
                          <td className="px-4 py-3 text-xs font-medium text-slate-900">
                            {formatDate(a.attendance_date)}
                            {a.period_label && <span className="ml-1.5 text-[11px] text-slate-400">· {a.period_label}</span>}
                          </td>
                          <td className="px-4 py-3">
                            <StatusText
                              tone={
                                a.status === 'present'
                                  ? 'success'
                                  : a.status === 'late'
                                  ? 'warning'
                                  : a.status === 'excused'
                                  ? 'info'
                                  : 'danger'
                              }
                              label={a.status}
                            />
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">{a.remarks || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            );
          })()}

          {activeTab === 'fees' && !isAll && (
            <div className="space-y-6">
              <PageHeader
                title="School Fees & Receipts"
                subtitle={
                  onlinePaymentsEnabled
                    ? 'View your fee breakdown, pay securely online, or use the school bank details.'
                    : 'View your fee breakdown, school bank transfer details, and verified receipts.'
                }
              />

              {settings?.bank_account_number && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-slate-800">
                  <p className="font-semibold text-slate-900">School Bank Transfer Account</p>
                  <p className="mt-1 font-mono">
                    {settings.bank_name} · {settings.bank_account_number} · {settings.bank_account_name}
                  </p>
                </div>
              )}

              <div className="space-y-3">
                {fees.length === 0 ? (
                  <EmptyState
                    icon={CreditCard}
                    title="No fee invoices assigned"
                    description="Termly fee invoices for your child will appear here."
                  />
                ) : (
                  fees.map((f) => {
                    const balance = Math.max(0, Number(f.amount_due) - Number(f.amount_paid));
                    const latestProof = paymentProofs.find((pr) => pr.student_fee_id === f.id);
                    const hasPendingProof = latestProof?.status === 'pending';
                    const wasRejected = latestProof?.status === 'rejected' && balance > 0;
                    return (
                      <div key={f.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <h3 className="text-sm font-bold text-slate-900">
                              {f.fee_category?.name} · {f.term?.name}
                            </h3>
                            <p className="mt-1 text-xs text-slate-600 tabular-nums">
                              Due: {formatNaira(f.amount_due, symbol)} · Paid: {formatNaira(f.amount_paid, symbol)} ·
                              Balance: <span className="font-bold text-slate-900">{formatNaira(balance, symbol)}</span>
                            </p>
                            {wasRejected && latestProof.rejection_reason && (
                              <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
                                Last proof rejected: {latestProof.rejection_reason}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusText
                              tone={
                                hasPendingProof
                                  ? 'warning'
                                  : f.status === 'paid'
                                  ? 'success'
                                  : f.status === 'partial'
                                  ? 'warning'
                                  : 'danger'
                              }
                              label={hasPendingProof ? 'Awaiting confirmation' : f.status}
                            />
                            {balance > 0 && !hasPendingProof && (
                              <button
                                type="button"
                                onClick={() => setBankTransferFee(f)}
                                className="min-h-[42px] rounded-lg border border-brand/30 bg-blue-50 px-3.5 text-xs font-semibold text-brand hover:bg-blue-100"
                              >
                                Pay by Bank Transfer
                              </button>
                            )}
                            {onlinePaymentsEnabled && balance > 0 && (
                              <button
                                type="button"
                                onClick={() => handlePayWithFlutterwave(f)}
                                className="min-h-[42px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
                              >
                                Pay {formatNaira(balance, symbol)}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {payments.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="mb-3 text-sm font-semibold text-slate-900">Verified Payment Receipts</h2>
                  <div className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                        <div>
                          <p className="font-mono font-semibold text-slate-900">{p.receipt_number}</p>
                          <p className="text-slate-500">
                            {formatNaira(p.amount, symbol)} · {p.payment_method.replace('_', ' ')} ·{' '}
                            {formatDateTime(p.paid_at)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const schoolName = activeSchool?.name || school.name;
                              const file = await buildPaymentReceiptPdf({
                                schoolName,
                                schoolAddress: activeSchool?.address ?? school.address,
                                payment: p,
                                currencySymbol: symbol,
                              });
                              const studentName = p.student
                                ? `${p.student.first_name} ${p.student.last_name}`.trim()
                                : 'Student';
                              const outcome = await sharePdfOnWhatsApp({
                                file,
                                title: `Fee Receipt · ${p.receipt_number}`,
                                text: `${schoolName} Fee Receipt (${p.receipt_number}) for ${studentName}: ${formatNaira(p.amount, symbol)} verified.`,
                              });
                              if (outcome === 'fallback') {
                                notify('info', 'PDF receipt downloaded', 'Attach the downloaded PDF inside WhatsApp.');
                              }
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span>WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const file = await buildPaymentReceiptPdf({
                                schoolName: activeSchool?.name || school.name,
                                schoolAddress: activeSchool?.address ?? school.address,
                                payment: p,
                                currencySymbol: symbol,
                              });
                              downloadPdfFile(file);
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                            <span>Download PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setReceiptPayment(p)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <span>View</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === 'assignments' && !isAll && (
            <div>
              <PageHeader
                title="Homework"
                subtitle="See homework given to your child and confirm when it is done."
                helpId="parent-homework"
              />
              {assignments.length === 0 ? (
                <EmptyState
                  icon={ClipboardList}
                  title="No homework right now"
                  description="Homework posted by your child's teachers will appear here with due dates."
                  helpId="parent-homework"
                />
              ) : (
                <div className="space-y-3">
                  {assignments.map((a) => {
                    const sub = submissions.find((s) => s.assignment_id === a.id);
                    const due = formatDueChip(a.due_date);
                    const isDone = Boolean(sub);
                    return (
                      <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-brand">{a.subject?.name}</p>
                            <h3 className="mt-1 text-base font-bold text-slate-900">
                              {displayHomeworkTitle(a.title, a.subject?.name)}
                            </h3>
                          </div>
                          <StatusText
                            tone={isDone ? 'success' : 'warning'}
                            label={isDone ? 'Done' : 'Pending'}
                          />
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-600">{a.instructions}</p>
                        {due && (
                          <div className="mt-3">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium tabular-nums ${
                                due.isOverdue && !isDone
                                  ? 'border-red-200 bg-red-50 text-red-700'
                                  : 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              <span>{due.label}</span>
                              <span className={due.isOverdue && !isDone ? 'text-red-600' : 'text-slate-500'}>
                                · {due.relative}
                              </span>
                            </span>
                          </div>
                        )}
                        <div className="mt-4 border-t border-slate-100 pt-3 text-xs">
                          {isDone ? (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-4 w-4" />
                              <span>
                                Done{sub?.submitted_at ? ` · ${formatDateTime(sub.submitted_at)}` : ''}
                              </span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={confirmingHomeworkId === a.id}
                              onClick={() => handleConfirmHomeworkDone(a)}
                              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-hover disabled:opacity-60 sm:w-auto"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              <span>{confirmingHomeworkId === a.id ? 'Confirming...' : 'Confirm done'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'timetable' && (
            <TimetableModule mode="parent" childrenList={children} selectedChildId={selectedChildId} />
          )}
          {activeTab === 'communication' && <CommunicationModule allowAnnouncements={false} />}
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
        subtitle="Request to link another child to your account."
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

      <BankTransferModal
        open={Boolean(bankTransferFee)}
        onClose={() => {
          setBankTransferFee(null);
          setBankTransferBatch(undefined);
        }}
        fee={bankTransferFee}
        batch={bankTransferBatch}
        currencySymbol={symbol}
        onSubmitted={() => {
          if (activeSchool) invalidateCachePrefix(`${activeSchool.id}:parent-`);
          void Promise.all([loadChildDetails(), loadFamily()]);
        }}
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
