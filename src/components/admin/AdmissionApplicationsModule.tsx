import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  RefreshCw,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../lib/formatters';
import { provisionParentForStudents, type ParentLogin } from '../../lib/parentAccounts';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import type { AdmissionApplication, SchoolClass, Student } from '../../types/database';
import {
  EmptyState,
  Modal,
  PageHeader,
  SearchInput,
  SkeletonRows,
  StatCard,
  StatusText,
} from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ParentLoginsModal } from './ParentLoginsModal';

type FilterTab = 'active' | 'all';

interface ChildApprovalDraft {
  first_name: string;
  last_name: string;
  gender: 'male' | 'female';
  date_of_birth: string | null;
  desired_class: string;
  class_id: string;
  admission_number: string;
}

export function AdmissionApplicationsModule() {
  const { activeSchool, currentAcademicSession, user } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [applications, setApplications] = useState<AdmissionApplication[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [tab, setTab] = useState<FilterTab>('active');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Approve & Create Account modal state
  const [approveTarget, setApproveTarget] = useState<AdmissionApplication | null>(null);
  const [childDrafts, setChildDrafts] = useState<ChildApprovalDraft[]>([]);
  const [tempPassword, setTempPassword] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [savingApproval, setSavingApproval] = useState(false);
  const [loginsResult, setLoginsResult] = useState<ParentLogin[] | null>(null);

  const loadData = useCallback(async () => {
    if (!activeSchool) return;
    setLoading(true);
    setMissingTable(false);
    try {
      const sb = requireSupabase();
      const [appsRes, clsRes] = await Promise.all([
        sb
          .from('admission_applications')
          .select('*')
          .eq('school_id', activeSchool.id)
          .order('created_at', { ascending: false }),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
      ]);

      if (appsRes.error) {
        if (
          appsRes.error.code === '42P01' ||
          appsRes.error.code === 'PGRST205' ||
          /does not exist|schema cache/i.test(appsRes.error.message)
        ) {
          setMissingTable(true);
          setApplications([]);
        } else {
          throw appsRes.error;
        }
      } else {
        setApplications((appsRes.data as AdmissionApplication[]) || []);
      }

      setClasses((clsRes.data as SchoolClass[]) || []);
    } catch (err) {
      notify('error', 'Failed to load admission queries', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    const handoff = takeSearchHandoff('admissions');
    if (handoff) {
      setSearch(handoff.query);
      setTab('all');
    }
    loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    let pending = 0;
    let visitScheduled = 0;
    let approved = 0;
    let rejected = 0;
    for (const a of applications) {
      if (a.status === 'pending') pending += 1;
      else if (a.status === 'visit_scheduled') visitScheduled += 1;
      else if (a.status === 'approved') approved += 1;
      else if (a.status === 'rejected') rejected += 1;
    }
    return { pending, visitScheduled, approved, rejected };
  }, [applications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      tab === 'active'
        ? applications.filter((a) => a.status === 'pending' || a.status === 'visit_scheduled')
        : applications;

    if (!q) return base;
    return base.filter((a) => {
      const childText = (a.children || [])
        .map((c) => `${c.first_name} ${c.last_name} ${c.desired_class}`)
        .join(' ')
        .toLowerCase();
      return (
        a.reference_code.toLowerCase().includes(q) ||
        a.parent_name.toLowerCase().includes(q) ||
        a.parent_email.toLowerCase().includes(q) ||
        a.parent_phone.toLowerCase().includes(q) ||
        childText.includes(q)
      );
    });
  }, [applications, search, tab]);

  const handleStatusChange = async (
    app: AdmissionApplication,
    nextStatus: 'visit_scheduled' | 'rejected',
    successTitle: string
  ) => {
    setBusyId(app.id);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('admission_applications')
        .update({
          status: nextStatus,
          reviewed_by: user?.id || null,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', app.id);
      if (error) throw error;
      notify('success', successTitle, `${app.parent_name} (${app.reference_code})`);
      await loadData();
    } catch (err) {
      notify('error', 'Update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  };

  const openApproveModal = (app: AdmissionApplication) => {
    const yy = new Date().getFullYear().toString().slice(-2);
    const stamp = Date.now().toString().slice(-4);
    const drafts: ChildApprovalDraft[] = (app.children || []).map((c, idx) => {
      const matched =
        classes.find((cl) => cl.name.toLowerCase() === (c.desired_class || '').toLowerCase()) ||
        classes.find((cl) => (c.desired_class || '').toLowerCase().includes(cl.name.toLowerCase())) ||
        classes[0];
      return {
        first_name: c.first_name,
        last_name: c.last_name,
        gender: c.gender === 'male' ? 'male' : 'female',
        date_of_birth: c.date_of_birth || null,
        desired_class: c.desired_class,
        class_id: matched?.id || '',
        admission_number: `ADM/${yy}/${stamp}${idx + 1}`,
      };
    });

    setApproveTarget(app);
    setChildDrafts(drafts);
    setTempPassword('');
    setAdminNotes(app.admin_notes || '');
  };

  const handleApproveAndCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !approveTarget) return;
    if (tempPassword.trim() && tempPassword.trim().length < 8) {
      notify('error', 'Password too short', 'Use at least 8 characters, or leave blank to auto-generate.');
      return;
    }
    if (childDrafts.some((c) => !c.admission_number.trim())) {
      notify('error', 'Admission number required', 'Enter an admission number for every child.');
      return;
    }

    setSavingApproval(true);
    try {
      const sb = requireSupabase();
      const studentPayloads = childDrafts.map((c) => ({
        school_id: activeSchool.id,
        admission_number: c.admission_number.trim(),
        first_name: c.first_name.trim(),
        last_name: c.last_name.trim(),
        gender: c.gender,
        date_of_birth: c.date_of_birth || null,
        current_class_id: c.class_id || null,
        guardian_name: approveTarget.parent_name,
        guardian_phone: approveTarget.parent_phone,
        guardian_email: approveTarget.parent_email.toLowerCase(),
        address: approveTarget.address || null,
        status: 'active' as const,
      }));

      const { data: insertedRows, error: insertErr } = await sb
        .from('students')
        .insert(studentPayloads)
        .select();
      if (insertErr) throw insertErr;
      const savedStudents = (insertedRows || []) as Student[];

      if (currentAcademicSession) {
        const enrolments = savedStudents
          .filter((st) => st.current_class_id)
          .map((st) => ({
            school_id: activeSchool.id,
            student_id: st.id,
            class_id: st.current_class_id as string,
            session_id: currentAcademicSession.id,
            status: 'active',
          }));
        if (enrolments.length > 0) {
          await sb.from('class_enrolments').upsert(enrolments, { onConflict: 'student_id,session_id' });
        }
      }

      const login = await provisionParentForStudents({
        schoolId: activeSchool.id,
        name: approveTarget.parent_name,
        email: approveTarget.parent_email,
        phone: approveTarget.parent_phone,
        studentIds: savedStudents.map((st) => st.id),
        studentNames: savedStudents.map((st) => `${st.first_name} ${st.last_name}`),
        password: tempPassword.trim() || undefined,
      });

      const { error: updateErr } = await sb
        .from('admission_applications')
        .update({
          status: 'approved',
          admin_notes: adminNotes.trim() || null,
          reviewed_by: user?.id || null,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', approveTarget.id);
      if (updateErr) throw updateErr;

      setApproveTarget(null);
      setLoginsResult([login]);
      if (login.status === 'failed') {
        notify('info', 'Students enrolled, login needs attention', login.error || 'Check parent account provisioning.');
      } else {
        notify(
          'success',
          'Admission approved & account created',
          `${savedStudents.length} student(s) enrolled and parent login ready.`
        );
      }
      await loadData();
    } catch (err) {
      notify('error', 'Approval failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingApproval(false);
    }
  };

  const statusTone = (status: AdmissionApplication['status']) => {
    if (status === 'approved') return { tone: 'success' as const, label: 'Approved & Enrolled' };
    if (status === 'visit_scheduled') return { tone: 'info' as const, label: 'Visit Scheduled' };
    if (status === 'rejected') return { tone: 'danger' as const, label: 'Declined' };
    return { tone: 'warning' as const, label: 'Pending Review' };
  };

  return (
    <div>
      <PageHeader
        title="Admissions"
        subtitle="Review applications, arrange school visits and admit new students."
        actions={
          <button
            type="button"
            onClick={loadData}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      {missingTable ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-semibold">Admissions database migration required</p>
          <p className="mt-1 text-xs leading-relaxed">
            Run <span className="font-mono font-semibold">supabase/migrations/0001_complete_setup.sql</span> in
            your Supabase SQL Editor to enable online admission queries and approval provisioning.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Pending Review"
              value={counts.pending}
              meta="Awaiting school visit / review"
              icon={Clock}
              tone={counts.pending > 0 ? 'amber' : 'slate'}
            />
            <StatCard
              label="Visit Scheduled"
              value={counts.visitScheduled}
              meta="In physical enrollment"
              icon={CalendarClock}
              tone="blue"
            />
            <StatCard
              label="Approved & Enrolled"
              value={counts.approved}
              meta="Parent accounts created"
              icon={CheckCircle2}
              tone="emerald"
            />
            <StatCard
              label="Declined"
              value={counts.rejected}
              meta="Not admitted"
              icon={XCircle}
              tone="slate"
            />
          </div>

          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTab('active')}
                className={`min-h-[38px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'active' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pending &amp; Visit ({counts.pending + counts.visitScheduled})
              </button>
              <button
                type="button"
                onClick={() => setTab('all')}
                className={`min-h-[38px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Applications ({applications.length})
              </button>
            </div>

            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search reference, parent, child..."
            />
          </div>

          {loading ? (
            <SkeletonRows rows={5} cols={4} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title={tab === 'active' ? 'No pending admission queries' : 'No admission queries yet'}
              description="Parents can submit admission queries from the Admissions page on the school website. Approved applications automatically enroll children and create parent logins."
            />
          ) : (
            <div className="space-y-4">
              {filtered.map((app) => {
                const st = statusTone(app.status);
                const isBusy = busyId === app.id;
                const canAction = app.status === 'pending' || app.status === 'visit_scheduled';

                return (
                  <div key={app.id} className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {app.reference_code}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <StatusText tone={st.tone} label={st.label} />
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-slate-500">Submitted {formatDate(app.created_at)}</span>
                        </div>
                        <h3 className="mt-1.5 text-base font-bold text-slate-900">
                          {app.parent_name}{' '}
                          <span className="text-xs font-normal text-slate-500">({app.relationship})</span>
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {app.parent_email} · {app.parent_phone}
                          {app.address ? ` · ${app.address}` : ''}
                        </p>
                      </div>

                      {canAction && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {app.status === 'pending' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleStatusChange(app, 'visit_scheduled', 'Visit marked as scheduled')
                              }
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                            >
                              <CalendarClock className="h-3.5 w-3.5" />
                              <span>Mark Visit Scheduled</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openApproveModal(app)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Approve &amp; Create Account</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(app, 'rejected', 'Application declined')}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Decline</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="mt-4">
                      <p className="text-xs font-semibold text-slate-500">
                        Applying Children ({app.children?.length || 0})
                      </p>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        {(app.children || []).map((child, idx) => (
                          <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                            <p className="font-semibold text-slate-900">
                              {child.first_name} {child.last_name}
                            </p>
                            <p className="mt-0.5 text-slate-600">
                              {child.desired_class} · <span className="capitalize">{child.gender}</span>
                              {child.date_of_birth ? ` · DOB ${formatDate(child.date_of_birth)}` : ''}
                            </p>
                            {child.previous_school && (
                              <p className="mt-1 text-slate-500">Previous school: {child.previous_school}</p>
                            )}
                            {child.notes && <p className="mt-1 text-slate-500">Notes: {child.notes}</p>}
                          </div>
                        ))}
                      </div>
                      {app.admin_notes && (
                        <p className="mt-3 text-xs text-slate-600">
                          <span className="font-semibold text-slate-700">Admin note:</span> {app.admin_notes}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Approve & Create Parent Account Modal */}
      <Modal
        open={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        size="lg"
        title="Approve Admission & Create Parent Account"
        subtitle={
          approveTarget
            ? `${approveTarget.parent_name} (${approveTarget.parent_email}) · ${approveTarget.reference_code}`
            : undefined
        }
      >
        {approveTarget && (
          <form onSubmit={handleApproveAndCreateAccount} className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-600">
              Confirm the assigned class arm and admission number for each child. Approving will enroll the student(s)
              and create the Parent Portal account for <span className="font-semibold">{approveTarget.parent_email}</span>.
            </p>

            <div className="space-y-3">
              {childDrafts.map((child, idx) => (
                <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">
                      {child.first_name} {child.last_name}
                    </p>
                    <span className="text-xs text-slate-500">Requested: {child.desired_class}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="block text-xs font-medium text-slate-700">Assign Class Arm</span>
                      <select
                        value={child.class_id}
                        onChange={(e) =>
                          setChildDrafts((prev) =>
                            prev.map((row, rIdx) => (rIdx === idx ? { ...row, class_id: e.target.value } : row))
                          )
                        }
                        className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                      >
                        <option value="">Unassigned</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.arm}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="block text-xs font-medium text-slate-700">Admission Number</span>
                      <input
                        type="text"
                        required
                        value={child.admission_number}
                        onChange={(e) =>
                          setChildDrafts((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, admission_number: e.target.value } : row
                            )
                          )
                        }
                        className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">
                  Temporary Parent Password (optional)
                </span>
                <input
                  type="text"
                  minLength={8}
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder="Leave blank to auto-generate"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-slate-700">Office Notes (optional)</span>
                <input
                  type="text"
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Documents verified in office"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingApproval}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" />
                <span>{savingApproval ? 'Enrolling & Creating...' : 'Approve & Create Account'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ParentLoginsModal logins={loginsResult} onClose={() => setLoginsResult(null)} />
    </div>
  );
}
