import { FeeRulesList } from './FeeRulesList';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  MessageCircle,
  MoreVertical,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { cleanAmount, dueWords, groupByStudent, leftToPay, sortInvoicesDefault, withCommas, type StudentAccount } from '../../lib/fees';
import { localIsoDate } from '../../lib/today';
import { downloadCsv, formatDate, formatDateTime, formatNaira, loadFlutterwaveScript, parseCsvText } from '../../lib/formatters';
import { fetchAllRows } from '../../lib/fetchAll';
import { requireSupabase } from '../../lib/supabase';
import { exportTable, type ExportFormat } from '../../lib/exportReport';
import type { FeeCategory, PaymentProof, PaymentRecord, SchoolClass, StudentFee, Term } from '../../types/database';
import { PaymentReceiptModal } from '../shared/PrintViews';
import { Meter, PageBand, StickyAction, useIsDesktop } from '../layout/Band';
import {
  ActionMenu,
  ActionMenuItem,
  Avatar,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  ResponsiveTable,
  SearchInput,
  SkeletonRows,
  StatusText,
  openHelpArticle,
} from '../ui/Primitives';
import { Chips } from '../ui/Chips';
import { barIcon, btnMain, btnPlain, textLink } from '../ui/buttons';
import { RecordPayment } from './RecordPayment';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { isOnlinePaymentEnabled, resolveFlutterwavePublicKey } from '../../lib/paymentConfig';
import { buildPaymentReceiptPdf, buildWhatsAppUrl, downloadPdfFile, normalizeWhatsAppPhone, sharePdfOnWhatsApp } from '../../lib/sharePdf';
import { useToast } from '../ui/Toast';

type FeeTab = 'owing' | 'proofs' | 'paid' | 'history';
type OwingFilter = 'all' | 'unpaid' | 'partial' | 'overdue';
const ROWS = 30;
const METHOD_NAMES: Record<string, string> = { bank_transfer: 'Transfer', cash: 'Cash', pos: 'POS', flutterwave: 'Online', paystack: 'Online' };
const students = (n: number) => `${n} student${n === 1 ? '' : 's'}`;

export function FeesPaymentsManagement() {
  const { activeSchool, settings, currentTerm, user } = useAuth();
  const { notify } = useToast();
  const desktop = useIsDesktop();
  const symbol = settings?.currency_symbol || '₦';
  const onlinePaymentsEnabled = isOnlinePaymentEnabled(settings);

  const [handoff] = useState(() => takeSearchHandoff('fees'));
  const [tab, setTab] = useState<FeeTab>(
    handoff?.view === 'history' ? 'history' : handoff?.view === 'proofs' ? 'proofs' : 'owing'
  );
  /** The Record a payment page. An empty id means the student is chosen there. */
  const [paying, setPaying] = useState<{ studentId?: string } | null>(handoff?.view === 'record' ? {} : null);
  const [openStudentId, setOpenStudentId] = useState<string | null>(null);
  const [shownRows, setShownRows] = useState(ROWS);
  const [feeSearch, setFeeSearch] = useState(handoff?.query ?? '');
  const [statusFilter, setStatusFilter] = useState<OwingFilter>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  /** Empty until chosen: then it is this term if it has fees, and every term if not. */
  const [chosenTerm, setChosenTerm] = useState<string>('');
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [categories, setCategories] = useState<FeeCategory[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [activeStudents, setActiveStudents] = useState<Array<{ id: string; current_class_id: string | null }>>([]);
  const [fees, setFees] = useState<StudentFee[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [proofs, setProofs] = useState<PaymentProof[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  // Modals
  const [assignModal, setAssignModal] = useState(false);
  const [feeCsvModal, setFeeCsvModal] = useState(false);
  const [feeCsvRows, setFeeCsvRows] = useState<Array<Record<string, string>>>([]);
  const [bulkReminding, setBulkReminding] = useState(false);
  const [remindConfirmOpen, setRemindConfirmOpen] = useState(false);
  const [receiptPayment, setReceiptPayment] = useState<PaymentRecord | null>(null);
  const [saving, setSaving] = useState(false);

  // Payment proof review state
  const [previewProof, setPreviewProof] = useState<{ proof: PaymentProof; url: string } | null>(null);
  const [proofAmounts, setProofAmounts] = useState<Record<string, string>>({});
  const [processingProofId, setProcessingProofId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PaymentProof | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Assign Form
  const [assignAudience, setAssignAudience] = useState<'all' | 'nursery' | 'primary' | 'secondary' | 'class'>('all');
  const [assignClassId, setAssignClassId] = useState('');
  const [assignFeeName, setAssignFeeName] = useState('');
  const [assignAmount, setAssignAmount] = useState('');
  const [assignDueDate, setAssignDueDate] = useState('');

  const loadAll = useCallback(async () => {
    if (!activeSchool) return;
    setLoadError(null);
    try {
      const sb = requireSupabase();
      const [catRes, clsRes, termRes, studentRows, feeRows, payRows, proofRes] = await Promise.all([
        sb.from('fee_categories').select('*').eq('school_id', activeSchool.id).order('name'),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
        sb.from('terms').select('*').eq('school_id', activeSchool.id).order('start_date', { ascending: false }),
        fetchAllRows(() =>
          sb
            .from('students')
            .select('id, current_class_id')
            .eq('school_id', activeSchool.id)
            .eq('status', 'active')
            .order('id')
        ),
        fetchAllRows(() =>
          sb
            .from('student_fees')
            .select('*, student:students(id, first_name, last_name, admission_number, photo_url, current_class_id, guardian_email, guardian_name, guardian_phone), fee_category:fee_categories(name), term:terms(name)')
            .eq('school_id', activeSchool.id)
            .order('created_at', { ascending: false })
            .order('id')
        ),
        fetchAllRows(() =>
          sb
            .from('payments')
            .select('*, student:students(first_name, last_name, admission_number, guardian_phone)')
            .eq('school_id', activeSchool.id)
            .order('paid_at', { ascending: false })
            .order('id')
        ),
        sb
          .from('payment_proofs')
          .select('*, student:students(id, first_name, last_name, admission_number, guardian_phone, guardian_name), student_fee:student_fees(id, amount_due, amount_paid, status, fee_category:fee_categories(name), term:terms(name)), submitter:profiles!payment_proofs_submitted_by_fkey(id, full_name, email)')
          .eq('school_id', activeSchool.id)
          .order('created_at', { ascending: false })
          .then((res) => res, () => ({ data: [], error: null })),
      ]);
      const catList = (catRes.data as FeeCategory[]) || [];
      const clsList = (clsRes.data as SchoolClass[]) || [];
      const termList = (termRes.data as Term[]) || [];
      const proofList = ((proofRes as { data?: PaymentProof[] | null }).data as PaymentProof[]) || [];
      setCategories(catList);
      setClasses(clsList);
      setTerms(termList);
      setActiveStudents(studentRows as Array<{ id: string; current_class_id: string | null }>);
      setFees(feeRows as unknown as StudentFee[]);
      setPayments(payRows as unknown as PaymentRecord[]);
      setProofs(proofList);
      setProofAmounts((prev) => {
        const next = { ...prev };
        for (const pr of proofList) {
          if (next[pr.id] === undefined) next[pr.id] = String(pr.amount_claimed);
        }
        return next;
      });
      if (clsList.length > 0 && !assignClassId) setAssignClassId(clsList[0].id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load financial records.';
      setLoadError(msg);
      notify('error', 'Failed to load financial records', msg);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSchool, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const classLevelById = useMemo(
    () => new Map(classes.map((c) => [c.id, c.level_category])),
    [classes]
  );

  const previewInvoiceCount = useMemo(() => {
    const cleanName = assignFeeName.trim().toLowerCase().replace(/\s+/g, ' ');
    const matchedCat = cleanName
      ? categories.find((c) => c.name.trim().toLowerCase() === cleanName)
      : undefined;

    const alreadyInvoiced = new Set<string>();
    if (matchedCat && currentTerm) {
      for (const f of fees) {
        if (f.term_id === currentTerm.id && f.fee_category_id === matchedCat.id) {
          alreadyInvoiced.add(f.student_id);
        }
      }
    }

    return activeStudents.filter((s) => {
      if (alreadyInvoiced.has(s.id)) return false;
      if (assignAudience === 'all') return true;
      if (assignAudience === 'class') return Boolean(assignClassId) && s.current_class_id === assignClassId;
      if (!s.current_class_id) return false;
      const level = classLevelById.get(s.current_class_id);
      if (assignAudience === 'nursery') return level === 'nursery';
      if (assignAudience === 'primary') return level === 'primary';
      if (assignAudience === 'secondary') return level === 'jss' || level === 'sss';
      return false;
    }).length;
  }, [activeStudents, assignAudience, assignClassId, assignFeeName, categories, classLevelById, currentTerm, fees]);

  const handleAssignFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !currentTerm) {
      notify('error', 'No active term', 'Choose the current term under Results first.');
      return;
    }
    const cleanFeeName = assignFeeName.trim().replace(/\s+/g, ' ');
    if (cleanFeeName.length < 2) {
      notify('error', 'Enter what this fee is for', 'Type a fee name such as Tuition Fee, PTA Levy, or Bus Fee.');
      return;
    }
    if (assignAudience === 'class' && !assignClassId) {
      notify('error', 'Select a class', 'Choose a class before assigning this fee.');
      return;
    }
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { data: feeNameId, error: nameError } = await sb.rpc('get_or_create_fee_name', {
        p_school_id: activeSchool.id,
        p_name: cleanFeeName,
        p_default_amount: Number(assignAmount),
      });
      if (nameError) throw nameError;

      // Remember the fee so children who join later receive it too.
      const { error: ruleError } = await sb.from('fee_rules').upsert(
        {
          school_id: activeSchool.id,
          term_id: currentTerm.id,
          fee_category_id: feeNameId,
          audience: assignAudience,
          class_id: assignAudience === 'class' ? assignClassId : null,
          amount_due: Number(assignAmount),
          due_date: assignDueDate || null,
          active: true,
        },
        { onConflict: 'school_id,term_id,fee_category_id,audience,class_id' }
      );
      if (ruleError) throw ruleError;

      const { data, error } = await sb.rpc('assign_fee_to_audience', {
        p_school_id: activeSchool.id,
        p_audience: assignAudience,
        p_class_id: assignAudience === 'class' ? assignClassId : null,
        p_term_id: currentTerm.id,
        p_fee_category_id: feeNameId,
        p_amount_due: Number(assignAmount),
        p_due_date: assignDueDate || null,
      });
      if (error) throw error;
      const created = Number(data ?? 0);
      notify(
        'success',
        `${cleanFeeName} set`,
        `Added for ${students(created)}.`
      );
      setAssignModal(false);
      setAssignFeeName('');
      setAssignAmount('');
      setAssignDueDate('');
      await loadAll();
    } catch (err) {
      notify('error', 'Fee not saved', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const reminderText = (list: StudentFee[]) => {
    const f = list[0];
    const total = list.reduce((n, x) => n + leftToPay(x), 0);
    const child = `${f.student?.first_name || ''} ${f.student?.last_name || ''}`.trim();
    const what = list.map((x) => [x.fee_category?.name, x.term?.name].filter(Boolean).join(', ')).filter(Boolean).join('; ');
    const due = list.map((x) => x.due_date).filter(Boolean).sort()[0];
    return `Dear ${f.student?.guardian_name || 'Parent/Guardian'}, this is a gentle reminder that ${child} has ${formatNaira(total, symbol)} left to pay${what ? ` for ${what}` : ''}${due ? `, due ${formatDate(due)}` : ''}. Kindly make payment at your earliest convenience. Thank you. - ${activeSchool?.name || ''}`;
  };

  const whatsappReminderHref = (list: StudentFee[]) => {
    const phone = list[0]?.student?.guardian_phone;
    return normalizeWhatsAppPhone(phone) ? buildWhatsAppUrl(reminderText(list), phone) : null;
  };

  /** Sends one app reminder per student to their parents. Returns how many students had a parent to tell. */
  const sendReminders = async (accounts: StudentAccount[]): Promise<number> => {
    if (!activeSchool) return 0;
    const sb = requireSupabase();
    const nowIso = new Date().toISOString();
    let reached = 0;
    for (let i = 0; i < accounts.length; i += 100) {
      const batch = accounts.slice(i, i + 100);
      const { data: links, error: linkError } = await sb
        .from('student_guardians')
        .select('student_id, parent:parents(user_id)')
        .in('student_id', batch.map((a) => a.studentId));
      if (linkError) throw linkError;
      const parentsOf = new Map<string, Set<string>>();
      ((links || []) as Array<{ student_id: string; parent: { user_id: string | null } | { user_id: string | null }[] | null }>).forEach((l) => {
        const userId = (Array.isArray(l.parent) ? l.parent[0] : l.parent)?.user_id;
        if (userId) parentsOf.set(l.student_id, (parentsOf.get(l.student_id) || new Set()).add(userId));
      });
      const told = batch.filter((a) => parentsOf.has(a.studentId));
      if (told.length === 0) continue;

      const owing = new Map(told.map((a) => [a.studentId, a.fees.filter((f) => leftToPay(f) > 0)]));
      const { error } = await sb.from('notifications').insert(
        told.flatMap((a) =>
          [...parentsOf.get(a.studentId)!].map((user_id) => ({
            school_id: activeSchool.id,
            user_id,
            category: 'fee',
            title: 'School fees reminder',
            message: reminderText(owing.get(a.studentId)!),
            link_path: '/fees',
          }))
        )
      );
      if (error) throw error;
      reached += told.length;

      // Keep count of the reminders. The parent already has the message, so a problem here is not shown.
      const sentFees = [...owing.values()].flat();
      const byCount = new Map<number, string[]>();
      sentFees.forEach((f) => byCount.set(f.reminder_count || 0, [...(byCount.get(f.reminder_count || 0) || []), f.id]));
      await Promise.all([
        ...[...byCount].map(([count, ids]) =>
          sb
            .from('student_fees')
            .update({ last_reminded_at: nowIso, reminder_count: count + 1 })
            .in('id', ids)
            .then(() => undefined, () => undefined)
        ),
        sb
          .from('fee_reminder_logs')
          .insert(
            sentFees.map((f) => ({
              school_id: activeSchool.id,
              student_fee_id: f.id,
              student_id: f.student_id,
              channel: 'in_app',
              sent_by: user?.id || null,
              message: reminderText(owing.get(f.student_id)!),
            }))
          )
          .then(() => undefined, () => undefined),
      ]);
      const sentIds = new Set(sentFees.map((f) => f.id));
      setFees((prev) =>
        prev.map((row) => (sentIds.has(row.id) ? { ...row, last_reminded_at: nowIso, reminder_count: (row.reminder_count || 0) + 1 } : row))
      );
    }
    return reached;
  };

  const handleSendReminder = async (account: StudentAccount) => {
    setRemindingId(account.studentId);
    try {
      if ((await sendReminders([account])) === 0) {
        notify(
          'info',
          'This parent does not use the app yet',
          whatsappReminderHref(account.fees) ? 'Send the reminder on WhatsApp instead.' : 'There is no phone number for them either.'
        );
        return;
      }
      notify('success', 'Reminder sent');
    } catch (err) {
      notify('error', 'Reminder not sent', err instanceof Error ? err.message : undefined);
    } finally {
      setRemindingId(null);
    }
  };

  const handleBulkReminders = async () => {
    if (owingAccounts.length === 0) return;
    setBulkReminding(true);
    try {
      const reached = await sendReminders(owingAccounts);
      const missed = owingAccounts.length - reached;
      setRemindConfirmOpen(false);
      notify(
        reached > 0 ? 'success' : 'info',
        reached > 0 ? `Reminders sent for ${students(reached)}` : 'No reminder sent',
        missed > 0 ? `${students(missed)} ${missed === 1 ? 'has' : 'have'} no parent using the app yet. Remind them on WhatsApp.` : undefined
      );
    } catch (err) {
      notify('error', 'Some reminders were not sent', err instanceof Error ? err.message : undefined);
    } finally {
      setBulkReminding(false);
    }
  };

  const parsedFeeCsv = useMemo(() => {
    const catByName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c]));
    return feeCsvRows.map((r, index) => {
      const adm = (r.admission_number || '').trim();
      const rawFeeName = (r.fee_name || r.fee_category || '').trim().replace(/\s+/g, ' ');
      const matched = rawFeeName ? catByName.get(rawFeeName.toLowerCase()) || null : null;
      const amountDue = Number(r.amount_due ?? matched?.default_amount ?? 0);
      const amountPaid = Number(r.amount_paid ?? 0);
      const valid = Boolean(
        adm &&
          rawFeeName.length >= 2 &&
          Number.isFinite(amountDue) &&
          amountDue > 0 &&
          Number.isFinite(amountPaid) &&
          amountPaid >= 0
      );
      return {
        index,
        adm,
        feeName: rawFeeName,
        category: matched,
        amountDue,
        amountPaid,
        method: ((r.payment_method || 'bank_transfer').trim().toLowerCase() as 'bank_transfer' | 'cash' | 'pos'),
        reference: (r.reference || '').trim(),
        valid,
      };
    });
  }, [categories, feeCsvRows]);

  const validFeeCsvRows = useMemo(() => parsedFeeCsv.filter((r) => r.valid), [parsedFeeCsv]);

  const handleDownloadFeeCsvTemplate = () => {
    const feeSample = categories[0]?.name || 'Tuition Fee';
    downloadCsv(
      'fees-import-template.csv',
      ['admission_number', 'fee_name', 'amount_due', 'amount_paid', 'payment_method', 'reference'],
      [
        ['ADM/26/001', feeSample, '50000', '50000', 'bank_transfer', 'GTB-001234'],
        ['ADM/26/002', feeSample, '50000', '0', '', ''],
      ]
    );
  };

  const handleImportFeeCsv = async () => {
    if (!activeSchool || !currentTerm || validFeeCsvRows.length === 0) {
      notify('error', 'Active term & valid CSV required', 'Ensure an active term is configured and valid CSV rows exist.');
      return;
    }
    setSaving(true);
    try {
      const sb = requireSupabase();
      const admList = Array.from(new Set(validFeeCsvRows.map((r) => r.adm)));
      const { data: matchedStudents, error: stErr } = await sb
        .from('students')
        .select('id, admission_number')
        .eq('school_id', activeSchool.id)
        .in('admission_number', admList);
      if (stErr) throw stErr;

      const studentByAdm = new Map(
        ((matchedStudents || []) as Array<{ id: string; admission_number: string }>).map((s) => [
          s.admission_number.trim().toLowerCase(),
          s.id,
        ])
      );
      const feeIdByName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));

      let importedCount = 0;
      for (const row of validFeeCsvRows) {
        const studentId = studentByAdm.get(row.adm.toLowerCase());
        if (!studentId || !row.feeName) continue;

        const nameKey = row.feeName.toLowerCase();
        let feeCategoryId = feeIdByName.get(nameKey);
        if (!feeCategoryId) {
          const { data: createdId, error: fnErr } = await sb.rpc('get_or_create_fee_name', {
            p_school_id: activeSchool.id,
            p_name: row.feeName,
            p_default_amount: row.amountDue,
          });
          if (fnErr) throw fnErr;
          feeCategoryId = createdId as string;
          feeIdByName.set(nameKey, feeCategoryId);
        }

        const { data: existingFee } = await sb
          .from('student_fees')
          .select('id, amount_due, amount_paid')
          .eq('school_id', activeSchool.id)
          .eq('student_id', studentId)
          .eq('term_id', currentTerm.id)
          .eq('fee_category_id', feeCategoryId)
          .maybeSingle();

        let feeId = existingFee?.id as string | undefined;
        if (!feeId) {
          const { data: createdFee, error: insErr } = await sb
            .from('student_fees')
            .insert({
              school_id: activeSchool.id,
              student_id: studentId,
              fee_category_id: feeCategoryId,
              term_id: currentTerm.id,
              amount_due: row.amountDue,
              amount_paid: 0,
              status: 'unpaid',
            })
            .select('id')
            .single();
          if (insErr) throw insErr;
          feeId = (createdFee as { id: string }).id;
        }

        if (row.amountPaid > 0 && feeId) {
          const method = ['bank_transfer', 'cash', 'pos'].includes(row.method) ? row.method : 'bank_transfer';
          await sb.rpc('record_manual_payment', {
            p_school_id: activeSchool.id,
            p_student_fee_id: feeId,
            p_amount: row.amountPaid,
            p_payment_method: method,
            p_reference: row.reference || `CSV-${Date.now().toString().slice(-6)}-${row.index}`,
            p_paid_by_name: null,
            p_notes: 'Imported via Fee CSV',
          });
        }
        importedCount += 1;
      }

      notify('success', 'Fee CSV import complete', `${importedCount} student fee records processed.`);
      setFeeCsvModal(false);
      setFeeCsvRows([]);
      await loadAll();
    } catch (err) {
      notify('error', 'Fee CSV import failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const today = localIsoDate();
  const studentClassMap = useMemo(
    () => new Map(activeStudents.map((s) => [s.id, s.current_class_id])),
    [activeStudents]
  );
  const pendingProofFeeIds = useMemo(
    () => new Set(proofs.filter((pr) => pr.status === 'pending').map((pr) => pr.student_fee_id)),
    [proofs]
  );
  const feeQuery = feeSearch.trim().toLowerCase();
  const thisTermHasFees = Boolean(currentTerm) && fees.some((f) => f.term_id === currentTerm?.id);
  const termFilter = chosenTerm || (thisTermHasFees && currentTerm ? currentTerm.id : 'all');
  const termFees = useMemo(
    () => (termFilter === 'all' ? fees : fees.filter((f) => f.term_id === termFilter)),
    [fees, termFilter]
  );
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, `${c.name} ${c.arm}`])), [classes]);
  const classIdOf = useCallback(
    (f: StudentFee) => f.student?.current_class_id || studentClassMap.get(f.student_id) || f.class_id || '',
    [studentClassMap]
  );
  const visibleFees = useMemo(
    () =>
      sortInvoicesDefault(
        termFees.filter((f) => {
          if (classFilter !== 'all' && classIdOf(f) !== classFilter) return false;
          if (!feeQuery) return true;
          return `${f.student?.first_name || ''} ${f.student?.last_name || ''} ${f.student?.admission_number || ''} ${f.fee_category?.name || ''}`
            .toLowerCase()
            .includes(feeQuery);
        })
      ),
    [classFilter, classIdOf, feeQuery, termFees]
  );
  const accounts = useMemo(() => groupByStudent(visibleFees), [visibleFees]);
  const owingAccounts = useMemo(
    () =>
      accounts.filter((a) => {
        if (a.left <= 0) return false;
        if (statusFilter === 'unpaid') return a.paid === 0;
        if (statusFilter === 'partial') return a.paid > 0;
        if (statusFilter === 'overdue') return Boolean(a.nextDue) && a.nextDue! < today;
        return true;
      }),
    [accounts, statusFilter, today]
  );
  const paidAccounts = useMemo(() => accounts.filter((a) => a.left <= 0), [accounts]);
  const totals = useMemo(() => {
    const real = termFees.filter((f) => f.status !== 'waived');
    return {
      due: real.reduce((n, f) => n + Number(f.amount_due), 0),
      paid: real.reduce((n, f) => n + Number(f.amount_paid), 0),
      left: real.reduce((n, f) => n + leftToPay(f), 0),
    };
  }, [termFees]);
  const olderDebt = useMemo(
    () => (termFilter === 'all' ? 0 : fees.filter((f) => f.term_id !== termFilter).reduce((n, f) => n + leftToPay(f), 0)),
    [fees, termFilter]
  );
  const openAccount = accounts.find((a) => a.studentId === openStudentId) ?? null;
  // A parent can pay several fees with one transfer. Those share a file and are checked together.
  const proofGroups = useMemo(() => {
    const seen = new Map<string, PaymentProof[]>();
    proofs.forEach((pr) => {
      const key = `${pr.proof_path}|${pr.status}`;
      seen.set(key, [...(seen.get(key) || []), pr]);
    });
    return [...seen.values()];
  }, [proofs]);
  const waiting = proofGroups.filter((g) => g[0].status === 'pending');
  const checked = proofGroups.filter((g) => g[0].status !== 'pending');
  const visiblePayments = payments.filter((p) => {
    if (!feeQuery) return true;
    return `${p.receipt_number || ''} ${p.student?.first_name || ''} ${p.student?.last_name || ''} ${p.student?.admission_number || ''}`
      .toLowerCase()
      .includes(feeQuery);
  });
  const openProofPreview = async (proof: PaymentProof) => {
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.storage.from('payment-proofs').createSignedUrl(proof.proof_path, 300);
      if (error || !data?.signedUrl) throw error || new Error('Unable to generate proof preview link.');
      setPreviewProof({ proof, url: data.signedUrl });
    } catch (err) {
      notify('error', 'Could not open proof', err instanceof Error ? err.message : undefined);
    }
  };

  const handleApproveProof = async (proof: PaymentProof) => {
    if (!activeSchool || !user) return;
    const rawAmount = proofAmounts[proof.id] ?? String(proof.amount_claimed);
    const amount = Number(rawAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      notify('error', 'Invalid amount', 'Enter a payment amount greater than zero.');
      return;
    }
    setProcessingProofId(proof.id);
    try {
      const sb = requireSupabase();
      if (proofs.filter((p) => p.proof_path === proof.proof_path && p.status === 'pending').length > 1) {
        const { data: count, error } = await sb.rpc('approve_proof_batch', {
          p_school_id: activeSchool.id,
          p_proof_path: proof.proof_path,
        });
        if (error) throw error;
        notify('success', 'Payments recorded', `${count} invoices cleared. Receipts are ready for the parent.`);
        setPreviewProof(null);
        await loadAll();
        return;
      }
      const { data: paymentId, error: payErr } = await sb.rpc('record_manual_payment', {
        p_school_id: activeSchool.id,
        p_student_fee_id: proof.student_fee_id,
        p_amount: amount,
        p_payment_method: 'bank_transfer',
        p_reference: proof.reference,
        p_paid_by_name: proof.submitter?.full_name || proof.student?.guardian_name || null,
        p_notes: proof.note ? `Bank transfer proof verified: ${proof.note}` : 'Bank transfer proof verified',
      });
      if (payErr) throw payErr;

      const { error: updErr } = await sb
        .from('payment_proofs')
        .update({
          status: 'approved',
          amount_recorded: amount,
          payment_id: typeof paymentId === 'string' ? paymentId : null,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', proof.id);
      if (updErr) throw updErr;

      let paymentRecord: PaymentRecord | null = null;
      if (typeof paymentId === 'string') {
        const { data: payRow } = await sb
          .from('payments')
          .select('*, student:students(first_name, last_name, admission_number, guardian_phone)')
          .eq('id', paymentId)
          .maybeSingle();
        if (payRow) paymentRecord = payRow as PaymentRecord;
      }

      if (proof.submitted_by) {
        const feeName = proof.student_fee?.fee_category?.name || 'School Fee';
        const childName = proof.student ? `${proof.student.first_name} ${proof.student.last_name}`.trim() : 'your child';
        await sb
          .from('notifications')
          .insert({
            school_id: activeSchool.id,
            user_id: proof.submitted_by,
            category: 'fee',
            title: 'Payment confirmed',
            message: `Your bank transfer of ${formatNaira(amount, symbol)} for ${childName} (${feeName}) has been verified${paymentRecord?.receipt_number ? `. Receipt ${paymentRecord.receipt_number} is ready to download.` : '.'}`,
            link_path: '/fees',
          })
          .then(() => undefined, () => undefined);
      }

      if (paymentRecord) {
        const pdfFile = await buildPaymentReceiptPdf({
          schoolName: activeSchool.name,
          schoolMotto: activeSchool.motto,
          schoolAddress: activeSchool.address,
          feeItemLabel: proof.student_fee?.fee_category?.name || null,
          payment: paymentRecord,
          currencySymbol: symbol,
        });
        downloadPdfFile(pdfFile);
      }

      notify('success', 'Payment accepted', `${formatNaira(amount, symbol)} recorded. The parent can see the receipt.`);
      setPreviewProof(null);
      await loadAll();
    } catch (err) {
      notify('error', 'Could not record payment', err instanceof Error ? err.message : undefined);
    } finally {
      setProcessingProofId(null);
    }
  };

  const handleRejectProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !user || !rejectTarget) return;
    const reason = rejectReason.trim();
    if (!reason) {
      notify('error', 'Reason required', 'Tell the parent why this proof was rejected.');
      return;
    }
    setProcessingProofId(rejectTarget.id);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('payment_proofs')
        .update({
          status: 'rejected',
          rejection_reason: reason,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('proof_path', rejectTarget.proof_path)
        .eq('status', 'pending');
      if (error) throw error;

      if (rejectTarget.submitted_by) {
        const childName = rejectTarget.student
          ? `${rejectTarget.student.first_name} ${rejectTarget.student.last_name}`.trim()
          : 'your child';
        await sb
          .from('notifications')
          .insert({
            school_id: activeSchool.id,
            user_id: rejectTarget.submitted_by,
            category: 'fee',
            title: 'Payment proof needs attention',
            message: `Your transfer proof (${rejectTarget.reference}) for ${childName} could not be verified: ${reason}`,
            link_path: '/fees',
          })
          .then(() => undefined, () => undefined);
      }

      notify('success', 'Proof rejected', 'The parent has been notified with your reason.');
      setRejectTarget(null);
      setRejectReason('');
      setPreviewProof(null);
      await loadAll();
    } catch (err) {
      notify('error', 'Could not reject proof', err instanceof Error ? err.message : undefined);
    } finally {
      setProcessingProofId(null);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setExportingFormat(format);
    try {
      const isHistory = tab === 'history';
      const payload = isHistory
        ? {
            headers: ['Receipt No', 'Student', 'Admission No', 'Amount (NGN)', 'Method', 'Reference', 'Status', 'Date'],
            rows: visiblePayments.map((p) => [
              p.receipt_number,
              p.student ? `${p.student.first_name} ${p.student.last_name}` : '',
              p.student?.admission_number || '',
              p.amount,
              p.payment_method,
              p.reference,
              p.verification_status,
              p.paid_at,
            ]),
          }
        : {
            headers: ['Admission No', 'Student', 'Fee for', 'Term', 'Due', 'Paid', 'Balance', 'Status'],
            rows: visibleFees.map((f) => [
              f.student?.admission_number || '',
              `${f.student?.first_name || ''} ${f.student?.last_name || ''}`.trim(),
              f.fee_category?.name || '',
              f.term?.name || '',
              f.amount_due,
              f.amount_paid,
              Math.max(0, Number(f.amount_due) - Number(f.amount_paid)),
              f.status,
            ]),
          };
      await exportTable(format, {
        filename: `${isHistory ? 'payments' : 'fee-invoices'}-${new Date().toISOString().slice(0, 10)}`,
        title: isHistory ? 'Payments Ledger' : 'Student Fee Invoices',
        schoolName: activeSchool?.name,
        headers: payload.headers,
        rows: payload.rows,
      });
      notify('success', `${format.toUpperCase()} downloaded`, `${payload.rows.length} record(s) exported.`);
    } catch (e) {
      notify('error', 'Export failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setExportingFormat(null);
    }
  };

  const shareReceipt = async (p: PaymentRecord) => {
    const schoolName = activeSchool?.name || 'School';
    const file = await buildPaymentReceiptPdf({ schoolName, schoolAddress: activeSchool?.address, payment: p, currencySymbol: symbol });
    const studentName = p.student ? `${p.student.first_name} ${p.student.last_name}`.trim() : 'Student';
    const outcome = await sharePdfOnWhatsApp({
      file,
      title: `Receipt ${p.receipt_number}`,
      text: `${schoolName}: receipt ${p.receipt_number} for ${studentName}, ${formatNaira(p.amount, symbol)}.`,
      phone: p.student?.guardian_phone,
    });
    if (outcome === 'fallback') notify('info', 'Receipt downloaded', 'Attach it to the WhatsApp message.');
  };

  const handleFlutterwaveCheckout = async (fee: StudentFee) => {
    const pubKey =
      activeSchool && onlinePaymentsEnabled
        ? await resolveFlutterwavePublicKey(activeSchool.id, onlinePaymentsEnabled)
        : null;
    if (!pubKey) {
      notify(
        'error',
        'Online payment unavailable',
        'Online payment is not available right now. Please record this payment manually or contact support.'
      );
      return;
    }
    const balance = Math.max(0, Number(fee.amount_due) - Number(fee.amount_paid));
    if (balance <= 0) return;

    try {
      await loadFlutterwaveScript();
      const txRef = `EDB-${fee.id.slice(0, 8)}-${Date.now()}`;
      const flw = (window as unknown as { FlutterwaveCheckout: (cfg: Record<string, unknown>) => void }).FlutterwaveCheckout;
      flw({
        public_key: pubKey,
        tx_ref: txRef,
        amount: balance,
        currency: 'NGN',
        payment_options: 'card, banktransfer, ussd',
        customer: {
          email: fee.student?.guardian_email || user?.email || '',
          name: fee.student?.guardian_name || `${fee.student?.first_name} ${fee.student?.last_name}`,
        },
        meta: {
          school_id: activeSchool?.id,
          student_fee_id: fee.id,
        },
        customizations: {
          title: activeSchool?.name || 'School Fees',
          description: `${fee.fee_category?.name || 'School Fee'} (${fee.student?.admission_number})`,
        },
        callback: async (response: { transaction_id?: number; status?: string }) => {
          if (!response.transaction_id) return;
          notify('info', 'Verifying payment...', 'Confirming your transaction securely.');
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
            notify('error', 'Payment verification failed', data?.error || error?.message);
          } else {
            notify('success', 'Payment verified!', `Receipt ${data.payment?.receipt_number} issued.`);
            await loadAll();
          }
        },
        onclose: () => {},
      });
    } catch (err) {
      notify('error', 'Checkout error', err instanceof Error ? err.message : undefined);
    }
  };

  const termName = termFilter === 'all' ? 'All terms' : terms.find((t) => t.id === termFilter)?.name || currentTerm?.name || '';
  const pct = totals.due > 0 ? Math.round((totals.paid / totals.due) * 100) : 0;
  const filtersOn = (classFilter !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0);
  const nameOf = (a: StudentAccount) => `${a.fees[0].student?.first_name || ''} ${a.fees[0].student?.last_name || ''}`.trim();
  const classOf = (a: StudentAccount) => classById.get(classIdOf(a.fees[0])) || 'No class';
  const tabs: Array<{ id: FeeTab; label: string }> = [
    { id: 'owing', label: `Still to pay, ${owingAccounts.length}` },
    { id: 'proofs', label: waiting.length ? `Proofs to check, ${waiting.length}` : 'Proofs' },
    { id: 'paid', label: `Paid, ${paidAccounts.length}` },
    { id: 'history', label: 'Receipts' },
  ];
  const chooseTab = (next: FeeTab) => {
    setTab(next);
    setShownRows(ROWS);
  };

  const moreMenu = (trigger: string, label: React.ReactNode) => (
    <ActionMenu title="Fees" ariaLabel="More actions" triggerClassName={trigger} label={label}>
      {(close) => (
        <>
          {!desktop && (
            <ActionMenuItem icon={Settings} onClick={() => { close(); setAssignModal(true); }}>
              Set fees
            </ActionMenuItem>
          )}
          <ActionMenuItem icon={Upload} onClick={() => { close(); setFeeCsvModal(true); }}>
            Add fees from a file (CSV)
          </ActionMenuItem>
          <ActionMenuItem icon={FileText} disabled={exportingFormat !== null} onClick={() => { close(); void handleExport('pdf'); }}>
            Download {tab === 'history' ? 'receipts' : 'fees'} as PDF
          </ActionMenuItem>
          <ActionMenuItem icon={FileSpreadsheet} disabled={exportingFormat !== null} onClick={() => { close(); void handleExport('csv'); }}>
            Download {tab === 'history' ? 'receipts' : 'fees'} as CSV
          </ActionMenuItem>
          <ActionMenuItem icon={HelpCircle} onClick={() => { close(); openHelpArticle('admin-setup-fees'); }}>
            How this works
          </ActionMenuItem>
        </>
      )}
    </ActionMenu>
  );

  const filterMenu = (
    <ActionMenu
      title="Filter fees"
      panelClassName="sm:min-w-[280px]"
      triggerClassName={textLink}
      label={filtersOn ? `Filter (${filtersOn})` : 'Filter'}
    >
      {(close) => (
        <div className="space-y-4 p-1">
          <label className="label">
            Term
            <select value={termFilter} onChange={(e) => setChosenTerm(e.target.value)} className="field mt-1.5">
              <option value="all">All terms</option>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="label">
            Class
            <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="field mt-1.5">
              <option value="all">All classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.arm}
                </option>
              ))}
            </select>
          </label>
          {tab === 'owing' && (
            <label className="label">
              Show
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as OwingFilter)} className="field mt-1.5">
                <option value="all">Everyone who owes</option>
                <option value="overdue">Only those who are late</option>
                <option value="unpaid">Paid nothing yet</option>
                <option value="partial">Paid a part</option>
              </select>
            </label>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              className={btnPlain}
              onClick={() => { setChosenTerm(''); setClassFilter('all'); setStatusFilter('all'); }}
            >
              Clear
            </button>
            <button type="button" className={btnMain} onClick={close}>
              Show list
            </button>
          </div>
        </div>
      )}
    </ActionMenu>
  );

  const moreRows = (total: number) =>
    total > shownRows && (
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button type="button" onClick={() => setShownRows((n) => n + 60)} className={btnPlain}>
          Show more
        </button>
        <span className="text-sm text-slate-600">
          Showing {shownRows} of {total}
        </span>
      </div>
    );

  const proofCard = (group: PaymentProof[], position?: string) => {
    const pr = group[0];
    const isPending = pr.status === 'pending';
    const busy = processingProofId === pr.id;
    const total = group.reduce((n, p) => n + Number(p.status === 'approved' ? p.amount_recorded ?? p.amount_claimed : p.amount_claimed), 0);
    const child = group.length > 1 ? `${group.length} fees` : pr.student?.first_name || 'a student';
    return (
      <div key={`${pr.id}-${pr.status}`} className="rounded-2xl bg-slate-100 p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold">
              {isPending ? `Payment proof${position ? `, ${position}` : ''}` : (
                <StatusText
                  tone={pr.status === 'approved' ? 'success' : 'danger'}
                  label={pr.status === 'approved' ? 'Accepted' : 'Rejected'}
                />
              )}
            </p>
            <p className="mt-1 text-base">
              {pr.submitter?.full_name || pr.student?.guardian_name || 'A parent'} paid <strong>{formatNaira(total, symbol)}</strong> for {child}
            </p>
            <p className="mt-0.5 text-sm text-slate-600">
              {group.length > 1
                ? group.map((p) => `${p.student?.first_name || ''} ${formatNaira(p.amount_claimed, symbol)}`).join(', ')
                : [pr.student_fee?.fee_category?.name || 'School fee', pr.student_fee?.term?.name].filter(Boolean).join(', ')}
            </p>
            <p className="text-sm text-slate-600">
              Sent {formatDateTime(pr.created_at)}
              {pr.reference ? `, ref ${pr.reference}` : ''}
            </p>
            {pr.note && <p className="mt-1 text-sm">“{pr.note}”</p>}
            {pr.status === 'rejected' && pr.rejection_reason && (
              <p className="mt-1 text-sm text-red-700">You told them: {pr.rejection_reason}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => openProofPreview(pr)}
            className="flex h-[72px] w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-400 bg-white text-sm font-bold text-brand"
          >
            <ImageIcon className="h-5 w-5" />
            View
          </button>
        </div>
        {isPending && (
          <>
            {group.length === 1 && (
              <details className="mt-1">
                <summary className={`${textLink} cursor-pointer list-none`}>
                  {Number(proofAmounts[pr.id] ?? pr.amount_claimed) === Number(pr.amount_claimed)
                    ? 'A different amount came in'
                    : `Record ${formatNaira(proofAmounts[pr.id], symbol)} instead`}
                </summary>
                <label className="label mb-2">
                  Amount that reached the school ({symbol})
                  <input
                    inputMode="decimal"
                    value={withCommas(proofAmounts[pr.id] ?? String(pr.amount_claimed))}
                    onChange={(e) => setProofAmounts((prev) => ({ ...prev, [pr.id]: cleanAmount(e.target.value) }))}
                    className="field mt-1.5"
                  />
                </label>
              </details>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setRejectTarget(pr);
                  setRejectReason('');
                }}
                className={btnPlain}
              >
                Reject
              </button>
              <button type="button" disabled={busy} onClick={() => handleApproveProof(pr)} className={btnMain}>
                <Check className="h-5 w-5" />
                {busy ? 'Saving...' : 'Accept'}
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  if (paying) {
    return (
      <RecordPayment
        studentId={paying.studentId}
        onClose={(saved) => {
          setPaying(null);
          if (saved) void loadAll();
        }}
      />
    );
  }

  const due = (a: StudentAccount) => {
    if (a.fees.some((f) => pendingProofFeeIds.has(f.id))) return <span className="font-bold text-amber-700">Proof to check</span>;
    const words = dueWords(a.nextDue, today);
    return words ? <span className={words.late ? 'font-bold text-red-700' : ''}>{words.text}</span> : null;
  };
  const studentCell = (a: StudentAccount) => (
    <span className="flex items-center gap-3">
      <Avatar name={nameOf(a)} src={a.fees[0].student?.photo_url} />
      <span className="min-w-0">
        <span className="block font-bold">{nameOf(a)}</span>
        <span className="block text-sm font-normal text-slate-600 md:hidden">{classOf(a)}</span>
      </span>
    </span>
  );

  return (
    <div>
      <PageHeader
        title="Fees"
        subtitle={termName || undefined}
        barActions={moreMenu(barIcon, <MoreVertical className="h-6 w-6" />)}
        actions={
          <>
            {moreMenu(btnPlain, <>More <ChevronDown className="h-4 w-4" /></>)}
            <button type="button" onClick={() => setAssignModal(true)} className={btnPlain}>
              <Settings className="h-5 w-5" />
              Set fees
            </button>
            <button type="button" onClick={() => setPaying({})} className={btnMain}>
              <Wallet className="h-5 w-5" />
              Record a payment
            </button>
          </>
        }
      />
      {!loading && !loadError && totals.due > 0 && (
        <PageBand>
          <div className="flex flex-wrap items-end justify-between gap-x-4">
            <p>
              <span className="font-display text-[32px] font-bold leading-none tracking-tight">{formatNaira(totals.paid, symbol)}</span>{' '}
              paid<span className="hidden lg:inline"> of {formatNaira(totals.due, symbol)}</span>
            </p>
            <p className="hidden text-white/80 lg:block">{formatNaira(totals.left, symbol)} left to collect</p>
          </div>
          <div className="mt-3">
            <Meter onBand label="Fees paid" value={totals.paid} max={totals.due} />
          </div>
          <div className="mt-2.5 flex justify-between gap-3 text-sm text-white/80 lg:hidden">
            <span>{formatNaira(totals.left, symbol)} left to collect</span>
            <span>{pct}% paid</span>
          </div>
        </PageBand>
      )}

      {loadError ? (
        <ErrorState message={loadError} onRetry={loadAll} />
      ) : loading ? (
        <SkeletonRows rows={6} cols={3} />
      ) : fees.length === 0 && proofs.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No fees set yet"
          description="Set a fee, such as school fees or PTA levy, and choose who pays it. Each student then gets their own balance."
          steps={[
            'Type what the fee is for and how much it is.',
            'Choose the whole school, a section or one class.',
            'Record payments as they come in. The app makes the receipts.',
          ]}
          helpId="admin-assign-fees"
          action={
            <button type="button" onClick={() => setAssignModal(true)} className={btnMain}>
              Set a fee
            </button>
          }
        />
      ) : (
        <>
          <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <Chips label="Which fees" value={tab} options={tabs} onChange={chooseTab} />
            {tab !== 'proofs' && (
              <div className="flex items-center gap-4 lg:w-[380px]">
                <SearchInput
                  wide
                  value={feeSearch}
                  onChange={(v) => { setFeeSearch(v); setShownRows(ROWS); }}
                  placeholder={tab === 'history' ? 'Name or receipt number' : 'Find a student'}
                />
                {tab !== 'history' && filterMenu}
              </div>
            )}
          </div>

          {tab === 'owing' && (
            <>
              {!desktop && waiting.length > 0 && !feeQuery && (
                <div className="mb-7">{proofCard(waiting[0], waiting.length > 1 ? `1 of ${waiting.length}` : undefined)}</div>
              )}
              <div className="mb-1 flex min-h-[44px] items-center justify-between gap-3">
                <h2 className="text-lg font-bold">Still to pay</h2>
                {owingAccounts.length > 0 && (
                  <button type="button" disabled={bulkReminding} onClick={() => setRemindConfirmOpen(true)} className={textLink}>
                    {owingAccounts.length === 1 ? 'Remind them' : `Remind all ${owingAccounts.length}`}
                  </button>
                )}
              </div>
              {olderDebt > 0 && (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-950">
                  <p>{formatNaira(olderDebt, symbol)} is still owed from other terms.</p>
                  <button type="button" onClick={() => setChosenTerm('all')} className="min-h-[44px] font-bold underline underline-offset-4">
                    Show all terms
                  </button>
                </div>
              )}
              <ResponsiveTable
                rows={owingAccounts.slice(0, shownRows)}
                rowKey={(a) => a.studentId}
                onRowClick={(a) => setOpenStudentId(a.studentId)}
                empty={
                  feeQuery || filtersOn ? (
                    <EmptyState icon={CreditCard} title="No one found" description="No student who owes fees matches this search." />
                  ) : (
                    <EmptyState icon={Check} title="Everyone has paid" description={`There is nothing left to collect for ${termName || 'this term'}.`} />
                  )
                }
                columns={[
                  { key: 'student', header: 'Student', mobileRole: 'primary', render: studentCell },
                  { key: 'class', header: 'Class', mobileRole: 'hidden', render: classOf },
                  { key: 'fee', header: 'Fee', align: 'right', mobileRole: 'hidden', className: 'tabular-nums', render: (a) => formatNaira(a.due, symbol) },
                  { key: 'paid', header: 'Paid', align: 'right', mobileRole: 'hidden', className: 'tabular-nums', render: (a) => formatNaira(a.paid, symbol) },
                  {
                    key: 'left',
                    header: 'Left to pay',
                    align: 'right',
                    mobileRole: 'meta',
                    render: (a) => (
                      <>
                        <span className="block text-base font-bold tabular-nums">{formatNaira(a.left, symbol)}</span>
                        <span className="block md:hidden">{due(a)}</span>
                      </>
                    ),
                  },
                  { key: 'when', header: 'When', mobileRole: 'hidden', render: due },
                  {
                    key: 'record',
                    header: '',
                    align: 'right',
                    mobileRole: 'hidden',
                    render: (a) => (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPaying({ studentId: a.studentId });
                        }}
                        className={`${btnPlain} btn-small whitespace-nowrap`}
                      >
                        Record payment
                      </button>
                    ),
                  },
                ]}
              />
              {moreRows(owingAccounts.length)}
            </>
          )}

          {tab === 'proofs' &&
            (proofs.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="No payment proofs yet"
                description="When a parent pays by transfer and sends a photo of the receipt, it comes here for you to check."
              />
            ) : (
              <>
                {waiting.length === 0 ? (
                  <p className="rounded-2xl bg-slate-100 p-4 text-base font-bold">You have checked every proof.</p>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    {waiting.map((g, i) => proofCard(g, waiting.length > 1 ? `${i + 1} of ${waiting.length}` : undefined))}
                  </div>
                )}
                {checked.length > 0 && (
                  <>
                    <h2 className="mb-3 mt-8 text-lg font-bold">Checked before</h2>
                    <div className="grid gap-4 lg:grid-cols-2">{checked.slice(0, shownRows).map((g) => proofCard(g))}</div>
                    {moreRows(checked.length)}
                  </>
                )}
              </>
            ))}

          {tab === 'paid' && (
            <>
              <ResponsiveTable
                rows={paidAccounts.slice(0, shownRows)}
                rowKey={(a) => a.studentId}
                onRowClick={(a) => setOpenStudentId(a.studentId)}
                empty={<EmptyState icon={CreditCard} title="No one found" description="Students who have paid everything show here." />}
                columns={[
                  { key: 'student', header: 'Student', mobileRole: 'primary', render: studentCell },
                  { key: 'class', header: 'Class', mobileRole: 'hidden', render: classOf },
                  {
                    key: 'paid',
                    header: 'Paid',
                    align: 'right',
                    mobileRole: 'meta',
                    render: (a) =>
                      a.due === 0 ? (
                        <span className="text-slate-600">Nothing to pay</span>
                      ) : (
                        <span className="font-bold tabular-nums text-emerald-700">{formatNaira(a.paid, symbol)}</span>
                      ),
                  },
                ]}
              />
              {moreRows(paidAccounts.length)}
            </>
          )}

          {tab === 'history' && (
            <>
              <ResponsiveTable
                rows={visiblePayments.slice(0, shownRows)}
                rowKey={(p) => p.id}
                onRowClick={(p) => setReceiptPayment(p)}
                empty={
                  <EmptyState
                    icon={Receipt}
                    title="No receipts found"
                    description={payments.length === 0 ? 'Each payment you record makes a receipt here.' : 'No receipt matches your search.'}
                  />
                }
                columns={[
                  {
                    key: 'student',
                    header: 'Student',
                    mobileRole: 'primary',
                    render: (p) => <span className="font-bold">{p.student ? `${p.student.first_name} ${p.student.last_name}` : 'Student'}</span>,
                  },
                  {
                    key: 'date',
                    header: 'Date',
                    mobileRole: 'secondary',
                    render: (p) => (
                      <>
                        {formatDate(p.paid_at)}
                        <span className="md:hidden">, {METHOD_NAMES[p.payment_method] || p.payment_method}</span>
                      </>
                    ),
                  },
                  { key: 'method', header: 'How', mobileRole: 'hidden', render: (p) => METHOD_NAMES[p.payment_method] || p.payment_method },
                  { key: 'number', header: 'Receipt', mobileRole: 'hidden', render: (p) => p.receipt_number },
                  {
                    key: 'amount',
                    header: 'Amount',
                    align: 'right',
                    mobileRole: 'meta',
                    render: (p) => (
                      <>
                        <span className="block text-base font-bold tabular-nums">{formatNaira(p.amount, symbol)}</span>
                        {p.verification_status !== 'verified' && (
                          <span className="block font-bold capitalize text-amber-700">{p.verification_status}</span>
                        )}
                      </>
                    ),
                  },
                  {
                    key: 'share',
                    header: '',
                    align: 'right',
                    mobileRole: 'hidden',
                    render: (p) => (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void shareReceipt(p);
                        }}
                        className={`${btnPlain} btn-small`}
                      >
                        <MessageCircle className="h-4 w-4" />
                        WhatsApp
                      </button>
                    ),
                  },
                ]}
              />
              {moreRows(visiblePayments.length)}
            </>
          )}
        </>
      )}

      {(fees.length > 0 || proofs.length > 0) && (
        <StickyAction>
          <button type="button" onClick={() => setPaying({})} className={waiting.length > 0 ? btnPlain : btnMain}>
            <Plus className="h-5 w-5" />
            Record a payment
          </button>
        </StickyAction>
      )}

      {/* Assign Fee Modal */}
      <Modal open={assignModal} onClose={() => setAssignModal(false)} title="Set a fee">
        <form onSubmit={handleAssignFee} className="space-y-4">
          <div>
            <label className="label">Who should get this fee?</label>
            <select
              required
              value={assignAudience}
              onChange={(e) => setAssignAudience(e.target.value as 'all' | 'nursery' | 'primary' | 'secondary' | 'class')}
              className="field mt-1.5 w-full"
            >
              <option value="all">All students</option>
              <option value="nursery">Early years only (Crèche to Nursery)</option>
              <option value="primary">Primary only</option>
              <option value="secondary">Secondary only (JSS + SSS)</option>
              <option value="class">One class</option>
            </select>
          </div>
          {assignAudience === 'class' && (
            <div>
              <label className="label">Which class?</label>
              <select
                required
                value={assignClassId}
                onChange={(e) => setAssignClassId(e.target.value)}
                className="field mt-1.5 w-full"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label">What is this fee for?</label>
            <input
              type="text"
              required
              list="fee-name-suggestions"
              value={assignFeeName}
              onChange={(e) => {
                const value = e.target.value;
                setAssignFeeName(value);
                const found = categories.find(
                  (c) => c.name.trim().toLowerCase() === value.trim().toLowerCase()
                );
                if (found && Number(found.default_amount) > 0) {
                  setAssignAmount(String(found.default_amount));
                }
              }}
              placeholder="e.g. Tuition Fee, PTA Levy, Bus Fee"
              className="field mt-1.5 w-full"
            />
            <datalist id="fee-name-suggestions">
              {categories.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Amount ({symbol})</label>
              <input
                type="number"
                min={1}
                required
                value={assignAmount}
                onChange={(e) => setAssignAmount(e.target.value)}
                className="field mt-1.5 w-full tabular-nums"
              />
            </div>
            <div>
              <label className="label">Pay before</label>
              <input
                type="date"
                value={assignDueDate}
                onChange={(e) => setAssignDueDate(e.target.value)}
                className="field mt-1.5 w-full"
              />
            </div>
          </div>
          <p className="rounded-xl bg-slate-100 p-4 text-sm">
            <span className="font-bold">
              {previewInvoiceCount} {previewInvoiceCount === 1 ? 'student' : 'students'}
            </span>{' '}
            will get this fee. New students who join later get it too. Nobody gets it twice.
          </p>
          {activeSchool && currentTerm && <FeeRulesList schoolId={activeSchool.id} termId={currentTerm.id} />}
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Saving...' : 'Set fee'}
          </button>
        </form>
      </Modal>

      <Modal
        open={feeCsvModal}
        onClose={() => setFeeCsvModal(false)}
        title="Add fees from a file"
        size="lg"
      >
        <div className="space-y-6">
          <section>
            <h3 className="font-bold">1. Get the sheet and fill it in</h3>
            <p className="mb-3 text-sm text-slate-600">Use each student&apos;s admission number. Money already paid is saved too.</p>
            <button type="button" onClick={handleDownloadFeeCsvTemplate} className="btn-plain">
              <Download className="h-5 w-5" />
              Download the sheet
            </button>
          </section>
          <section>
            <h3 className="mb-3 font-bold">2. Choose your file</h3>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Your file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => setFeeCsvRows(parseCsvText(String(reader.result || '')));
                reader.readAsText(file);
              }}
              className="block w-full text-sm text-slate-600 file:mr-3 file:min-h-[48px] file:rounded-xl file:border-2 file:border-solid file:border-brand file:bg-white file:px-4 file:text-sm file:font-bold file:text-brand"
            />
          </section>
          {parsedFeeCsv.length > 0 && (
            <section>
              <h3 className="font-bold">3. Check the list</h3>
              <p className="text-sm font-bold text-emerald-700">
                {validFeeCsvRows.length} of {parsedFeeCsv.length} ready
              </p>
              <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
                {[...parsedFeeCsv.filter((r) => !r.valid), ...parsedFeeCsv.filter((r) => r.valid)].slice(0, 20).map((r) => (
                  <li key={r.index} className="flex min-h-[56px] items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block font-bold">{r.adm || 'No admission number'}</span>
                      <span className="block text-sm text-slate-600">
                        {r.feeName || 'No fee name'}, {formatNaira(r.amountDue, symbol)}
                        {Number(r.amountPaid) > 0 && `, paid ${formatNaira(r.amountPaid, symbol)}`}
                      </span>
                    </span>
                    <span className={`shrink-0 text-sm font-bold ${r.valid ? 'text-emerald-700' : 'text-red-700'}`}>{r.valid ? 'Ready' : 'Needs fixing'}</span>
                  </li>
                ))}
              </ul>
              {parsedFeeCsv.length > 20 && <p className="mt-2 text-sm text-slate-600">And {parsedFeeCsv.length - 20} more.</p>}
            </section>
          )}
          <button type="button" disabled={validFeeCsvRows.length === 0 || saving} onClick={handleImportFeeCsv} className="btn-main w-full">
            {saving ? 'Adding...' : validFeeCsvRows.length === 0 ? 'Add fees' : `Add ${validFeeCsvRows.length} ${validFeeCsvRows.length === 1 ? 'fee' : 'fees'}`}
          </button>
        </div>
      </Modal>

      <PaymentReceiptModal
        open={Boolean(receiptPayment)}
        onClose={() => setReceiptPayment(null)}
        school={activeSchool}
        payment={receiptPayment}
        currencySymbol={symbol}
      />

      <Modal
        open={Boolean(previewProof)}
        onClose={() => setPreviewProof(null)}
        title="Transfer receipt"
        subtitle={
          previewProof
            ? `${previewProof.proof.reference}, ${formatNaira(previewProof.proof.amount_claimed, symbol)}`
            : undefined
        }
        size="lg"
      >
        {previewProof && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl bg-slate-100">
              {previewProof.proof.proof_mime_type === 'application/pdf' ||
              previewProof.proof.proof_path.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  src={previewProof.url}
                  title="Transfer receipt"
                  className="h-[60vh] w-full bg-white"
                />
              ) : (
                <img
                  src={previewProof.url}
                  alt="Bank transfer proof"
                  className="mx-auto max-h-[60vh] w-auto object-contain"
                />
              )}
            </div>
            <a href={previewProof.url} target="_blank" rel="noopener noreferrer" className={textLink}>
              Open it on its own
            </a>
            {previewProof.proof.status === 'pending' && (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  disabled={processingProofId === previewProof.proof.id}
                  onClick={() => handleApproveProof(previewProof.proof)}
                  className="btn-main"
                >
                  {processingProofId === previewProof.proof.id ? 'Saving...' : 'Accept and make receipt'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(previewProof.proof);
                    setRejectReason('');
                  }}
                  className="btn-plain btn-red"
                >
                  Say no
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Say no to this receipt"
        subtitle={rejectTarget ? `Reference: ${rejectTarget.reference}` : undefined}
        size="sm"
      >
        <form onSubmit={handleRejectProof} className="space-y-4">
          <label className="block">
            <span className="label">Tell the parent why</span>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Such as: the money has not reached our bank"
              className="field mt-1.5 w-full"
            />
          </label>
          <button type="submit" disabled={Boolean(processingProofId)} className="btn-danger w-full">
            {processingProofId ? 'Sending...' : 'Say no and tell the parent'}
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(openAccount)}
        onClose={() => setOpenStudentId(null)}
        title={openAccount ? nameOf(openAccount) : ''}
        subtitle={openAccount ? classOf(openAccount) : undefined}
      >
        {openAccount && (() => {
          const a = openAccount;
          const owing = a.fees.filter((f) => leftToPay(f) > 0);
          const waHref = owing.length ? whatsappReminderHref(owing) : null;
          const reminded = Math.max(0, ...a.fees.map((f) => f.reminder_count || 0));
          const lastReminder = a.fees.map((f) => f.last_reminded_at).filter(Boolean).sort().pop();
          return (
            <div>
              <p className="text-sm text-slate-600">{a.left > 0 ? 'Left to pay' : 'Paid'}</p>
              <p className="font-display text-[30px] font-bold leading-tight tracking-tight">{formatNaira(a.left > 0 ? a.left : a.paid, symbol)}</p>
              {a.left > 0 && (
                <div className="mt-2">
                  <Meter label="Fees paid" value={a.paid} max={a.due} />
                </div>
              )}
              <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
                {a.fees.map((f) => {
                  const left = leftToPay(f);
                  const words = left > 0 ? dueWords(f.due_date, today) : null;
                  return (
                    <li key={f.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                      <span>
                        <span className="block font-bold">{f.fee_category?.name || 'School fee'}</span>
                        <span className="block text-slate-600">
                          {[f.term?.name, `${formatNaira(f.amount_paid, symbol)} of ${formatNaira(f.amount_due, symbol)} paid`].filter(Boolean).join(', ')}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className={`block font-bold ${left > 0 ? '' : 'text-emerald-700'}`}>
                          {f.status === 'waived' ? 'Waived' : left > 0 ? formatNaira(left, symbol) : 'Paid'}
                        </span>
                        {words && <span className={words.late ? 'font-bold text-red-700' : 'text-slate-600'}>{words.text}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {owing.length > 0 && (
                <div className="mt-5 grid gap-2.5">
                  <button
                    type="button"
                    className={btnMain}
                    onClick={() => {
                      setOpenStudentId(null);
                      setPaying({ studentId: a.studentId });
                    }}
                  >
                    <Wallet className="h-5 w-5" />
                    Record a payment
                  </button>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button type="button" disabled={remindingId === a.studentId} onClick={() => void handleSendReminder(a)} className={btnPlain}>
                      <Bell className="h-5 w-5" />
                      {remindingId === a.studentId ? 'Sending...' : 'Remind'}
                    </button>
                    {waHref ? (
                      <a href={waHref} target="_blank" rel="noopener noreferrer" className={btnPlain}>
                        <MessageCircle className="h-5 w-5" />
                        WhatsApp
                      </a>
                    ) : (
                      <span className="self-center text-center text-sm text-slate-600">No phone number</span>
                    )}
                  </div>
                  {onlinePaymentsEnabled &&
                    owing.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={btnPlain}
                        onClick={() => {
                          setOpenStudentId(null);
                          void handleFlutterwaveCheckout(f);
                        }}
                      >
                        <CreditCard className="h-5 w-5" />
                        Pay {owing.length > 1 ? f.fee_category?.name || 'fee' : ''} online now
                      </button>
                    ))}
                  <p className="text-center text-sm text-slate-600">
                    {reminded > 0
                      ? `Reminded ${reminded} time${reminded === 1 ? '' : 's'}, last on ${formatDate(lastReminder)}.`
                      : 'Not reminded yet.'}
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={remindConfirmOpen}
        onClose={() => setRemindConfirmOpen(false)}
        onConfirm={handleBulkReminders}
        loading={bulkReminding}
        title="Remind these parents?"
        message={`The app sends a fee reminder to the parents of ${students(owingAccounts.length)}. Each one sees only what their own child owes.`}
        confirmLabel="Send reminders"
      />
    </div>
  );
}
