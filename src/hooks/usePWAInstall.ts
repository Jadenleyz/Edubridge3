import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

// Install reminders are snoozed (never permanently dismissed) until the app is installed.
const SNOOZE_KEY = 'edubridge:pwa-install-snooze';
// Only prompt to install starting on the visitor's second session.
const VISIT_COUNT_KEY = 'edubridge:visit-count';
const VISIT_SESSION_KEY = 'edubridge:visit-recorded';
// Hours to wait before reminding again after the 1st, 2nd, 3rd+ "Not now".
const SNOOZE_HOURS = [4, 24, 72];

const recordAndReadVisitCount = (): number => {
  if (typeof window === 'undefined') return 1;
  try {
    const current = Number(localStorage.getItem(VISIT_COUNT_KEY) || 0) || 0;
    if (sessionStorage.getItem(VISIT_SESSION_KEY) === '1') {
      return Math.max(1, current);
    }
    const next = current + 1;
    localStorage.setItem(VISIT_COUNT_KEY, String(next));
    sessionStorage.setItem(VISIT_SESSION_KEY, '1');
    return next;
  } catch {
    return 1;
  }
};

const initialVisitCount = recordAndReadVisitCount();

const checkStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
};

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

// The browser fires `beforeinstallprompt` once, often before any component has
// mounted (e.g. while the parent is still on the login screen). Capture it at
// module load so it is never missed, and share it with every component.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = checkStandalone();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installedFlag = true;
    deferredPrompt = null;
    emit();
  });
  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', () => {
    installedFlag = checkStandalone();
    emit();
  });
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

interface Snooze {
  count: number;
  until: number;
}

const readSnooze = (): Snooze => {
  try {
    const raw = localStorage.getItem(SNOOZE_KEY);
    if (raw) return JSON.parse(raw) as Snooze;
  } catch {
    /* ignore */
  }
  return { count: 0, until: 0 };
};

export type InstallMode = 'native' | 'ios' | 'manual';

export function detectPlatform() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS =
    /iphone|ipad|ipod/i.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIOSSafari = isIOS && !/crios|fxios|edgios|opios|gsa\//i.test(ua);
  const isAndroid = /android/i.test(ua);
  const isMobile =
    isIOS || isAndroid || (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  return { isIOS, isIOSSafari, isAndroid, isMobile };
}

export function usePWAInstall() {
  const prompt = useSyncExternalStore(subscribe, () => deferredPrompt, () => null);
  const isInstalled = useSyncExternalStore(subscribe, () => installedFlag, () => false);
  const [snooze, setSnooze] = useState<Snooze>(readSnooze);
  const [now, setNow] = useState(() => Date.now());

  // Re-check the snooze timer while the app stays open, so the reminder returns on its own.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const platform = detectPlatform();
  const mode: InstallMode = prompt ? 'native' : platform.isIOS ? 'ios' : 'manual';

  // Phones always have a way to install (native prompt, or manual steps).
  // Desktop browsers only qualify when the browser offered a native prompt.
  const canInstall = !isInstalled && (Boolean(prompt) || platform.isMobile);
  const snoozed = snooze.until > now;

  /** Opens the browser's install dialog. Returns false when manual steps are needed instead. */
  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual'> => {
    if (!deferredPrompt) return 'manual';
    const evt = deferredPrompt;
    await evt.prompt();
    const { outcome } = await evt.userChoice;
    deferredPrompt = null;
    emit();
    if (outcome === 'accepted') {
      installedFlag = true;
      emit();
      return 'accepted';
    }
    return 'dismissed';
  }, []);

  /** "Not now": hides the banner for a while, then it comes back. */
  const dismiss = useCallback(() => {
    const count = readSnooze().count + 1;
    const hours = SNOOZE_HOURS[Math.min(count, SNOOZE_HOURS.length) - 1];
    const next = { count, until: Date.now() + hours * 3600_000 };
    setSnooze(next);
    try {
      localStorage.setItem(SNOOZE_KEY, JSON.stringify(next));
    } catch {
      /* private browsing: reminder simply returns on next visit */
    }
  }, []);

  return {
    canInstall,
    showBanner: canInstall && !snoozed && initialVisitCount >= 2,
    visitCount: initialVisitCount,
    isInstalled,
    mode,
    isIOSSafari: platform.isIOSSafari,
    install,
    dismiss,
  };
}
