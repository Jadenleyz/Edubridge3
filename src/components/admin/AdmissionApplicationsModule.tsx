import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  ClipboardList,
  MessageCircle,
  Phone,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../lib/formatters';
import { provisionParentForStudents, type ParentLogin } from '../../lib/parentAccounts';
import { takeSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import type { AdmissionApplication, SchoolClass, Student } from '../../types/database';
import { normalizeWhatsAppPhone } from '../../lib/sharePdf';
import { PageBand, StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { Chips } from '../ui/Chips';
import { Fold } from '../ui/Fold';
import { List, ListRow } from '../ui/ListRow';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  PageHeader,
  SearchInput,
  SkeletonRows,
} from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ParentLoginsModal } from './ParentLoginsModal';

type FilterTab = 'pending' | 'visit_scheduled' | 'all';

const STATUS: Record<AdmissionApplication['status'], { label: string; tone: 'neutral' | 'good' | 'warn' | 'bad' }> = {
  pending: { label: 'New', tone: 'warn' },
  visit_scheduled: { label: 'Visiting', tone: 'neutral' },
  approved: { label: 'Accepted', tone: 'good' },
  rejected: { label: 'Turned down', tone: 'bad' },
};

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
  const [tab, setTab] = useState<FilterTab>('pending');
  const [search, setSearch] = useState('');
  const desktop = useIsDesktop();
  const [openId, setOpenId] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<AdmissionApplication | null>(null);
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
      notify('error', 'Applications did not load', err instanceof Error ? err.message : undefined);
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
    for (const a of applications) {
      if (a.status === 'pending') pending += 1;
      else if (a.status === 'visit_scheduled') visitScheduled += 1;
    }
    return { pending, visitScheduled };
  }, [applications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      tab === 'all' ? applications : applications.filter((a) => a.status === tab);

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
      notify('error', 'Nothing was changed', err instanceof Error ? err.message : undefined);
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
      notify('error', 'Password too short', 'Use 8 letters or more, or leave it empty.');
      return;
    }
    if (childDrafts.some((c) => !c.admission_number.trim())) {
      notify('error', 'Type an admission number for every child');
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
        notify('info', 'Child added, but the parent’s account was not made', login.error || 'Add the parent on the Parents page.');
      } else {
        notify(
          'success',
          savedStudents.length === 1 ? 'Child accepted' : 'Children accepted',
          'The parent’s account is ready.'
        );
      }
      await loadData();
    } catch (err) {
      notify('error', 'The child was not accepted', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingApproval(false);
    }
  };

  const closeApplication = useCallback(() => setOpenId(null), []);
  const childNames = (app: AdmissionApplication) =>
    (app.children || []).map((c) => `${c.first_name} ${c.last_name}`.trim()).join(', ') || 'No child named';

  const dialogs = (
    <>
      <ConfirmDialog
        open={Boolean(declineTarget)}
        onClose={() => setDeclineTarget(null)}
        onConfirm={() => {
          if (declineTarget) void handleStatusChange(declineTarget, 'rejected', 'Application turned down');
          setDeclineTarget(null);
        }}
        title="Say no to this application?"
        message={`${declineTarget ? childNames(declineTarget) : ''} will not be added. You can still read the application under All.`}
        confirmLabel="Say no"
        destructive
      />

      <Modal
        open={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        size="lg"
        title={approveTarget && approveTarget.children?.length > 1 ? 'Accept these children' : 'Accept this child'}
        subtitle="This adds them to your students and makes the parent’s account."
      >
        {approveTarget && (
          <form onSubmit={handleApproveAndCreateAccount} className="space-y-5">
            {childDrafts.map((child, idx) => {
              const change = (next: Partial<ChildApprovalDraft>) =>
                setChildDrafts((prev) => prev.map((row, rIdx) => (rIdx === idx ? { ...row, ...next } : row)));
              return (
                <fieldset key={idx} className="rounded-xl bg-slate-100 p-4">
                  <legend className="sr-only">
                    {child.first_name} {child.last_name}
                  </legend>
                  <p className="text-lg font-bold">
                    {child.first_name} {child.last_name}
                  </p>
                  <p className="text-sm text-slate-600">Parent asked for {child.desired_class}</p>
                  <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="label">Class</span>
                      <select value={child.class_id} onChange={(e) => change({ class_id: e.target.value })} className="field mt-1.5 w-full">
                        <option value="">Choose later</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.arm}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="label">Admission number</span>
                      <input
                        type="text"
                        required
                        value={child.admission_number}
                        onChange={(e) => change({ admission_number: e.target.value })}
                        className="field mt-1.5 w-full"
                      />
                    </label>
                  </div>
                </fieldset>
              );
            })}
            <Fold title="More details" detail="You can leave these empty">
              <label className="block">
                <span className="label">Parent’s first password (8 letters or more)</span>
                <input
                  type="text"
                  autoComplete="off"
                  minLength={8}
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder="We make one if this is empty"
                  className="field mt-1.5 w-full"
                />
              </label>
              <label className="block">
                <span className="label">Office note</span>
                <input
                  type="text"
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Birth certificate seen"
                  className="field mt-1.5 w-full"
                />
              </label>
            </Fold>
            <button type="submit" disabled={savingApproval} className="btn-main w-full">
              <UserPlus className="h-5 w-5" />
              <span>{savingApproval ? 'Adding' : 'Accept and make account'}</span>
            </button>
          </form>
        )}
      </Modal>

      <ParentLoginsModal logins={loginsResult} onClose={() => setLoginsResult(null)} />
    </>
  );

  const shown = openId ? applications.find((a) => a.id === openId) : undefined;
  if (shown) {
    const open = shown.status === 'pending' || shown.status === 'visit_scheduled';
    const busy = busyId === shown.id;
    const acceptButton = (
      <button type="button" disabled={busy} onClick={() => openApproveModal(shown)} className="btn-main">
        <Check className="h-5 w-5" />
        Accept
      </button>
    );
    return (
      <SubPage key={shown.id} id={`application:${shown.id}`} onClose={closeApplication}>
        <PageHeader
          title="Application"
          subtitle={shown.reference_code}
          barActions={null}
          actions={open ? acceptButton : undefined}
        />
        <PageBand>
          <p className="text-2xl font-bold">{STATUS[shown.status].label}</p>
          <p className="mt-0.5 text-white/80">Sent {formatDate(shown.created_at)}</p>
        </PageBand>

        <div className="lg:grid lg:grid-cols-2 lg:gap-x-12">
          <section>
            <h2 className="text-xl font-bold">{(shown.children?.length || 0) > 1 ? 'Children' : 'Child'}</h2>
            <ul className="divide-y divide-slate-200">
              {(shown.children || []).map((child, idx) => (
                <li key={idx} className="py-3.5">
                  <p className="text-base font-bold">
                    {child.first_name} {child.last_name}
                  </p>
                  <p className="text-sm text-slate-600">
                    {[
                      `For ${child.desired_class}`,
                      child.gender === 'male' ? 'boy' : child.gender === 'female' ? 'girl' : '',
                      child.date_of_birth ? `born ${formatDate(child.date_of_birth)}` : '',
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                  {child.previous_school && <p className="text-sm text-slate-600">Last school: {child.previous_school}</p>}
                  {child.notes && <p className="mt-2 rounded-xl bg-slate-100 p-4">{child.notes}</p>}
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-6 lg:mt-0">
            <h2 className="text-xl font-bold">Parent</h2>
            <p className="mt-3 text-base font-bold">{shown.parent_name}</p>
            <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">
              {[shown.relationship, shown.parent_phone, shown.parent_email, shown.address].filter(Boolean).join(', ')}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <a href={`tel:${shown.parent_phone}`} className="btn-plain">
                <Phone className="h-5 w-5" />
                Call
              </a>
              <a
                href={`https://wa.me/${normalizeWhatsAppPhone(shown.parent_phone) || ''}`}
                target="_blank"
                rel="noreferrer"
                className="btn-plain"
              >
                <MessageCircle className="h-5 w-5" />
                WhatsApp
              </a>
            </div>
            {shown.admin_notes && <p className="mt-4 rounded-xl bg-slate-100 p-4">Office note: {shown.admin_notes}</p>}
          </section>
        </div>

        {open && (
          <div className="mt-8 flex flex-col gap-2.5 lg:flex-row">
            {shown.status === 'pending' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStatusChange(shown, 'visit_scheduled', 'Marked as visiting')}
                className="btn-plain"
              >
                <CalendarClock className="h-5 w-5" />
                The parent is coming to visit
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setDeclineTarget(shown)} className="btn-plain btn-red">
              <X className="h-5 w-5" />
              Say no
            </button>
          </div>
        )}
        {open && <StickyAction>{acceptButton}</StickyAction>}
        {dialogs}
      </SubPage>
    );
  }

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'pending', label: `New (${counts.pending})` },
    { id: 'visit_scheduled', label: `Visiting (${counts.visitScheduled})` },
    { id: 'all', label: 'All' },
  ];

  return (
    <div>
      <PageHeader title="Admissions" />
      {desktop ? (
        <div className="mb-5">
          <Chips label="Show" value={tab} options={tabs} onChange={setTab} />
        </div>
      ) : (
        <PageBand>
          <Chips label="Show" value={tab} options={tabs} onChange={setTab} onBand />
        </PageBand>
      )}

      {missingTable ? (
        <p className="rounded-xl bg-amber-50 p-4 text-amber-950">
          Admissions are not ready for this school yet. Ask the person who set up your app to finish the database setup.
        </p>
      ) : loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : applications.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No applications yet"
          description="Parents apply on your school’s website. Their applications show here."
        />
      ) : (
        <>
          {applications.length > 6 && (
            <div className="mb-3">
              <SearchInput value={search} onChange={setSearch} placeholder="Child, parent or number" />
            </div>
          )}
          {filtered.length === 0 ? (
            <p className="rounded-xl bg-slate-100 p-4 text-slate-700">
              {search.trim() ? 'No application matches.' : tab === 'pending' ? 'No new applications.' : 'No one is coming to visit.'}
            </p>
          ) : (
            <List columns>
              {filtered.map((app) => (
                <ListRow
                  key={app.id}
                  icon={UserPlus}
                  highlight={app.status === 'pending'}
                  title={childNames(app)}
                  detail={`${[...new Set((app.children || []).map((c) => c.desired_class))].join(', ')}. ${app.parent_name}, ${formatDate(app.created_at)}`}
                  side={tab === 'all' ? STATUS[app.status].label : undefined}
                  sideTone={STATUS[app.status].tone}
                  onClick={() => setOpenId(app.id)}
                />
              ))}
            </List>
          )}
        </>
      )}
      {dialogs}
    </div>
  );
}
