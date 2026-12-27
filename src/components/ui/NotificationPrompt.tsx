import { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { enablePush, getPushPermission, isPushConfigured, isPushSupported, registerPush } from '../../lib/push';

const DISMISSED_AT_KEY = 'edubridge:push-prompt-dismissed-at';
const REASK_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

const recentlyDismissed = (): boolean => {
  try {
    const at = Number(localStorage.getItem(DISMISSED_AT_KEY) ?? 0);
    return at > 0 && Date.now() - at < REASK_AFTER_MS;
  } catch {
    return false;
  }
};

/**
 * Asks signed-in users to turn on push notifications, like a normal app. Once permission is
 * granted it also quietly re-registers this device on every launch so notifications keep arriving.
 */
export function NotificationPrompt() {
  const { user, activeMembership } = useAuth();
  const [permission, setPermission] = useState<NotificationPermission>(getPushPermission);
  const [hidden, setHidden] = useState<boolean>(recentlyDismissed);
  const [busy, setBusy] = useState(false);

  const isActive = Boolean(user) && activeMembership?.status === 'active';
  const supported = isPushConfigured && isPushSupported();

  useEffect(() => {
    if (isActive && supported && permission === 'granted') void registerPush();
  }, [isActive, supported, permission, user?.id]);

  if (!isActive || !supported || permission !== 'default' || hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISSED_AT_KEY, String(Date.now()));
    } catch {
      // Ignore storage failures in private browsing.
    }
  };

  const turnOn = async () => {
    setBusy(true);
    const result = await enablePush();
    setPermission(result);
    setBusy(false);
    if (result !== 'granted') dismiss();
  };

  return (
    <div
      role="region"
      aria-label="Turn on notifications"
      className="no-print fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-4 shadow-xl lg:bottom-4 lg:left-auto lg:right-4 lg:mx-0"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
          <Bell className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900">Turn on notifications</p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
            Get alerts for announcements, absences, results, fees and messages, even when the app is closed.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void turnOn()}
              disabled={busy}
              className="min-h-[38px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? 'Enabling...' : 'Turn on'}
            </button>
            <button
              type="button"
              onClick={dismiss}
              className="min-h-[38px] rounded-lg px-3 text-xs font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            >
              Not now
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
