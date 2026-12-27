import { useLiveRefresh } from './useLiveRefresh';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  computeSetupProgress,
  type SetupCounts,
  type SetupProgressResult,
  type SetupProgressState,
  type SetupStepId,
} from '../lib/onboarding';
import { requireSupabase } from '../lib/supabase';

export interface FirstTermCounts {
  attendanceToday: number;
  attendanceTerm: number;
  homeworkCount: number;
  scoresCount: number;
  submittedClasses: number;
  publishedClasses: number;
  totalClasses: number;
}

export interface SetupGuideData {
  loading: boolean;
  counts: SetupCounts | null;
  firstTerm: FirstTermCounts | null;
  state: SetupProgressState;
  progress: SetupProgressResult | null;
  refresh: () => Promise<void>;
  confirmStep: (id: SetupStepId) => Promise<void>;
  toggleSkipStep: (id: SetupStepId, skip: boolean) => Promise<void>;
  dismiss: () => Promise<void>;
  reopen: () => Promise<void>;
}

const emptyState: SetupProgressState = {};

export function useSetupGuideData(): SetupGuideData {
  const { activeSchool, settings, currentTerm, refreshWorkspace } = useAuth();
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState<SetupCounts | null>(null);
  const [firstTerm, setFirstTerm] = useState<FirstTermCounts | null>(null);
  const [localState, setLocalState] = useState<SetupProgressState>(
    () => (settings?.setup_progress as SetupProgressState | null) || emptyState
  );

  useEffect(() => {
    setLocalState((settings?.setup_progress as SetupProgressState | null) || emptyState);
  }, [settings?.setup_progress]);

  const refresh = useCallback(async (quiet?: boolean) => {
    if (!activeSchool) {
      setLoading(false);
      return;
    }
    if (quiet !== true) setLoading(true);
    try {
      const sb = requireSupabase();
      const sid = activeSchool.id;
      const now = new Date();
      const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

      const [
        classesRes,
        teachersRes,
        taRes,
        studentsRes,
        feeCatRes,
        assignedFeesRes,
        ttRes,
        parentLoginsRes,
        invRes,
        linkAllRes,
        linkPendingRes,
        annRes,
        attTodayRes,
        attTermRes,
        hwRes,
        scoresRes,
        subsRes,
      ] = await Promise.all([
        sb.from('classes').select('id, class_teacher_id').eq('school_id', sid),
        sb.from('teachers').select('id', { count: 'exact', head: true }).eq('school_id', sid).eq('is_active', true),
        sb.from('teacher_assignments').select('class_id, subject_id').eq('school_id', sid),
        sb.from('students').select('id, current_class_id').eq('school_id', sid).eq('status', 'active'),
        sb.from('fee_categories').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        sb.from('student_fees').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        sb.from('timetable_slots').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        sb.from('parents').select('id', { count: 'exact', head: true }).eq('school_id', sid).not('user_id', 'is', null),
        sb
          .from('parent_invitations')
          .select('token, max_uses, use_count')
          .eq('school_id', sid)
          .is('revoked_at', null)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false })
          .limit(10),
        sb.from('guardian_link_requests').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        sb
          .from('guardian_link_requests')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', sid)
          .eq('status', 'pending'),
        sb.from('announcements').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        sb
          .from('attendance')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', sid)
          .eq('attendance_date', today),
        currentTerm?.id
          ? sb.from('attendance').select('id', { count: 'exact', head: true }).eq('school_id', sid).eq('term_id', currentTerm.id)
          : sb.from('attendance').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        currentTerm?.id
          ? sb.from('assignments').select('id', { count: 'exact', head: true }).eq('school_id', sid).eq('term_id', currentTerm.id)
          : sb.from('assignments').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        sb.from('student_scores').select('id', { count: 'exact', head: true }).eq('school_id', sid),
        sb.from('class_result_submissions').select('status, class_id').eq('school_id', sid),
      ]);

      const classSubjectsRes = await sb.from('class_subjects').select('class_id', { count: 'exact', head: true }).eq('school_id', sid);
      const feeRulesRes = await sb.from('fee_rules').select('id', { count: 'exact', head: true }).eq('school_id', sid);
      const classRows = (classesRes.data as Array<{ id: string; class_teacher_id: string | null }>) || [];
      const taRows = (taRes.data as Array<{ class_id: string; subject_id: string | null }>) || [];
      const studentRows = (studentsRes.data as Array<{ id: string; current_class_id: string | null }>) || [];
      const inviteRows = !invRes.error
        ? ((invRes.data as Array<{ token: string; max_uses: number | null; use_count: number }>) || [])
        : [];
      const activeInvite = inviteRows.find((r) => r.max_uses === null || r.use_count < r.max_uses);

      const classesWithSubjectTeacher = new Set(
        taRows.filter((a) => Boolean(a.subject_id)).map((a) => a.class_id)
      );

      const nextCounts: SetupCounts = {
        hasLogo: Boolean(activeSchool.logo_url),
        hasContacts: Boolean(activeSchool.phone || activeSchool.whatsapp || activeSchool.address),
        classes: classRows.length,
        classSubjects: classSubjectsRes.count ?? 0,
        feeRules: feeRulesRes.count ?? 0,
        hasTermDates: Boolean(currentTerm?.start_date && currentTerm?.end_date),
        caWeight: settings?.ca_weight ?? 40,
        examWeight: settings?.exam_weight ?? 60,
        teachers: teachersRes.count ?? 0,
        teacherAssignments: taRows.length,
        students: studentRows.length,
        feeCategories: feeCatRes.count ?? 0,
        assignedFees: assignedFeesRes.count ?? 0,
        timetableSlots: ttRes.count ?? 0,
        hasPaymentAccount: Boolean(
          (settings?.bank_name && settings?.bank_account_number) || settings?.online_payments_enabled
        ),
        activeInviteToken: activeInvite?.token ?? null,
        parentLogins: parentLoginsRes.count ?? 0,
        linkRequestsTotal: linkAllRes.error ? 0 : (linkAllRes.count ?? 0),
        pendingLinkRequests: linkPendingRes.error ? 0 : (linkPendingRes.count ?? 0),
        welcomeAnnouncements: annRes.error ? 0 : (annRes.count ?? 0),
        studentsWithoutClass: studentRows.filter((s) => !s.current_class_id).length,
        classesWithoutFormTeacher: classRows.filter((c) => !c.class_teacher_id).length,
        classesWithoutSubjectTeachers: classRows.filter((c) => !classesWithSubjectTeacher.has(c.id)).length,
      };

      const subRows = !subsRes.error ? ((subsRes.data as Array<{ status: string; class_id: string }>) || []) : [];
      setFirstTerm({
        attendanceToday: attTodayRes.error ? 0 : (attTodayRes.count ?? 0),
        attendanceTerm: attTermRes.error ? 0 : (attTermRes.count ?? 0),
        homeworkCount: hwRes.error ? 0 : (hwRes.count ?? 0),
        scoresCount: scoresRes.error ? 0 : (scoresRes.count ?? 0),
        submittedClasses: new Set(subRows.filter((r) => r.status === 'submitted' || r.status === 'published').map((r) => r.class_id)).size,
        publishedClasses: new Set(subRows.filter((r) => r.status === 'published').map((r) => r.class_id)).size,
        totalClasses: classRows.length,
      });

      setCounts(nextCounts);
    } catch {
      // Fail softly so overview stays usable even if one count query is unavailable
    } finally {
      setLoading(false);
    }
  }, [activeSchool, currentTerm?.end_date, currentTerm?.id, currentTerm?.start_date, settings?.bank_account_number, settings?.bank_name, settings?.ca_weight, settings?.exam_weight, settings?.online_payments_enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useLiveRefresh(() => refresh(true));

  const persistState = useCallback(
    async (patch: (prev: SetupProgressState) => SetupProgressState) => {
      if (!activeSchool) return;
      const next = patch(localState);
      setLocalState(next);
      try {
        const sb = requireSupabase();
        const { error } = await sb
          .from('school_settings')
          .update({ setup_progress: next })
          .eq('school_id', activeSchool.id);
        if (error) throw error;
        await refreshWorkspace();
      } catch {
        // Keep optimistic UI state; server may be missing round 4 column until SQL is run
      }
    },
    [activeSchool, localState, refreshWorkspace]
  );

  const confirmStep = useCallback(
    async (id: SetupStepId) => {
      await persistState((prev) => {
        const confirmed = new Set(prev.confirmed_steps || []);
        confirmed.add(id);
        const skipped = (prev.skipped_steps || []).filter((s) => s !== id);
        return { ...prev, confirmed_steps: Array.from(confirmed), skipped_steps: skipped };
      });
    },
    [persistState]
  );

  const toggleSkipStep = useCallback(
    async (id: SetupStepId, skip: boolean) => {
      await persistState((prev) => {
        const skipped = new Set(prev.skipped_steps || []);
        if (skip) skipped.add(id);
        else skipped.delete(id);
        return { ...prev, skipped_steps: Array.from(skipped) };
      });
    },
    [persistState]
  );

  const dismiss = useCallback(async () => {
    await persistState((prev) => ({ ...prev, dismissed_at: new Date().toISOString() }));
  }, [persistState]);

  const reopen = useCallback(async () => {
    await persistState((prev) => ({ ...prev, dismissed_at: null }));
  }, [persistState]);

  const progress = counts ? computeSetupProgress(counts, localState) : null;

  // Record completion timestamp once when all steps finish
  useEffect(() => {
    if (progress?.allComplete && !localState.completed_at && activeSchool) {
      void persistState((prev) => ({
        ...prev,
        completed_at: prev.completed_at || new Date().toISOString(),
      }));
    }
  }, [activeSchool, localState.completed_at, persistState, progress?.allComplete]);

  return {
    loading,
    counts,
    firstTerm,
    state: localState,
    progress,
    refresh,
    confirmStep,
    toggleSkipStep,
    dismiss,
    reopen,
  };
}
