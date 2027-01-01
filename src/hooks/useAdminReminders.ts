import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildAttention,
  dismissAttentionRule,
  filterActiveAttention,
  loadAttentionRules,
  saveAttentionRules,
  snoozeAttentionRule,
  type AttentionItem,
  type AttentionRule,
} from '../lib/attention';
import { fetchAllRows } from '../lib/fetchAll';
import { formatNaira } from '../lib/formatters';
import { requireSupabase } from '../lib/supabase';

export function useAdminReminders({
  schoolId,
  userId,
  currencySymbol = '₦',
  enabled,
}: {
  schoolId?: string | null;
  userId?: string | null;
  currencySymbol?: string;
  enabled: boolean;
}) {
  const [items, setItems] = useState<AttentionItem[]>([]);
  const [rules, setRules] = useState<Record<string, AttentionRule>>({});
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled || !schoolId || !userId) {
      setRules({});
      return;
    }
    setRules(loadAttentionRules(schoolId, userId));
  }, [enabled, schoolId, userId]);

  const refresh = useCallback(async () => {
    if (!enabled || !schoolId) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const sb = requireSupabase();
      const now = new Date();
      const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const twoWeeksAgo = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);

      const [
        studentsRes,
        classesRes,
        attendanceData,
        feesData,
        scoresData,
        examsRes,
        pendingSignupsRes,
        pendingAdmissionsRes,
        pendingChildLinksRes,
        ttRes,
        submittedResultsRes,
        paymentProofsRes,
      ] = await Promise.all([
        sb.from('students').select('id').eq('school_id', schoolId).eq('status', 'active'),
        sb.from('classes').select('id, name, arm').eq('school_id', schoolId),
        fetchAllRows(() =>
          sb
            .from('attendance')
            .select('student_id, class_id, attendance_date, status, is_submitted')
            .eq('school_id', schoolId)
            .gte('attendance_date', twoWeeksAgo)
            .order('attendance_date', { ascending: false })
            .order('id')
        ),
        fetchAllRows(() =>
          sb
            .from('student_fees')
            .select('amount_due, amount_paid, status')
            .eq('school_id', schoolId)
            .order('id')
        ),
        fetchAllRows(() =>
          sb
            .from('student_scores')
            .select('examination_id, student_id')
            .eq('school_id', schoolId)
            .order('id')
        ),
        sb
          .from('examinations')
          .select('id, title, results_published')
          .eq('school_id', schoolId)
          .eq('results_published', false),
        sb.from('school_memberships').select('id').eq('school_id', schoolId).eq('status', 'pending'),
        sb
          .from('admission_applications')
          .select('id')
          .eq('school_id', schoolId)
          .in('status', ['pending', 'visit_scheduled']),
        sb
          .from('guardian_link_requests')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('status', 'pending'),
        fetchAllRows<{ class_id: string }>(() => sb.from('timetable_slots').select('class_id').eq('school_id', schoolId).order('id')).then(
          (data) => ({ data, error: null }),
          (error: Error) => ({ data: null, error })
        ),
        sb
          .from('class_result_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('status', 'submitted'),
        sb
          .from('payment_proofs')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('status', 'pending'),
      ]);

      // Without these the list would be wrong, e.g. "nothing to do" when offline.
      const coreError =
        studentsRes.error || classesRes.error || examsRes.error || pendingSignupsRes.error;
      if (coreError) throw coreError;

      const students = (studentsRes.data || []) as Array<{ id: string }>;
      const classes = (classesRes.data || []) as Array<{ id: string; name: string; arm: string }>;
      const attendance = attendanceData as Array<{
        student_id?: string;
        class_id?: string;
        attendance_date: string;
        status: string;
        is_submitted?: boolean;
      }>;
      const fees = feesData as Array<{ amount_due: number; amount_paid: number; status: string }>;
      const scores = scoresData as Array<{ examination_id?: string; student_id?: string }>;
      const unpublishedExams = (examsRes.data || []) as Array<{
        id: string;
        title: string;
        results_published: boolean;
      }>;

      const todayAtt = attendance.filter((a) => a.attendance_date === today);
      const markedToday = new Set(todayAtt.map((a) => a.class_id).filter(Boolean) as string[]);

      const totalDue = fees.reduce((acc, f) => acc + Number(f.amount_due || 0), 0);
      const totalPaid = fees.reduce((acc, f) => acc + Number(f.amount_paid || 0), 0);
      const outstandingFees = Math.max(0, totalDue - totalPaid);
      const unpaidInvoices = fees.filter((f) => f.status === 'unpaid' || f.status === 'partial').length;

      const scoresByExam = new Map<string, Set<string>>();
      scores.forEach((sc) => {
        if (!sc.examination_id || !sc.student_id) return;
        const set = scoresByExam.get(sc.examination_id) || new Set<string>();
        set.add(sc.student_id);
        scoresByExam.set(sc.examination_id, set);
      });
      const missingScoreExams =
        students.length > 0
          ? unpublishedExams
              .map((ex) => {
                const scored = scoresByExam.get(ex.id) || new Set<string>();
                const missingStudents = students.filter((st) => !scored.has(st.id)).length;
                return { id: ex.id, title: ex.title, missingStudents };
              })
              .filter((e) => e.missingStudents > 0)
          : [];

      const next = buildAttention({
        now,
        classes,
        markedToday,
        attendance,
        timetabled: ttRes.error ? null : new Set((ttRes.data || []).map((r) => r.class_id as string)),
        pendingApprovals: (pendingSignupsRes.data || []).length,
        pendingAdmissions: pendingAdmissionsRes.error ? 0 : (pendingAdmissionsRes.data || []).length,
        pendingChildLinks: pendingChildLinksRes.error ? 0 : (pendingChildLinksRes.count ?? 0),
        submittedResultClasses: submittedResultsRes.error ? 0 : (submittedResultsRes.count ?? 0),
        pendingPaymentProofs: paymentProofsRes.error ? 0 : (paymentProofsRes.count ?? 0),
        unpaidInvoices,
        outstanding: formatNaira(outstandingFees, currencySymbol),
        unpublishedExams: unpublishedExams.length,
        missingScoreExams,
      });

      setItems(next);
      setLoaded(true);
      setFailed(false);
    } catch {
      // Fail softly so navigation shell stays responsive
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [currencySymbol, enabled, schoolId]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return;
    }
    void refresh();
  }, [enabled, refresh]);

  const { visible, hiddenCount } = useMemo(
    () => filterActiveAttention(items, rules),
    [items, rules]
  );

  const snooze = useCallback(
    (key: string, days: 1 | 7) => {
      if (!schoolId || !userId) return;
      setRules((prev) => {
        const next = snoozeAttentionRule(prev, key, days);
        saveAttentionRules(schoolId, userId, next);
        return next;
      });
    },
    [schoolId, userId]
  );

  const dismiss = useCallback(
    (key: string) => {
      if (!schoolId || !userId) return;
      setRules((prev) => {
        const next = dismissAttentionRule(prev, key);
        saveAttentionRules(schoolId, userId, next);
        return next;
      });
    },
    [schoolId, userId]
  );

  const resetHidden = useCallback(() => {
    if (!schoolId || !userId) return;
    setRules({});
    saveAttentionRules(schoolId, userId, {});
  }, [schoolId, userId]);

  return {
    reminders: visible,
    hiddenCount,
    loading,
    /** True once the list has been worked out at least once. */
    loaded,
    failed,
    refresh,
    snooze,
    dismiss,
    resetHidden,
  };
}
