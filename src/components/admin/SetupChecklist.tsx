import React from 'react';
import { CheckCircle2, MessageCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { FirstTermCounts, SetupGuideData } from '../../hooks/useSetupGuideData';
import { parentInviteWhatsAppHref } from '../../lib/inviteMessage';
import type { SetupStep } from '../../lib/onboarding';
import { setSearchHandoff } from '../../lib/searchHandoff';
import { requireSupabase } from '../../lib/supabase';
import { Meter } from '../layout/Band';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { Modal } from '../ui/Primitives';
import { AdminReminders } from './AdminReminders';

export const WELCOME_ANNOUNCEMENT_KEY = 'edubridge:prefill-welcome-announcement';

/** Goes to the page a step is done on, with the right part of it open. */
function openStep(step: SetupStep, schoolName: string, onNavigate: (tab: string) => void) {
  if (step.id === 'welcome-announcement') {
    try {
      sessionStorage.setItem(
        WELCOME_ANNOUNCEMENT_KEY,
        JSON.stringify({
          title: `Welcome to ${schoolName}`,
          body: `Hello Parents and Staff,\n\nWelcome to the ${schoolName} app. You can now see attendance, homework, results, school fees and notices here.\n\nIf you need help signing in, message the school office on WhatsApp.`,
        })
      );
    } catch {
      // Without storage the message is simply not filled in.
    }
  }
  if (step.handoffView) setSearchHandoff({ tab: step.tab, query: '', view: step.handoffView });
  onNavigate(step.tab);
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
          ? `${counts.attendanceTerm} marks this term`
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
      label: 'Remind form teachers to hand in results',
      detail:
        counts.totalClasses > 0
          ? `${counts.submittedClasses} of ${counts.totalClasses} classes`
          : 'Waiting',
      done: counts.totalClasses > 0 && counts.submittedClasses >= counts.totalClasses,
      tab: 'academics',
    },
    {
      id: 'publish',
      label: 'Send results to parents',
      detail:
        counts.totalClasses > 0
          ? `${counts.publishedClasses} of ${counts.totalClasses} classes`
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

/** Every setup step in one list, opened from Today or the menu. */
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
  const { activeSchool, activeMembership, refreshWorkspace } = useAuth();
  const { progress, counts } = guide;
  const nextId = progress?.nextTwo[0]?.id;

  const inviteHref =
    counts?.activeInviteToken && activeSchool
      ? parentInviteWhatsAppHref(
          activeSchool.name,
          `${window.location.origin}/?parent_invite=${encodeURIComponent(counts.activeInviteToken)}`
        )
      : null;

  const reopenWizard = async () => {
    if (!activeSchool) return;
    await requireSupabase().from('schools').update({ onboarding_completed: false }).eq('id', activeSchool.id);
    await refreshWorkspace();
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title="Set up your school">
      {!progress ? (
        <p className="py-8 text-center text-slate-600">Loading...</p>
      ) : (
        <div className="space-y-5">
          <div>
            <p className="mb-2 font-bold">
              {progress.allComplete ? 'All done. Your school is ready.' : `${progress.doneCount} of ${progress.totalCount} done`}
            </p>
            <Meter value={progress.doneCount} max={progress.totalCount} label="Setup steps done" />
          </div>

          <ol className="divide-y divide-slate-200 border-y border-slate-200">
            {progress.steps.map((step, i) => (
              <li key={step.id} className="flex gap-3.5 py-4">
                {step.status === 'done' ? (
                  <CheckCircle2 className="h-7 w-7 shrink-0 text-emerald-700" aria-label="Done" />
                ) : (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-brand">{i + 1}</span>
                )}
                <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-4">
                  <div>
                    <p className="font-bold">{step.title}</p>
                    {step.status !== 'done' && <p className="text-sm text-slate-600">{step.why}</p>}
                  </div>
                  {step.status !== 'done' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        openStep(step, activeSchool?.name || 'our school', onNavigate);
                      }}
                      className={`${step.id === nextId ? btnMain : btnPlain} mt-3 shrink-0 sm:mt-0`}
                    >
                      {step.cta}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {inviteHref && (
              <a href={inviteHref} target="_blank" rel="noreferrer" className={btnPlain}>
                <MessageCircle className="h-5 w-5" />
                Send parents the invite
              </a>
            )}
            {(activeMembership?.role === 'super_admin' || activeMembership?.role === 'school_admin') && (
              <button type="button" onClick={() => void reopenWizard()} className={textLink}>
                Go through the first setup again
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** The next setup step on Today. Once setup is finished it shows the first-term reminders. */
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
  if (progress.allComplete) return <FirstTermStrip counts={guide.firstTerm} onNavigate={onNavigate} />;
  // Once hidden, it stays in the menu.
  if (guide.state.dismissed_at) return null;

  const step = progress.nextTwo[0];
  if (!step) return null;

  return (
    <section data-tour="setup-guide" className="mb-7" aria-label="Set up your school">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight">Set up your school</h2>
        <button type="button" onClick={onOpenFullGuide} className={textLink}>
          See all steps
        </button>
      </div>
      <Meter value={progress.doneCount} max={progress.totalCount} label="Setup steps done" />
      <p className="mt-1.5 text-sm text-slate-600">
        {progress.doneCount} of {progress.totalCount} done
      </p>
      <div className="mt-3 rounded-xl bg-slate-100 p-4 sm:flex sm:items-center sm:justify-between sm:gap-5">
        <div>
          <p className="font-bold">{step.title}</p>
          <p className="text-sm text-slate-600">{step.why}</p>
        </div>
        <button type="button" onClick={() => openStep(step, activeSchool.name, onNavigate)} className={`${btnMain} mt-3 w-full shrink-0 sm:mt-0 sm:w-auto`}>
          {step.cta}
        </button>
      </div>
      <button type="button" onClick={() => void guide.dismiss()} className="mt-1 min-h-[44px] text-sm text-slate-600 underline underline-offset-4">
        Hide this. It stays in the menu.
      </button>
    </section>
  );
}
