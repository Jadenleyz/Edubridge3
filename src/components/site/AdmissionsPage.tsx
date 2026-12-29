import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Mail,
  Phone,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAuth, useSchool } from '../../context/AuthContext';
import { formatDate } from '../../lib/formatters';
import { SCHOOL_SLUG, getCurrentHostname, phoneHref } from '../../lib/school';
import { isSupabaseConfigured, requireSupabase } from '../../lib/supabase';
import { useToast } from '../ui/Toast';

interface ChildDraft {
  key: string;
  first_name: string;
  last_name: string;
  gender: 'female' | 'male';
  date_of_birth: string;
  desired_class: string;
  previous_school: string;
  notes: string;
}

const createChildDraft = (defaultClass: string, defaultLastName = ''): ChildDraft => ({
  key: Math.random().toString(36).slice(2),
  first_name: '',
  last_name: defaultLastName,
  gender: 'female',
  date_of_birth: '',
  desired_class: defaultClass,
  previous_school: '',
  notes: '',
});

const inputCls =
  'min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';

interface StatusLookupResult {
  found: boolean;
  message?: string;
  reference_code?: string;
  status?: 'pending' | 'visit_scheduled' | 'approved' | 'rejected';
  school_name?: string;
  school_address?: string | null;
  school_phone?: string | null;
  submitted_at?: string;
  updated_at?: string;
  admin_notes?: string | null;
  children?: Array<{ first_name: string; desired_class: string }>;
}

export function AdmissionsPage({
  onBack,
  onOpenPortal,
  tab: pageTab,
  onTabChange,
}: {
  onBack: () => void;
  onOpenPortal: () => void;
  tab: 'apply' | 'track';
  onTabChange: (tab: 'apply' | 'track') => void;
}) {
  const { bootstrapStatus } = useAuth();
  const { school, meta } = useSchool();
  const { notify } = useToast();

  const schoolName = bootstrapStatus.schoolName || school.name;
  const [classOptions, setClassOptions] = useState<string[]>(() => meta.admissionClassOptions);

  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [relationship, setRelationship] = useState('Mother');
  const [occupation, setOccupation] = useState('');
  const [address, setAddress] = useState('');
  const [children, setChildren] = useState<ChildDraft[]>(() => [
    createChildDraft(meta.admissionClassOptions[0] || 'Primary 1'),
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{
    referenceCode: string;
    parentName: string;
    parentEmail: string;
    childrenCount: number;
    childrenSummary: Array<{ name: string; desiredClass: string }>;
  } | null>(null);

  // Status Tracker state
  const [trackRef, setTrackRef] = useState('');
  const [trackContact, setTrackContact] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackResult, setTrackResult] = useState<StatusLookupResult | null>(null);

  useEffect(() => {
    setClassOptions(meta.admissionClassOptions);
  }, [meta.admissionClassOptions]);

  useEffect(() => {
    if (!isSupabaseConfigured || !bootstrapStatus.hasSchool) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await requireSupabase().rpc('get_public_admission_classes', {
          p_slug: SCHOOL_SLUG || null,
          p_hostname: getCurrentHostname() || null,
        });
        if (!cancelled && !error && Array.isArray(data) && data.length > 0) {
          const list = data.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
          if (list.length > 0) {
            setClassOptions(list);
            setChildren((prev) =>
              prev.map((c) => (list.includes(c.desired_class) ? c : { ...c, desired_class: list[0] }))
            );
          }
        }
      } catch {
        // Fall back to configured meta.admissionClassOptions
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootstrapStatus.hasSchool]);

  const updateChild = (key: string, patch: Partial<ChildDraft>) => {
    setChildren((prev) => prev.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  };

  const addChild = () => {
    const lastChild = children[children.length - 1];
    setChildren((prev) => [
      ...prev,
      createChildDraft(classOptions[0] || 'Primary 1', lastChild?.last_name || ''),
    ]);
  };

  const removeChild = (key: string) => {
    if (children.length <= 1) return;
    setChildren((prev) => prev.filter((c) => c.key !== key));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      notify('error', 'Portal unavailable', 'Admissions cannot be submitted right now. Please contact the school office.');
      return;
    }
    if (!bootstrapStatus.hasSchool) {
      notify('info', 'Admissions not open yet', 'The school administrator has not completed initial setup yet.');
      return;
    }

    const cleanEmail = parentEmail.trim().toLowerCase();
    const cleanPhone = parentPhone.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      notify('error', 'Invalid email address', 'Enter a valid parent or guardian email address.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      notify('error', 'Invalid phone number', 'Enter a valid phone number so the school office can reach you.');
      return;
    }
    if (children.some((c) => !c.first_name.trim() || !c.last_name.trim() || !c.desired_class.trim())) {
      notify('error', 'Complete child details', 'Each child requires a first name, last name, and desired class.');
      return;
    }

    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const payloadChildren = children.map((c) => ({
        first_name: c.first_name.trim(),
        last_name: c.last_name.trim(),
        gender: c.gender,
        date_of_birth: c.date_of_birth || null,
        desired_class: c.desired_class,
        previous_school: c.previous_school.trim() || null,
        notes: c.notes.trim() || null,
      }));

      const { data, error } = await sb.rpc('submit_admission_application', {
        p_slug: SCHOOL_SLUG || null,
        p_hostname: getCurrentHostname() || null,
        p_parent_name: parentName.trim(),
        p_parent_email: cleanEmail,
        p_parent_phone: cleanPhone,
        p_relationship: relationship,
        p_occupation: occupation.trim() || null,
        p_address: address.trim() || null,
        p_children: payloadChildren,
      });

      if (error) throw error;

      const res = (data || {}) as { reference_code?: string };
      setSubmitted({
        referenceCode: res.reference_code || 'SUBMITTED',
        parentName: parentName.trim(),
        parentEmail: cleanEmail,
        childrenCount: payloadChildren.length,
        childrenSummary: payloadChildren.map((c) => ({
          name: `${c.first_name} ${c.last_name}`,
          desiredClass: c.desired_class,
        })),
      });
      window.scrollTo(0, 0);
      notify('success', 'Application sent', 'Please visit the school office to finish enrolment.');
    } catch (err) {
      notify(
        'error',
        'Could not submit application',
        err instanceof Error ? err.message : 'Please check your details and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setSubmitted(null);
    setParentName('');
    setParentEmail('');
    setParentPhone('');
    setOccupation('');
    setAddress('');
    setChildren([createChildDraft(classOptions[0] || 'Primary 1')]);
  };

  const handleLookupStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      notify('error', 'Portal unavailable', 'Status lookup requires backend configuration.');
      return;
    }
    setTracking(true);
    try {
      const { data, error } = await requireSupabase().rpc('lookup_admission_status', {
        p_reference_code: trackRef.trim(),
        p_contact: trackContact.trim(),
        p_slug: SCHOOL_SLUG || null,
        p_hostname: getCurrentHostname() || null,
      });
      if (error) throw error;
      setTrackResult((data as StatusLookupResult) || { found: false, message: 'No matching application found.' });
    } catch (err) {
      notify(
        'error',
        'Lookup unavailable',
        err instanceof Error ? err.message : 'Ensure the latest database setup is applied.'
      );
    } finally {
      setTracking(false);
    }
  };

  const openTrackerForSubmitted = () => {
    if (submitted) {
      setTrackRef(submitted.referenceCode);
      setTrackContact(submitted.parentEmail);
    }
    setSubmitted(null);
    onTabChange('track');
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-8 @2xl:px-8 @2xl:py-12">
      <div>
        {!submitted && (
          <div className="mb-7">
            <button type="button" onClick={onBack} className="-ml-1 inline-flex min-h-[44px] items-center gap-2 px-1 text-base font-bold text-brand hover:underline">
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              Back
            </button>
            <h1 tabIndex={-1} className="mt-2 font-display text-[2rem] font-extrabold leading-tight tracking-[-0.025em] text-brand outline-none @2xl:text-5xl">
              {pageTab === 'track' ? 'Check your application' : school.site.admissions.open ? 'Apply for your child' : 'Admissions are closed'}
            </h1>
            <p className="mt-2 text-base leading-relaxed text-slate-700">
              {pageTab === 'track'
                ? 'Enter the reference code you got when you applied, and the email or phone number you used.'
                : school.site.admissions.open
                ? 'It takes a few minutes. Boxes marked * must be filled.'
                : school.site.admissions.closedMessage}
            </p>
            <div role="group" aria-label="Admissions" className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-blue-50 p-1">
              {(['apply', 'track'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={pageTab === t}
                  onClick={() => onTabChange(t)}
                  className={`min-h-[48px] rounded-lg px-3 text-base font-bold ${pageTab === t ? 'bg-white text-brand shadow-sm' : 'text-slate-600 hover:text-brand'}`}
                >
                  {t === 'apply' ? 'Apply' : 'I already applied'}
                </button>
              ))}
            </div>
          </div>
        )}
        {submitted ? (
          <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 @2xl:p-10">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <p className="mt-5 text-base font-semibold text-emerald-700">We have your application</p>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-brand @2xl:text-3xl">
              Please come to {schoolName} to finish enrolment
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Thank you, <span className="font-semibold text-slate-900">{submitted.parentName}</span>. Your
              application has been sent to the school office for review.
            </p>

            <div className="mt-6 rounded-xl border border-slate-200 bg-brand-page p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <span className="text-sm font-medium text-slate-500">Application reference</span>
                <span className="font-mono text-sm font-bold text-brand tabular-nums">
                  {submitted.referenceCode}
                </span>
              </div>
              <dl className="mt-3 space-y-2 text-sm text-slate-600">
                <div className="flex justify-between gap-4">
                  <dt>Guardian email</dt>
                  <dd className="font-medium text-slate-900">{submitted.parentEmail}</dd>
                </div>
                {submitted.childrenSummary.map((child, idx) => (
                  <div key={idx} className="flex justify-between gap-4">
                    <dt>Child {idx + 1}</dt>
                    <dd className="font-medium text-slate-900">
                      {child.name} · {child.desiredClass}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5">
              <h2 className="text-sm font-bold text-slate-900">What to do next</h2>
              <ol className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-600">
                <li>
                  <span className="font-semibold text-slate-900">1. Visit the school office:</span> Come to{' '}
                  {school.address || schoolName} with your child&apos;s birth certificate, two passport photographs, and
                  most recent school report (if transferring).
                </li>
                <li>
                  <span className="font-semibold text-slate-900">2. Complete assessment &amp; registration:</span> Our
                  admissions team will verify documents and confirm class placement during your visit.
                </li>
                <li>
                  <span className="font-semibold text-slate-900">3. Parent portal activation:</span> Once your
                  application is approved, your Parent Portal account will be created for{' '}
                  <span className="font-semibold text-slate-900">{submitted.parentEmail}</span> and your login details
                  will be shared with you.
                </li>
              </ol>
            </div>

            <div className="mt-7 flex flex-col gap-3 @2xl:flex-row">
              <button
                type="button"
                onClick={openTrackerForSubmitted}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover"
              >
                <Search className="h-4 w-4" />
                <span>Check my application</span>
              </button>
              <button
                type="button"
                onClick={onBack}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to the website</span>
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Send another application
              </button>
            </div>
          </div>
        ) : pageTab === 'track' ? (
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 @2xl:p-8">
              <form onSubmit={handleLookupStatus} className="grid gap-4">
                <label className="block">
                  <span className="block text-sm font-medium text-slate-700">Reference code *</span>
                  <input
                    type="text"
                    required
                    value={trackRef}
                    onChange={(e) => setTrackRef(e.target.value.toUpperCase())}
                    placeholder="ADM-2603-XXXX"
                    className={`${inputCls} mt-1 font-mono uppercase`}
                  />
                </label>
                <label className="block">
                  <span className="block text-sm font-medium text-slate-700">Email or phone number *</span>
                  <input
                    type="text"
                    required
                    value={trackContact}
                    onChange={(e) => setTrackContact(e.target.value)}
                    placeholder="parent@example.com or +234..."
                    className={`${inputCls} mt-1`}
                  />
                </label>
                <div>
                  <button
                    type="submit"
                    disabled={tracking}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                  >
                    <Search className="h-4 w-4" />
                    <span>{tracking ? 'Checking...' : 'Check'}</span>
                  </button>
                </div>
              </form>
            </div>

            {trackResult && !trackResult.found && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">Application not found</p>
                  <p className="mt-1">{trackResult.message}</p>
                </div>
              </div>
            )}

            {trackResult && trackResult.found && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 @2xl:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <p className="font-mono text-sm font-bold text-slate-500 tabular-nums">
                      {trackResult.reference_code}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold text-brand">
                      {trackResult.status === 'approved'
                        ? 'Approved & Enrolled'
                        : trackResult.status === 'visit_scheduled'
                        ? 'School Visit Scheduled'
                        : trackResult.status === 'rejected'
                        ? 'Application Closed'
                        : 'Pending School Review'}
                    </h2>
                    {trackResult.submitted_at && (
                      <p className="mt-1 text-sm text-slate-500">
                        Submitted on {formatDate(trackResult.submitted_at)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {trackResult.status === 'approved' && (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" /> Portal Account Active
                      </span>
                    )}
                    {trackResult.status === 'visit_scheduled' && (
                      <span className="inline-flex items-center gap-1.5 text-blue-700">
                        <CalendarClock className="h-4 w-4" /> Visit Scheduled
                      </span>
                    )}
                    {trackResult.status === 'pending' && (
                      <span className="inline-flex items-center gap-1.5 text-amber-700">
                        <Clock className="h-4 w-4" /> Pending Office Review
                      </span>
                    )}
                    {trackResult.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1.5 text-red-700">
                        <XCircle className="h-4 w-4" /> Not Admitted
                      </span>
                    )}
                  </div>
                </div>

                {/* Milestone progress */}
                <ol className="mt-5 grid gap-3 @2xl:grid-cols-3">
                  {[
                    {
                      step: '01',
                      title: 'Application received',
                      done: true,
                      desc: 'The school office has your details.',
                    },
                    {
                      step: '02',
                      title: 'School visit',
                      done: trackResult.status === 'visit_scheduled' || trackResult.status === 'approved',
                      desc: 'Bring your documents and complete the assessment.',
                    },
                    {
                      step: '03',
                      title: 'Place confirmed',
                      done: trackResult.status === 'approved',
                      desc: 'Your child is enrolled and your parent login works.',
                    },
                  ].map((m) => (
                    <li
                      key={m.step}
                      className={`rounded-xl border p-3.5 text-sm ${
                        m.done ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <p className="font-mono font-bold text-slate-500">{m.step}</p>
                      <p className="mt-1 font-semibold text-slate-900">{m.title}</p>
                      <p className="mt-1 text-slate-600">{m.desc}</p>
                    </li>
                  ))}
                </ol>

                {trackResult.children && trackResult.children.length > 0 && (
                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <p className="text-sm font-semibold text-slate-500">Children applying</p>
                    <div className="mt-2 flex flex-wrap gap-3">
                      {trackResult.children.map((c, idx) => (
                        <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                          <span className="font-semibold text-slate-900">{c.first_name}</span>
                          {c.desired_class ? <span className="text-slate-600"> · {c.desired_class}</span> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {trackResult.admin_notes && (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700">
                    <span className="font-semibold text-slate-900">Admissions Office Note: </span>
                    {trackResult.admin_notes}
                  </div>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <p className="text-sm text-slate-500">
                    {trackResult.school_address || school.address || trackResult.school_name}
                    {trackResult.school_phone || school.phone ? ` · ${trackResult.school_phone || school.phone}` : ''}
                  </p>
                  {trackResult.status === 'approved' && (
                    <button
                      type="button"
                      onClick={onOpenPortal}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
                    >
                      <span>Sign In to Portal</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : !school.site.admissions.open ? (
          <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 @2xl:p-10">
            <p className="text-base leading-relaxed text-slate-700">The school office can tell you about the next intake.</p>
            {(school.phone || school.email) && (
              <div className="mt-6 space-y-2 text-base">
                {school.phone && (
                  <a href={phoneHref(school.phone)} className="flex min-h-[44px] items-center gap-2 font-semibold text-brand">
                    <Phone className="h-4 w-4 shrink-0" />
                    <span>{school.phone}</span>
                  </a>
                )}
                {school.email && (
                  <a href={`mailto:${school.email}`} className="flex min-h-[44px] items-center gap-2 font-semibold text-brand">
                    <Mail className="h-4 w-4 shrink-0" />
                    <span className="break-all">{school.email}</span>
                  </a>
                )}
              </div>
            )}
          </div>
        ) : (
          <div>
            {/* Application Form */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 @2xl:p-8">
              {(!isSupabaseConfigured || !bootstrapStatus.hasSchool) && (
                <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
                  <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-semibold">Admissions portal setup pending</p>
                    <p className="mt-0.5">
                      {!isSupabaseConfigured
                        ? 'Online admission submissions require backend configuration.'
                        : 'The school administrator has not completed initial workspace setup yet. Please check back shortly or contact the school office.'}
                    </p>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-7">
                <section>
                  <h2 className="text-base font-bold text-slate-900">Parent or guardian</h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Your parent portal login will be created using this email address once your application is approved.
                  </p>

                  <div className="mt-4 grid grid-cols-1 gap-4 @2xl:grid-cols-2">
                    <label className="block">
                      <span className="block text-sm font-medium text-slate-700">Full name *</span>
                      <input
                        type="text"
                        required
                        value={parentName}
                        onChange={(e) => setParentName(e.target.value)}
                        placeholder="Mrs. Amina Bello"
                        className={`${inputCls} mt-1`}
                      />
                    </label>

                    <label className="block">
                      <span className="block text-sm font-medium text-slate-700">Email address *</span>
                      <input
                        type="email"
                        required
                        value={parentEmail}
                        onChange={(e) => setParentEmail(e.target.value)}
                        placeholder="parent@example.com"
                        className={`${inputCls} mt-1`}
                      />
                    </label>

                    <label className="block">
                      <span className="block text-sm font-medium text-slate-700">Phone number *</span>
                      <input
                        type="tel"
                        required
                        value={parentPhone}
                        onChange={(e) => setParentPhone(e.target.value)}
                        placeholder="+234 800 000 0000"
                        className={`${inputCls} mt-1`}
                      />
                    </label>

                    <label className="block">
                      <span className="block text-sm font-medium text-slate-700">Relationship to child</span>
                      <select
                        value={relationship}
                        onChange={(e) => setRelationship(e.target.value)}
                        className={`${inputCls} mt-1`}
                      >
                        <option value="Mother">Mother</option>
                        <option value="Father">Father</option>
                        <option value="Guardian">Guardian</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-sm font-medium text-slate-700">Occupation</span>
                      <input
                        type="text"
                        value={occupation}
                        onChange={(e) => setOccupation(e.target.value)}
                        placeholder="Optional"
                        className={`${inputCls} mt-1`}
                      />
                    </label>

                    <label className="block">
                      <span className="block text-sm font-medium text-slate-700">Home address</span>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Street, city, state"
                        className={`${inputCls} mt-1`}
                      />
                    </label>
                  </div>
                </section>

                <section className="border-t border-slate-200 pt-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">Children applying</h2>
                      <p className="mt-0.5 text-sm text-slate-500">
                        Add every child you want to enrol.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={addChild}
                      disabled={children.length >= 10}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add another child</span>
                    </button>
                  </div>

                  <div className="mt-4 space-y-4">
                    {children.map((child, idx) => (
                      <div key={child.key} className="rounded-xl border border-slate-200 bg-brand-page p-4 @2xl:p-5">
                        <div className="mb-3 flex items-center justify-between">
                          <p className="text-sm font-bold text-brand">Child {idx + 1}</p>
                          {children.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeChild(child.key)}
                              className="inline-flex items-center gap-1 text-sm font-medium text-red-600 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-3.5 @2xl:grid-cols-2">
                          <label className="block">
                            <span className="block text-sm font-medium text-slate-700">First name *</span>
                            <input
                              type="text"
                              required
                              value={child.first_name}
                              onChange={(e) => updateChild(child.key, { first_name: e.target.value })}
                              className={`${inputCls} mt-1`}
                            />
                          </label>

                          <label className="block">
                            <span className="block text-sm font-medium text-slate-700">Last name *</span>
                            <input
                              type="text"
                              required
                              value={child.last_name}
                              onChange={(e) => updateChild(child.key, { last_name: e.target.value })}
                              className={`${inputCls} mt-1`}
                            />
                          </label>

                          <label className="block">
                            <span className="block text-sm font-medium text-slate-700">Gender *</span>
                            <select
                              value={child.gender}
                              onChange={(e) =>
                                updateChild(child.key, { gender: e.target.value as 'female' | 'male' })
                              }
                              className={`${inputCls} mt-1`}
                            >
                              <option value="female">Female</option>
                              <option value="male">Male</option>
                            </select>
                          </label>

                          <label className="block">
                            <span className="block text-sm font-medium text-slate-700">Date of birth</span>
                            <input
                              type="date"
                              value={child.date_of_birth}
                              onChange={(e) => updateChild(child.key, { date_of_birth: e.target.value })}
                              className={`${inputCls} mt-1`}
                            />
                          </label>

                          <label className="block">
                            <span className="block text-sm font-medium text-slate-700">Applying for class *</span>
                            <select
                              required
                              value={child.desired_class}
                              onChange={(e) => updateChild(child.key, { desired_class: e.target.value })}
                              className={`${inputCls} mt-1`}
                            >
                              {classOptions.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="block">
                            <span className="block text-sm font-medium text-slate-700">Previous school (optional)</span>
                            <input
                              type="text"
                              value={child.previous_school}
                              onChange={(e) => updateChild(child.key, { previous_school: e.target.value })}
                              placeholder="If transferring"
                              className={`${inputCls} mt-1`}
                            />
                          </label>

                          <label className="block @2xl:col-span-2">
                            <span className="block text-sm font-medium text-slate-700">
                              Additional notes (optional)
                            </span>
                            <textarea
                              rows={2}
                              value={child.notes}
                              onChange={(e) => updateChild(child.key, { notes: e.target.value })}
                              placeholder="Any medical information, learning preferences, or questions for the admissions office"
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <div className="flex flex-col gap-3 border-t border-slate-200 pt-5 @2xl:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-slate-500">
                    After submitting, please visit the school office to complete physical enrollment.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || !isSupabaseConfigured || !bootstrapStatus.hasSchool}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-brand px-6 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-50"
                  >
                    <span>{submitting ? 'Sending...' : 'Send application'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
