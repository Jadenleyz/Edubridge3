import { AdminReminders } from './AdminReminders';
import React, { useMemo, useState } from 'react';
import { parentInviteWhatsAppHref } from '../../lib/inviteMessage';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  ListChecks,
  MessageCircle,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { FirstTermCounts, SetupGuideData } from '../../hooks/useSetupGuideData';
import type { SetupStep } from '../../lib/onboarding';
import { setSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import { Modal } from '../ui/Primitives';

export const WELCOME_ANNOUNCEMENT_KEY = 'edubridge:prefill-welcome-announcement';

function ProgressRing({ done, total, size = 56 }: { done: number; total: number; size?: number }) {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  const offset = circumference * (1 - ratio);

  return (
    <div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden="true">
      <svg className="-rotate-90" width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={ratio === 1 ? '#059669' : 'var(--brand, #0F2547)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-300"
        />
      </svg>
      <span className="absolute text-xs font-bold text-slate-900 tabular-nums">
        {Math.round(ratio * 100)}%
      </span>
    </div>
  );
}

/** First-term operational strip shown on Overview once setup is complete. */
export function FirstTermStrip({
  counts,
  onNavigate,
}: {
  counts: FirstTermCounts | null;
  onNavigate: (tab: string) => void;
}) {
  if (!counts) return null;

  const steps = [
    {
      id: 'attendance',
      label: 'Check attendance is being taken',
      detail:
        counts.attendanceToday > 0
          ? `${counts.attendanceToday} marked today`
          : counts.attendanceTerm > 0
          ? `${counts.attendanceTerm} records this term`
          : 'Not started today',
      done: counts.attendanceTerm > 0,
      tab: 'attendance',
    },
    {
      id: 'homework',
      label: 'Ask teachers to post homework',
      detail: counts.homeworkCount > 0 ? `${counts.homeworkCount} posted` : 'None yet',
      done: counts.homeworkCount > 0,
      tab: 'academics',
    },
    {
      id: 'scores',
      label: 'Check scores are coming in',
      detail: counts.scoresCount > 0 ? `${counts.scoresCount} scores saved` : 'Waiting for teachers',
      done: counts.scoresCount > 0,
      tab: 'academics',
    },
    {
      id: 'submit',
      label: 'Remind form teachers to submit',
      detail:
        counts.totalClasses > 0
          ? `${counts.submittedClasses}/${counts.totalClasses} classes`
          : 'Waiting',
      done: counts.totalClasses > 0 && counts.submittedClasses >= counts.totalClasses,
      tab: 'academics',
    },
    {
      id: 'publish',
      label: 'Publish results',
      detail:
        counts.totalClasses > 0
          ? `${counts.publishedClasses}/${counts.totalClasses} published`
          : 'Waiting',
      done: counts.totalClasses > 0 && counts.publishedClasses >= counts.totalClasses,
      tab: 'academics',
    },
  ];

  return (
    <AdminReminders
      routine={steps.filter((item) => !item.done).map((item) => ({ ...item, id: item.label }))}
      onNavigate={onNavigate}
    />
  );
}

/** Full 4-stage Setup guide sheet/modal opened from Overview, the sidebar item, or mobile More menu. */
export function SetupGuideSheet({
  open,
  onClose,
  guide,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  guide: SetupGuideData;
  onNavigate: (tab: string) => void;
}) {
  const { activeSchool, settings, activeMembership, refreshWorkspace } = useAuth();
  const [gradingOpen, setGradingOpen] = useState(false);

  const progress = guide.progress;
  const counts = guide.counts;
  const gradeScale = useMemo(() => settings?.grading_scale || [], [settings?.grading_scale]);

  const runStep = (step: SetupStep) => {
    if (step.id === 'grading') {
      setGradingOpen(true);
      return;
    }
    if (step.id === 'welcome-announcement' && activeSchool) {
      try {
        sessionStorage.setItem(
          WELCOME_ANNOUNCEMENT_KEY,
          JSON.stringify({
            title: `Welcome to ${activeSchool.name} Portal`,
            body: `Hello Parents and Staff,\n\nWe are glad to welcome you to the ${activeSchool.name} online portal. You can now check attendance, homework, term results, school fees, and announcements here.\n\nIf you need help signing in, reply to the School Office on WhatsApp.`,
          })
        );
      } catch {
        // ignore storage errors
      }
    }
    if (step.handoffView) {
      setSearchHandoff({ tab: step.tab, query: '', view: step.handoffView });
    }
    onClose();
    onNavigate(step.tab);
  };

  const whatsappInviteHref = counts?.activeInviteToken && activeSchool
    ? (() => {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const inviteUrl = `${origin}/?parent_invite=${encodeURIComponent(counts.activeInviteToken)}`;
        return parentInviteWhatsAppHref(activeSchool.name, inviteUrl);
      })()
    : null;

  const reopenWizard = async () => {
    if (!activeSchool) return;
    await requireSupabase()
      .from('schools')
      .update({ onboarding_completed: false })
      .eq('id', activeSchool.id);
    await refreshWorkspace();
    onClose();
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title="Setup guide"
        subtitle={
          progress
            ? `${progress.doneCount} of ${progress.totalCount} done · about ${progress.estimatedMinutesLeft} min left`
            : 'Finish these four short stages to go live.'
        }
      >
        {!progress ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading your setup progress...</p>
        ) : (
          <div className="space-y-5">
            {/* Progress header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-3">
                <ProgressRing done={progress.stages.reduce((a, s) => a + s.done, 0)} total={progress.totalCount} size={52} />
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {progress.allComplete ? 'Setup complete' : `${progress.percent}% complete`}
                  </p>
                  <p className="text-xs text-slate-600">
                    {progress.allComplete
                      ? 'Your school is ready for the term.'
                      : 'Tap any item to jump straight to that screen.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {whatsappInviteHref && (
                  <a
                    href={whatsappInviteHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Share invite</span>
                  </a>
                )}
                {(activeMembership?.role === 'super_admin' || activeMembership?.role === 'school_admin') && (
                  <button
                    type="button"
                    onClick={() => void reopenWizard()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-brand" />
                    <span>Run wizard</span>
                  </button>
                )}
              </div>
            </div>

            {/* 4 Stages */}
            <div className="space-y-4">
              {progress.stages.map((stage) => (
                <div key={stage.stage} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Stage {stage.stage}: {stage.title}
                      </h3>
                      <p className="text-[11px] text-slate-600">{stage.description}</p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-slate-600 tabular-nums">
                      {stage.done}/{stage.total}
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {stage.steps.map((step) => (
                      <li key={step.id} className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          {step.status === 'done' ? (
                            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                          ) : step.status === 'skipped' ? (
                            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                          ) : (
                            <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
                          )}
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-semibold ${
                                step.status === 'done'
                                  ? 'text-slate-400 line-through'
                                  : step.status === 'skipped'
                                  ? 'text-slate-500'
                                  : 'text-slate-900'
                              }`}
                            >
                              {step.title}
                              {step.optional && (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-400">(optional)</span>
                              )}
                              {step.status === 'skipped' && (
                                <span className="ml-1.5 text-[11px] font-medium text-slate-500">· Skipped</span>
                              )}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-600">{step.why}</p>
                            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">About {step.minutes} min</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pl-7 sm:shrink-0 sm:pl-0">
                          {step.status === 'todo' && step.optional && (
                            <button
                              type="button"
                              onClick={() => void guide.toggleSkipStep(step.id, true)}
                              className="min-h-[38px] rounded-lg px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                              Skip for now
                            </button>
                          )}
                          {step.status === 'skipped' && (
                            <button
                              type="button"
                              onClick={() => void guide.toggleSkipStep(step.id, false)}
                              className="min-h-[38px] rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Do it now
                            </button>
                          )}
                          {step.status === 'todo' && (
                            <button
                              type="button"
                              onClick={() => runStep(step)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
                            >
                              <span>{step.cta}</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* One-tap Grading review modal */}
      <Modal
        open={gradingOpen}
        onClose={() => setGradingOpen(false)}
        size="md"
        title="Review grading"
        subtitle="Check your score split and grade scale. You can change them later in School Settings."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-500">Continuous assessment (CA)</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{settings?.ca_weight ?? 40}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-500">Exam</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{settings?.exam_weight ?? 60}%</p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="border-b border-slate-100 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700">
              Grade scale
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {gradeScale.length === 0 ? (
                <p className="px-3.5 py-3 text-slate-500">Default Nigerian grade scale (A1–F9) will be used.</p>
              ) : (
                gradeScale.map((g) => (
                  <div key={g.grade} className="flex items-center justify-between px-3.5 py-2">
                    <span className="font-bold text-slate-900">{g.grade}</span>
                    <span className="text-slate-600 tabular-nums">
                      {g.min}–{g.max}
                    </span>
                    <span className="text-slate-700">{g.remark}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setGradingOpen(false);
                onClose();
                onNavigate('settings');
              }}
              className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Change in settings
            </button>
            <button
              type="button"
              onClick={async () => {
                await guide.confirmStep('grading');
                setGradingOpen(false);
              }}
              className="min-h-[42px] rounded-lg bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Looks good
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/**
 * Overview card for the Setup guide.
 * Shows the progress ring + next 2 undone items ALWAYS expanded,  * and a button to open the full 4-stage sheet. Switches to Your first term strip once complete.
 */
export function SetupChecklist({
  guide,
  onNavigate,
  onOpenFullGuide,
}: {
  guide: SetupGuideData;
  onNavigate: (tab: string) => void;
  onOpenFullGuide: () => void;
}) {
  const { activeSchool } = useAuth();

  const progress = guide.progress;
  if (!activeSchool || !progress) return null;

  // Setup is finished: only the next first-term step remains.
  if (progress.allComplete) {
    return <FirstTermStrip counts={guide.firstTerm} onNavigate={onNavigate} />;
  }

  // If dismissed, it lives permanently inside the admin sidebar/More menu
  if (guide.state.dismissed_at) {
    return null;
  }

  const runQuickStep = (step: SetupStep) => {
    if (step.id === 'grading') {
      onOpenFullGuide();
      return;
    }
    if (step.id === 'welcome-announcement') {
      try {
        sessionStorage.setItem(
          WELCOME_ANNOUNCEMENT_KEY,
          JSON.stringify({
            title: `Welcome to ${activeSchool.name} Portal`,
            body: `Hello Parents and Staff,\n\nWelcome to the ${activeSchool.name} online portal. You can now check attendance, homework, term results, school fees, and announcements here.\n\nIf you need help signing in, message the School Office on WhatsApp.`,
          })
        );
      } catch {
        // ignore
      }
    }
    if (step.handoffView) {
      setSearchHandoff({ tab: step.tab, query: '', view: step.handoffView });
    }
    onNavigate(step.tab);
  };

  return (
    <section
      data-tour="setup-guide"
      className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
      aria-label="Setup guide"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <ProgressRing done={progress.stages.reduce((a, s) => a + s.done, 0)} total={progress.totalCount} />
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">Setup guide</h2>
            <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
              {progress.doneCount} of {progress.totalCount} done
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenFullGuide}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            <ListChecks className="h-4 w-4 text-brand" />
            <span>See all steps</span>
          </button>
          <button
            type="button"
            onClick={() => void guide.dismiss()}
            aria-label="Hide setup guide from overview"
            title="Move to menu"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <p className="mt-4 text-xs font-bold text-brand">Do this next</p>
      <ul className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50/60">
        {progress.nextTwo.slice(0, 1).map((step, index) => (
          <li key={step.id} className="flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-[11px] font-bold text-slate-700">
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  {step.title}
                  {step.optional && <span className="ml-1.5 text-[11px] font-normal text-slate-400">(optional)</span>}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">{step.why}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 pl-7 sm:shrink-0 sm:pl-0">
              {step.optional && (
                <button
                  type="button"
                  onClick={() => void guide.toggleSkipStep(step.id, true)}
                  className="min-h-[38px] rounded-lg px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-200/60"
                >
                  Skip for now
                </button>
              )}
              <button
                type="button"
                onClick={() => runQuickStep(step)}
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3.5 text-xs font-semibold transition ${
                  index === 0
                    ? 'bg-brand text-white hover:bg-brand-hover'
                    : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <span>{step.cta}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {progress.nextTwo[1] && (
        <p className="mt-2 text-xs text-slate-500">After this: {progress.nextTwo[1].title}</p>
      )}
    </section>
  );
}
