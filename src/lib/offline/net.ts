/**
 * Whether the school's database can be reached right now. The browser only knows if there is a
 * network, and a router with no data still counts as one, so failed requests are noted here too.
 */
export interface NetState {
  online: boolean;
  /** The last read took too long, so the copy kept on this device was shown. */
  slow: boolean;
  /** Something on the open page has never been kept on this device. */
  missing: boolean;
}

const LAST_ONLINE_KEY = 'edubridge:last-online';
const PROBE_MS = 20_000;
const PROBE_TIMEOUT_MS = 10_000;

const hasWindow = typeof window !== 'undefined';
const browserOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

let state: NetState = { online: browserOnline(), slow: false, missing: false };
let probe: (() => Promise<unknown>) | null = null;
let probeTimer: ReturnType<typeof setTimeout> | undefined;
let lastNoted = 0;
const listeners = new Set<() => void>();

function set(next: Partial<NetState>) {
  const merged = { ...state, ...next };
  if (merged.online === state.online && merged.slow === state.slow && merged.missing === state.missing) return;
  state = merged;
  listeners.forEach((l) => l());
}

export const netState = () => state;
export const isOffline = () => !state.online;
export const subscribeNet = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/** Resolves as soon as the connection is known to be down. */
export function whenOffline(): Promise<void> {
  if (!state.online) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = subscribeNet(() => {
      if (state.online) return;
      stop();
      resolve();
    });
  });
}

function scheduleProbe() {
  clearTimeout(probeTimer);
  if (!probe || state.online) return;
  probeTimer = setTimeout(() => void checkNow(), PROBE_MS);
}

/** Asks the database for an answer, any answer. */
export async function checkNow(): Promise<boolean> {
  if (!browserOnline() || !probe) {
    scheduleProbe();
    return false;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      probe(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), PROBE_TIMEOUT_MS);
      }),
    ]);
    noteOnline();
    return true;
  } catch {
    scheduleProbe();
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function noteOnline() {
  clearTimeout(probeTimer);
  const now = Date.now();
  if (now - lastNoted > 60_000) {
    lastNoted = now;
    try {
      localStorage.setItem(LAST_ONLINE_KEY, String(now));
    } catch {
      // Only used to say how old the copy is.
    }
  }
  set({ online: true, missing: state.online ? state.missing : false });
}

export function noteOffline() {
  set({ online: false, slow: false });
  scheduleProbe();
}

export const noteSlow = (slow: boolean) => set({ slow });
export const noteMissing = (missing: boolean) => set({ missing });

export function lastOnlineAt(): number | null {
  try {
    return Number(localStorage.getItem(LAST_ONLINE_KEY)) || null;
  } catch {
    return null;
  }
}

export function startNet(check: () => Promise<unknown>) {
  probe = check;
  if (!hasWindow) return;
  window.addEventListener('offline', noteOffline);
  window.addEventListener('online', () => void checkNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !state.online) void checkNow();
  });
  if (!state.online) scheduleProbe();
}
