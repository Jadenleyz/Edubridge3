import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  LogOut,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { downloadCsv, formatDate, formatNaira } from '../../lib/formatters';
import {
  GENERIC_OWNER_BOOTSTRAP_MESSAGE,
  STATUS_META,
  canRemovePlatformAdmin,
  formatSubscriptionSummary,
  type PlatformAdminRow,
  type PlatformSchoolRow,
  type PlatformSettings,
  type SubscriptionAuditRow,
  type SubscriptionPaymentMethod,
  type SubscriptionPaymentRow,
  type SubscriptionProofRow,
  type SubscriptionStatus,
} from '../../lib/subscriptions';
import { requireSupabase } from '../../lib/supabase';
import { useToast } from '../ui/Toast';
import { PlatformOverview, isQuiet, type SchoolUsage } from './PlatformOverview';

type FilterStatus = 'all' | SubscriptionStatus;

function NotOwnerScreen({ email, onBack, onSignOut }: { email: string; onBack: () => void; onSignOut: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 text-center">
        <h1 className="font-display text-xl font-bold text-slate-900">Owner sign-in needed</h1>
        <p className="mt-2 text-sm text-slate-600">
          You are signed in as {email}, which does not have owner access.
        </p>
        <button type="button" onClick={onSignOut} className="mt-5 min-h-[44px] w-full rounded-lg bg-brand text-sm font-semibold text-white">
          Sign out and use the owner account
        </button>
        <button type="button" onClick={onBack} className="mt-2 min-h-[44px] w-full text-sm font-semibold text-slate-500">
          Back to home
        </button>
      </div>
    </div>
  );
}

const inputCls =
  'mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-brand focus:outline-none';

function PlatformOwnerAuthScreen({ onBack }: { onBack: () => void }) {
  const { notify } = useToast();
  const [setupEmail, setSetupEmail] = useState('');
  const [sendingLink, setSendingLink] = useState(false);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  const [setupIsRateLimited, setSetupIsRateLimited] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const handleSendSetupLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = setupEmail.trim().toLowerCase();
    if (!email) return;
    setSendingLink(true);
    setSetupMessage(null);
    setSetupIsRateLimited(false);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.functions.invoke('bootstrap-platform-owner', {
        body: { email },
      });
      if (error) {
        const msg = error.message || '';
        if (/429|too many/i.test(msg)) {
          setSetupIsRateLimited(true);
          setSetupMessage('Too many requests. Please wait an hour and try again.');
          return;
        }
        setSetupMessage('The setup service could not be reached. Check that bootstrap-platform-owner is deployed.');
        return;
      }
      const res = data as { ok?: boolean; message?: string } | null;
      if (res?.ok === false && res.message) {
        setSetupIsRateLimited(true);
        setSetupMessage(res.message);
        return;
      }
      setSetupMessage(GENERIC_OWNER_BOOTSTRAP_MESSAGE);
    } catch {
      // Never disclose internal errors on the public bootstrap screen.
      setSetupMessage(GENERIC_OWNER_BOOTSTRAP_MESSAGE);
    } finally {
      setSendingLink(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (error) throw error;
    } catch (err) {
      notify('error', 'Could not sign in', err instanceof Error ? err.message : undefined);
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">Platform owner</h1>
            <p className="text-xs text-slate-500">First-time setup or sign in to manage schools.</p>
          </div>
        </div>

        {/* First-time setup link */}
        <form onSubmit={handleSendSetupLink} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <Mail className="h-3.5 w-3.5 text-brand" />
            <span>First time here?</span>
          </div>
          <label className="block text-xs font-semibold text-slate-700">
            Owner email
            <input
              type="email"
              required
              autoComplete="email"
              value={setupEmail}
              onChange={(e) => setSetupEmail(e.target.value)}
              placeholder="owner@yourdomain.com"
              className={inputCls}
            />
          </label>
          <button
            type="submit"
            disabled={sendingLink}
            className="min-h-[42px] w-full rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            {sendingLink ? 'Sending...' : 'Send me a setup link'}
          </button>
          {setupMessage && (
            <p
              className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                setupIsRateLimited
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
              role="status"
            >
              {setupMessage}
            </p>
          )}
        </form>

        {/* Normal sign-in */}
        <form onSubmit={handleSignIn} className="space-y-3 border-t border-slate-100 pt-4">
          <h2 className="text-xs font-bold text-slate-900">Already have a password?</h2>
          <label className="block text-xs font-semibold text-slate-700">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="you@yourdomain.com"
              className={inputCls}
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className={inputCls}
            />
          </label>
          <button
            type="submit"
            disabled={signingIn}
            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-60"
          >
            {signingIn ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to home</span>
        </button>
      </div>
    </div>
  );
}

export function PlatformOwnerPage({ onBack }: { onBack: () => void }) {
  const { user, isPlatformAdmin, signOut } = useAuth();
  const { notify } = useToast();

  const [schools, setSchools] = useState<PlatformSchoolRow[]>([]);
  const [platformAdmins, setPlatformAdmins] = useState<PlatformAdminRow[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminBusy, setAdminBusy] = useState(false);
  const [confirmRemoveAdminId, setConfirmRemoveAdminId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [sortTrialsSoon, setSortTrialsSoon] = useState(false);

  const [selected, setSelected] = useState<PlatformSchoolRow | null>(null);
  const [audit, setAudit] = useState<SubscriptionAuditRow[]>([]);
  const [payments, setPayments] = useState<SubscriptionPaymentRow[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Payment proofs review state
  const [proofs, setProofs] = useState<SubscriptionProofRow[]>([]);
  const showProofs = true;
  const [tab, setTab] = useState<'overview' | 'schools' | 'payments' | 'settings'>('overview');
  const [usage, setUsage] = useState<Record<string, SchoolUsage>>({});
  const [usageError, setUsageError] = useState(false);
  const [proofMonths, setProofMonths] = useState<Record<string, string>>({});
  const [proofRejectOpenId, setProofRejectOpenId] = useState<string | null>(null);
  const [proofRejectReason, setProofRejectReason] = useState('');
  const [processingProofId, setProcessingProofId] = useState<string | null>(null);
  const [previewProof, setPreviewProof] = useState<{ proof: SubscriptionProofRow; url: string } | null>(null);

  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>({
    id: true,
    trial_days: 30,
    default_amount_ngn: 0,
    support_whatsapp: '',
    bank_details: '',
    renewal_message: 'Hello! We would like to renew our Edubridge school subscription.',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // Action states inside school detail
  const [actionBusy, setActionBusy] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<SubscriptionPaymentMethod>('bank_transfer');
  const [payReference, setPayReference] = useState('');
  const [payMonths, setPayMonths] = useState('3');
  const [payNote, setPayNote] = useState('');

  const [overrideNote, setOverrideNote] = useState('');
  const [confirmOverride, setConfirmOverride] = useState<'suspend' | 'reactivate' | null>(null);
  const [extendDays, setExtendDays] = useState('7');
  const [extendNote, setExtendNote] = useState('');
  const [editExpiry, setEditExpiry] = useState('');
  const [expiryNote, setExpiryNote] = useState('');
  const [editSchoolAmount, setEditSchoolAmount] = useState('');
  const [savingAmount, setSavingAmount] = useState(false);

  const loadData = useCallback(async (quiet?: boolean) => {
    if (!isPlatformAdmin) {
      setLoading(false);
      return;
    }
    if (quiet !== true) setLoading(true);
    try {
      const sb = requireSupabase();
      void sb.rpc('platform_school_usage').then(({ data, error }) => {
        setUsageError(Boolean(error));
        setUsage(Object.fromEntries(((data as SchoolUsage[]) || []).map((u) => [u.school_id, u])));
      });
      const [schoolsRes, settingsRes, adminsRes, proofsRes] = await Promise.all([
        sb.rpc('platform_list_schools'),
        sb.from('platform_settings').select('*').eq('id', true).maybeSingle(),
        sb.from('platform_admins').select('id, user_id, email, created_at').order('created_at', { ascending: true }),
        sb.from('subscription_proofs').select('*').order('created_at', { ascending: false }).limit(100),
      ]);
      if (schoolsRes.error) throw schoolsRes.error;
      const list = (schoolsRes.data as PlatformSchoolRow[]) || [];
      setSchools(list);
      setSelected((prev) => (prev ? list.find((s) => s.school_id === prev.school_id) || null : null));
      if (settingsRes.data && quiet !== true) {
        setPlatformSettings(settingsRes.data as PlatformSettings);
      }
      if (!adminsRes.error && adminsRes.data) {
        setPlatformAdmins(adminsRes.data as PlatformAdminRow[]);
      }
      if (!proofsRes.error && proofsRes.data) {
        const proofRows = proofsRes.data as SubscriptionProofRow[];
        setProofs(proofRows);
        setProofMonths((prev) => {
          const next = { ...prev };
          for (const pr of proofRows) {
            if (!next[pr.id]) next[pr.id] = String(pr.months);
          }
          return next;
        });
        if (quiet !== true && proofRows.some((pr) => pr.status === 'pending')) {
          setTab('payments');
        }
      }
    } catch (err) {
      notify('error', 'Could not load schools', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);
  useLiveRefresh(() => loadData(true));

  const loadDetail = useCallback(async (schoolId: string) => {
    setDetailLoading(true);
    try {
      const sb = requireSupabase();
      const [auditRes, payRes] = await Promise.all([
        sb
          .from('subscription_audit')
          .select('*')
          .eq('school_id', schoolId)
          .order('created_at', { ascending: false })
          .limit(40),
        sb
          .from('subscription_payments')
          .select('*')
          .eq('school_id', schoolId)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);
      setAudit((auditRes.data as SubscriptionAuditRow[]) || []);
      setPayments((payRes.data as SubscriptionPaymentRow[]) || []);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const openSchool = (row: PlatformSchoolRow) => {
    setSelected(row);
    setOverrideNote('');
    setConfirmOverride(null);
    setExtendNote('');
    setExpiryNote('');
    setEditExpiry(row.expires_at ? row.expires_at.slice(0, 10) : '');
    const defaultAmt = Number(platformSettings.default_amount_ngn) || 0;
    const effectiveAmt = row.amount_ngn > 0 ? row.amount_ngn : defaultAmt;
    setEditSchoolAmount(row.amount_ngn > 0 ? String(row.amount_ngn) : '');
    setPayAmount(effectiveAmt > 0 ? String(effectiveAmt) : '');
    setPayReference('');
    setPayNote('');
    void loadDetail(row.school_id);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = schools.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (sortTrialsSoon && s.plan_status !== 'trial') return false;
      if (!q) return true;
      return (
        s.school_name.toLowerCase().includes(q) ||
        (s.slug || '').toLowerCase().includes(q) ||
        (s.domain || '').toLowerCase().includes(q)
      );
    });

    if (sortTrialsSoon) {
      return [...list].sort((a, b) => (a.days_left ?? 9999) - (b.days_left ?? 9999));
    }
    return [...list].sort(
      (a, b) => (STATUS_META[a.status].order ?? 9) - (STATUS_META[b.status].order ?? 9)
    );
  }, [schools, search, statusFilter, sortTrialsSoon]);

  if (!user) {
    return <PlatformOwnerAuthScreen onBack={onBack} />;
  }

  if (!isPlatformAdmin) {
    return <NotOwnerScreen email={user.email || ''} onBack={onBack} onSignOut={() => void signOut()} />;
  }

  const handleExportCsv = () => {
    downloadCsv(
      'edubridge-schools-subscriptions.csv',
      ['School', 'Slug', 'Domain', 'Plan', 'Status', 'Summary', 'Last Payment', 'Manual Override'],
      filtered.map((s) => [
        s.school_name,
        s.slug,
        s.domain || '',
        s.plan_name,
        STATUS_META[s.status].label,
        formatSubscriptionSummary(s),
        s.last_payment_at ? formatDate(s.last_payment_at) : '',
        s.manual_override || '',
      ])
    );
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setActionBusy(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.functions.invoke('record-subscription-payment', {
        body: {
          school_id: selected.school_id,
          amount_ngn: Number(payAmount),
          method: payMethod,
          reference: payReference.trim(),
          months: Number(payMonths),
          notes: payNote.trim() || undefined,
        },
      });
      if (error) throw error;
      const result = data as { duplicate?: boolean; error?: string } | null;
      if (result?.error) throw new Error(result.error);
      notify(
        result?.duplicate ? 'info' : 'success',
        result?.duplicate ? 'Payment already recorded' : 'Payment recorded',
        result?.duplicate
          ? 'That reference was already logged — no duplicate created.'
          : `${selected.school_name} is now active on a paid plan.`
      );
      setPayReference('');
      setPayNote('');
      await Promise.all([loadData(), loadDetail(selected.school_id)]);
    } catch (err) {
      notify('error', 'Could not record payment', err instanceof Error ? err.message : undefined);
    } finally {
      setActionBusy(false);
    }
  };

  const runManageAction = async (
    action: 'suspend' | 'reactivate' | 'extend_trial' | 'edit_expiry' | 'convert_to_paid',
    payload: { note?: string; days?: number; expires_at?: string }
  ) => {
    if (!selected) return;
    setActionBusy(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('platform_manage_subscription', {
        p_school_id: selected.school_id,
        p_action: action,
        p_note: payload.note || null,
        p_days: payload.days ?? null,
        p_expires_at: payload.expires_at ?? null,
      });
      if (error) throw error;
      notify('success', 'Subscription updated');
      setConfirmOverride(null);
      setOverrideNote('');
      setExtendNote('');
      setExpiryNote('');
      await Promise.all([loadData(), loadDetail(selected.school_id)]);
    } catch (err) {
      notify('error', 'Action failed', err instanceof Error ? err.message : undefined);
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('platform_settings')
        .upsert({
          id: true,
          trial_days: Math.max(1, Math.min(365, Number(platformSettings.trial_days) || 30)),
          default_amount_ngn: Math.max(0, Number(platformSettings.default_amount_ngn) || 0),
          support_whatsapp: platformSettings.support_whatsapp.trim(),
          bank_details: platformSettings.bank_details.trim(),
          renewal_message: platformSettings.renewal_message.trim(),
          updated_at: new Date().toISOString(),
        });
      if (error) throw error;
      notify('success', 'Platform settings saved');
      // Show what the database actually stored.
      await loadData();
    } catch (err) {
      notify('error', 'Could not save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSchoolAmount = async () => {
    if (!selected) return;
    const numericAmount = Math.max(0, Number(editSchoolAmount) || 0);
    setSavingAmount(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('school_subscriptions')
        .upsert(
          {
            school_id: selected.school_id,
            amount_ngn: numericAmount,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'school_id' }
        );
      if (error) throw error;
      notify('success', 'Subscription amount saved', numericAmount > 0 ? formatNaira(numericAmount) : 'Uses platform default amount');
      setPayAmount(
        numericAmount > 0
          ? String(numericAmount)
          : (platformSettings.default_amount_ngn ?? 0) > 0
          ? String(platformSettings.default_amount_ngn)
          : ''
      );
      await loadData();
    } catch (err) {
      notify('error', 'Could not save amount', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingAmount(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim().toLowerCase();
    if (!email) return;
    setAdminBusy(true);
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.functions.invoke('bootstrap-platform-owner', {
        body: { action: 'invite_admin', email },
      });
      if (error) throw error;
      const res = data as { ok?: boolean; error?: string; message?: string } | null;
      if (res?.error) throw new Error(res.error);
      notify('success', 'Platform admin invited', `A setup email link was sent to ${email}.`);
      setNewAdminEmail('');
      await loadData();
    } catch (err) {
      notify('error', 'Could not add platform admin', err instanceof Error ? err.message : undefined);
    } finally {
      setAdminBusy(false);
    }
  };

  const handleRemoveAdmin = async (adminId: string) => {
    const check = canRemovePlatformAdmin(platformAdmins, adminId, {
      userId: user.id,
      email: user.email,
    });
    if (!check.allowed) {
      notify('error', 'Cannot remove admin', check.reason);
      setConfirmRemoveAdminId(null);
      return;
    }
    setAdminBusy(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('platform_admins').delete().eq('id', adminId);
      if (error) throw error;
      notify('success', 'Platform admin removed');
      setConfirmRemoveAdminId(null);
      await loadData();
    } catch (err) {
      notify('error', 'Could not remove admin', err instanceof Error ? err.message : undefined);
    } finally {
      setAdminBusy(false);
    }
  };

  const pendingProofsCount = proofs.filter((pr) => pr.status === 'pending').length;
  const schoolNameById = (schoolId: string) =>
    schools.find((s) => s.school_id === schoolId)?.school_name || 'School';

  const handlePreviewProof = async (proof: SubscriptionProofRow) => {
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.storage
        .from('subscription-proofs')
        .createSignedUrl(proof.proof_path, 300);
      if (error || !data?.signedUrl) throw error || new Error('Could not open receipt preview.');
      setPreviewProof({ proof, url: data.signedUrl });
    } catch (err) {
      notify('error', 'Could not preview proof', err instanceof Error ? err.message : undefined);
    }
  };

  const handleApproveProof = async (proof: SubscriptionProofRow) => {
    const monthsVal = Math.floor(Number(proofMonths[proof.id] ?? proof.months));
    if (!Number.isFinite(monthsVal) || monthsVal < 1 || monthsVal > 60) {
      notify('error', 'Invalid months', 'Months covered must be between 1 and 60.');
      return;
    }
    setProcessingProofId(proof.id);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('approve_subscription_proof', {
        p_proof_id: proof.id,
        p_months: monthsVal,
      });
      if (error) throw error;
      notify(
        'success',
        'Payment proof approved',
        `${schoolNameById(proof.school_id)} activated for ${monthsVal} month${monthsVal === 1 ? '' : 's'}.`
      );
      await loadData();
      if (selected?.school_id === proof.school_id) {
        await loadDetail(proof.school_id);
      }
    } catch (err) {
      notify('error', 'Could not approve proof', err instanceof Error ? err.message : undefined);
    } finally {
      setProcessingProofId(null);
    }
  };

  const handleRejectProof = async (proof: SubscriptionProofRow) => {
    const reason = proofRejectReason.trim();
    if (!reason) {
      notify('info', 'Enter a reason', 'Tell the school admin why this proof was rejected.');
      return;
    }
    setProcessingProofId(proof.id);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('reject_subscription_proof', {
        p_proof_id: proof.id,
        p_reason: reason,
      });
      if (error) throw error;
      notify('success', 'Payment proof rejected', `${schoolNameById(proof.school_id)} has been notified.`);
      setProofRejectOpenId(null);
      setProofRejectReason('');
      await loadData();
    } catch (err) {
      notify('error', 'Could not reject proof', err instanceof Error ? err.message : undefined);
    } finally {
      setProcessingProofId(null);
    }
  };

  const counts = schools.reduce(
    (acc, s) => {
      acc[s.status] = (acc[s.status] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-3 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand text-white">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-base font-bold text-slate-900">
                Platform Owner
              </h1>
              <p className="truncate text-[11px] text-slate-500">{schools.length} schools</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadData()}
              aria-label="Refresh schools"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-red-50 hover:text-red-600"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <nav aria-label="Sections" className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl grid-cols-4 px-2">
          {(['overview', 'schools', 'payments', 'settings'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-current={tab === t ? 'page' : undefined}
              onClick={() => setTab(t)}
              className={`min-h-[46px] border-b-2 text-xs font-semibold capitalize ${tab === t ? 'border-brand text-brand' : 'border-transparent text-slate-500'}`}
            >
              {t}
              {t === 'payments' && pendingProofsCount > 0 ? ` (${pendingProofsCount})` : ''}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl space-y-4 px-3.5 py-5 sm:px-6">
        {tab === 'overview' &&
          (loading ? (
            <p className="py-8 text-center text-xs text-slate-500">Loading...</p>
          ) : (
            <PlatformOverview
              schools={schools}
              usage={usage}
              usageError={usageError}
              pendingPayments={pendingProofsCount}
              onOpenSchool={openSchool}
              onOpenPayments={() => setTab('payments')}
            />
          ))}
        {/* Platform Settings & Admins Drawer/Card */}
        {tab === 'settings' && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <form onSubmit={handleSaveSettings} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Platform Settings</h2>
                <button
                  type="button"
                  onClick={() => setTab('overview')}
                  aria-label="Close settings"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Default trial days
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={platformSettings.trial_days}
                    onChange={(e) =>
                      setPlatformSettings((p) => ({ ...p, trial_days: Number(e.target.value) }))
                    }
                    className={inputCls}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Default subscription amount (NGN)
                  <input
                    type="number"
                    min={0}
                    step="100"
                    value={platformSettings.default_amount_ngn ?? ''}
                    onChange={(e) =>
                      setPlatformSettings((p) => ({
                        ...p,
                        default_amount_ngn: e.target.value === '' ? 0 : Number(e.target.value),
                      }))
                    }
                    placeholder="e.g. 150000"
                    className={inputCls}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                  Support WhatsApp number
                  <input
                    type="tel"
                    value={platformSettings.support_whatsapp}
                    onChange={(e) =>
                      setPlatformSettings((p) => ({ ...p, support_whatsapp: e.target.value }))
                    }
                    placeholder="+234 803 000 0000"
                    className={inputCls}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                  Bank transfer details (shown to school admins when renewing)
                  <textarea
                    rows={3}
                    value={platformSettings.bank_details}
                    onChange={(e) =>
                      setPlatformSettings((p) => ({ ...p, bank_details: e.target.value }))
                    }
                    placeholder="Bank name, Account name, Account number"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                  WhatsApp renewal message
                  <input
                    type="text"
                    value={platformSettings.renewal_message}
                    onChange={(e) =>
                      setPlatformSettings((p) => ({ ...p, renewal_message: e.target.value }))
                    }
                    className={inputCls}
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[42px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                {savingSettings ? 'Saving...' : 'Save platform settings'}
              </button>
            </form>

            {/* Platform Admins Manager */}
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Platform admins</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Add co-owners by email to create their account and send a password-setup link. The last remaining admin cannot be removed.
                </p>
              </div>

              <form onSubmit={handleAddAdmin} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="email"
                  required
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="co-owner@yourdomain.com"
                  className="min-h-[42px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-brand focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={adminBusy || !newAdminEmail.trim()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{adminBusy ? 'Adding...' : 'Add & invite'}</span>
                </button>
              </form>

              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {platformAdmins.map((adm) => {
                  const check = canRemovePlatformAdmin(platformAdmins, adm.id, {
                    userId: user.id,
                    email: user.email,
                  });
                  const isConfirming = confirmRemoveAdminId === adm.id;
                  return (
                    <li key={adm.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{adm.email}</p>
                        <p className="text-[11px] text-slate-500">
                          Added {formatDate(adm.created_at)}
                          {adm.user_id === user.id || adm.email.toLowerCase() === (user.email ?? '').toLowerCase()
                            ? ' · You'
                            : adm.user_id
                            ? ' · Active'
                            : ' · Invited'}
                        </p>
                      </div>

                      {isConfirming ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={adminBusy}
                            onClick={() => void handleRemoveAdmin(adm.id)}
                            className="min-h-[34px] rounded-lg bg-red-600 px-2.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            Confirm remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveAdminId(null)}
                            className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!check.allowed || adminBusy}
                          title={check.reason || 'Remove platform admin'}
                          onClick={() => setConfirmRemoveAdminId(adm.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}

        {tab === 'payments' && (
        <section className="rounded-2xl border border-slate-200 bg-white">
          <button
            type="button"
            
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
          >
            <div className="flex items-center gap-2.5">
              <FileText className="h-4 w-4 text-brand" />
              <span className="text-sm font-bold text-slate-900">Payment proofs</span>
              {pendingProofsCount > 0 ? (
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 tabular-nums">
                  {pendingProofsCount} pending
                </span>
              ) : (
                <span className="text-xs text-slate-500 tabular-nums">({proofs.length})</span>
              )}
            </div>
          </button>

          {showProofs && (
            <div className="border-t border-slate-100 px-4 py-3 sm:px-5">
              {proofs.length === 0 ? (
                <p className="py-3 text-center text-xs text-slate-500">
                  No subscription payment proofs submitted yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {proofs.map((pr) => {
                    const isPending = pr.status === 'pending';
                    const busy = processingProofId === pr.id;
                    const rejecting = proofRejectOpenId === pr.id;
                    return (
                      <li key={pr.id} className="space-y-2.5 py-3 text-xs">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900">{schoolNameById(pr.school_id)}</span>
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                  pr.status === 'approved'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : pr.status === 'rejected'
                                    ? 'border-red-200 bg-red-50 text-red-700'
                                    : 'border-amber-200 bg-amber-50 text-amber-800'
                                }`}
                              >
                                {pr.status}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-700 tabular-nums">
                              <strong className="text-slate-900">{formatNaira(pr.amount_ngn)}</strong> · {pr.months} month{pr.months === 1 ? '' : 's'}
                              {pr.bank_reference ? ` · Ref ${pr.bank_reference}` : ''}
                              {` · Transfer ${formatDate(pr.transfer_date)}`}
                            </p>
                            {pr.note && <p className="mt-0.5 text-slate-600">Note: {pr.note}</p>}
                            {pr.rejection_reason && (
                              <p className="mt-0.5 text-red-700">Reason: {pr.rejection_reason}</p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handlePreviewProof(pr)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Preview</span>
                            </button>

                            {isPending && (
                              <>
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                                  <span>Months</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={60}
                                    value={proofMonths[pr.id] ?? String(pr.months)}
                                    onChange={(e) =>
                                      setProofMonths((prev) => ({ ...prev, [pr.id]: e.target.value }))
                                    }
                                    className="h-9 w-16 rounded-lg border border-slate-200 px-2 text-center text-xs tabular-nums"
                                  />
                                </label>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleApproveProof(pr)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>{busy ? 'Saving...' : 'Approve'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setProofRejectOpenId(rejecting ? null : pr.id);
                                    setProofRejectReason('');
                                  }}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  <span>Reject</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {rejecting && (
                          <div className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50/70 p-2.5 sm:flex-row">
                            <input
                              type="text"
                              autoFocus
                              value={proofRejectReason}
                              onChange={(e) => setProofRejectReason(e.target.value)}
                              placeholder="Reason for rejecting this receipt (shown to school admin)"
                              className="min-h-[36px] flex-1 rounded-lg border border-red-200 bg-white px-3 text-xs text-slate-900 focus:border-red-400 focus:outline-none"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={busy || !proofRejectReason.trim()}
                                onClick={() => void handleRejectProof(pr)}
                                className="min-h-[36px] rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                Confirm reject
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProofRejectOpenId(null);
                                  setProofRejectReason('');
                                }}
                                className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
        )}

        {tab === 'schools' && (
        <>
        {/* Controls */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search school, slug, or domain"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSortTrialsSoon((v) => !v);
                  if (!sortTrialsSoon) setStatusFilter('all');
                }}
                className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold sm:flex-none ${
                  sortTrialsSoon
                    ? 'border-orange-300 bg-orange-50 text-orange-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Trials ending soon</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                ['all', `All (${schools.length})`],
                ['trial', `Trial (${counts.trial || 0})`],
                ['trial_ending', `Ending (${counts.trial_ending || 0})`],
                ['active', `Active (${counts.active || 0})`],
                ['due_soon', `Due soon (${counts.due_soon || 0})`],
                ['grace', `Grace (${counts.grace || 0})`],
                ['suspended', `Suspended (${counts.suspended || 0})`],
              ] as Array<[FilterStatus, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setStatusFilter(key);
                  setSortTrialsSoon(false);
                }}
                className={`min-h-[34px] shrink-0 rounded-full border px-3 text-xs font-semibold transition ${
                  statusFilter === key && !sortTrialsSoon
                    ? 'border-brand bg-brand text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile-first Card List of Schools */}
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            Loading schools...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No matching schools found.
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((row) => {
              const meta = STATUS_META[row.status];
              return (
                <li key={row.school_id}>
                  <button
                    type="button"
                    onClick={() => openSchool(row)}
                    className="flex h-full w-full flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-brand/40 hover:shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-slate-900">
                          {row.school_name}
                        </h3>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {row.domain || row.slug}
                        </p>
                        {usage[row.school_id] && (
                          <p className="mt-1 text-xs text-slate-700 tabular-nums">
                            {usage[row.school_id].students} students · {usage[row.school_id].teachers} teachers ·{' '}
                            {isQuiet(usage[row.school_id]) ? 'quiet this week' : 'active this week'}
                          </p>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>

                    <div className="mt-3 flex items-end justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                      <span className="font-semibold text-slate-800">
                        {formatSubscriptionSummary(row)}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-500">
                        {row.last_payment_at ? `Paid ${formatDate(row.last_payment_at)}` : 'No payments'}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        </>
        )}
      </main>

      {/* School Detail Modal / Sheet */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Manage ${selected.school_name}`}
        >
          <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-base font-bold text-slate-900">
                    {selected.school_name}
                  </h2>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_META[selected.status].badgeClass}`}
                  >
                    {STATUS_META[selected.status].label}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">{formatSubscriptionSummary(selected)}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close detail"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto px-5 py-4">
              {/* Subscription amount shown to this school */}
              <div className="flex flex-col gap-2.5 rounded-xl border border-blue-200 bg-blue-50/50 p-4 sm:flex-row sm:items-end">
                <label className="block flex-1 text-xs font-semibold text-slate-700">
                  Subscription amount for this school (NGN)
                  <input
                    type="number"
                    min={0}
                    step="100"
                    value={editSchoolAmount}
                    onChange={(e) => setEditSchoolAmount(e.target.value)}
                    placeholder={
                      (platformSettings.default_amount_ngn ?? 0) > 0
                        ? `Leave blank for default (${formatNaira(platformSettings.default_amount_ngn!)})`
                        : 'e.g. 150000'
                    }
                    className={inputCls}
                  />
                </label>
                <button
                  type="button"
                  disabled={savingAmount}
                  onClick={() => void handleSaveSchoolAmount()}
                  className="min-h-[42px] shrink-0 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                >
                  {savingAmount ? 'Saving...' : 'Save amount'}
                </button>
              </div>

              {/* Record Payment */}
              <form
                onSubmit={handleRecordPayment}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <CreditCard className="h-4 w-4 text-emerald-600" />
                  <span>Record payment</span>
                </h3>
                <p className="text-[11px] text-slate-600">
                  Converts trial to paid, preserves any remaining days, clears suspension, and is safe against double-submit by reference.
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Amount (NGN)
                    <input
                      type="number"
                      required
                      min={1}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder="150000"
                      className={inputCls}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Method
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as SubscriptionPaymentMethod)}
                      className={inputCls}
                    >
                      <option value="bank_transfer">Bank transfer</option>
                      <option value="cash">Cash</option>
                      <option value="flutterwave">Flutterwave</option>
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Reference
                    <input
                      type="text"
                      required
                      value={payReference}
                      onChange={(e) => setPayReference(e.target.value)}
                      placeholder="e.g. GTB-2026-0041"
                      className={inputCls}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Months covered
                    <input
                      type="number"
                      required
                      min={1}
                      max={60}
                      value={payMonths}
                      onChange={(e) => setPayMonths(e.target.value)}
                      className={inputCls}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                    Note (optional)
                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="Term 1 renewal"
                      className={inputCls}
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="min-h-[42px] w-full rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 sm:w-auto"
                >
                  {actionBusy ? 'Saving...' : 'Record payment'}
                </button>
              </form>

              {/* Suspend / Reactivate (note + confirmation required) */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="text-sm font-bold text-slate-900">Access override</h3>
                <label className="block text-xs font-semibold text-slate-700">
                  Reason / note (required)
                  <input
                    type="text"
                    value={overrideNote}
                    onChange={(e) => setOverrideNote(e.target.value)}
                    placeholder="e.g. Confirmed payment delay / policy review"
                    className={inputCls}
                  />
                </label>

                {confirmOverride ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                    <span className="font-semibold text-amber-900">
                      Confirm {confirmOverride === 'suspend' ? 'suspending' : 'reactivating'}{' '}
                      {selected.school_name}?
                    </span>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        void runManageAction(confirmOverride, { note: overrideNote.trim() })
                      }
                      className={`min-h-[36px] rounded-lg px-3 font-semibold text-white ${
                        confirmOverride === 'suspend'
                          ? 'bg-red-600 hover:bg-red-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      Yes, {confirmOverride}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmOverride(null)}
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!overrideNote.trim() || actionBusy}
                      onClick={() => setConfirmOverride('suspend')}
                      className="min-h-[40px] rounded-lg border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    >
                      Suspend
                    </button>
                    <button
                      type="button"
                      disabled={!overrideNote.trim() || actionBusy}
                      onClick={() => setConfirmOverride('reactivate')}
                      className="min-h-[40px] rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      Reactivate
                    </button>
                    {selected.plan_status === 'trial' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void runManageAction('convert_to_paid', {
                            note: overrideNote.trim() || 'Converted to paid plan.',
                          })
                        }
                        className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Convert to paid
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Extend Trial & Edit Expiry */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-slate-200 p-4">
                  <h3 className="text-xs font-bold text-slate-900">Extend trial</h3>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={extendDays}
                    onChange={(e) => setExtendDays(e.target.value)}
                    placeholder="Days"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={extendNote}
                    onChange={(e) => setExtendNote(e.target.value)}
                    placeholder="Reason (required)"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={!extendNote.trim() || actionBusy}
                    onClick={() =>
                      void runManageAction('extend_trial', {
                        days: Number(extendDays),
                        note: extendNote.trim(),
                      })
                    }
                    className="min-h-[38px] w-full rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                  >
                    Extend trial
                  </button>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 p-4">
                  <h3 className="text-xs font-bold text-slate-900">Edit expiry date</h3>
                  <input
                    type="date"
                    value={editExpiry}
                    onChange={(e) => setEditExpiry(e.target.value)}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={expiryNote}
                    onChange={(e) => setExpiryNote(e.target.value)}
                    placeholder="Reason (optional)"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={!editExpiry || actionBusy}
                    onClick={() =>
                      void runManageAction('edit_expiry', {
                        expires_at: new Date(`${editExpiry}T23:59:59.000Z`).toISOString(),
                        note: expiryNote.trim() || undefined,
                      })
                    }
                    className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save expiry
                  </button>
                </div>
              </div>

              {/* Payments & Audit History */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">Recent payments</h3>
                  {detailLoading ? (
                    <p className="mt-2 text-xs text-slate-500">Loading...</p>
                  ) : payments.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">No payments recorded yet.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                      {payments.map((p) => (
                        <li key={p.id} className="p-2.5">
                          <div className="flex justify-between font-semibold text-slate-900">
                            <span>{formatNaira(p.amount_ngn)}</span>
                            <span>{p.months} mo</span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {p.method} · {p.reference} · {formatDate(p.paid_on)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-bold text-slate-900">Audit history</h3>
                  {detailLoading ? (
                    <p className="mt-2 text-xs text-slate-500">Loading...</p>
                  ) : audit.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">No activity logged yet.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                      {audit.map((a) => (
                        <li key={a.id} className="p-2.5">
                          <div className="flex justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {a.action.replace(/_/g, ' ')}
                            </span>
                            <span className="shrink-0 text-[11px] text-slate-400">
                              {formatDate(a.created_at)}
                            </span>
                          </div>
                          {a.note && <p className="mt-0.5 text-[11px] text-slate-600">{a.note}</p>}
                          {a.actor_email && (
                            <p className="mt-0.5 text-[10px] text-slate-400">{a.actor_email}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Signed-URL Receipt Preview Modal */}
      {previewProof && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Payment proof preview"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPreviewProof(null);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-slate-900">
                  {schoolNameById(previewProof.proof.school_id)} · {formatNaira(previewProof.proof.amount_ngn)}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {previewProof.proof.months} month{previewProof.proof.months === 1 ? '' : 's'} ·{' '}
                  {previewProof.proof.bank_reference || 'No bank reference'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewProof.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open tab</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewProof(null)}
                  aria-label="Close preview"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4 text-center">
              {/\.pdf($|\?)/i.test(previewProof.proof.proof_path) ? (
                <iframe
                  src={previewProof.url}
                  title="Subscription payment proof PDF"
                  className="h-[65dvh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewProof.url}
                  alt="Subscription payment proof"
                  className="mx-auto max-h-[68dvh] rounded-lg border border-slate-200 bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
