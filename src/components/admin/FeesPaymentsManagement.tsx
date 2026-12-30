import { FeeRulesList } from './FeeRulesList';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  MessageCircle,
  MoreHorizontal,
  Receipt,
  ShieldCheck,
  Upload,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { sortInvoicesDefault } from '../../lib/fees';
import { downloadCsv, formatDate, formatDateTime, formatNaira, loadFlutterwaveScript, parseCsvText } from '../../lib/formatters';
import { fetchAllRows } from '../../lib/fetchAll';
import { requireSupabase } from '../../lib/supabase';
import { exportTable, type ExportFormat } from '../../lib/exportReport';
import type { FeeCategory, PaymentProof, PaymentRecord, SchoolClass, StudentFee, Term } from '../../types/database';
import { PaymentReceiptModal } from '../shared/PrintViews';
import { ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, ResponsiveTable, SearchInput, SkeletonRows, StatusText } from '../ui/Primitives';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { isOnlinePaymentEnabled, resolveFlutterwavePublicKey } from '../../lib/paymentConfig';
import { buildPaymentReceiptPdf, downloadPdfFile, sharePdfOnWhatsApp } from '../../lib/sharePdf';
import { useToast } from '../ui/Toast';

export function FeesPaymentsManagement() {
  const { activeSchool, settings, currentTerm, user } = useAuth();
  const { notify } = useToast();
  const symbol = settings?.currency_symbol || '₦';
  const onlinePaymentsEnabled = isOnlinePaymentEnabled(settings);

  const [handoff] = useState(() => takeSearchHandoff('fees'));
  const [tab, setTab] = useState<'invoices' | 'proofs' | 'history'>(
    handoff?.view === 'history' ? 'history' : handoff?.view === 'proofs' ? 'proofs' : 'invoices'
  );
  const [feeSearch, setFeeSearch] = useState(handoff?.query ?? '');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid' | 'overdue'>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [termFilter, setTermFilter] = useState<string>('all');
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [actionMenuFee, setActionMenuFee] = useState<StudentFee | null>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  // Modals
  const [assignModal, setAssignModal] = useState(false);
  const [feeCsvModal, setFeeCsvModal] = useState(false);
  const [feeCsvRows, setFeeCsvRows] = useState<Array<Record<string, string>>>([]);
  const [bulkReminding, setBulkReminding] = useState(false);
  const [remindConfirmOpen, setRemindConfirmOpen] = useState(false);
  const [manualPayFee, setManualPayFee] = useState<StudentFee | null>(null);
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

  // Manual Payment Form
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'bank_transfer' | 'cash' | 'pos'>('bank_transfer');
  const [payRef, setPayRef] = useState('');
  const [paidByName, setPaidByName] = useState('');
  const [payNotes, setPayNotes] = useState('');

  const loadAll = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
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
            .select('*, student:students(id, first_name, last_name, admission_number, current_class_id, guardian_email, guardian_name, guardian_phone), fee_category:fee_categories(name), term:terms(name)')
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
  }, [activeSchool, assignClassId, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreMenuOpen]);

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
      notify('error', 'No active term', 'Configure an active academic term in Academics before issuing invoices.');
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
        'Fees assigned',
        `Created ${created} invoice${created === 1 ? '' : 's'} for ${cleanFeeName}.`
      );
      setAssignModal(false);
      setAssignFeeName('');
      setAssignAmount('');
      setAssignDueDate('');
      await loadAll();
    } catch (err) {
      notify('error', 'Fee assignment failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const reminderText = (f: StudentFee) => {
    const balance = Math.max(0, Number(f.amount_due) - Number(f.amount_paid));
    const child = `${f.student?.first_name || ''} ${f.student?.last_name || ''}`.trim();
    const what = [f.fee_category?.name, f.term?.name].filter(Boolean).join(' · ');
    return `Dear ${f.student?.guardian_name || 'Parent/Guardian'}, this is a gentle reminder that ${child} has an outstanding balance of ${formatNaira(balance, symbol)}${what ? ` for ${what}` : ''}${f.due_date ? ` (due ${f.due_date})` : ''}. Kindly make payment at your earliest convenience. Thank you. - ${activeSchool?.name || ''}`;
  };

  const whatsappReminderHref = (f: StudentFee) => {
    const digits = (f.student?.guardian_phone || '').replace(/\D/g, '');
    if (!digits) return null;
    const intl = digits.startsWith('234') ? digits : digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
    return `https://wa.me/${intl}?text=${encodeURIComponent(reminderText(f))}`;
  };

  /** Sends an in-app notification and logs reminder metadata. */
  const sendSingleReminder = async (f: StudentFee): Promise<number> => {
    if (!activeSchool) return 0;
    const sb = requireSupabase();
    const { data: links, error: linkError } = await sb
      .from('student_guardians')
      .select('parent:parents(user_id)')
      .eq('student_id', f.student_id);
    if (linkError) throw linkError;
    const userIds = Array.from(
      new Set(
        ((links || []) as Array<{ parent: { user_id: string | null } | { user_id: string | null }[] | null }>)
          .map((l) => (Array.isArray(l.parent) ? l.parent[0] : l.parent)?.user_id)
          .filter((id): id is string => Boolean(id))
      )
    );
    if (userIds.length === 0) return 0;

    const msg = reminderText(f);
    const { error } = await sb.from('notifications').insert(
      userIds.map((user_id) => ({
        school_id: activeSchool.id,
        user_id,
        category: 'fee',
        title: 'School fees reminder',
        message: msg,
        link_path: '/fees',
      }))
    );
    if (error) throw error;

    const nowIso = new Date().toISOString();
    const nextCount = (f.reminder_count || 0) + 1;
    // Best-effort tracking when migration 0003 columns/tables are applied
    await sb
      .from('student_fees')
      .update({ last_reminded_at: nowIso, reminder_count: nextCount })
      .eq('id', f.id)
      .then(() => undefined, () => undefined);
    await sb
      .from('fee_reminder_logs')
      .insert({
        school_id: activeSchool.id,
        student_fee_id: f.id,
        student_id: f.student_id,
        channel: 'in_app',
        sent_by: user?.id || null,
        message: msg,
      })
      .then(() => undefined, () => undefined);

    setFees((prev) =>
      prev.map((row) => (row.id === f.id ? { ...row, last_reminded_at: nowIso, reminder_count: nextCount } : row))
    );
    return userIds.length;
  };

  const handleSendReminder = async (f: StudentFee) => {
    setRemindingId(f.id);
    try {
      const sentCount = await sendSingleReminder(f);
      if (sentCount === 0) {
        notify(
          'info',
          'No parent login to notify',
          whatsappReminderHref(f) ? 'This parent has no portal account yet. Use the WhatsApp button instead.' : 'This parent has no portal account or phone number on file.'
        );
        return;
      }
      notify('success', 'Reminder sent', `${sentCount} parent account${sentCount > 1 ? 's' : ''} notified.`);
    } catch (err) {
      notify('error', 'Could not send reminder', err instanceof Error ? err.message : undefined);
    } finally {
      setRemindingId(null);
    }
  };

  const handleBulkReminders = async () => {
    const targets = visibleFees.filter((f) => Number(f.amount_due) - Number(f.amount_paid) > 0 && f.status !== 'waived');
    if (targets.length === 0) return;
    setBulkReminding(true);
    let notifiedStudents = 0;
    try {
      for (const f of targets.slice(0, 50)) {
        const count = await sendSingleReminder(f);
        if (count > 0) notifiedStudents += 1;
      }
      setRemindConfirmOpen(false);
      notify(
        'success',
        'Fee reminders sent',
        `${notifiedStudents} family portal account(s) notified across ${Math.min(targets.length, 50)} unpaid invoices.`
      );
    } catch (err) {
      notify('error', 'Bulk reminder failed', err instanceof Error ? err.message : undefined);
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

  const today = new Date().toISOString().slice(0, 10);
  const isOverdue = (f: StudentFee) =>
    f.status !== 'paid' && f.status !== 'waived' && Boolean(f.due_date) && (f.due_date as string) < today;
  const studentClassMap = useMemo(
    () => new Map(activeStudents.map((s) => [s.id, s.current_class_id])),
    [activeStudents]
  );
  const pendingProofs = useMemo(() => proofs.filter((pr) => pr.status === 'pending'), [proofs]);
  const pendingProofFeeIds = useMemo(() => new Set(pendingProofs.map((pr) => pr.student_fee_id)), [pendingProofs]);
  const feeQuery = feeSearch.trim().toLowerCase();
  const visibleFees = useMemo(() => {
    const filtered = fees.filter((f) => {
      if (statusFilter === 'unpaid' && f.status !== 'unpaid') return false;
      if (statusFilter === 'partial' && f.status !== 'partial') return false;
      if (statusFilter === 'paid' && f.status !== 'paid') return false;
      if (statusFilter === 'overdue' && !isOverdue(f)) return false;
      if (classFilter !== 'all') {
        const clsId = f.class_id || f.student?.current_class_id || studentClassMap.get(f.student_id) || '';
        if (clsId !== classFilter) return false;
      }
      if (termFilter !== 'all' && f.term_id !== termFilter) return false;
      if (!feeQuery) return true;
      return `${f.student?.first_name || ''} ${f.student?.last_name || ''} ${f.student?.admission_number || ''} ${f.fee_category?.name || ''}`
        .toLowerCase()
        .includes(feeQuery);
    });
    return sortInvoicesDefault(filtered);
  }, [classFilter, feeQuery, fees, statusFilter, studentClassMap, termFilter]);
  const visiblePayments = payments.filter((p) => {
    if (!feeQuery) return true;
    return `${p.receipt_number || ''} ${p.student?.first_name || ''} ${p.student?.last_name || ''} ${p.student?.admission_number || ''}`
      .toLowerCase()
      .includes(feeQuery);
  });
  const unpaidTargets = useMemo(
    () => visibleFees.filter((f) => Number(f.amount_due) - Number(f.amount_paid) > 0 && f.status !== 'waived'),
    [visibleFees]
  );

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
        p_notes: proof.note ? `Bank transfer proof verified · ${proof.note}` : 'Bank transfer proof verified',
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
            title: 'Payment confirmed — Receipt ready',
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

      notify('success', 'Payment recorded & receipt issued', `${formatNaira(amount, symbol)} verified for ${proof.reference}.`);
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
    setMoreMenuOpen(false);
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

  const handleRecordManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !manualPayFee) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('record_manual_payment', {
        p_school_id: activeSchool.id,
        p_student_fee_id: manualPayFee.id,
        p_amount: Number(payAmount),
        p_payment_method: payMethod,
        p_reference: payRef.trim() || `MAN-${Date.now().toString().slice(-8)}`,
        p_paid_by_name: paidByName.trim() || null,
        p_notes: payNotes.trim() || null,
      });
      if (error) throw error;
      notify('success', 'Payment recorded & verified', `${formatNaira(payAmount, symbol)} receipt issued.`);
      setManualPayFee(null);
      await loadAll();
    } catch (err) {
      notify('error', 'Payment recording failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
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

  return (
    <div>
      <PageHeader
        title="Fees & Payments"
        subtitle="Set fee items, assign bills by section or class, record bank and cash receipts, and track online payments."
        helpId="admin-setup-fees"
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => setAssignModal(true)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover sm:flex-initial"
            >
              <Wallet className="h-4 w-4 shrink-0" />
              <span>Assign fees</span>
            </button>
            <div className="relative" ref={moreMenuRef}>
              <button
                type="button"
                aria-expanded={moreMenuOpen}
                aria-haspopup="menu"
                onClick={() => setMoreMenuOpen((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <MoreHorizontal className="h-4 w-4" />
                <span>More</span>
              </button>
              {moreMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-12 z-40 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl shadow-slate-900/10"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setFeeCsvModal(true);
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Upload className="h-4 w-4 text-slate-500" />
                    <span>Import Fee CSV</span>
                  </button>
                  {unpaidTargets.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={bulkReminding}
                      onClick={() => { setMoreMenuOpen(false); setRemindConfirmOpen(true); }}
                      className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 text-left text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                    >
                      <Bell className="h-4 w-4" />
                      <span>{bulkReminding ? 'Sending reminders...' : `Remind all unpaid (${unpaidTargets.length})`}</span>
                    </button>
                  )}
                  <div className="my-1 border-t border-slate-100" />
                  <p className="px-3.5 py-1 text-[11px] font-medium text-slate-500">
                    Export {tab === 'history' ? 'Receipts' : 'Invoices'}
                  </p>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingFormat !== null}
                    onClick={() => handleExport('pdf')}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <FileText className="h-4 w-4 text-slate-500" />
                    <span>{exportingFormat === 'pdf' ? 'Preparing PDF...' : 'Download as PDF'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingFormat !== null}
                    onClick={() => handleExport('csv')}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-slate-500" />
                    <span>{exportingFormat === 'csv' ? 'Preparing CSV...' : 'Download as CSV'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        }
      />

      {/* Sticky Tabs + Search & Filter Bar */}
      <div className="sticky top-[56px] z-20 -mx-3.5 mb-4 border-b border-slate-200/80 bg-slate-50/95 px-3.5 py-2.5 backdrop-blur sm:top-[64px] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex flex-col gap-2.5">
          <div className="flex gap-1 overflow-x-auto rounded-lg bg-slate-200/70 p-1">
            {[
              { id: 'invoices', label: `Invoices (${fees.length})` },
              { id: 'proofs', label: 'Payment Proof', badge: pendingProofs.length },
              { id: 'history', label: `Receipts (${payments.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as 'invoices' | 'proofs' | 'history')}
                className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold sm:flex-initial ${
                  tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{t.label}</span>
                {typeof t.badge === 'number' && t.badge > 0 && (
                  <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {(tab === 'invoices' || tab === 'history') && (
            <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5">
              <div className="min-w-[200px] flex-1 sm:max-w-xs">
                <SearchInput
                  value={feeSearch}
                  onChange={setFeeSearch}
                  placeholder={tab === 'invoices' ? 'Search student or fee' : 'Search receipts'}
                />
              </div>
              {tab === 'invoices' && (
                <>
                  <select
                    aria-label="Filter by status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'all' | 'unpaid' | 'partial' | 'paid' | 'overdue')}
                    className="min-h-[42px] shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                  >
                    <option value="all">All statuses</option>
                    <option value="unpaid">Unpaid</option>
                    <option value="partial">Partial</option>
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                  </select>
                  <select
                    aria-label="Filter by class"
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="min-h-[42px] shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                  >
                    <option value="all">All classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.arm}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by term"
                    value={termFilter}
                    onChange={(e) => setTermFilter(e.target.value)}
                    className="min-h-[42px] shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                  >
                    <option value="all">All terms</option>
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {loadError ? (
        <ErrorState message={loadError} onRetry={loadAll} />
      ) : loading ? (
        <SkeletonRows rows={6} cols={5} />
      ) : tab === 'invoices' ? (
        <ResponsiveTable
          rows={visibleFees}
          rowKey={(f) => f.id}
          empty={
            fees.length === 0 ? (
              <EmptyState
                icon={CreditCard}
                title="No fee invoices yet"
                description="Create your fee items first (like Tuition or PTA Levy in ₦), then assign them to students to generate term bills."
                steps={[
                  'Add fee items and amounts under Fee categories',
                  'Assign fees to the whole school, a section, or one class',
                  'Record bank transfer or cash payments as receipts arrive',
                ]}
                helpId="admin-assign-fees"
                action={
                  <button
                    type="button"
                    onClick={() => setAssignModal(true)}
                    className="min-h-[44px] rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
                  >
                    Assign fees
                  </button>
                }
              />
            ) : (
              <EmptyState
                icon={CreditCard}
                title="No matching invoices"
                description="Try clearing your search or choosing another status filter."
              />
            )
          }
          columns={[
            {
              key: 'student',
              header: 'Student',
              mobileRole: 'primary',
              render: (f) => (
                <div>
                  <p className="font-semibold text-slate-900">
                    {f.student?.first_name} {f.student?.last_name}
                  </p>
                  <p className="font-mono text-[11px] font-normal text-slate-500">{f.student?.admission_number}</p>
                </div>
              ),
            },
            {
              key: 'category',
              header: 'Fee for',
              mobileRole: 'secondary',
              className: 'text-xs text-slate-700',
              render: (f) => `${f.fee_category?.name || 'Fee'}${f.term?.name ? ` · ${f.term.name}` : ''}`,
            },
            {
              key: 'balance',
              header: 'Balance',
              align: 'right',
              mobileRole: 'meta',
              className: 'text-xs font-semibold text-slate-900 tabular-nums',
              render: (f) => {
                const balance = Math.max(0, Number(f.amount_due) - Number(f.amount_paid));
                return (
                  <div className="flex flex-col items-end gap-0.5">
                    <span className="text-sm font-bold text-slate-900 tabular-nums">{formatNaira(balance, symbol)}</span>
                    <StatusText
                      tone={
                        pendingProofFeeIds.has(f.id)
                          ? 'warning'
                          : f.status === 'paid'
                          ? 'success'
                          : f.status === 'partial'
                          ? 'warning'
                          : 'danger'
                      }
                      label={
                        pendingProofFeeIds.has(f.id)
                          ? 'Awaiting confirmation'
                          : isOverdue(f)
                          ? 'Overdue'
                          : f.status === 'paid'
                          ? 'Paid'
                          : f.status === 'partial'
                          ? 'Partial'
                          : 'Unpaid'
                      }
                    />
                  </div>
                );
              },
            },
            {
              key: 'due',
              header: 'Due',
              align: 'right',
              mobileRole: 'detail',
              className: 'text-xs tabular-nums text-slate-700',
              render: (f) => <span className="tabular-nums">{formatNaira(f.amount_due, symbol)}</span>,
            },
            {
              key: 'paid',
              header: 'Paid',
              align: 'right',
              mobileRole: 'detail',
              className: 'text-xs text-emerald-700 tabular-nums',
              render: (f) => <span className="font-medium text-emerald-700 tabular-nums">{formatNaira(f.amount_paid, symbol)}</span>,
            },
            {
              key: 'status',
              header: 'Status',
              mobileRole: 'detail',
              mobileLabel: 'Reminders',
              render: (f) => (
                <div>
                  <span className="hidden md:inline-flex">
                    <StatusText
                      tone={f.status === 'paid' ? 'success' : f.status === 'partial' ? 'warning' : 'danger'}
                      label={f.status === 'paid' ? 'Paid' : f.status === 'partial' ? 'Partial' : 'Unpaid'}
                    />
                  </span>
                  {isOverdue(f) && <p className="hidden text-[11px] font-semibold text-red-600 md:block md:mt-1">Overdue</p>}
                  {(f.reminder_count || 0) > 0 ? (
                    <p className="text-[11px] text-slate-500 tabular-nums md:mt-0.5">
                      Reminded {f.reminder_count}x · {formatDate(f.last_reminded_at)}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400 md:hidden">No reminders yet</p>
                  )}
                </div>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              mobileRole: 'actions',
              render: (f) => {
                const balance = Math.max(0, Number(f.amount_due) - Number(f.amount_paid));
                if (balance <= 0) return null;
                return (
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setManualPayFee(f);
                        setPayAmount(String(balance));
                        setPayRef('');
                        setPaidByName(f.student?.guardian_name || '');
                        setPayNotes('');
                      }}
                      className="min-h-[42px] rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
                    >
                      Record payment
                    </button>
                    <button
                      type="button"
                      aria-label="More invoice actions"
                      onClick={() => setActionMenuFee(f)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </div>
                );
              },
            },
          ]}
        />
      ) : tab === 'proofs' ? (
        proofs.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No payment proofs submitted yet"
            description="When parents tap 'Pay by Bank Transfer' and upload proof of payment, it will appear here for review."
          />
        ) : (
          <div className="space-y-3">
            {proofs.map((pr) => {
              const isPending = pr.status === 'pending';
              const busy = processingProofId === pr.id;
              // Fees paid with one transfer share a proof file and are shown as one card.
              const group = proofs.filter((p) => p.proof_path === pr.proof_path && p.status === pr.status);
              if (group[0].id !== pr.id) return null;
              const groupTotal = group.reduce((n, p) => n + Number(p.status === 'approved' ? p.amount_recorded ?? p.amount_claimed : p.amount_claimed), 0);
              return (
                <div
                  key={pr.id}
                  className={`rounded-xl border bg-white p-4 sm:p-5 ${
                    isPending ? 'border-amber-200 ring-1 ring-amber-100' : 'border-slate-200'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900">
                          {pr.student ? `${pr.student.first_name} ${pr.student.last_name}` : 'Student'}
                        </p>
                        <StatusText
                          tone={pr.status === 'approved' ? 'success' : pr.status === 'rejected' ? 'danger' : 'warning'}
                          label={pr.status === 'approved' ? 'Recorded' : pr.status === 'rejected' ? 'Rejected' : 'Pending'}
                        />
                      </div>
                      <p className="text-slate-600">
                        {pr.student_fee?.fee_category?.name || 'School Fee'}
                        {pr.student_fee?.term?.name ? ` · ${pr.student_fee.term.name}` : ''}
                        {' · Ref '}
                        <span className="font-mono font-semibold text-slate-800">{pr.reference}</span>
                      </p>
                      <p className="text-slate-500">
                        Parent: <span className="font-medium text-slate-700">{pr.submitter?.full_name || pr.student?.guardian_name || '—'}</span>
                        {' · '}
                        {formatDateTime(pr.created_at)}
                      </p>
                      {group.length > 1 && (
                        <ul className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                          {group.map((p) => (
                            <li key={p.id}>
                              {p.student?.first_name} · {p.student_fee?.fee_category?.name || 'School Fee'} ·{' '}
                              {formatNaira(Number(p.amount_claimed), symbol)}
                            </li>
                          ))}
                        </ul>
                      )}
                      {pr.note && <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700">Note: {pr.note}</p>}
                      {pr.status === 'rejected' && pr.rejection_reason && (
                        <p className="rounded-lg bg-red-50 px-2.5 py-1.5 text-red-800">
                          Rejected: {pr.rejection_reason}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                      <p className="text-base font-bold text-slate-900 tabular-nums">
                        {formatNaira(groupTotal, symbol)}
                      </p>
                      <button
                        type="button"
                        onClick={() => openProofPreview(pr)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>View proof</span>
                      </button>
                    </div>
                  </div>

                  {isPending && (
                    <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 pt-3">
                      <label className={group.length > 1 ? 'hidden' : 'block w-full sm:w-48'}>
                        <span className="block text-[11px] font-semibold text-slate-600">
                          Amount to record ({symbol})
                        </span>
                        <input
                          type="number"
                          min="1"
                          step="0.01"
                          value={proofAmounts[pr.id] ?? String(pr.amount_claimed)}
                          onChange={(e) => setProofAmounts((prev) => ({ ...prev, [pr.id]: e.target.value }))}
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 text-sm font-semibold tabular-nums"
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setRejectTarget(pr);
                            setRejectReason('');
                          }}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          <XCircle className="h-4 w-4" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApproveProof(pr)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>{busy ? 'Recording...' : 'Record Payment'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <ResponsiveTable
          rows={visiblePayments}
          rowKey={(p) => p.id}
          empty={
            <EmptyState
              icon={Receipt}
              title="No receipts found"
              description={payments.length === 0 ? 'Recorded cash, bank transfer, and online payments will appear here.' : 'No receipts match your search.'}
            />
          }
          columns={[
            {
              key: 'receipt_number',
              header: 'Receipt No.',
              mobileRole: 'secondary',
              className: 'font-mono text-xs font-semibold text-slate-900',
              render: (p) => <span className="font-mono text-xs text-slate-600">{p.receipt_number}</span>,
            },
            {
              key: 'student',
              header: 'Student',
              mobileRole: 'primary',
              className: 'text-xs font-medium text-slate-900',
              render: (p) => (p.student ? `${p.student.first_name} ${p.student.last_name}` : '—'),
            },
            {
              key: 'amount',
              header: 'Amount',
              align: 'right',
              mobileRole: 'meta',
              className: 'text-xs font-semibold text-emerald-700 tabular-nums',
              render: (p) => (
                <div className="flex flex-col items-end gap-0.5">
                  <span className="text-sm font-bold text-emerald-700 tabular-nums">{formatNaira(p.amount, symbol)}</span>
                  <StatusText
                    tone={p.verification_status === 'verified' ? 'success' : 'warning'}
                    label={p.verification_status}
                  />
                </div>
              ),
            },
            {
              key: 'method',
              header: 'Method',
              mobileRole: 'detail',
              className: 'text-xs capitalize text-slate-600',
              render: (p) => <span className="capitalize">{p.payment_method.replace('_', ' ')}</span>,
            },
            {
              key: 'date',
              header: 'Date',
              mobileRole: 'detail',
              className: 'text-xs text-slate-600 tabular-nums',
              render: (p) => <span className="tabular-nums">{formatDateTime(p.paid_at)}</span>,
            },
            {
              key: 'actions',
              header: 'Receipt',
              align: 'right',
              mobileRole: 'actions',
              render: (p) => (
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const file = await buildPaymentReceiptPdf({
                        schoolName: activeSchool?.name || 'School Receipt',
                        schoolAddress: activeSchool?.address,
                        payment: p,
                        currencySymbol: symbol,
                      });
                      downloadPdfFile(file);
                    }}
                    title="Download PDF receipt"
                    aria-label="Download PDF receipt"
                    className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover md:min-h-[36px]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const schoolName = activeSchool?.name || 'School Receipt';
                      const file = await buildPaymentReceiptPdf({
                        schoolName,
                        schoolAddress: activeSchool?.address,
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
                        phone: p.student?.guardian_phone,
                      });
                      if (outcome === 'fallback') {
                        notify('info', 'PDF downloaded', 'Attach the downloaded PDF receipt inside WhatsApp.');
                      }
                    }}
                    title="Share receipt on WhatsApp"
                    aria-label="Share receipt on WhatsApp"
                    className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 md:min-h-[36px]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptPayment(p)}
                    className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 md:min-h-[36px]"
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    <span>View</span>
                  </button>
                </div>
              ),
            },
          ]}
        />
      )}

      {/* Assign Fee Modal */}
      <Modal open={assignModal} onClose={() => setAssignModal(false)} title="Assign Fee">
        <form onSubmit={handleAssignFee} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Who should get this fee?</label>
            <select
              required
              value={assignAudience}
              onChange={(e) => setAssignAudience(e.target.value as 'all' | 'nursery' | 'primary' | 'secondary' | 'class')}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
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
              <label className="block text-xs font-medium text-slate-700">Target Class</label>
              <select
                required
                value={assignClassId}
                onChange={(e) => setAssignClassId(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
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
            <label className="block text-xs font-medium text-slate-700">What is this fee for?</label>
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
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
            <datalist id="fee-name-suggestions">
              {categories.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Amount ({symbol})</label>
              <input
                type="number"
                min={1}
                required
                value={assignAmount}
                onChange={(e) => setAssignAmount(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Due Date</label>
              <input
                type="date"
                value={assignDueDate}
                onChange={(e) => setAssignDueDate(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
          </div>
          <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2.5 text-xs font-medium text-blue-900">
            Will create invoices for <span className="font-bold tabular-nums">{previewInvoiceCount}</span>{' '}
            student{previewInvoiceCount === 1 ? '' : 's'}
            {assignFeeName.trim() ? ' (skipping anyone who already has this fee this term).' : '.'} Children who join this group later get it automatically.
          </div>
          {activeSchool && currentTerm && <FeeRulesList schoolId={activeSchool.id} termId={currentTerm.id} />}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAssignModal(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Issuing...' : 'Issue Invoices'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Manual Bank Transfer / Cash Payment */}
      <Modal
        open={Boolean(manualPayFee)}
        onClose={() => setManualPayFee(null)}
        title="Record payment"
        subtitle="Supports full and partial fee settlements with instant receipt generation."
      >
        {manualPayFee && (
          <form onSubmit={handleRecordManualPayment} className="space-y-3.5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <p className="font-semibold text-slate-900">
                {manualPayFee.student?.first_name} {manualPayFee.student?.last_name} ·{' '}
                {manualPayFee.fee_category?.name}
              </p>
              <p className="mt-1 text-slate-700 tabular-nums">
                Outstanding Balance:{' '}
                {formatNaira(Number(manualPayFee.amount_due) - Number(manualPayFee.amount_paid), symbol)}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Amount Paid ({symbol})</label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, Number(manualPayFee.amount_due) - Number(manualPayFee.amount_paid))}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Payment Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as 'bank_transfer' | 'cash' | 'pos')}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cash">Cash</option>
                  <option value="pos">POS Terminal</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Bank Teller / Transfer Reference</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. GTB-TRF-948201"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Payer Name</label>
              <input
                type="text"
                value={paidByName}
                onChange={(e) => setPaidByName(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Notes</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManualPayFee(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{saving ? 'Verifying...' : 'Confirm & Issue Receipt'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={feeCsvModal}
        onClose={() => setFeeCsvModal(false)}
        title="Import Fees & Payments via CSV"
        subtitle="Match students by admission_number. Creates missing invoices for the active term and records verified payments if amount_paid > 0."
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => setFeeCsvRows(parseCsvText(String(reader.result || '')));
                reader.readAsText(file);
              }}
              className="block max-w-xs text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-700"
            />
            <button
              type="button"
              onClick={handleDownloadFeeCsvTemplate}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download CSV Template</span>
            </button>
          </div>

          {parsedFeeCsv.length > 0 && (
            <>
              <p className="text-xs font-semibold text-slate-700 tabular-nums">
                {validFeeCsvRows.length} of {parsedFeeCsv.length} row(s) valid
              </p>
              <div className="max-h-60 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Admission No</th>
                      <th className="px-3 py-2">Fee for</th>
                      <th className="px-3 py-2 text-right">Due</th>
                      <th className="px-3 py-2 text-right">Paid</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedFeeCsv.slice(0, 20).map((r) => (
                      <tr key={r.index} className={r.valid ? '' : 'bg-red-50/60'}>
                        <td className="px-3 py-2 font-mono">{r.adm || '—'}</td>
                        <td className="px-3 py-2">{r.feeName || 'Missing fee name'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNaira(r.amountDue, symbol)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNaira(r.amountPaid, symbol)}</td>
                        <td className="px-3 py-2 font-semibold">
                          {r.valid ? (
                            <span className="text-emerald-700">Ready</span>
                          ) : (
                            <span className="text-red-700">Invalid row</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFeeCsvModal(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={validFeeCsvRows.length === 0 || saving}
              onClick={handleImportFeeCsv}
              className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Importing...' : `Import ${validFeeCsvRows.length} Valid Rows`}
            </button>
          </div>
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
        title="Payment Proof Preview"
        subtitle={
          previewProof
            ? `${previewProof.proof.reference} · ${formatNaira(previewProof.proof.amount_claimed, symbol)}`
            : undefined
        }
        size="lg"
      >
        {previewProof && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              {previewProof.proof.proof_mime_type === 'application/pdf' ||
              previewProof.proof.proof_path.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  src={previewProof.url}
                  title="Payment proof PDF"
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
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <a
                href={previewProof.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 font-semibold text-brand hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open original file</span>
              </a>
              {previewProof.proof.status === 'pending' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTarget(previewProof.proof);
                      setRejectReason('');
                    }}
                    className="min-h-[40px] rounded-lg border border-red-200 bg-red-50 px-3.5 font-semibold text-red-700 hover:bg-red-100"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={processingProofId === previewProof.proof.id}
                    onClick={() => handleApproveProof(previewProof.proof)}
                    className="min-h-[40px] rounded-lg bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {processingProofId === previewProof.proof.id ? 'Recording...' : 'Record Payment'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Payment Proof"
        subtitle={rejectTarget ? `Reference: ${rejectTarget.reference}` : undefined}
        size="sm"
      >
        <form onSubmit={handleRejectProof} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-700">Reason shown to parent *</span>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Transfer not yet received on our bank statement, or receipt is blurry."
              className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(processingProofId)}
              className="min-h-[40px] rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {processingProofId ? 'Rejecting...' : 'Reject proof'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(actionMenuFee)}
        onClose={() => setActionMenuFee(null)}
        title={
          actionMenuFee?.student
            ? `${actionMenuFee.student.first_name} ${actionMenuFee.student.last_name}`.trim()
            : 'Invoice actions'
        }
        subtitle={
          actionMenuFee
            ? `${actionMenuFee.fee_category?.name || 'School Fee'} · Balance ${formatNaira(
                Math.max(0, Number(actionMenuFee.amount_due) - Number(actionMenuFee.amount_paid)),
                symbol
              )}`
            : undefined
        }
        size="sm"
      >
        {actionMenuFee && (() => {
          const f = actionMenuFee;
          const balance = Math.max(0, Number(f.amount_due) - Number(f.amount_paid));
          const waHref = whatsappReminderHref(f);
          return (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setActionMenuFee(null);
                  setManualPayFee(f);
                  setPayAmount(String(balance));
                  setPayRef('');
                  setPaidByName(f.student?.guardian_name || '');
                  setPayNotes('');
                }}
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg bg-brand px-4 text-left text-sm font-semibold text-white hover:bg-brand-hover"
              >
                <Wallet className="h-4 w-4 shrink-0" />
                <span>Record payment</span>
              </button>
              <button
                type="button"
                disabled={remindingId === f.id}
                onClick={() => {
                  setActionMenuFee(null);
                  void handleSendReminder(f);
                }}
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 text-left text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Bell className="h-4 w-4 shrink-0 text-slate-500" />
                <span>{remindingId === f.id ? 'Sending reminder...' : 'Send parent reminder'}</span>
              </button>
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setActionMenuFee(null)}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 text-left text-sm font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" />
                  <span>WhatsApp reminder</span>
                </a>
              )}
              {onlinePaymentsEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setActionMenuFee(null);
                    void handleFlutterwaveCheckout(f);
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 text-left text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  <CreditCard className="h-4 w-4 shrink-0 text-slate-500" />
                  <span>Online payment</span>
                </button>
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
        title="Send fee reminders?"
        message={`Send an in-app fee reminder to parents across ${Math.min(unpaidTargets.length, 50)} unpaid invoice${unpaidTargets.length === 1 ? '' : 's'} shown in this list?${unpaidTargets.length > 50 ? ' (Only the first 50 will be sent in this batch.)' : ''}`}
        confirmLabel={`Send ${Math.min(unpaidTargets.length, 50)} reminder${Math.min(unpaidTargets.length, 50) === 1 ? '' : 's'}`}
      />
    </div>
  );
}
