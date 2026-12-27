import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import setupSql from '../../../supabase/migrations/0001_complete_setup.sql?raw';
import { isSupabaseConfigured } from '../../lib/supabase';
import { useToast } from '../ui/Toast';

interface HealthCheckItem {
  id: string;
  label: string;
  ok: boolean | null;
  fix: string;
}

const REQUIRED_BUCKETS = ['school-logos', 'student-avatars', 'lesson-materials', 'assignment-files'];

async function runSupabaseHealthAudit(url: string, anonKey: string): Promise<HealthCheckItem[]> {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  const cleanKey = anonKey.trim();

  if (!cleanUrl.startsWith('https://') || !cleanKey) {
    return [
      {
        id: 'connect',
        label: 'Connected to Supabase',
        ok: false,
        fix: 'Copy your Project URL (starts with https://) and anon public key from Supabase -> Project Settings -> API.',
      },
      { id: 'tables', label: 'Database tables & security rules', ok: null, fix: 'Verify your connection in Step 1 first.' },
      { id: 'storage', label: 'File upload buckets', ok: null, fix: 'Verify your connection in Step 1 first.' },
      { id: 'functions', label: 'Edge Functions deployed', ok: null, fix: 'Verify your connection in Step 1 first.' },
      { id: 'school', label: 'School workspace created', ok: null, fix: 'Verify your connection in Step 1 first.' },
    ];
  }

  const checks: HealthCheckItem[] = [];
  const client = createClient(cleanUrl, cleanKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let connected = false;
  let tablesOk = false;
  let bucketsOk = false;
  let bucketsFix = 'Re-run 0001_complete_setup.sql in the Supabase SQL Editor to create the file buckets.';
  let schoolCount = 0;

  try {
    const { data, error } = await client.rpc('get_setup_health');
    if (!error && data) {
      connected = true;
      const health = data as { tables_ready?: boolean; school_count?: number; storage_buckets?: string[] };
      tablesOk = Boolean(health.tables_ready);
      schoolCount = Number(health.school_count || 0);
      const present = new Set(health.storage_buckets || []);
      const missing = REQUIRED_BUCKETS.filter((b) => !present.has(b));
      bucketsOk = missing.length === 0;
      bucketsFix = bucketsOk
        ? 'Logo, photo, and lesson file buckets are ready.'
        : `Missing bucket(s): ${missing.join(', ')}. Paste and run the SQL from Step 2 again — it is safe to re-run.`;
    } else {
      const probe = await client.from('schools').select('id', { head: true, count: 'exact' });
      if (!probe.error) {
        connected = true;
        tablesOk = true;
        schoolCount = probe.count ?? 0;
      } else if (/does not exist|schema cache|42P01|PGRST205|Could not find the function/i.test(probe.error.message)) {
        connected = true;
        tablesOk = false;
      } else {
        checks.push({
          id: 'connect',
          label: 'Connected to Supabase',
          ok: false,
          fix: `Supabase rejected those details (${probe.error.message}). Double-check you copied the "anon public" key, not the service_role key.`,
        });
      }
    }
  } catch {
    checks.push({
      id: 'connect',
      label: 'Connected to Supabase',
      ok: false,
      fix: 'Could not reach that URL. Check the spelling (it should end with .supabase.co) and your internet connection.',
    });
  }

  if (checks.length === 0) {
    checks.push({
      id: 'connect',
      label: 'Connected to Supabase',
      ok: connected,
      fix: connected ? 'Project URL and public anon key accepted.' : 'Check your URL and anon key in Step 1.',
    });
  }

  checks.push({
    id: 'tables',
    label: 'Database tables & security rules',
    ok: tablesOk,
    fix: tablesOk
      ? 'Tables, access rules, and helper functions are installed.'
      : 'Tap "Copy SQL" in Step 2, open Supabase -> SQL Editor -> New query, paste it, and tap Run.',
  });

  checks.push({
    id: 'storage',
    label: 'File upload buckets',
    ok: tablesOk ? bucketsOk : false,
    fix: tablesOk ? bucketsFix : 'Run the SQL in Step 2 first — it creates all four file buckets automatically.',
  });

  let fnOk = false;
  let fnFix = 'Run ./scripts/deploy-functions.sh in your terminal (see README) so staff logins and online payments work.';
  try {
    const res = await fetch(`${cleanUrl}/functions/v1/provision-school-user`, { method: 'OPTIONS' });
    if (res.status < 500 && res.status !== 404) {
      fnOk = true;
      fnFix = 'Edge Functions are live and responding.';
    }
  } catch {
    // Keep plain-language instruction
  }
  checks.push({
    id: 'functions',
    label: 'Edge Functions deployed',
    ok: fnOk,
    fix: fnFix,
  });

  checks.push({
    id: 'school',
    label: 'First school created',
    ok: tablesOk ? schoolCount > 0 : false,
    fix:
      schoolCount > 0
        ? `${schoolCount} school ready. Open Portal Login to sign in.`
        : 'Once green above, go back, open Portal Login, and complete the 3-step school wizard.',
  });

  return checks;
}

export function SupabaseSetupWizard({ onBack }: { onBack?: () => void }) {
  const { notify } = useToast();
  const [copiedSql, setCopiedSql] = useState(false);
  const [probeUrl, setProbeUrl] = useState(() => (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '');
  const [probeKey, setProbeKey] = useState(() => (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '');
  const [probing, setProbing] = useState(false);
  const [checks, setChecks] = useState<HealthCheckItem[] | null>(null);
  const [showSql, setShowSql] = useState(false);

  useEffect(() => {
    if (isSupabaseConfigured) {
      const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
      const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';
      void runSupabaseHealthAudit(url, key).then(setChecks);
    }
  }, []);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(setupSql);
      setCopiedSql(true);
      notify('success', 'SQL copied', 'Paste it into Supabase SQL Editor and click Run.');
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      notify('error', 'Could not copy automatically', 'Use the Download .sql button instead.');
    }
  };

  const handleDownloadSql = () => {
    const blob = new Blob([setupSql], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '0001_complete_setup.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleVerify = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setProbing(true);
    const res = await runSupabaseHealthAudit(probeUrl, probeKey);
    setChecks(res);
    setProbing(false);
    if (res.every((c) => c.ok === true)) {
      notify('success', 'Everything is green', 'Your database is ready to use.');
    }
  };

  const allGreen = checks !== null && checks.every((c) => c.ok === true);

  return (
    <div className="min-h-screen bg-brand-page">
      <header className="bg-brand text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent font-display text-sm font-bold text-brand">
              EB
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold leading-tight">Database Setup</p>
              <p className="truncate text-[11px] text-white/75">3 quick steps to go live</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-[38px] rounded-lg border border-white/25 px-3 text-xs font-semibold text-white hover:bg-white/10"
              >
                Back
              </button>
            )}
            <a
              href="https://supabase.com/dashboard"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25"
            >
              <span>Supabase</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-7 sm:px-6">
        {/* Step 1 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
              1
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-base font-bold text-slate-900">Paste your Supabase URL and anon key</h1>
              <p className="mt-0.5 text-xs text-slate-600">
                In Supabase, open <strong>Project Settings → API</strong> and copy your Project URL and the{' '}
                <strong>anon public</strong> key.
              </p>

              <form onSubmit={handleVerify} className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700">Project URL</span>
                  <input
                    type="url"
                    required
                    value={probeUrl}
                    onChange={(e) => setProbeUrl(e.target.value)}
                    placeholder="https://abcdefg.supabase.co"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-xs text-slate-900 focus:border-brand focus:outline-none"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700">Anon public key</span>
                  <input
                    type="password"
                    required
                    value={probeKey}
                    onChange={(e) => setProbeKey(e.target.value)}
                    placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpX9..."
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-xs text-slate-900 focus:border-brand focus:outline-none"
                  />
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={probing}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                  >
                    <KeyRound className="h-4 w-4" />
                    <span>{probing ? 'Checking...' : 'Verify connection'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>

        {/* Step 2 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
              2
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-slate-900">Copy the SQL and run it once</h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Tap <strong>Copy SQL</strong>, open <strong>Supabase → SQL Editor → New query</strong>, paste, and click <strong>Run</strong>. It is safe to re-run anytime.
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
                >
                  {copiedSql ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedSql ? 'Copied!' : 'Copy SQL'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSql}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-4 w-4" />
                  <span>Download .sql</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSql((v) => !v)}
                  className="min-h-[44px] px-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  {showSql ? 'Hide SQL preview' : 'Preview SQL'}
                </button>
              </div>

              {showSql && (
                <pre className="mt-4 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                  {setupSql}
                </pre>
              )}
            </div>
          </div>
        </section>

        {/* Step 3 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${
                allGreen ? 'bg-emerald-600' : 'bg-brand'
              }`}
            >
              {allGreen ? <Check className="h-4 w-4" /> : '3'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Wait for all checks to turn green</h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    After running the SQL, re-check below. Every failed item explains how to fix it.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={probing || !probeUrl || !probeKey}
                  onClick={() => void handleVerify()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`} />
                  <span>Re-check now</span>
                </button>
              </div>

              {checks ? (
                <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
                  {checks.map((c) => (
                    <li key={c.id} className="flex items-start gap-3 p-3.5 text-xs">
                      {c.ok === true ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      ) : c.ok === false ? (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                      ) : (
                        <Database className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`font-semibold ${
                            c.ok === true ? 'text-emerald-900' : c.ok === false ? 'text-red-900' : 'text-slate-700'
                          }`}
                        >
                          {c.label}
                        </p>
                        <p className="mt-0.5 text-slate-600">{c.fix}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500">
                  Verify your Supabase connection in Step 1 to see live status checks here.
                </p>
              )}

              <p className="mt-4 text-[11px] text-slate-500">
                Reminder: your hosting provider (e.g. Vercel) only needs two environment variables:{' '}
                <code className="font-mono text-slate-700">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono text-slate-700">VITE_SUPABASE_ANON_KEY</code>.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
