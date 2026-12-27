import React, { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, SquarePlus, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useAuth } from '../../context/AuthContext';
import { Modal } from './Primitives';

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{n}</span>
      <p className="pt-0.5 text-sm leading-relaxed text-slate-700">{children}</p>
    </li>
  );
}

function InstallHelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { mode, isIOSSafari } = usePWAInstall();
  return (
    <Modal open={open} onClose={onClose} title="Install the app" subtitle="Takes about 10 seconds. No app store needed." size="sm">
      {mode === 'ios' ? (
        <ol className="space-y-4">
          {!isIOSSafari && (
            <li className="rounded-lg bg-amber-50 p-3 text-xs font-medium text-amber-800">
              Open this page in <strong>Safari</strong> first. iPhones can only install from Safari.
            </li>
          )}
          <Step n={1}>Tap the <Share className="mx-0.5 inline h-4 w-4 align-text-bottom text-blue-600" /> <strong>Share</strong> button in Safari.</Step>
          <Step n={2}>Scroll down and tap <SquarePlus className="mx-0.5 inline h-4 w-4 align-text-bottom text-blue-600" /> <strong>Add to Home Screen</strong>.</Step>
          <Step n={3}>Tap <strong>Add</strong>. The app icon now appears on your home screen.</Step>
        </ol>
      ) : (
        <ol className="space-y-4">
          <Step n={1}>Tap the browser menu <MoreVertical className="mx-0.5 inline h-4 w-4 align-text-bottom text-blue-600" /> (three dots).</Step>
          <Step n={2}>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</Step>
          <Step n={3}>Confirm. The app icon now appears on your home screen.</Step>
        </ol>
      )}
      <button
        type="button"
        onClick={onClose}
        className="mt-5 min-h-[44px] w-full rounded-lg bg-slate-100 text-sm font-semibold text-slate-700 hover:bg-slate-200"
      >
        Got it
      </button>
    </Modal>
  );
}

/** Starts installation: native browser dialog when available, otherwise step-by-step help. */
function useInstallAction() {
  const { install } = usePWAInstall();
  const [helpOpen, setHelpOpen] = useState(false);
  const run = async () => {
    const result = await install();
    if (result === 'manual') setHelpOpen(true);
  };
  return { run, helpOpen, setHelpOpen };
}

/** Reminder banner. "Not now" only snoozes it, and it returns until the app is installed. */
export function InstallBanner() {
  const { showBanner, dismiss } = usePWAInstall();
  const { activeSchool } = useAuth();
  const { run, helpOpen, setHelpOpen } = useInstallAction();

  if (!showBanner) return null;

  return (
    <>
      <div
        role="region"
        aria-label="Install app"
        className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-slate-900"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Smartphone className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">Install {activeSchool?.name || 'the school'} app</p>
            <p className="text-xs text-slate-600">
              Open it from your home screen in one tap and get instant alerts for fees, attendance and results.
            </p>
          </div>
        </div>
        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => void run()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 sm:flex-none"
          >
            <Download className="h-4 w-4" />
            <span>Install app</span>
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-xs font-semibold text-slate-500 transition hover:bg-blue-100 hover:text-slate-800"
            aria-label="Remind me later"
          >
            <X className="h-4 w-4" />
            <span>Later</span>
          </button>
        </div>
      </div>
      <InstallHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}

/** Always-available install button (menus, login screen). Hidden only once the app is installed. */
export function InstallAppButton({
  variant = 'menu',
  compact = false,
}: {
  variant?: 'menu' | 'link';
  compact?: boolean;
}) {
  const { canInstall } = usePWAInstall();
  const { run, helpOpen, setHelpOpen } = useInstallAction();

  if (!canInstall) return null;

  return (
    <>
      {variant === 'link' ? (
        <button
          type="button"
          onClick={() => void run()}
          className="mx-auto mt-4 flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold text-blue-700 hover:bg-blue-50"
        >
          <Download className="h-4 w-4" />
          <span>Install the app on this device</span>
        </button>
      ) : (
        <button
          type="button"
          data-tour="install-app"
          onClick={() => void run()}
          title="Install app"
          className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 ${compact ? 'justify-center' : ''}`}
        >
          <Download className="h-4 w-4 shrink-0" />
          {!compact && <span>Install app</span>}
        </button>
      )}
      <InstallHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}
